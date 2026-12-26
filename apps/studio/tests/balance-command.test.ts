// `run`, the `pnpm balance` command as a function: its options and its errors.
import { describe, expect, it } from 'vitest';
import { run, USAGE } from '../src/balance/command';
import { MATCHUPS } from '../src/balance/roster';

/** The roster's matchup entries with two moves each: the command's output without its minutes. */
const short = <T extends { readonly start: Readonly<Record<string, readonly number[]>> }>(
  fighter: T,
  moves: readonly string[],
): T => ({
  ...fighter,
  start: Object.fromEntries(moves.map((move) => [move, fighter.start[move] ?? []])),
});
const SHORT = {
  bishop: short(MATCHUPS.bishop, ['open-hand', 'throw']),
  dervish: short(MATCHUPS.dervish, ['palm', 'throw']),
};

describe('pnpm balance', () => {
  it('restricts the entrants with --characters', { timeout: 60_000 }, () => {
    const { exitCode, output } = run(
      'tournament --characters bishop --seeds 1 --error perfect'.split(' '),
    );
    expect(exitCode).toBe(0);
    expect(output).toContain('- Error: `perfect` (reactionFrames 0, dropRate 0)');
    expect(output).toContain('- Entrants (2): bishop/pulpit, bishop/mission');
    expect(output).toContain('- Matches: 4');
    expect(output).not.toContain('dervish');
  });

  it(
    'prints the table of one ordered pair with matchup <attacker> <defender>',
    { timeout: 60_000 },
    () => {
      const { exitCode, output } = run(['matchup', 'bishop', 'dervish'], SHORT);
      expect(exitCode).toBe(0);
      expect(output).toContain('# Matchup: bishop attacks dervish');
      expect(output).toContain('- Point blank: gap 6000 (the standing pushboxes touch)');
      expect(output).toContain('| Move | Furthest / outside gap | Blocked, point blank |');
      // Plus on block inside throw reach: he techs the dervish's throw, so nothing punishes it.
      expect(output).toMatch(
        /^\| `open-hand` \| 8500 \/ 9000 \| \+1 \(standing\); punished by none \|/m,
      );
      expect(output).toContain('- **unpunishable-plus**: `open-hand` blocked is +1 at point blank');
      expect(output).toContain('## Flags');
      expect(output).toContain('## Scripts');
    },
  );

  it('prints only the flags of every ordered pair with matchup alone', { timeout: 60_000 }, () => {
    const { exitCode, output } = run(['matchup'], SHORT);
    expect(exitCode).toBe(0);
    expect(output.split('\n').filter((line) => line.startsWith('## '))).toEqual([
      '## bishop attacks bishop',
      '## bishop attacks dervish',
      '## dervish attacks bishop',
      '## dervish attacks dervish',
      '## Against the whole roster',
    ]);
    expect(output).not.toContain('| Move |');
    expect(output).not.toContain('## Scripts');
    expect(output).toContain('- Reaction to a whiff: 12 ticks');
    expect(output).toContain(
      "- Always punished: a punish of at least 20% of the attacker's health",
    );
    expect(output).toContain('- Range step: 500');
    expect(output).toContain("- Tick cap of a cell's run: 200");
    expect(output).toContain('- **no-whiff-punish**: `open-hand` whiffed at gap 9000');
  });

  it.each([
    [[], 'No subcommand.'],
    [['league'], 'Unknown subcommand "league".'],
    [['tournament', '--error', 'godlike'], 'Unknown error preset "godlike".'],
    [['tournament', '--characters', 'bishop,monk'], 'Unknown character "monk".'],
    [['tournament', '--seeds', '0'], '--seeds "0" is not a positive integer.'],
    [['tournament', '--seeds', '2.5'], '--seeds "2.5" is not a positive integer.'],
    [['tournament', '--seeds', 'many'], '--seeds "many" is not a positive integer.'],
    [['tournament', '--seeds'], '--seeds needs a value.'],
    [['tournament', '--fast', 'yes'], 'Unknown option "--fast".'],
    [['matchup', 'bishop'], 'matchup needs an attacker and a defender, or no argument.'],
    [
      ['matchup', 'bishop', 'dervish', 'bishop'],
      'matchup needs an attacker and a defender, or no argument.',
    ],
    [['matchup', 'bishop', 'monk'], 'Unknown character "monk".'],
    [['matchup', 'monk'], 'Unknown character "monk".'],
  ])('%j exits non-zero and lists the valid values', (args, problem) => {
    const { exitCode, output } = run(args);
    expect(exitCode).not.toBe(0);
    expect(output).toBe(`${problem}\n${USAGE}`);
    expect(output).toContain('subcommands: tournament, matchup');
    expect(output).toContain('pnpm balance matchup [<attacker> <defender>]');
    expect(output).toContain('--characters: bishop, dervish (default: all)');
    expect(output).toContain('--seeds: a positive integer (default 5)');
    expect(output).toContain('--error: perfect, strong, average (default strong)');
  });
});

