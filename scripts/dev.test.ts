import { execFileSync, spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const launcher = join(import.meta.dirname, 'dev.ts');
const fixture = join(import.meta.dirname, 'fixtures', 'dev-tree.ts');
const loadedMachine = join(import.meta.dirname, 'fixtures', 'loaded-machine');
const staleParent = join(import.meta.dirname, 'fixtures', 'stale-parent');

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Starts `pnpm run dev` and returns the process whose death must end the run. On Windows that is
 * the shell running the `pnpm` shim, as started by a terminal or a job runner: its kill does not
 * reach the processes below it. Elsewhere it is the pnpm running this test, which passes a
 * SIGTERM down by itself.
 */
function spawnPnpmDev(cwd: string, env = process.env): ChildProcess {
  const options: SpawnOptions = { cwd, env, stdio: ['ignore', 'pipe', 'inherit'] };
  if (process.platform === 'win32') return spawn('pnpm run dev', { ...options, shell: true });
  const pnpm = process.env['npm_execpath'] ?? 'pnpm';
  return /\.[cm]?js$/.test(pnpm)
    ? spawn(process.execPath, [pnpm, 'run', 'dev'], options)
    : spawn(pnpm, ['run', 'dev'], options);
}

describe('dev launcher', () => {
  const started: number[] = [];
  const directories: string[] = [];

  // One taskkill per recorded PID on Windows: each start can take seconds under load.
  afterEach(() => {
    for (const pid of started.splice(0)) {
      try {
        if (process.platform === 'win32') {
          execFileSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore' });
        } else {
          process.kill(pid, 'SIGKILL');
        }
      } catch {
        // Already gone: the expected case.
      }
    }
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true, maxRetries: 10 });
    }
  }, 70_000);

  // Two chained Node starts (plus cmd.exe and PowerShell on Windows) can pass 5 s under load.
  it('exits with the exit code of the command', async () => {
    const child = spawn(process.execPath, [launcher, process.execPath, fixture, '7'], {
      stdio: 'ignore',
    });
    started.push(child.pid!);
    const code = await new Promise((resolve) => child.on('exit', resolve));
    expect(code).toBe(7);
  }, 70_000);

  /** Runs a `pnpm dev` like the real one and waits until its process tree is up. */
  async function startPnpmDev(directory: string, env?: NodeJS.ProcessEnv) {
    // pnpm runs a package script that calls the launcher.
    const dev = `node "${launcher}" node "${fixture}"`;
    writeFileSync(join(directory, 'package.json'), JSON.stringify({ scripts: { dev } }));

    const pnpm = spawnPnpmDev(directory, env);
    started.push(pnpm.pid!);
    let output = '';
    pnpm.stdout!.on('data', (chunk: Buffer) => (output += chunk.toString()));
    const pids = await vi.waitFor(
      () => {
        const match = /^pids (\d+) (\d+) (\d+)$/m.exec(output);
        if (!match) throw new Error(`no PIDs yet in: ${output}`);
        return match.slice(1).map(Number);
      },
      { timeout: 30_000, interval: 50 },
    );
    started.push(...pids);
    expect(pids.filter(isAlive)).toEqual(pids);
    return { pnpm, pids, ticks: () => output.match(/^tick$/gm)?.length ?? 0 };
  }

  /** The environment in which the launcher's PowerShell loads a fixture's `Get-CimInstance`. */
  function withCimFixture(folder: string): NodeJS.ProcessEnv {
    const key = Object.keys(process.env).find((name) => /^PSModulePath$/i.test(name));
    const modules = [folder, ...(key ? [process.env[key]] : [])].join(';');
    return { ...process.env, [key ?? 'PSModulePath']: modules };
  }

  /** Runs a `pnpm dev` like the real one, kills the `pnpm` run and expects the tree to end. */
  async function expectTreeEndsWhenPnpmIsKilled(directory: string, env?: NodeJS.ProcessEnv) {
    const { pnpm, pids } = await startPnpmDev(directory, env);

    // TerminateProcess on Windows (a non-console kill, no tree), a plain SIGTERM elsewhere.
    process.kill(pnpm.pid!);

    await vi.waitFor(() => expect([pnpm.pid!, ...pids].filter(isAlive)).toEqual([]), {
      timeout: 30_000,
      interval: 100,
    });
  }

  function temporaryDirectory(): string {
    const directory = mkdtempSync(join(tmpdir(), 'dev-launcher-'));
    directories.push(directory);
    return directory;
  }

  it('leaves no process behind when the pnpm run that started it is killed', async () => {
    await expectTreeEndsWhenPnpmIsKilled(temporaryDirectory());
  }, 70_000);

  it.skipIf(process.platform !== 'win32')(
    'leaves no process behind when the process queries are slow or fail at first (Windows)',
    async () => {
      // WMI on a loaded machine, as the launcher's PowerShell sees it: see the fixture.
      await expectTreeEndsWhenPnpmIsKilled(temporaryDirectory(), withCimFixture(loadedMachine));
    },
    70_000,
  );

  it.skipIf(process.platform !== 'win32')(
    'keeps running when a process above the pnpm run names a parent that is gone (Git Bash)',
    async () => {
      const directory = temporaryDirectory();
      const { pids, ticks } = await startPnpmDev(directory, withCimFixture(staleParent));

      // The fixture leaves its PowerShell's PID behind when the launcher looks the stale parent
      // up. Once that PowerShell has exited, the launcher has the whole chain.
      const marker = join(directory, 'stale-parent-looked-up');
      await vi.waitFor(
        () => {
          const lookup = Number(readFileSync(marker, 'utf8'));
          if (!lookup || isAlive(lookup)) throw new Error('the lookup is still running');
        },
        { timeout: 30_000, interval: 50 },
      );

      // The launcher polls every 500 ms: eight 250 ms ticks later it has polled several times.
      const seen = ticks();
      await vi.waitFor(() => expect(ticks()).toBeGreaterThanOrEqual(seen + 8), {
        timeout: 30_000,
        interval: 50,
      });
      expect(pids.filter(isAlive)).toEqual(pids);
    },
    70_000,
  );
});
