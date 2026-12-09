// Runs a command (the dev servers) and, on Windows, ends its whole process tree when the `pnpm`
// run that started it is killed. See docs/development.md#dev-servers.
// Runs directly under Node 24 type stripping: keep it dependency-free and erasable-syntax only.
//
// Usage: node scripts/dev.ts <command> [args...]
import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';

const POLL_MS = 500;
const windows = process.platform === 'win32';
const [command, ...args] = process.argv.slice(2);
if (command === undefined) {
  console.error('usage: node scripts/dev.ts <command> [args...]');
  process.exit(2);
}

/** Quotes one argument for cmd.exe, which Windows needs to start `.cmd` shims such as pnpm. */
function quote(arg: string): string {
  return /^[\w./:\\=@-]+$/.test(arg) ? arg : `"${arg.replaceAll('"', '\\"')}"`;
}

const child = windows
  ? spawn([command, ...args].map(quote).join(' '), { stdio: 'inherit', shell: true })
  : spawn(command, args, { stdio: 'inherit' });

child.on('error', (error) => {
  console.error(`dev: cannot start ${command}: ${error.message}`);
  process.exit(1);
});
child.on('exit', (code) => process.exit(code ?? 1));

// Ctrl+C reaches the whole console process group, so the child gets it too: wait for it to finish.
process.on('SIGINT', () => {});
// A SIGTERM goes to this process only: pass it on. (Never delivered on Windows.)
process.on('SIGTERM', () => child.kill('SIGTERM'));

if (windows) watchAncestors();

/**
 * Windows does not pass a kill down the process tree: killing `pnpm` (Task Manager, `taskkill`
 * without `/T`, a job runner) would orphan everything below it, and runs no handler here. So poll
 * the processes that make up the `pnpm` run above this one and end the tree when one is gone.
 */
function watchAncestors(): void {
  const watched = [process.ppid];
  // The direct parent is the cmd.exe that pnpm starts scripts with, and it outlives pnpm. Find
  // the rest of the chain (pnpm itself, the corepack shim, the `pnpm.cmd` shell) by command line,
  // one process at a time: on a loaded machine, listing every process takes ~35 s and a lookup by
  // PID a few. Until the chain is found, the direct parent is watched.
  // A process that is exiting can still be listed, without a command line: treat it as gone.
  // CIM errors are non-terminating: stop on them so a failed lookup is caught and retried in place
  // (WMI is busy on a loaded machine) instead of printing a truncated chain or redoing the walk.
  // A PowerShell that fails anyway is started again: never give up, or the tree could not end.
  const ancestorLookup = [
    "$ErrorActionPreference = 'Stop'",
    `$p = ${process.ppid}`,
    'for ($i = 0; $i -lt 32; $i++) {',
    '  while ($true) {',
    '    try { $o = Get-CimInstance Win32_Process -Filter "ProcessId=$p"; break }',
    '    catch { Start-Sleep -Milliseconds 500 }',
    '  }',
    "  if ($i -and $o.CommandLine -and $o.CommandLine -notmatch 'pnpm') { break }",
    // No such process: normally part of the run, gone already (killed before this lookup), so it
    // counts as dead: print it and the poll sees it. The exception is the parent of the shell that
    // runs the `pnpm` shim, the top of the run: whatever started pnpm is not part of the run, and
    // under Git Bash that MSYS shell always names a parent that no longer exists. Watching it
    // would end every run at once. (`$i -gt 1`: the shell at 0 is the script's, started by pnpm.)
    '  if (-not $o -and $i -gt 1 -and $shell) { break }',
    '  if ($i) { "$p" }; if (-not $o.CommandLine) { break }',
    "  $shell = $o.Name -match '^(cmd|sh|bash|dash|zsh|pwsh|powershell)\\.exe$'",
    '  $p = $o.ParentProcessId',
    '}',
  ].join('\n');
  let listing: ChildProcess | undefined;
  // Leave no PowerShell behind when the tree ends first.
  process.on('exit', () => listing?.kill());
  const listAncestors = (): void => {
    listing = execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', ancestorLookup],
      { windowsHide: true },
      (error, stdout) => {
        if (error) {
          setTimeout(listAncestors, POLL_MS).unref();
          return;
        }
        watched.push(...(stdout.match(/^\d+/gm) ?? []).map(Number));
      },
    );
  };
  listAncestors();

  // PID reuse could hide a death; the window is too small to engineer around.
  setInterval(() => {
    if (watched.every(isAlive)) return;
    try {
      execFileSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' });
    } catch {
      // The tree is already gone.
    }
    process.exit(1);
  }, POLL_MS).unref();
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists but belongs to someone else (for example an elevated shell).
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}
