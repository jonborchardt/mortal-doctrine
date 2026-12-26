// The two playstyles of dervish.md as scripted plans, each playing a full match (default rules)
// against the other, from each side. Each run logs, per plan, its move starts, the meter it
// spent by use and the whirl it spent on follow-ups (from the match statistics,
// `@mortal-doctrine/analysis`, whose conservation invariants it checks) and its trances, read
// from the events with the whirl built inside each: the design's "one trance follows another too
// soon" watch item. Against the mannequin the same plans play in apps/studio/tests (a content
// package may not depend on another one).
import {
  PLAYSTYLE_DISTANCE_THRESHOLD,
  profileDistance,
  usageProfile,
  type PlayerStats,
} from '@mortal-doctrine/analysis';
import { checkMatch } from '@mortal-doctrine/analysis/testing';
import type { SimulationEvent } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { createCaravan, createWhirlwind } from '../src/testing';
import { MATCH, MOVES } from './harness';

/**
 * The plans found to reach 3 whirl inside a trance (so that the next `enter-trance` is open the
 * moment it ends), as `<plan>, <match>`. A finding, not a patch: README, "Findings".
 */
const FINDINGS: readonly string[] = [];

const sum = (record: Readonly<Record<string, number>>) =>
  Object.values(record).reduce((total, count) => total + count, 0);
/** Move starts by id, the moves started at least once. */
const startsOf = ({ moves }: PlayerStats) => ({
  starts: Object.fromEntries(
    Object.entries(moves).flatMap(([id, { starts }]) => (starts > 0 ? [[id, starts]] : [])),
  ),
});
/**
 * The `meter` spent by use: on the guard cancels (their `fromStun` cost), on the advancing
 * cancel (its entries' cost) and on `grand-finale` (its own cost).
 */
const spentOf = ({ resources }: PlayerStats) => {
  const { stun, cancel, move } = resources.meter?.spent ?? { stun: {}, cancel: {}, move: {} };
  return {
    guardCancel: sum(stun),
    advancingCancel: sum(cancel),
    grandFinale: move['grand-finale'] ?? 0,
  };
};
/** Whirl spent on the plain follow-ups: each start times its move's negative `onStart` whirl. */
const whirlSpentOf = ({ moves }: PlayerStats) =>
  MOVES.reduce(
    (total, move) =>
      total +
      (move.onStart ?? []).reduce(
        (paid, effect) =>
          effect.op === 'add' && effect.state === 'whirl' && effect.amount < 0
            ? paid - effect.amount * (moves[move.id]?.starts ?? 0)
            : paid,
        0,
      ),
    0,
  );
/** Entries into the `trance` (its `on` value). */
const trancesEntered = ({ states }: PlayerStats) => states.trance?.values?.on?.entries ?? 0;

/** A trance a player entered, read from the events. */
interface Trance {
  /** The frame `enter-trance` started on, and its round, from 1. */
  readonly frame: number;
  readonly round: number;
  /** The highest whirl reached while it ran. */
  readonly peakWhirl: number;
  /** The whirl held on the frame it returned to `off` (or the round or the run ended). */
  readonly endWhirl: number;
  /** How it ended: its own timer, the round reset, or the end of the run. */
  readonly ended: 'timer' | 'round' | 'run';
}

/** `player`'s trances in a run's events. */
function trancesOf(events: readonly SimulationEvent[], player: 0 | 1): Trance[] {
  const trances: Trance[] = [];
  let round = 1;
  let whirl = 0;
  let running: { frame: number; round: number; peakWhirl: number } | undefined;
  const end = (ended: Trance['ended']) => {
    if (running) trances.push({ ...running, endWhirl: whirl, ended });
    running = undefined;
  };
  for (const event of events) {
    if (event.type === 'round-start') {
      // The round reset returns whirl to 0 and the trance to `off`, with no `state-change`.
      if (event.round !== round) {
        end('round');
        whirl = 0;
      }
      round = event.round;
    }
    if (event.type !== 'state-change' || event.player !== player) continue;
    if (event.state === 'whirl') {
      whirl = event.value;
      if (running) running.peakWhirl = Math.max(running.peakWhirl, whirl);
    } else if (event.state === 'trance') {
      if (event.value === 1) running = { frame: event.frame, round, peakWhirl: whirl };
      else end('timer');
    }
  }
  end('run');
  return trances;
}

