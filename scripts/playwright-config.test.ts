import { describe, expect, it, vi } from 'vitest';
import config from '../playwright.config';

// Ticket 0307: the real @playwright/test runtime is far too heavy and stateful for a unit-test
// worker; this file only reads the config object, so a pass-through double stands in for it.
vi.mock('@playwright/test', () => ({
  defineConfig: <T>(value: T): T => value,
  devices: {
    'Desktop Chrome': { browserName: 'chromium', viewport: { width: 1280, height: 720 } },
  },
}));

// Importing the config binds and releases two ephemeral ports; nothing is started.
const scopes = [config, ...(config.projects ?? [])];

describe('playwright.config.ts', () => {
  // Ticket 0307: playwright-core's in-process connection sets process.__pw_initiator__ when the
  // real @playwright/test entry loads; it must stay unset in this worker.
  it('evaluates the config without loading the Playwright runtime', async () => {
    const { default: loaded } = await import('../playwright.config');
    expect(loaded.projects?.length).toBe(2);
    expect(Reflect.get(process, '__pw_initiator__')).toBeUndefined();
  });

  // Ticket 0227: trace screencasts loaded slow Windows runners; see playwright.config.ts.
  it('keeps failure traces but records no screencast', () => {
    for (const scope of scopes) {
      expect(scope.use?.trace ?? config.use?.trace).toMatchObject({
        mode: 'retain-on-failure',
        screenshots: false,
      });
    }
  });

  it('does not loosen timeouts, retries or failure screenshots', () => {
    for (const scope of scopes) {
      expect(scope.timeout).toBeUndefined();
      expect(scope.expect?.timeout).toBeUndefined();
      expect(scope.retries ?? 0).toBe(0);
      expect(scope.use?.screenshot ?? config.use?.screenshot).toBe('only-on-failure');
    }
  });

  // Ticket 0213: 6 workers (Playwright's default on 12 threads) starved tests into timeouts.
  it('runs one worker per four hardware threads, at most 3 and at least 1', async () => {
    const cases: [threads: number, workers: number][] = [
      [1, 1],
      [2, 1],
      [4, 1],
      [8, 2],
      [12, 3],
      [32, 3],
    ];
    try {
      for (const [threads, workers] of cases) {
        vi.resetModules();
        vi.doMock('node:os', async (importOriginal) => ({
          ...(await importOriginal<typeof import('node:os')>()),
          availableParallelism: () => threads,
        }));
        const { default: mocked } = await import('../playwright.config');
        expect({ threads, workers: mocked.workers }).toEqual({ threads, workers });
      }
    } finally {
      vi.doUnmock('node:os');
      vi.resetModules();
    }
  });
});
