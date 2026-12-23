// Replay and restore equivalence for ticket 0324: one scripted session with a counter-hit wall
// bounce, a follow-up ground bounce in the same combo, the knockdown and the wake-up gives the
// same state hash on every frame live, restored from serialized state on every tick and in the
// middle of the combo (with a rebound pending, and after one happened), and played back from its
// recording.
import {
  MOVE_SET_GROUND_BOUNCE,
  MOVE_SET_OVERHEAD,
  MOVE_SET_WALL_BOUNCE,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { InputBit } from '@mortal-doctrine/sim-core';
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
const FIGHTER = moveSetFighter(MOVE_SET_OVERHEAD, MOVE_SET_WALL_BOUNCE, MOVE_SET_GROUND_BOUNCE);
const COMMANDS = moveSetCommands(FIGHTER);

const { RIGHT, DOWN, A2, A4, A6 } = InputBit;

const OPTIONS = {
  seed: 324,
  commands: COMMANDS,
  combat: [FIGHTER, FIGHTER],
} satisfies InitialStateOptions;

/**
 * Player 1 walks back to 82000 (0..24) and player 0 walks in to 74800 (0..126). Player 1 presses
 * its overhead on 130 and player 0 its wall bounce on 131 (crouching from 130), which hits on 138
 * in the overhead's startup: a counter-hit. Player 1 flies to the right wall and rebounds (160).
 * Player 0 holds down from 165 and presses down + A6 on 175: the ground bounce meets player 1 on
 * its way down (183), it rebounds off the ground (214), lands down (239) and gets up.
 */
const script: InputProvider = (frame) => {
  const p0 =
    frame < 127
      ? RIGHT
      : frame === 131
        ? DOWN | A4
        : frame === 175
          ? DOWN | A6
          : (frame >= 130 && frame < 133) || (frame >= 165 && frame < 205)
            ? DOWN
            : 0;
  return [p0, frame < 25 ? RIGHT : frame === 130 ? A2 : 0];
};
const TICKS = 280;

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

describe('a counter-hit wall bounce and a ground bounce in one combo', () => {
  const run = live();
  const hashes = run.states.map(hashState);
  /** The first frame whose state has a pending rebound, and the first with a counted one. */
  const pending = run.states.findIndex(
    (state) => state.combat[1].action.kind === 'stun' && state.combat[1].action.bounce,
  );
  const counted = run.states.findIndex((state) => state.combat[0].combo?.bounces !== undefined);

  it('the session covers the counter-hit, both bounces, the knockdown and the wake-up', () => {
    const hits = run.events.flatMap((event) =>
      event.type === 'hit' ? [`${event.move}${event.counter ? ' counter' : ''}`] : [],
    );
    expect(hits).toEqual(['wall-bounce counter', 'ground-bounce']);
    const bounces = run.events.flatMap((event) => (event.type === 'bounce' ? [event.surface] : []));
    expect(bounces).toEqual(['wall', 'ground']);
    const kinds = run.events.flatMap((event) =>
      event.type === 'stun-start' && event.player === 1 ? [event.kind] : [],
    );
    expect(kinds).toEqual(['falling', 'falling', 'down', 'wakeup']);
    expect(run.events.filter((event) => event.type === 'combo-end')).toEqual([
      expect.objectContaining({ hits: 2, damage: 80 + 55 }),
    ]);
    expect(pending).toBeGreaterThan(0);
    expect(counted).toBeGreaterThan(pending);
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

  it.each([
    ['a rebound pending', () => pending],
    ['a rebound done', () => counted],
  ])('restored mid-combo with %s, the rest of the run is the live one', (_name, frameOf) => {
    const frame = frameOf();
    let state = deserializeState(serializeState(run.states[frame]!));
    expect(state).toEqual(run.states[frame]);
    for (let i = frame; i < TICKS; i++) {
      state = step(state, script(state.frame)).state;
      expect(hashState(state), `frame ${i + 1}`).toBe(hashes[i + 1]);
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
