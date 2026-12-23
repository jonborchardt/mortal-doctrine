// Replay and restore equivalence for ticket 0323: one scripted session with a forward throw, a
// whiff, a back throw and a throw tech gives the same state hash on every frame when it runs
// live, when it is restored from serialized state on every tick and when its recording is played
// back.
import {
  MOVE_SET_BACK_THROW,
  MOVE_SET_THROW,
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
const FIGHTER = moveSetFighter(MOVE_SET_BACK_THROW, MOVE_SET_THROW);
const COMMANDS = moveSetCommands(FIGHTER);

const { RIGHT, LEFT, A5 } = InputBit;

const OPTIONS = {
  seed: 323,
  arena: { width: 20_000 },
  commands: COMMANDS,
  combat: [FIGHTER, FIGHTER],
} satisfies InitialStateOptions;

/**
 * In a 20000-wide arena (player 0 at 5000, player 1 at 15000): player 0 steps in on 0..5 and
 * throws on 10 (connect on 13, player 1 lands 8000 in front and gets up on 96), whiffs on 110
 * from exactly 8000 away, steps in again on 140..143 and back-throws on 150 (player 1 lands
 * behind it, clamped at its wall), then throws on 250 (connect on 253), which player 1 techs on
 * 256.
 */
const script: InputProvider = (frame) => {
  const p0 =
    { 10: A5, 110: A5, 150: LEFT | A5, 250: A5 }[frame] ??
    (frame < 6 || (frame >= 140 && frame < 144) ? RIGHT : 0);
  return [p0, frame === 256 ? A5 : 0];
};
const TICKS = 300;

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

describe('throws, a whiff and a tech', () => {
  const run = live();
  const hashes = run.states.map(hashState);

  it('the session covers a throw, a whiff, a back throw and a tech', () => {
    const thrown = run.events.flatMap((event) => (event.type === 'throw' ? [event.move] : []));
    expect(thrown).toEqual(['throw', 'back-throw', 'throw']);
    expect(run.events.filter((event) => event.type === 'throw-tech')).toEqual([
      { type: 'throw-tech', frame: 256, player: 1 },
    ]);
    const ends = run.events.flatMap((event) =>
      event.type === 'move-end' && event.player === 0 ? [`${event.move} ${event.reason}`] : [],
    );
    expect(ends).toEqual([
      'throw completed',
      'throw completed',
      'back-throw completed',
      'throw interrupted',
    ]);
    const hits = run.events.flatMap((event) => (event.type === 'hit' ? [event.move] : []));
    expect(hits).toEqual(['throw', 'back-throw']);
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
