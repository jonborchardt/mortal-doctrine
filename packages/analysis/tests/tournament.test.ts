// The tournament over the fixture plans: one result per ordered pairing and seed, plain JSON,
// a report that does not depend on the order of the results, a match cut short by the tick cap,
// and the Markdown's header and sections.
import { describe, expect, it } from 'vitest';
import {
  ERROR_PRESETS,
  MATCH_TICK_CAP,
  reportMarkdown,
  tournament,
  tournamentReport,
  type TournamentOptions,
} from '../src/index';
import { brawler, CLOSE, counterer } from './fixture';

const OPTIONS = {
  entrants: [
    { character: 'fixture', plan: 'brawler', create: brawler },
    { character: 'fixture', plan: 'counterer', create: counterer },
  ],
  session: () => CLOSE,
  error: ERROR_PRESETS.strong,
  seeds: 2,
} satisfies TournamentOptions;

describe('the tournament', { timeout: 60_000 }, () => {
  const results = [...tournament(OPTIONS)];
  const report = tournamentReport(OPTIONS, results);
  const markdown = reportMarkdown(report);

  it('yields one result per ordered pairing and seed, mirrors included', () => {
    expect(results).toHaveLength(2 * 2 * 2);
    const keys = results.map(
      ({ pairing, seed }) => `${pairing[0].plan} ${pairing[1].plan} ${seed}`,
    );
    expect(new Set(keys).size).toBe(8);
    for (const one of ['brawler', 'counterer']) {
      for (const two of ['brawler', 'counterer']) {
        for (const seed of [1, 2]) expect(keys).toContain(`${one} ${two} ${seed}`);
      }
    }
  });

  it('gives plain JSON results with the match, its rounds and both players', () => {
    for (const result of results) {
      expect(JSON.parse(JSON.stringify(result))).toEqual(result);
      expect(result.pairing[0].character).toBe('fixture');
      expect(result.ended).toBe(true);
      expect(result.ticks).toBeLessThan(MATCH_TICK_CAP);
      expect([0, 1, null]).toContain(result.winner);
      expect(result.stats.rounds.length).toBeGreaterThanOrEqual(2);
      for (const round of result.stats.rounds) {
        expect(['ko', 'double-ko', 'time-up', 'draw']).toContain(round.end);
        expect(round.ticks).toBeGreaterThan(0);
      }
      expect(result.stats.players).toHaveLength(2);
      expect(result.profiles).toHaveLength(2);
      expect(result.profiles[0].moves.total).toBeGreaterThan(0);
    }
  });

  it('reports the same for the results in order, reversed and shuffled', () => {
    const reversed = [...results].reverse();
    // A fixed shuffle: the odd positions, then the even ones backwards.
    const shuffled = [
      ...results.filter((_, index) => index % 2 === 1),
      ...results.filter((_, index) => index % 2 === 0).reverse(),
    ];
    expect(shuffled).not.toEqual(results);
    for (const other of [reversed, shuffled]) {
      expect(tournamentReport(OPTIONS, other)).toEqual(report);
      expect(reportMarkdown(tournamentReport(OPTIONS, other))).toBe(markdown);
    }
  });

  it('is the same tournament on a second run', () => {
    expect([...tournament(OPTIONS)]).toEqual(results);
  });

  it('starts with the header, then the sections in order', () => {
    const lines = markdown.split('\n');
    expect(lines.slice(0, 7)).toEqual([
      '# Tournament report',
      '',
      '- Error: `strong` (reactionFrames 12, dropRate 0.02)',
      '- Seeds: 2 (1 to 2)',
      '- Entrants (2): fixture/brawler, fixture/counterer',
      '- Tick cap: 40000 per match',
      '- Matches: 8',
    ]);
    const headings = lines.filter((line) => line.startsWith('#'));
    expect(headings).toEqual([
      '# Tournament report',
      '## Win matrix',
      '## Plans',
      '## Moves',
      '### fixture',
      '## Flags',
      '## Matches that did not end',
      '## Thresholds used',
    ]);
    // Wins are counts with their totals.
    expect(markdown).toMatch(/\| fixture\/brawler \| matches \d-\d of 2, rounds \d+-\d+ of \d+ \|/);
    expect(markdown).toContain('| move | starts | share of starts | damage | share of damage |');
    expect(markdown).toContain('None: every match reached `match-end` inside the tick cap.');
    expect(markdown).toContain('- dominant plan: wins at least 70%');
    expect(markdown).toContain('- one-move damage: one move deals over 40%');
  });

  it('counts the matches, rounds and wins of each ordered pairing', () => {
    expect(report.matches).toBe(8);
    expect(report.pairings.map(({ pairing }) => pairing.join(' v '))).toEqual([
      'fixture/brawler v fixture/brawler',
      'fixture/brawler v fixture/counterer',
      'fixture/counterer v fixture/brawler',
      'fixture/counterer v fixture/counterer',
    ]);
    for (const pairing of report.pairings) {
      const played = results.filter(
        (result) =>
          result.pairing.map(({ plan }) => `fixture/${plan}`).join() === pairing.pairing.join(),
      );
      expect(pairing.matches).toBe(2);
      expect(pairing.wins[0]).toBe(played.filter(({ winner }) => winner === 0).length);
      expect(pairing.wins[1]).toBe(played.filter(({ winner }) => winner === 1).length);
      expect(pairing.rounds).toBe(played.reduce((sum, { stats }) => sum + stats.rounds.length, 0));
    }
  });
});

describe('a tick cap too small to finish', () => {
  const options = { ...OPTIONS, seeds: 1, maxTicks: 300 };
  const results = [...tournament(options)];

  it('gives results that did not end, with no winner', () => {
    expect(results).toHaveLength(4);
    for (const result of results) {
      expect(result).toMatchObject({ ended: false, winner: null, ticks: 300 });
    }
  });

  it('is reported as played, won by nobody and not ended', () => {
    const report = tournamentReport(options, results);
    expect(report.maxTicks).toBe(300);
    expect(report.notEnded).toHaveLength(4);
    expect(report.pairings.map(({ matches, wins }) => [matches, ...wins])).toEqual(
      Array.from({ length: 4 }, () => [1, 0, 0]),
    );
    expect(report.plans.map(({ overall }) => overall)).toEqual([
      { wins: 0, matches: 2 },
      { wins: 0, matches: 2 },
    ]);
    const markdown = reportMarkdown(report);
    expect(markdown).toContain('These reached the tick cap of 300');
    expect(markdown).toContain('- fixture/brawler v fixture/counterer: seed 1 (300 ticks)');
  });
});
