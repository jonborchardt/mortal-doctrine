import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// The Node entry loads the studio's command through Vite and passes its exit code and output on.
// A wrong subcommand: the loader runs, no match is played, and the process ends on its own.
it('exits non-zero with the valid values for an unknown subcommand', { timeout: 60_000 }, () => {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [join(import.meta.dirname, 'balance.ts'), 'nonsense'],
    { encoding: 'utf8', timeout: 50_000 },
  );
  expect(status).toBe(1);
  expect(stdout).toBe('');
  expect(stderr).toContain('Unknown subcommand "nonsense".');
  expect(stderr).toContain('subcommands: tournament, matchup');
  expect(stderr).toContain('--error: perfect, strong, average (default strong)');
});
