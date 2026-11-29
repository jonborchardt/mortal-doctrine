import { mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { createServer } from 'vite';

// A cold dev server start with dependency pre-bundling is slow; Vitest's 5 s default does not apply.
const TIMEOUT_MS = 60_000;

const root = fileURLToPath(new URL('..', import.meta.url));

it(
  'ticket 0210: the dev server readiness path answers only after dependency pre-bundling has finished',
  async () => {
    // A private, empty cache, so pre-bundling runs cold and the e2e server's node_modules/.vite
    // is never touched. Discovery stays enabled: that is the cold start under test.
    const cacheDir = mkdtempSync(`${root}/node_modules/.vite-readiness-test-`);
    const server = await createServer({
      root,
      configFile: `${root}/vite.config.ts`,
      cacheDir,
      logLevel: 'silent',
      server: { host: '127.0.0.1', port: 0, strictPort: false },
    });
    try {
      await server.listen();
      const response = await fetch(new URL('/__studio-ready', server.resolvedUrls?.local[0]));
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('ready');

      const optimizer = server.environments.client.depsOptimizer;
      expect(optimizer, 'client dependency optimizer').toBeDefined();
      expect(optimizer?.scanProcessing, 'dependency scan still running at ready').toBeUndefined();
      const discovered = Object.values(optimizer?.metadata.discovered ?? {});
      expect(
        discovered.filter((dep) => dep.processing !== undefined).map((dep) => dep.id),
        'dependencies still processing at ready',
      ).toEqual([]);
      expect(Object.keys(optimizer?.metadata.optimized ?? {})).toEqual(
        expect.arrayContaining(['react', 'pixi.js']),
      );
    } finally {
      await server.close();
      rmSync(cacheDir, { recursive: true, force: true });
    }
    expect(server.httpServer?.listening).toBe(false);
  },
  TIMEOUT_MS,
);
