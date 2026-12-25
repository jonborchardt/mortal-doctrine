// The two playstyles of dervish.md as scripted plans, each playing a full match (default rules)
// against the other, from each side. Each run logs, per plan, its move starts, the meter it
// spent by use, the whirl it spent on follow-ups and its trances (with the whirl built inside
// each: the design's "one trance follows another too soon" watch item). Against the mannequin
// the same plans play in apps/studio/tests (a content package may not depend on another one).
import { DEFAULT_MATCH_RULES } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  coreMoves,
  createCaravan,
  createWhirlwind,
  planReport,
  playMatch,
  type PlanReport,
} from '../src/testing';
import { MOVES, OPTIONS } from './harness';

const MATCH = { ...OPTIONS, match: DEFAULT_MATCH_RULES };

/**
 * The plans found to reach 3 whirl inside a trance (so that the next `enter-trance` is open the
 * moment it ends), as `<plan>, <match>`. A finding, not a patch: README, "Findings".
 */
const FINDINGS: readonly string[] = [];

describe.each([
  ['Caravan as player 1, Whirlwind as player 2', 0],
  ['Whirlwind as player 1, Caravan as player 2', 1],
] as const)('%s', (name, caravanPlayer) => {
  const whirlwindPlayer = caravanPlayer === 0 ? 1 : 0;
  const { state, events } = playMatch(
    MATCH,
    caravanPlayer === 0
      ? [createCaravan(), createWhirlwind()]
      : [createWhirlwind(), createCaravan()],
  );
  const caravan = planReport(events, caravanPlayer, MOVES);
  const whirlwind = planReport(events, whirlwindPlayer, MOVES);
  const log = (plan: string, report: PlanReport) =>
    console.log(
      `${name}: ${plan} starts ${JSON.stringify(report.starts)}, meter spent ` +
        `${JSON.stringify(report.spent)}, whirl spent on follow-ups ${report.whirlSpent}, ` +
        `trances ${JSON.stringify(report.trances)}`,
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
    log('Caravan', caravan);
    log('Whirlwind', whirlwind);
    console.log(`${name}: rounds won ${JSON.stringify(state.match?.wins)}, ${state.frame} ticks`);
  });

  it('Caravan enters a trance and spends no whirl on a plain follow-up', () => {
    expect(caravan.trances.length).toBeGreaterThan(0);
    expect(caravan.starts['enter-trance']).toBe(caravan.trances.length);
    expect(caravan.whirlSpent).toBe(0);
    expect(caravan.starts['over-turn']).toBeUndefined();
    expect(caravan.starts['under-turn']).toBeUndefined();
  });

  it('Whirlwind never enters a trance and spends its whirl on follow-ups', () => {
    expect(whirlwind.trances).toEqual([]);
    expect(whirlwind.starts['enter-trance']).toBeUndefined();
    expect(whirlwind.whirlSpent).toBeGreaterThan(0);
  });

  it('Caravan keeps meter for the guard cancel; Whirlwind spends it on offence', () => {
    expect(caravan.spent.guardCancel).toBeGreaterThanOrEqual(50);
    expect(whirlwind.spent.guardCancel).toBe(0);
    expect(whirlwind.spent.advancingCancel + whirlwind.spent.grandFinale).toBeGreaterThanOrEqual(
      25,
    );
  });

  it('the moves that make up 80% of each plan share fewer than half with the other', () => {
    const [a, b] = [coreMoves(caravan), coreMoves(whirlwind)];
    const shared = a.filter((move) => b.includes(move));
    expect(shared.length * 2).toBeLessThan(a.length);
    expect(shared.length * 2).toBeLessThan(b.length);
  });

  it('reports the whirl built inside each trance: 3 inside one is a recorded finding', () => {
    // Whirl is 0..3 and a trance starts by clearing it.
    for (const { peakWhirl, endWhirl } of [...caravan.trances, ...whirlwind.trances]) {
      expect(peakWhirl).toBeGreaterThanOrEqual(endWhirl);
      expect(peakWhirl).toBeLessThanOrEqual(3);
    }
    const reached = [
      ['Caravan', caravan],
      ['Whirlwind', whirlwind],
    ].flatMap(([plan, report]) =>
      (report as PlanReport).trances.some(({ peakWhirl }) => peakWhirl === 3)
        ? [`${plan as string}, ${name}`]
        : [],
    );
    expect(reached).toEqual(FINDINGS.filter((finding) => finding.endsWith(`, ${name}`)));
  });
});
