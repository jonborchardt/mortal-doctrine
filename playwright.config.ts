import { createServer } from 'node:net';
import { availableParallelism } from 'node:os';
import { defineConfig, devices } from '@playwright/test';

// Worktree isolation: every run starts its own dev servers on free ports and never reuses an
// existing server, so parallel checkouts cannot test each other's code. Ports are chosen once
// in the runner process and inherited by workers (which re-evaluate this file) via env.
async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() =>
        typeof address === 'object' && address ? resolve(address.port) : reject(new Error()),
      );
    });
  });
}

process.env.MD_E2E_GAME_PORT ??= String(await freePort());
process.env.MD_E2E_STUDIO_PORT ??= String(await freePort());

// `ready` is the path the server must answer before tests start. The Studio's answers only once
// every lab is warmed (ticket 0208), so the first Studio test does not pay the cold start.
const apps = [
  { name: 'game', port: process.env.MD_E2E_GAME_PORT, ready: '' },
  { name: 'studio', port: process.env.MD_E2E_STUDIO_PORT, ready: '/__studio-ready' },
];
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  // Every worker is a Chromium rendering WebGL in software (SwiftShader) at 60 fps, which needs
  // about four hardware threads to itself. Measured: on 12 threads, 6 workers ran the suite
  // slower than 3 and starved tests into timeouts. On 4-core Windows CI runners, 2 workers
  // stalled whenever two heavy labs (camera and effects) overlapped: 4 of 5 runs failed, while
  // 1 worker passed 5 of 5 in about the same time.
  workers: Math.max(1, Math.min(3, Math.floor(availableParallelism() / 4))),
  forbidOnly: isCI,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    // No trace screencast: every lab redraws each frame, so its per-frame readbacks added to the
    // load above on slow Windows runners (ticket 0227). Rerun with `--trace on` for a film strip.
    trace: { mode: 'retain-on-failure', screenshots: false },
    screenshot: 'only-on-failure',
  },
  projects: apps.map(({ name, port }) => ({
    name,
    testMatch: `${name}*.spec.ts`,
    use: {
      ...devices['Desktop Chrome'],
      baseURL: `http://127.0.0.1:${port}`,
      // GPU-less CI runners need SwiftShader for WebGL, which PixiJS requires.
      launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    },
  })),
  webServer: apps.map(({ name, port, ready }) => ({
    command: `pnpm --filter @mortal-doctrine/${name} exec vite --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}${ready}`,
    reuseExistingServer: false,
  })),
});
