// Replay and restore equivalence for ticket 0327: one scripted session in which both players
// throw fireballs (two clash, one hits, one is blocked, one is refused by the limit) gives the
// same state hash on every frame live, restored from serialized state on every tick and mid-flight,
// and played back from its recording.
import {
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  createSimulationRunner,
  deserializeState,
  serializeState,
  step,
  type InitialStateOptions,
  type InputProvider,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  createReplayPlayer,
  createReplayRecorder,
  deserializeReplay,
  hashState,
  serializeReplay,
} from '../src/index';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(MOVE_SET_SUPER, MOVE_SET_SPECIAL, MOVE_SET_FIREBALL, MOVE_SET_HEAVY);
const COMMANDS = moveSetCommands(FIGHTER);

const { LEFT, RIGHT, DOWN, A3 } = InputBit;

const OPTIONS = {
  seed: 327,
  commands: COMMANDS,
  combat: [FIGHTER, FIGHTER],
} satisfies InitialStateOptions;

/** Quarter-circle toward `forward` + A3 from `from`: the fireball starts on `from + 3`. */
const qcf = (from: number, forward: InputFrame): Record<number, InputFrame> => ({
  [from]: DOWN,
  [from + 1]: DOWN | forward,
  [from + 2]: forward,
  [from + 3]: forward | A3,
});

/**
 * Both throw on 0: the fireballs clash. Player 0 throws again on 60 (it hits player 1), on 80
 * (refused by the limit while the second flies) and on 160; player 1 holds back from 150 and
 * blocks that one.
 */
const P0 = { ...qcf(0, RIGHT), ...qcf(60, RIGHT), ...qcf(80, RIGHT), ...qcf(160, RIGHT) };
const P1 = qcf(0, LEFT);
const script: InputProvider = (frame) => [P0[frame] ?? 0, frame >= 150 ? RIGHT : (P1[frame] ?? 0)];
const TICKS = 320;

function live() {
  const runner = createSimulationRunner(OPTIONS);
  const recorder = createReplayRecorder({
    options: OPTIONS,
    checksumInterval: 1,
    getState: () => runner.state,
  });
  const provider = recorder.provider(script);
  const states: SimulationState[] = [runner.state];
  const events: SimulationEvent[] = [];
  for (let i = 0; i < TICKS; i++) {
    events.push(...runner.stepOnce(provider));
    states.push(runner.state);
  }
  return { states, events, replay: recorder.finish() };
}

describe('fireballs from both players', () => {
  const run = live();
  const hashes = run.states.map(hashState);
  const removals = run.events.flatMap((event) =>
    event.type === 'projectile-remove' ? [`${event.frame} P${event.player} ${event.reason}`] : [],
  );
  /** Ticks with a projectile in flight. */
  const flying = run.states.flatMap((state, frame) =>
    state.combat.some(({ projectiles }) => projectiles) ? [frame] : [],
  );

  it('the session clashes, hits, refuses one at the limit and is blocked', () => {
    const spawns = run.events.flatMap((event) =>
      event.type === 'projectile-spawn' ? [`${event.frame} P${event.player}`] : [],
    );
    expect(spawns).toEqual(['15 P0', '15 P1', '75 P0', '175 P0']);
    expect(removals.map((removal) => removal.split(' ').slice(1).join(' '))).toEqual([
      'P0 clash',
      'P1 clash',
      'P0 hit',
      'P0 block',
    ]);
  });

  // A serialize, validated restore, step and state hash on every tick of the run: longer than
  // Vitest's 5 s default on a loaded runner.
  it(
    'restored from serialized state on every tick, the hashes are the live ones',
    { timeout: 60_000 },
    () => {
      let state = run.states[0];
      if (!state) throw new Error('no initial state');
      const restored = [hashState(state)];
      for (let i = 0; i < TICKS; i++) {
        state = deserializeState(serializeState(state));
        state = step(state, script(state.frame)).state;
        restored.push(hashState(state));
      }
      expect(restored).toEqual(hashes);
    },
  );

  it('restored mid-flight, the rest of the run is the live one', () => {
    for (const frame of [flying[0]!, flying[40]!, flying.at(-5)!]) {
      let state = deserializeState(serializeState(run.states[frame]!));
      expect(state).toEqual(run.states[frame]);
      for (let i = frame; i < TICKS; i++) {
        state = step(state, script(state.frame)).state;
        expect(hashState(state), `from ${frame}, frame ${i + 1}`).toBe(hashes[i + 1]);
      }
    }
  });

  it('replayed from its exported recording, every frame has the live hash', () => {
    expect(run.replay.checksums.map(({ stateHash }) => stateHash)).toEqual(hashes.slice(1));
    const player = createReplayPlayer(deserializeReplay(serializeReplay(run.replay)));
    const replayed = [hashState(player.state)];
    const events: SimulationEvent[] = [];
    let result;
    while ((result = player.stepOnce())) {
      events.push(...result.events);
      replayed.push(hashState(player.state));
    }
    expect(replayed).toEqual(hashes);
    expect(events).toEqual(run.events);
    expect(player.desync).toBeNull();
    expect(serializeState(player.state)).toBe(serializeState(run.states[TICKS]!));
    expect(createInitialState(OPTIONS)).toEqual(run.states[0]);
  });
});
