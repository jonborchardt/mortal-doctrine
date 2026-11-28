import { globSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const LAB_COMPONENTS = './src/labs/*/*Lab.tsx';

// Dev only: answers once every lab component is transformed and the server is idle, so the e2e
// `webServer` probe starts Studio tests after the cold-start cost, not inside an assertion
// (ticket 0208).
const READY_PATH = '/__studio-ready';

function readiness(): Plugin {
  return {
    name: 'studio-readiness',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(READY_PATH, (_req, res, next) => {
        const urls = globSync(LAB_COMPONENTS, { cwd: server.config.root }).map(
          (file) => `/${file.replaceAll('\\', '/')}`,
        );
        Promise.all(urls.map((url) => server.warmupRequest(url)))
          .then(() => server.waitForRequestsIdle())
          .then(() => {
            res.setHeader('content-type', 'text/plain');
            res.end('ready');
          }, next);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), readiness()],
  server: {
    port: 5174,
    strictPort: true,
    // Labs are lazy routes: transform each lab component and its imports at start, not on the
    // first visit (ticket 0215: a cold server spent a test's assertion budget on it).
    warmup: { clientFiles: [LAB_COMPONENTS] },
  },
  preview: { port: 4174, strictPort: true },
});
