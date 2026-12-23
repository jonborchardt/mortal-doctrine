// Replay and restore equivalence for ticket 0339: one scripted session in which player 1 starts
// the burst out of hitstun after waiting out its `after`, is refused a second burst by its
// `limit`, and starts the guard cancel out of blockstun, gives the same state hash on every frame
// live, restored from serialized state on every tick and mid-stun, and played back from its
// recording.
import {
  CHAIN_LIGHT,
  MOVE_SET_BURST,
  MOVE_SET_GUARD_CANCEL,
  MOVE_SET_HEAVY,
  MOVE_SET_LAUNCHER,
  MOVE_SET_LUNGE,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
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
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_LUNGE,
  MOVE_SET_LAUNCHER,
  MOVE_SET_GUARD_CANCEL,
  MOVE_SET_BURST,
);
const COMMANDS = moveSetCommands(FIGHTER);

const { RIGHT, A1, A3, A4, A6 } = InputBit;

/**
 * The move set with restrictions: the burst no earlier than the stun's third unfrozen tick and
 * once a round, the guard cancel no earlier than the second and twice. Player 1 starts with 60
 * meter and 2 focus.
 */
const RESTRICTED = {
  ...FIGHTER,
  moves: FIGHTER.moves.map((move) =>
    move.id === 'burst'
      ? {
          ...move,
          fromStun: { hitstun: { cost: { resource: 'focus', amount: 1 }, after: 2, limit: 1 } },
        }
      : move.id === 'guard-cancel'
        ? {
            ...move,
            fromStun: {
              blockstun: { cost: { resource: 'meter', amount: 25 }, after: 1, limit: 2 },
            },
          }
        : move,
  ),
  resources: [
    { id: 'meter', max: 100, start: 60 },
    { id: 'focus', max: 3, start: 2 },
  ],
};
const OPTIONS = {
  seed: 339,
  commands: COMMANDS,
  combat: [FIGHTER, RESTRICTED],
} satisfies InitialStateOptions;

/**
 * Player 1 walks back to the wall (0..24) and player 0 walks in (0..126). Its light (A1 on 130)
 * hits on 133; the first unfrozen tick of the hitstun is 137. Player 1's burst (A4 + A6 on 135)
 * waits for `after: 2` and starts on 139. Player 0 walks in again and hits with the light on 263:
 * the burst pressed on 265 is refused by `limit: 1`. Player 1 then guards; the light of 330 is
 * blocked on 333 and the guard cancel (A3 + A4 on 335) starts on 338, after `after: 1`.
 */
const script: InputProvider = (frame) => {
  const p0 =
    frame < 127 || (frame >= 200 && frame < 260) || (frame >= 290 && frame < 328)
      ? RIGHT
      : frame === 130 || frame === 260 || frame === 330
        ? A1
        : 0;
  const p1 =
    frame < 25 || (frame >= 300 && frame < 334)
      ? RIGHT
      : frame === 135 || frame === 265
        ? A4 | A6
        : frame === 335
          ? RIGHT | A3 | A4
          : 0;
  return [p0, p1];
};
const TICKS = 380;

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

describe('moves started out of hitstun and blockstun, with after and limit', () => {
  const run = live();
  const hashes = run.states.map(hashState);

  it('the session starts both moves out of stun and keeps both counters in the state', () => {
    const starts = run.events.flatMap((event) =>
      event.type === 'move-start' && event.player === 1 ? [`${event.frame} ${event.move}`] : [],
    );
    expect(starts).toEqual(['139 burst', '338 guard-cancel']);
    // The state after tick t is `states[t + 1]`.
    expect(run.states[139]?.combat[1].action).toMatchObject({ stun: 'hitstun', elapsed: 2 });
    expect(run.states[338]?.combat[1].action).toMatchObject({ stun: 'blockstun', elapsed: 1 });
    expect(run.states[TICKS]?.combat[1].stunUses).toEqual([
      { move: 'burst', stun: 'hitstun', uses: 1 },
      { move: 'guard-cancel', stun: 'blockstun', uses: 1 },
    ]);
    expect(run.states[TICKS]?.combat[1].resources).toEqual({ meter: 45, focus: 1 });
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
    ['in the hitstun, its elapsed ticks counted and the burst buffered', 139],
    ['after the burst, its use counted', 150],
    ['in the hitstun of the refused burst', 270],
    ['in the blockstun before the guard cancel', 338],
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
