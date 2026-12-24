// Replay and restore equivalence for ticket 0542: one scripted session in which named state
// changes at every effect point (the overhead enters the timed `fury` stance, the lunge's hit adds
// to `streak`, the low sets and the sweep clears `marked`) and the timed mode runs out, for both
// players, gives the same state hash on every frame live, restored from serialized state on every
// tick and mid-timer, and played back from its recording. A recording made at schema version 8
// reports a desync (ADR 0009).
import {
  MOVE_SET_LOW,
  MOVE_SET_LUNGE,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SWEEP,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  createSimulationRunner,
  deserializeState,
  SCHEMA_VERSION,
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
const FIGHTER = moveSetFighter(MOVE_SET_LUNGE, MOVE_SET_LOW, MOVE_SET_OVERHEAD, MOVE_SET_SWEEP);
const COMMANDS = moveSetCommands(FIGHTER);

const { RIGHT, DOWN, A1, A2, A3, A4 } = InputBit;

const OPTIONS = {
  seed: 542,
  commands: COMMANDS,
  combat: [FIGHTER, FIGHTER],
} satisfies InitialStateOptions;

const press = (button: InputFrame, at: number, frame: number): InputFrame =>
  frame === at ? button : 0;
/** Crouches from `at - 1` and presses `button` on `at`: a crouching move starts on `at`. */
const crouching = (button: InputFrame, at: number, frame: number): InputFrame =>
  frame === at ? DOWN | button : frame === at - 1 ? DOWN : 0;

/**
 * Player 1 walks back to the wall (0..24) and player 0 walks in (0..126). Player 0: the overhead
 * on 130 (fury), a lunge on 180, a low on 220 and a sweep on 300. Player 1: the overhead on 240 (it starts on 244).
 */
const script: InputProvider = (frame) => {
  const p0 =
    frame < 127
      ? RIGHT
      : press(A2, 130, frame) |
        press(A4, 180, frame) |
        crouching(A1, 220, frame) |
        crouching(A3, 300, frame);
  return [p0, frame < 25 ? RIGHT : press(A2, 240, frame)];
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

describe('named state changed at every effect point, with a timed mode running out', () => {
  const run = live();
  const hashes = run.states.map(hashState);

  it('the session changes every state, for both players', () => {
    const changes = run.events.flatMap((event) =>
      event.type === 'state-change'
        ? [`${event.frame} P${event.player + 1} ${event.state} ${event.value}`]
        : [],
    );
    // The hits' hitstop pushes each fury's end back: 90 unfrozen ticks after it was entered.
    expect(changes).toEqual([
      '130 P1 stance 1',
      '184 P1 streak 1',
      '220 P1 marked 1',
      '233 P1 stance 0',
      '244 P2 stance 1',
      '300 P1 marked 0',
      '343 P2 stance 0',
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

  it.each([
    ['in the middle of the timed mode', 170],
    ['after the hit', 200],
    ["while player 2's timer runs", 260],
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

  it('a recording made at schema version 8 reports a desync at its first checksum (ADR 0009)', () => {
    expect(SCHEMA_VERSION).toBe(11);
    // What version 8 hashed for the same first state: the same text with the older version.
    const first = run.states[1]!;
    const text = JSON.stringify({ schemaVersion: 8, state: first });
    expect(text).toBe(serializeState(first).replace('"schemaVersion":11', '"schemaVersion":8'));
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    const old = (hash >>> 0).toString(16).padStart(8, '0');
    const json = JSON.parse(serializeReplay(run.replay)) as {
      checksums: { stateHash: string }[];
    };
    json.checksums[0]!.stateHash = old;
    const player = createReplayPlayer(deserializeReplay(JSON.stringify(json)));
    player.stepOnce();
    expect(player.desync?.frame).toBe(1);
    expect(player.desync?.expected.stateHash).toBe(old);
    expect(player.desync?.actual.stateHash).toBe(hashes[1]);
    expect(player.desync?.actual.inputsHash).toBe(player.desync?.expected.inputsHash);
    // The state itself is refused too.
    expect(() => deserializeState(text)).toThrow(
      'Unsupported simulation state schemaVersion 8; supported: 11',
    );
  });
});
