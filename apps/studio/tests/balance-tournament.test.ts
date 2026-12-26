// The balance tournament's smoke test (M5.03): one seed of `perfect` over the current roster.
// Every ordered pairing ends in `match-end` inside the tick cap, and the command run again
// prints the identical report.
import {
  ERROR_PRESETS,
  MATCH_TICK_CAP,
  reportMarkdown,
  tournament,
  tournamentReport,
} from '@mortal-doctrine/analysis';
import { describe, expect, it } from 'vitest';
import { run } from '../src/balance/command';
import { ROSTER, session } from '../src/balance/roster';

describe('the tournament of the roster, one seed, perfect', { timeout: 120_000 }, () => {
  const options = { entrants: ROSTER, session, error: ERROR_PRESETS.perfect, seeds: 1 };
  const results = [...tournament(options)];

  it('ends every ordered pairing in match-end inside the tick cap', () => {
    expect(results).toHaveLength(ROSTER.length ** 2);
    const pairings = results.map(({ pairing }) => `${pairing[0].plan} v ${pairing[1].plan}`);
    expect(new Set(pairings).size).toBe(ROSTER.length ** 2);
    for (const result of results) {
      const name = `${result.pairing[0].plan} v ${result.pairing[1].plan}`;
      expect(result.ended, name).toBe(true);
      expect(result.ticks, name).toBeLessThan(MATCH_TICK_CAP);
    }
  });

  it('gives the identical report on a second run', () => {
    const second = run(['tournament', '--seeds', '1', '--error', 'perfect']);
    expect(second.exitCode).toBe(0);
    expect(second.output).toBe(reportMarkdown(tournamentReport(options, results)));
    expect(second.output).toContain('- Matches: 16');
  });
});
