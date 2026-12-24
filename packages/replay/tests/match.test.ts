// Replay equivalence for match flow (M4.02, ticket 0578): a full three-round match recorded with
// `options.match` plays back to the same state hash on every tick with no desync, the rules
// survive export and import, and a replay recorded without them is free play as before. A match
// with a round timer (M4.03, ticket 0579) whose rounds end by time-out plays back the same way.
import { FIXTURE_COMBAT_DATA, FIXTURE_COMMANDS } from '@mortal-doctrine/combat/testing';
import { InputBit } from '@mortal-doctrine/sim-core';
import {
  createSimulationRunner,
  type InitialStateOptions,
  type InputProvider,
} from '@mortal-doctrine/simulation';
import { MATCH_ARENA, SHORT_MATCH_RULES } from '@mortal-doctrine/simulation/testing';
import { describe, expect, it } from 'vitest';
import {
  createReplayPlayer,
  createReplayRecorder,
  deserializeReplay,
  hashState,
  REPLAY_VERSION,
  serializeReplay,
} from '../src/index';

const { A1, LEFT, RIGHT } = InputBit;
const FRAIL = { ...FIXTURE_COMBAT_DATA, maxHealth: 50 };
const FREE = {
  seed: 578,
  commands: FIXTURE_COMMANDS,
  combat: [FRAIL, FRAIL],
  arena: MATCH_ARENA,
} satisfies InitialStateOptions;
const OPTIONS = { ...FREE, match: SHORT_MATCH_RULES } satisfies InitialStateOptions;

/**
 * One jab (50 damage, a KO) on the first fight tick of each round (5, 21, 37): player 0, player
 * 1, player 0. Between them both players press everything they like; outside `fight` it is
 * ignored, and in `fight` player 1 only walks.
 */
const script: InputProvider = (frame) => {
  const jab = { 5: 0, 21: 1, 37: 0 }[frame];
  const noise = frame % 4 === 0 ? LEFT : RIGHT;
  return [jab === 0 ? A1 : 0, jab === 1 ? A1 : jab === undefined ? noise : 0];
};
const TICKS = 80;

function record(options: InitialStateOptions, inputs: InputProvider = script) {
  const runner = createSimulationRunner(options);
  const recorder = createReplayRecorder({
    options,
    checksumInterval: 1,
    getState: () => runner.state,
  });
  const provider = recorder.provider(inputs);
  const hashes = [hashState(runner.state)];
  for (let i = 0; i < TICKS; i++) {
    runner.stepOnce(provider);
    hashes.push(hashState(runner.state));
  }
  return { replay: recorder.finish(), state: runner.state, hashes };
}

describe('a match recorded with options.match', () => {
  const { replay, state, hashes } = record(OPTIONS);

  it('is a full three-round match', () => {
    expect(state.match).toMatchObject({
      phase: 'match-end',
      round: 3,
      wins: [2, 1],
      result: { winner: 0 },
    });
  });

  it('writes the rules into the replay, which stays version 1', () => {
    expect(replay.options.match).toEqual(SHORT_MATCH_RULES);
    expect(replay.replayVersion).toBe(1);
    expect(REPLAY_VERSION).toBe(1);
  });

  it('plays back to the same hash on every tick, with no desync, after export and import', () => {
    const imported = deserializeReplay(serializeReplay(replay));
    expect(imported).toEqual(replay);
    const player = createReplayPlayer(imported);
    const played = [hashState(player.state)];
    const events = [];
    while (player.frame < player.length) {
      const result = player.stepOnce();
      if (result === null) throw new Error('the player stopped before the end of the replay');
      events.push(...result.events);
      played.push(hashState(player.state));
    }
    expect(player.desync).toBeNull();
    expect(played).toEqual(hashes);
    expect(hashState(player.state)).toBe(hashState(state));
    expect(player.state).toEqual(state);
    expect(events.filter((event) => event.type === 'match-end')).toEqual([
      { type: 'match-end', frame: 40, winner: 0 },
    ]);
  });

  it('rejects invalid rules on import, naming the path', () => {
    const json = JSON.parse(serializeReplay(replay)) as { options: { match: object } };
    json.options.match = { ...SHORT_MATCH_RULES, roundsToWin: 0 };
    expect(() => deserializeReplay(JSON.stringify(json))).toThrow(
      /replay\.options\.match\.roundsToWin/,
    );
  });
});

describe('a session recorded without match rules', () => {
  const { replay, state, hashes } = record(FREE);

  it('writes no match key and plays as free play', () => {
    expect('match' in replay.options).toBe(false);
    expect(serializeReplay(replay)).not.toContain('"match"');
    const player = createReplayPlayer(deserializeReplay(serializeReplay(replay)));
    player.seek(player.length);
    expect(player.desync).toBeNull();
    expect('match' in player.state).toBe(false);
    expect(hashState(player.state)).toBe(hashes.at(-1));
    // Free play: no KO and no reset, both jabs land and health stays at 0; the same inputs
    // give another session.
    expect(state.combat.map((fighter) => fighter.health)).toEqual([0, 0]);
    expect(hashes.at(-1)).not.toBe(record(OPTIONS).hashes.at(-1));
  });

  it('desyncs when it is played with match rules added', () => {
    const withRules = { ...replay, options: { ...replay.options, match: SHORT_MATCH_RULES } };
    const player = createReplayPlayer(withRules);
    player.seek(player.length);
    expect(player.desync?.frame).toBe(1);
  });
});

describe('a match recorded with a round timer', () => {
  // 100 health and a 12-frame timer: player 0's jab on the first fight tick of each round
  // leaves player 1 at 50, and each round ends by time-out on its 12th fight tick.
  const rules = { ...SHORT_MATCH_RULES, timerFrames: 12 };
  const STURDY = { ...FIXTURE_COMBAT_DATA, maxHealth: 100 };
  const options = { ...FREE, combat: [STURDY, STURDY], match: rules } satisfies InitialStateOptions;
  // Round 1's fight starts on frame 5, round 2's on 5 + 12 + 7 + 5 = 29.
  const jabs: InputProvider = (frame) => [frame === 5 || frame === 29 ? A1 : 0, 0];
  const { replay, state, hashes } = record(options, jabs);

  it('keeps options.match.timerFrames through export and import', () => {
    expect(replay.options.match).toEqual(rules);
    expect(deserializeReplay(serializeReplay(replay)).options.match?.timerFrames).toBe(12);
  });

  it('plays back its time-outs with no desync on every tick', () => {
    const player = createReplayPlayer(deserializeReplay(serializeReplay(replay)));
    const played = [hashState(player.state)];
    const events = [];
    while (player.frame < player.length) {
      const result = player.stepOnce();
      if (result === null) throw new Error('the player stopped before the end of the replay');
      events.push(...result.events);
      played.push(hashState(player.state));
    }
    expect(player.desync).toBeNull();
    expect(played).toEqual(hashes);
    expect(player.state).toEqual(state);
    expect(events.filter((event) => event.type === 'time-up')).toEqual([
      { type: 'time-up', frame: 16, round: 1 },
      { type: 'time-up', frame: 40, round: 2 },
    ]);
    expect(state.match).toMatchObject({ phase: 'match-end', wins: [2, 0], timer: 0 });
  });
});
