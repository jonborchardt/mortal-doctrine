// orch's bug-regression command (factory.json `verification.regression`). orch appends a bug
// job's added or modified test files; this runs each with its runner. A policy script: review a
// change to it like a change to factory.json. See docs/development.md#bug-fixes-and-the-regression-gate.
// Runs directly under Node 24 type stripping: keep it dependency-free and erasable-syntax only.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

export interface Plan {
  vitest: string[];
  playwright: string[];
  skipped: string[];
}

/** Sorts repository-relative paths (either slash) by runner; anything else is skipped. */
export function plan(files: readonly string[]): Plan {
  const result: Plan = { vitest: [], playwright: [], skipped: [] };
  for (const file of files.map((f) => f.replaceAll('\\', '/'))) {
    if (/^e2e\/.*\.spec\.ts$/.test(file)) result.playwright.push(file);
    else if (/\.test\.tsx?$/.test(file)) result.vitest.push(file);
    else result.skipped.push(file);
  }
  return result;
}

if (import.meta.main) {
  const { vitest, playwright, skipped } = plan(process.argv.slice(2));
  for (const file of skipped) console.log(`regression: skipping ${file} (not a runnable test)`);
  if (vitest.length + playwright.length === 0) {
    console.error('regression: no runnable test file given (*.test.ts(x) or e2e/**/*.spec.ts)');
    process.exit(1);
  }
  // Runners start from their JS entry points under this Node: no shell, no .cmd shims on Windows.
  const root = join(import.meta.dirname, '..');
  const runs: [string, string, string, string[]][] = [
    ['vitest', 'node_modules/vitest/vitest.mjs', 'run', vitest],
    ['playwright', 'node_modules/@playwright/test/cli.js', 'test', playwright],
  ];
  let failed = false;
  for (const [name, entry, command, files] of runs) {
    if (files.length === 0) continue;
    console.log(`regression: ${name} ${command} ${files.join(' ')}`);
    const { status, error } = spawnSync(process.execPath, [join(root, entry), command, ...files], {
      cwd: root,
      stdio: 'inherit',
    });
    if (error) console.error(`regression: ${name} did not start: ${error.message}`);
    if (status !== 0) {
      console.error(`regression: ${name} exited ${status}`);
      failed = true;
    }
  }
  process.exit(failed ? 1 : 0);
}
