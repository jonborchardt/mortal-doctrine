// Replay and restore equivalence for ticket 0543: one scripted session with the fixture fighter
// `CONDITION_COMBAT_DATA` in which every conditional move starts and is refused (the crouching
// kick per `stance` mode, the `release` gated by `streak`, the `focus-jab` gated by `focus`, the
// calm kick's cancel gated by `marked`), for both players, gives the same state hash on every
// frame live, restored from serialized state on every tick, mid timed mode and inside the
// conditional cancel window, and played back from its recording.
import {
  CONDITION_COMBAT_DATA,
  conditionScript,
  CONDITION_COMMANDS,
} from '@mortal-doctrine/combat/testing';
import {
  createInitialState,
  createSimulationRunner,
  deserializeState,
  serializeState,
  step,
  type InitialStateOptions,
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

const OPTIONS = {
  seed: 543,
  commands: CONDITION_COMMANDS,
  combat: [CONDITION_COMBAT_DATA, CONDITION_COMBAT_DATA],
} satisfies InitialStateOptions;
const TICKS = 420;

function live() {
  const runner = createSimulationRunner(OPTIONS);
  const recorder = createReplayRecorder({
    options: OPTIONS,
    checksumInterval: 1,
    getState: () => runner.state,
  });
  const provider = recorder.provider(conditionScript);
  const states: SimulationState[] = [runner.state];
  const events: SimulationEvent[] = [];
  for (let i = 0; i < TICKS; i++) {
    events.push(...runner.stepOnce(provider));
    states.push(runner.state);
  }
  return { states, events, replay: recorder.finish() };
}

describe('conditional moves and a conditional cancel, for both players', () => {
  const run = live();
  const hashes = run.states.map(hashState);

  it('the session starts every conditional move and takes the conditional cancel', () => {
    const starts = run.events.flatMap((event) =>
      event.type === 'move-start' && event.player === 0 ? [`${event.frame} ${event.move}`] : [],
    );
    expect(starts).toEqual([
      '0 overhead',
      '30 focus-jab',
      '50 fury-kick',
      '95 calm-kick',
      '110 calm-kick',
      '125 release',
      '140 low',
      '160 calm-kick',
      '163 sweep',
      '270 lunge',
      '300 lunge',
      '330 overhead',
    ]);
    const cancelled = run.events.flatMap((event) =>
      event.type === 'move-end' && event.reason === 'cancelled'
        ? [`${event.frame} P${event.player + 1} ${event.move}`]
        : [],
    );
    expect(cancelled).toEqual(['163 P1 calm-kick', '170 P2 calm-kick']);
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
        state = step(state, conditionScript(state.frame)).state;
        restored.push(hashState(state));
      }
      expect(restored).toEqual(hashes);
    },
  );

  it.each([
    ['in the middle of the timed mode', 45],
    ['inside the conditional cancel window with the flag unset', 112],
    ['inside the conditional cancel window with the flag set', 162],
  ])('restored %s, the rest of the run is the live one', (_name, frame) => {
    let state = deserializeState(serializeState(run.states[frame]!));
    expect(state).toEqual(run.states[frame]);
    for (let i = frame; i < TICKS; i++) {
      state = step(state, conditionScript(state.frame)).state;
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
