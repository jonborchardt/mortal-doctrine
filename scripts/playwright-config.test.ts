import { describe, expect, it, vi } from 'vitest';
import config from '../playwright.config';

// Importing the config binds and releases two ephemeral ports; nothing is started.
const scopes = [config, ...(config.projects ?? [])];

describe('playwright.config.ts', () => {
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
