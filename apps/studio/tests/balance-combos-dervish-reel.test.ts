// Ticket 0696: a hit `reel` (or `trance-reel`) into `over-turn` / `under-turn` (their trance
// versions) is a reset, not a combo. Over the production roster, the combo explorer finds no
// route against a grounded defender with the follow-up straight after the reel: before the fix
// it cycled `reel > over-turn > reel` to the depth cap (1280, 1550 in a trance).
import { combos, type ComboOptions } from '@mortal-doctrine/analysis';
import { describe, expect, it } from 'vitest';
import { COMBO_STARTS, MATCHUPS, session } from '../src/balance/roster';

const FOLLOW_UPS: Readonly<Record<string, readonly string[]>> = {
  reel: ['over-turn', 'under-turn'],
  'trance-reel': ['trance-over-turn', 'trance-under-turn'],
};

/** `reel` from the plain starts, `trance-reel` from the trance one: where each can start. */
const options = (starter: string, labels: readonly string[]) =>
  ({
    attacker: {
      ...MATCHUPS.dervish,
      starts: COMBO_STARTS.dervish.filter(({ label }) => labels.includes(label)),
    },
    defender: { ...MATCHUPS.dervish, starts: COMBO_STARTS.dervish },
    session,
    starters: [starter],
    meter: 100,
    budget: 3000,
  }) satisfies ComboOptions;

describe('the Dervish reel into a follow-up on hit', { timeout: 120_000 }, () => {
  it.each([
    ['reel', ['none', 'whirl 3']],
    ['trance-reel', ['trance']],
  ] as const)('is no combo from %s against a grounded defender', (starter, labels) => {
    const report = combos(options(starter, labels));
    expect(
      report.situations.some(({ situation, search }) => search && situation.stance !== 'airborne'),
    ).toBe(true);
    const found = report.situations.flatMap(({ situation, search }) =>
      search && situation.stance !== 'airborne'
        ? search.routes
            .filter(({ moves }) =>
              moves.some((move, at) => (FOLLOW_UPS[move] ?? []).includes(moves[at + 1]!)),
            )
            .map(({ moves }) => `${situation.position} ${situation.stance}: ${moves.join(' > ')}`)
        : [],
    );
    expect(found).toEqual([]);
  });
});
