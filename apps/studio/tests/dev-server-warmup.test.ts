import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';

// Ticket 0215: a lab's first paint must not wait for on-demand transforms of its lazy chunk.
// A cold dev server start is slow, so Vitest's 5 s defaults do not apply in this file.
const TIMEOUT_MS = 60_000;
const POLL_TIMEOUT_MS = 45_000;

const root = fileURLToPath(new URL('..', import.meta.url));

// Every component a `src/labs/<id>/lab.ts` imports lazily, read from disk, keyed by lab directory.
function lazyLabComponentUrls(): Map<string, string[]> {
  const labsDir = new URL('../src/labs/', import.meta.url);
  return new Map(
    readdirSync(labsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((dir) => {
        const source = readFileSync(new URL(`${dir.name}/lab.ts`, labsDir), 'utf8');
        const urls = [...source.matchAll(/import\('\.\/(\w+)'\)/g)].map(
          (match) => `/src/labs/${dir.name}/${match[1]}.tsx`,
        );
        return [dir.name, urls] as const;
      }),
  );
}

let server: ViteDevServer;
let cacheDir: string;

beforeAll(async () => {
  // A private cache, so the e2e dev server's node_modules/.vite is never rewritten from here.
  cacheDir = mkdtempSync(`${root}/node_modules/.vite-warmup-test-`);
  server = await createServer({
    root,
    configFile: `${root}/vite.config.ts`,
    cacheDir,
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    // Skip the dependency scan: this test is about source transforms, not pre-bundling.
    optimizeDeps: { noDiscovery: true },
  });
  await server.listen();
}, TIMEOUT_MS);

afterAll(async () => {
  await server.close();
  rmSync(cacheDir, { recursive: true, force: true });
  expect(server.httpServer?.listening).toBe(false);
}, TIMEOUT_MS);

// Runs first, against the fresh server: the e2e `webServer` probe requests this path and starts
// Studio tests once it answers, so every lab must already be transformed by then.
it(
  'ticket 0208: the dev server readiness path answers only after every lazy lab component is transformed',
  async () => {
    const urls = [...lazyLabComponentUrls().values()].flat();
    expect(urls).toContain('/src/labs/animation/AnimationLab.tsx');
    const response = await fetch(new URL('/__studio-ready', server.resolvedUrls?.local[0]));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('ready');

    const graph = server.environments.client.moduleGraph;
    const modules = await Promise.all(urls.map((url) => graph.getModuleByUrl(url)));
    expect(urls.filter((_, index) => !modules[index]?.transformResult)).toEqual([]);
    // Ticket 0210: every test loads the shell entry first, so it must be transformed by then too.
    const shell = await graph.getModuleByUrl('/src/main.tsx');
    expect(shell?.transformResult, '/src/main.tsx transformed at ready').toBeTruthy();
  },
  TIMEOUT_MS,
);

it(
  'ticket 0215: the Studio dev server transforms every lazy lab component at start, unrequested',
  async () => {
    expect(server.httpServer?.listening).toBe(true);
    const byLab = lazyLabComponentUrls();
    // A lab whose lazy import this file cannot read would silently go unchecked (ticket 0205).
    const unreadLabs = [...byLab].filter(([, found]) => found.length === 0).map(([lab]) => lab);
    expect(unreadLabs, 'lab directories with no lazy component import found in lab.ts').toEqual([]);
    const urls = [...byLab.values()].flat();
    expect(urls).toContain('/src/labs/audio/AudioLab.tsx');
    expect(urls).toContain('/src/labs/replay/ReplayLab.tsx');

    const graph = server.environments.client.moduleGraph;
    const untransformed = async () => {
      const modules = await Promise.all(urls.map((url) => graph.getModuleByUrl(url)));
      return urls.filter((_, index) => !modules[index]?.transformResult);
    };
    await expect.poll(untransformed, { timeout: POLL_TIMEOUT_MS }).toEqual([]);
  },
  TIMEOUT_MS,
);
