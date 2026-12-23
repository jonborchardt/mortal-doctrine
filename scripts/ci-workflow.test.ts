import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Ticket 0235: `verify (<os>)` are the checks branch protection requires, and they only aggregate
// the `check` and `e2e` jobs. This is a text tripwire against weakening that gate, not a YAML
// parser: it lists what is wrong with a workflow, and the cases below break a copy of the real one.
function problems(text: string): string[] {
  // A job's body: the lines after `  <id>:` up to the next line indented less than 4 spaces.
  const job = (id: string): string =>
    new RegExp(`\\n  ${id}:\\n((?: {4}.*\\n|\\n)*)`).exec(text)?.[1] ?? '';
  const found: string[] = [];
  const verify = job('verify');
  if (!/^ {4}if: always\(\)$/m.test(verify)) found.push('verify: if: always()');
  if (!/^ {4}needs: \[check, e2e\]$/m.test(verify)) found.push('verify: needs');
  for (const [name, needed] of [
    ['CHECK', 'check'],
    ['E2E', 'e2e'],
  ]) {
    if (!verify.includes(`${name}: \${{ needs.${needed}.result }}`)) {
      found.push(`verify: ${needed} result`);
    }
    if (!new RegExp(`^ +(.* && )?test "\\$${name}" = success( && .*)?$`, 'm').test(verify)) {
      found.push(`verify: ${needed} result check`);
    }
  }
  for (const id of ['check', 'e2e', 'verify']) {
    if (!/^ {8}os: \[ubuntu-latest, windows-latest\]$/m.test(job(id))) found.push(`${id}: matrix`);
  }
  for (const id of ['check', 'e2e']) {
    if (/^ {4}if:/m.test(job(id))) found.push(`${id}: job-level if`);
  }
  if (text.includes('continue-on-error')) found.push('continue-on-error');
  return found;
}

const real = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8').replace(
  /\r\n/g,
  '\n',
);

describe('.github/workflows/ci.yml', () => {
  it('gates the protected verify checks on check and e2e succeeding on both OSes', () => {
    expect(problems(real)).toEqual([]);
  });

  const os = '        os: [ubuntu-latest, windows-latest]\n';
  const oneOs = '        os: [ubuntu-latest]\n';
  const broken: [title: string, from: string, to: string, problem: string][] = [
    ['if: always()', '    if: always()\n', '', 'verify: if: always()'],
    ['the need on e2e', 'needs: [check, e2e]', 'needs: [check]', 'verify: needs'],
    ['the need on check', 'needs: [check, e2e]', 'needs: [e2e]', 'verify: needs'],
    ['the e2e result check', ' && test "$E2E" = success', '', 'verify: e2e result check'],
    ['the check result check', 'test "$CHECK" = success && ', '', 'verify: check result check'],
    ['the e2e result', 'needs.e2e.result', 'needs.check.result', 'verify: e2e result'],
    ['the check result', 'needs.check.result', 'needs.e2e.result', 'verify: check result'],
    [
      'the verify OS matrix',
      `${os}    runs-on: ubuntu-latest`,
      `${oneOs}    runs-on: ubuntu-latest`,
      'verify: matrix',
    ],
    ['the e2e OS matrix', `${os}        shard`, `${oneOs}        shard`, 'e2e: matrix'],
    ['the check OS matrix', `${os}    runs-on: \${{`, `${oneOs}    runs-on: \${{`, 'check: matrix'],
    [
      'to continue-on-error',
      '- run: pnpm check\n',
      '- run: pnpm check\n        continue-on-error: true\n',
      'continue-on-error',
    ],
    [
      'e2e to a job-level if',
      '  e2e:\n',
      "  e2e:\n    if: github.event_name == 'push'\n",
      'e2e: job-level if',
    ],
    [
      'check to a job-level if',
      '  check:\n',
      "  check:\n    if: github.event_name == 'push'\n",
      'check: job-level if',
    ],
  ];
  it.each(broken)('reports a copy that loses %s', (_title, from, to, problem) => {
    expect(real).toContain(from);
    expect(problems(real.replace(from, to))).toEqual([problem]);
  });
});
