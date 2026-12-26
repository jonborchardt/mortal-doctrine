// Ticket 0697: cornered juggles of a jumping defender stay under the explorer's health-bar
// thresholds once the M4 fighters author damage scaling and a juggle limit. The explorer runs
// with the ticket's options (one starter, meter 0, cornered) and a small step budget.
import { comboFlags, combos, playRoute, type ComboOptions } from '@mortal-doctrine/analysis';
import { hashState } from '@mortal-doctrine/replay';
import { describe, expect, it } from 'vitest';
import { COMBO_STARTS, MATCHUPS, session } from '../src/balance/roster';

const options = (character: 'bishop' | 'dervish', starter: string) =>
  ({
    attacker: { ...MATCHUPS[character], starts: COMBO_STARTS[character] },
    defender: { ...MATCHUPS[character], starts: COMBO_STARTS[character] },
    session,
    starters: [starter],
    meter: 0,
    corner: true,
    budget: 10_000,
  }) satisfies ComboOptions;

describe('cornered juggles of a jumping defender', { timeout: 120_000 }, () => {
  it.each([
    ['bishop', 'outreach'],
    ['dervish', 'reel'],
  ] as const)('%s from %s take less than a health bar', (character, starter) => {
    const own = options(character, starter);
    const report = combos(own);
    const airborne = report.situations.filter(
      ({ situation, search }) =>
        situation.stance === 'airborne' && search !== null && search.routes.length > 0,
    );
    expect(airborne.length).toBeGreaterThan(0);

    const healthBar = comboFlags(report).filter(({ kind }) => kind === 'health-bar');
    expect(healthBar.map(({ text }) => text)).toEqual([]);

    for (const { situation, search } of airborne) {
      if (situation.hit !== 'hit') continue;
      const best = search!.routes[0]!;
      const { state, events } = playRoute(own, best);
      const end = events.find(
        (event) =>
          event.type === 'combo-end' && event.attacker === 0 && event.frame >= search!.start.tick,
      );
      expect(end).toMatchObject({ hits: best.hits, damage: best.damage });
      expect(hashState(state)).toBe(best.hash);
    }
  });
});