describe('pnpm balance combos', () => {
  /** The lines naming a situation: its heading, or its line under "Not searched". */
  const situations = (output: string) =>
    output.split('\n').filter((line) => /^(### |- )`[a-z-]+` · /.test(line));

  it('prints the report of one starter at one meter level', { timeout: 60_000 }, () => {
    const { exitCode, output } = run(
      ['combos', 'bishop', '--starter', 'open-hand', '--meter', '0'],
      MATCHUPS,
      300,
    );
    expect(exitCode).toBe(0);
    expect(output.split('\n')[0]).toBe('# Combo explorer: bishop attacks bishop');
    expect(output).toContain('- Budget: 300 steps per situation');
    expect(output).toContain('## Start rules');
    expect(output).toContain('## Known limits');
    const lines = situations(output);
    expect(lines.length).toBeGreaterThan(0);
    expect(
      lines.every((line) => line.includes('`open-hand` · ') && line.includes(' · 0 meter · ')),
    ).toBe(true);
    expect(lines.some((line) => line.includes(' · midscreen · '))).toBe(true);
  });

  it('narrows to the corner and runs against another defender', { timeout: 60_000 }, () => {
    const { exitCode, output } = run(
      [
        'combos',
        'dervish',
        '--starter',
        'palm',
        '--meter',
        '50',
        '--corner',
        '--defender',
        'bishop',
      ],
      MATCHUPS,
      300,
    );
    expect(exitCode).toBe(0);
    expect(output.split('\n')[0]).toBe('# Combo explorer: dervish attacks bishop');
    const lines = situations(output);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((line) => line.includes(' · 50 meter · cornered · '))).toBe(true);
  });

  it.each([
    [['combos'], 'combos needs a character.'],
    [['combos', 'monk'], 'Unknown character "monk".'],
    [['combos', 'bishop', '--starter', 'fly'], 'Unknown starter "fly" for bishop.'],
    [['combos', 'bishop', '--defender', 'monk'], 'Unknown character "monk".'],
    [['combos', 'bishop', '--meter', '25'], '--meter "25" is not one of 0, 50, 100.'],
    [['combos', 'bishop', '--timing', 'late'], '--timing "late" is not all.'],
    [['combos', 'bishop', '--meter'], '--meter needs a value.'],
    [['combos', 'bishop', '--fast', 'yes'], 'Unknown option "--fast".'],
  ])('%j exits non-zero with the usage', (args, problem) => {
    const { exitCode, output } = run(args);
    expect(exitCode).toBe(1);
    expect(output).toBe(`${problem}\n${USAGE}`);
    expect(USAGE).toContain('subcommands: tournament, matchup, combos');
    expect(USAGE).toContain(
      'pnpm balance combos <character> [--starter move] [--meter n] [--corner] [--timing all] [--defender character]',
    );
  });
});
