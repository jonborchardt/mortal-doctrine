// The matchup matrix's smoke test (M5.04) over the roster's own entries: two Bishop moves
// against the whole Dervish. Every reported punish and link replays from its script to the
// reported hit, and the matrix is the same on a second run and from the other side.
import {
  matchup,
  matchupMarkdown,
  replayScript,
  type MatchupOptions,
} from '@mortal-doctrine/analysis';
import { describe, expect, it } from 'vitest';
import { MATCHUPS, session } from '../src/balance/roster';

const OPTIONS = {
  attacker: MATCHUPS.bishop,
  defender: MATCHUPS.dervish,
  session,
  moves: ['outreach', 'hoist'],
} satisfies MatchupOptions;

const withoutScripts = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (key, entry: unknown) => (key === 'script' ? undefined : entry)),
  );

describe('the matchup of two Bishop moves against the Dervish', { timeout: 60_000 }, () => {
  const result = matchup(OPTIONS);

  it('replays every reported punish and link to its hit', () => {
    const punishes = result.rows.flatMap(({ blocked, whiff }) => [
      ...(blocked.pointBlank?.punishers ?? []),
      ...(blocked.furthest?.punishers ?? []),
      ...(whiff?.punishers ?? []),
    ]);
    const links = result.rows.flatMap(({ onHit }) => onHit?.links ?? []);
    // outreach is -5 and hoist -16 on block: both are punished, and hoist is whiff punished.
    expect(punishes.length).toBeGreaterThan(20);
    for (const [attacker, list] of [
      [1, punishes],
      [0, links],
    ] as const) {
      for (const { move, frame, damage, script } of list) {
        expect(replayScript(OPTIONS, script), `${move} on tick ${frame}`).toContainEqual(
          expect.objectContaining({ type: 'hit', attacker, move, damage, frame }),
        );
      }
    }
  });

  it('gives the identical matrix on a second run, and the same cells from the other side', () => {
    expect(matchupMarkdown(matchup(OPTIONS))).toBe(matchupMarkdown(result));
    const mirrored = matchup({ ...OPTIONS, side: 1 });
    expect(withoutScripts(mirrored.rows)).toEqual(withoutScripts(result.rows));
  });
});
