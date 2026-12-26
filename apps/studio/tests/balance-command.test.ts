// `run`, the `pnpm balance` command as a function: its options and its errors.
import { describe, expect, it } from 'vitest';
import { run, USAGE } from '../src/balance/command';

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
  ])('%j exits non-zero and lists the valid values', (args, problem) => {
    const { exitCode, output } = run(args);
    expect(exitCode).not.toBe(0);
    expect(output).toBe(`${problem}\n${USAGE}`);
    expect(output).toContain('subcommands: tournament');
    expect(output).toContain('--characters: bishop, dervish (default: all)');
    expect(output).toContain('--seeds: a positive integer (default 5)');
    expect(output).toContain('--error: perfect, strong, average (default strong)');
  });
});