describe.each([
  ['Caravan as player 1, Whirlwind as player 2', 0],
  ['Whirlwind as player 1, Caravan as player 2', 1],
] as const)('%s', (name, caravanPlayer) => {
  const whirlwindPlayer = caravanPlayer === 0 ? 1 : 0;
  const { state, events, result, violations } = checkMatch(
    MATCH,
    caravanPlayer === 0
      ? [createCaravan(), createWhirlwind()]
      : [createWhirlwind(), createCaravan()],
  );
  const caravan = result.players[caravanPlayer];
  const whirlwind = result.players[whirlwindPlayer];
  const caravanTrances = trancesOf(events, caravanPlayer);
  const whirlwindTrances = trancesOf(events, whirlwindPlayer);
  const log = (plan: string, stats: PlayerStats, trances: readonly Trance[]) =>
    console.log(
      `${name}: ${plan} starts ${JSON.stringify(startsOf(stats).starts)}, meter spent ` +
        `${JSON.stringify(spentOf(stats))}, whirl spent on follow-ups ${whirlSpentOf(stats)}, ` +
        `trances ${JSON.stringify(trances)}`,
    );

  it('plays the match to its end and reports each plan', () => {
    expect(state.match?.phase).toBe('match-end');
    expect(events.filter(({ type }) => type === 'match-end')).toHaveLength(1);
    expect(state.match?.rules).toEqual({
      roundsToWin: 2,
      introFrames: 90,
      roundEndFrames: 180,
      timerFrames: 5940,
    });
    log('Caravan', caravan, caravanTrances);
    log('Whirlwind', whirlwind, whirlwindTrances);
    console.log(`${name}: rounds won ${JSON.stringify(state.match?.wins)}, ${state.frame} ticks`);
  });

  it('the match statistics keep their conservation invariants', () => {
    expect(violations).toEqual([]);
  });

  it('Caravan enters a trance and spends no whirl on a plain follow-up', () => {
    expect(caravanTrances.length).toBeGreaterThan(0);
    expect(trancesEntered(caravan)).toBe(caravanTrances.length);
    expect(caravan.moves['enter-trance']?.starts).toBe(caravanTrances.length);
    expect(whirlSpentOf(caravan)).toBe(0);
    expect(caravan.moves['over-turn']?.starts).toBe(0);
    expect(caravan.moves['under-turn']?.starts).toBe(0);
  });

  it('Whirlwind never enters a trance and spends its whirl on follow-ups', () => {
    expect(whirlwindTrances).toEqual([]);
    expect(trancesEntered(whirlwind)).toBe(0);
    expect(whirlwind.moves['enter-trance']?.starts).toBe(0);
    expect(whirlSpentOf(whirlwind)).toBeGreaterThan(0);
  });

  it('Caravan keeps meter for the guard cancel; Whirlwind spends it on offence', () => {
    expect(spentOf(caravan).guardCancel).toBeGreaterThanOrEqual(50);
    expect(spentOf(whirlwind).guardCancel).toBe(0);
    const { advancingCancel, grandFinale } = spentOf(whirlwind);
    expect(advancingCancel + grandFinale).toBeGreaterThanOrEqual(25);
  });

  it('the plans are different playstyles: their move-start distance is at least the threshold', () => {
    const distance = profileDistance(
      usageProfile(result, caravanPlayer),
      usageProfile(result, whirlwindPlayer),
    );
    console.log(
      `${name}: Caravan against Whirlwind distance ${JSON.stringify(distance)}, ` +
        `threshold ${PLAYSTYLE_DISTANCE_THRESHOLD}`,
    );
    expect(distance.moves).toBeGreaterThanOrEqual(PLAYSTYLE_DISTANCE_THRESHOLD);
  });

  it('reports the whirl built inside each trance: 3 inside one is a recorded finding', () => {
    // Whirl is 0..3 and a trance starts by clearing it.
    for (const { peakWhirl, endWhirl } of [...caravanTrances, ...whirlwindTrances]) {
      expect(peakWhirl).toBeGreaterThanOrEqual(endWhirl);
      expect(peakWhirl).toBeLessThanOrEqual(3);
    }
    const reached = [
      { plan: 'Caravan', trances: caravanTrances },
      { plan: 'Whirlwind', trances: whirlwindTrances },
    ].flatMap(({ plan, trances }) =>
      trances.some(({ peakWhirl }) => peakWhirl === 3) ? [`${plan}, ${name}`] : [],
    );
    expect(reached).toEqual(FINDINGS.filter((finding) => finding.endsWith(`, ${name}`)));
  });
});
