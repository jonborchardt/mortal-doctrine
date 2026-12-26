// M4.16 (ticket 0592): whole matches of the first playable game under the game's own session
// (`m4-session.ts`: the church, `DEFAULT_MATCH_RULES`, the production seed). Three scripted
// matches, Bishop v Dervish, Bishop v Bishop and Dervish v Dervish, each end in `match-end`
// after exactly three rounds, with a KO win for each player, a time-out and a double KO between
// them. Each is deterministic: run again it gives the same hash every tick, its recording plays
// back through the replay export format without a desync, and a state restored in each match
// phase continues identically.
import { hashState } from '@mortal-doctrine/replay';
import type { FrameInputs } from '@mortal-doctrine/sim-core';
import {
  deserializeState,
  serializeState,
  type SimulationEvent,
} from '@mortal-doctrine/simulation';
import { play } from '@mortal-doctrine/simulation/testing';
import { describe, expect, it } from 'vitest';
import { gameSession, MATCHES, playToEnd, replayed, stateAfter } from './m4-session';

/** How each round ends: `ko`, `time-up` or `double-ko`, and its winner. */
const roundsOf = (events: readonly SimulationEvent[]) => {
  const rounds: { round: number; end: string; winner: 0 | 1 | null }[] = [];
  let kos = 0;
  let timeUp = false;
  for (const event of events) {
    if (event.type === 'ko') kos += 1;
    if (event.type === 'time-up') timeUp = true;
    if (event.type !== 'round-end') continue;
    const end = timeUp ? 'time-up' : kos === 2 ? 'double-ko' : 'ko';
    rounds.push({ round: event.round, end, winner: event.winner });
    kos = 0;
    timeUp = false;
  }
  return rounds;
};

/** Neutral ticks run past `match-end` for the restore taken in it. */
const AFTER_END = 60;

/** Every round of the three matches, filled as each match is played (at collection). */
const ENDS: ReturnType<typeof roundsOf> = [];

// Each match is simulated several times: two live runs with a state hash per tick, the recording
// and its playback, and four restored continuations.
describe.each(MATCHES)('$name', { timeout: 120_000 }, ({ name, fighters, policies }) => {
  const options = gameSession(fighters[0], fighters[1]);
  const played = playToEnd(options, policies());
  const all = played.events.flat();
  ENDS.push(...roundsOf(all));

  it('ends in match-end after exactly three rounds, each the way the script plays it', () => {
    expect(played.phases.at(-1)).toBe('match-end');
    expect(all.filter(({ type }) => type === 'match-end')).toHaveLength(1);
    const expected = {
      'Bishop v Dervish': [
        { round: 1, end: 'ko', winner: 1 },
        { round: 2, end: 'ko', winner: 0 },
        { round: 3, end: 'ko', winner: 1 },
      ],
      'Bishop v Bishop': [
        { round: 1, end: 'ko', winner: 0 },
        { round: 2, end: 'ko', winner: 1 },
        { round: 3, end: 'double-ko', winner: null },
      ],
      'Dervish v Dervish': [
        { round: 1, end: 'ko', winner: 0 },
        { round: 2, end: 'ko', winner: 1 },
        { round: 3, end: 'time-up', winner: 0 },
      ],
    }[name];
    expect(roundsOf(all)).toEqual(expected);
    const winner = { 'Bishop v Dervish': 1, 'Bishop v Bishop': null, 'Dervish v Dervish': 0 }[name];
    expect(all.find((event) => event.type === 'match-end')).toMatchObject({ winner });
    console.log(
      `${name}: ${played.inputs.length} ticks, rounds ${JSON.stringify(roundsOf(all))}, ` +
        `final hash ${played.hashes.at(-1)}`,
    );
  });

  it('gives the same hash every tick when it is played again', () => {
    const again = playToEnd(options, policies());
    expect(again.inputs).toEqual(played.inputs);
    expect(again.hashes).toEqual(played.hashes);
  });

  it('replays from its recording, through the export format, without a desync', () => {
    const replay = replayed(options, fighters, played.inputs);
    expect(replay.desync).toBeNull();
    expect(replay.frame).toBe(played.inputs.length);
    expect(replay.hash).toBe(played.hashes.at(-1));
  });

  it.each(['intro', 'fight', 'round-end', 'match-end'])(
    'continues identically from a state restored in %s',
    (phase) => {
      // The middle tick of the phase's last stretch (round 3's: the shortest continuation).
      const last = played.phases.lastIndexOf(phase);
      if (last < 0) throw new Error(`no tick in ${phase}`);
      let first = last;
      while (played.phases[first - 1] === phase) first -= 1;
      const tick = Math.floor((first + last) / 2);
      const state = stateAfter(options, played.inputs, tick);
      expect(state.match?.phase).toBe(phase);
      expect(hashState(state)).toBe(played.hashes[tick]);
      const restored = deserializeState(serializeState(state));
      if (phase === 'match-end') {
        // Nothing is left to play: both run on, neutral, and stay where they are.
        const on: FrameInputs[] = [
          ...played.inputs,
          ...Array.from({ length: AFTER_END }, (): FrameInputs => [0, 0]),
        ];
        const original = play(on, state);
        const continued = play(on, restored);
        expect(continued.map((result) => hashState(result.state))).toEqual(
          original.map((result) => hashState(result.state)),
        );
        expect(continued.flatMap((result) => result.events)).toEqual([]);
        expect(continued.at(-1)?.state.match?.phase).toBe('match-end');
        return;
      }
      const continued = play(played.inputs, restored);
      expect(continued).toHaveLength(played.inputs.length - tick - 1);
      // The hash of every 10th tick and of the last (a hash per tick is the costly part), and
      // every tick's events.
      continued.forEach((result, index) => {
        const at = tick + 1 + index;
        if (at % 10 !== 0 && at !== played.inputs.length - 1) return;
        expect(hashState(result.state), `hash after tick ${at}`).toBe(played.hashes[at]);
      });
      expect(continued.map((result) => result.events)).toEqual(played.events.slice(tick + 1));
    },
  );
});

it('the three matches hold a KO win for each player, a time-out and a double KO', () => {
  const ends = ENDS;
  expect(ends).toHaveLength(9);
  expect(ends).toContainEqual(expect.objectContaining({ end: 'ko', winner: 0 }));
  expect(ends).toContainEqual(expect.objectContaining({ end: 'ko', winner: 1 }));
  expect(ends).toContainEqual(expect.objectContaining({ end: 'time-up' }));
  expect(ends).toContainEqual(expect.objectContaining({ end: 'double-ko', winner: null }));
});
