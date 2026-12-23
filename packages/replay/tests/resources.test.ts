// Replay and restore equivalence for ticket 0326: one scripted session in which player 0 gains
// meter on a hit, spends it on the heavy's costed cancel into the special and on the special's
// cancel into the super, and player 1 gains for each hit it takes, gives the same state hash on
// every frame live, restored from serialized state on every tick and mid-sequence, and played back
// from its recording.
import {
  CHAIN_LIGHT,
  MOVE_SET_HEAVY,
  MOVE_SET_LUNGE,
  MOVE_SET_OVERHEAD,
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
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_LUNGE,
  MOVE_SET_OVERHEAD,
);
const COMMANDS = moveSetCommands(FIGHTER);

const { RIGHT, DOWN, A1, A2, A3, A4 } = InputBit;

/** Player 0 starts with 60 meter. */
const RICH = {
  ...FIGHTER,
  resources: [
    { id: 'meter', max: 100, start: 60 },
    { id: 'focus', max: 3, start: 1 },
  ],
};
const OPTIONS = {
  seed: 326,
  commands: COMMANDS,
  combat: [RICH, FIGHTER],
} satisfies InitialStateOptions;

/** Quarter-circle forward (player 0 faces right) with `button` on `at`. */
const qcf = (at: number, button: InputFrame, frame: number): InputFrame =>
  ({ [at - 3]: DOWN, [at - 2]: DOWN | RIGHT, [at - 1]: RIGHT, [at]: RIGHT | button })[frame] ?? 0;

/**
 * Player 1 walks back to the wall (0..24) and player 0 walks in (0..126). Its lunge (A4 on 130)
 * hits on 134 (+20: 80), the heavy pressed on 150 starts on 153 and hits on 157, the special's
 * motion with A2 on 171 takes the costed cancel (30: 50 left), the special hits on 177 and the
 * super's motion with A1 on 188 cancels it (50: 0 left); the super hits on 196.
 */
const script: InputProvider = (frame) => {
  const p0 =
    frame < 127
      ? RIGHT
      : (frame === 130 ? A4 : frame === 150 ? A3 : 0) | qcf(171, A2, frame) | qcf(188, A1, frame);
  return [p0, frame < 25 ? RIGHT : 0];
};
const TICKS = 240;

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

describe('meter gained, spent on a costed cancel and on a super cancel', () => {
  const run = live();
  const hashes = run.states.map(hashState);
  const meterAt = (frame: number) => run.states[frame]!.combat.map((c) => c.resources?.meter);

  it('the session gains, spends and takes both cancels', () => {
    const starts = run.events.flatMap((event) =>
      event.type === 'move-start' && event.player === 0 ? [`${event.frame} ${event.move}`] : [],
    );
    expect(starts).toEqual(['130 lunge', '153 heavy', '171 special', '188 super']);
    // The state after tick t is `states[t + 1]`.
    expect([134, 135, 171, 172, 188, 189].map((frame) => meterAt(frame)[0])).toEqual([
      60, 80, 80, 50, 50, 0,
    ]);
    expect(meterAt(TICKS)).toEqual([0, 20]);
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
    ['after the gain', 140],
    ['after the costed cancel', 172],
    ['after the super cancel', 189],
  ])('restored %s, the rest of the run is the live one', (_name, frame) => {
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
