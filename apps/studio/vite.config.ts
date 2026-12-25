import { globSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin, type ViteDevServer } from 'vite';
import { contentAssets } from '../../scripts/content-assets.ts';

const LAB_COMPONENTS = './src/labs/*/*Lab.tsx';
// Every test loads the shell first; only index.html imports it, so lab warmup never reaches it.
const SHELL_ENTRY = './src/main.tsx';

// Dev only: answers once the shell entry and every lab component are transformed, the server is
// idle and dependency pre-bundling has finished, so the e2e `webServer` probe starts Studio
// tests after the cold-start cost, not inside an assertion (tickets 0208, 0210).
const READY_PATH = '/__studio-ready';

// Resolves once the client dependency optimizer has no scan and no dependency still processing.
// The optimizer replaces its metadata as batches commit, so its state is re-read after every
// await; a promise already awaited is not awaited again (a committed entry may keep it).
async function depsOptimized(server: ViteDevServer): Promise<void> {
  const optimizer = server.environments.client.depsOptimizer;
  if (!optimizer) return;
  const awaited = new Set<Promise<void>>();
  for (;;) {
    const pending = [
      optimizer.scanProcessing,
      ...Object.values(optimizer.metadata.discovered).map((dep) => dep.processing),
    ].filter((promise): promise is Promise<void> => promise !== undefined && !awaited.has(promise));
    if (pending.length === 0) return;
    for (const promise of pending) awaited.add(promise);
    await Promise.all(pending);
  }
}

function readiness(): Plugin {
  return {
    name: 'studio-readiness',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(READY_PATH, (_req, res, next) => {
        const urls = globSync([SHELL_ENTRY, LAB_COMPONENTS], { cwd: server.config.root }).map(
          (file) => `/${file.replaceAll('\\', '/')}`,
        );
        Promise.all(urls.map((url) => server.warmupRequest(url)))
          .then(() => server.waitForRequestsIdle())
          .then(() => depsOptimized(server))
          .then(() => {
            res.setHeader('content-type', 'text/plain');
            res.end('ready');
          }, next);
      });
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    readiness(),
    contentAssets('arena-church', '../../arenas/church', import.meta.url),
    contentAssets('arena-training-hall', '../../arenas/training-hall', import.meta.url),
    contentAssets('character-bishop', '../../characters/bishop', import.meta.url),
    contentAssets('character-dervish', '../../characters/dervish', import.meta.url),
    contentAssets('character-mannequin', '../../characters/mannequin', import.meta.url),
  ],
  server: {
    port: 5174,
    strictPort: true,
    // Labs are lazy routes: transform each lab component and its imports at start, not on the
    // first visit (ticket 0215: a cold server spent a test's assertion budget on it). The shell
    // entry is warmed too, since every test loads it first (ticket 0210).
    warmup: { clientFiles: [SHELL_ENTRY, LAB_COMPONENTS] },
  },
  preview: { port: 4174, strictPort: true },
});
