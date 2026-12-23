// Replay and restore equivalence for ticket 0322: one scripted session with a launcher, a juggle,
// a knockdown on landing, a sweep and a buffered reversal on wake-up gives the same state hash on
// every frame when it runs live, when it is restored from serialized state on every tick and
// when its recording is played back.
import {
  CHAIN_LIGHT,
  MOVE_SET_HEAVY,
  MOVE_SET_LAUNCHER,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_SWEEP,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { InputBit } from '@mortal-doctrine/sim-core';
import {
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
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_SWEEP,
  MOVE_SET_LAUNCHER,
);
const COMMANDS = moveSetCommands(FIGHTER);

const { RIGHT, LEFT, DOWN, A1, A3, A6 } = InputBit;

const OPTIONS = {
  seed: 322,
  arena: { width: 20_000 },
  commands: COMMANDS,
  combat: [FIGHTER, FIGHTER],
} satisfies InitialStateOptions;

/**
 * In a 20000-wide arena: player 0 steps in on 0..2 and launches on 10 (hit on 16), walks after
 * the launched player 1 on 38..46 and re-launches it in the air on 47 (hit on 53; it lands and
 * goes down on 99), sweeps on 130 after player 1 has got up (down on 136), and player 1 presses
 * a light on 180, while it is waking up: its reversal starts on 183, the tick control returns.
 */
const script: InputProvider = (frame) => {
  const p0 =
    { 10: A6, 47: A6, 130: DOWN | A3 }[frame] ??
    (frame < 3 || (frame >= 38 && frame < 47) ? RIGHT : frame >= 129 && frame < 160 ? DOWN : 0);
  const p1 = frame === 180 ? A1 : frame >= 300 ? LEFT : 0;
  return [p0, p1];
};
const TICKS = 360;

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

describe('knockdown, wake-up and launchers', () => {
  const run = live();
  const hashes = run.states.map(hashState);

  it('the session covers the launch, the juggle, both knockdowns and the reversal', () => {
    const stuns = run.events.flatMap((event) => (event.type === 'stun-start' ? [event.kind] : []));
    for (const kind of ['falling', 'down', 'wakeup'] as const) {
      expect(
        stuns.filter((stun) => stun === kind),
        kind,
      ).toHaveLength(2);
    }
    const hits = run.events.flatMap((event) => (event.type === 'hit' ? [event.move] : []));
    expect(hits.slice(0, 3)).toEqual(['launcher', 'launcher', 'sweep']);
    const reversal = run.events.find((event) => event.type === 'move-start' && event.player === 1);
    const lastWake = run.events.filter((event) => event.type === 'stun-end' && event.player === 1);
    expect(reversal?.frame).toBe(lastWake.at(-1)?.frame);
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
  });
});
