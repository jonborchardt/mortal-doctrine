// `pnpm balance <subcommand> [options]`: the Node entry of the balance tooling. It holds no
// logic: the command is `run` of `apps/studio/src/balance/command.ts` (where the apps compose
// content), loaded through Vite, which resolves the workspace's TypeScript sources. No config
// file and no listening port; the server is closed before the process exits.
import { resolve } from 'node:path';
import { createServer } from 'vite';

const server = await createServer({
  root: resolve(import.meta.dirname, '..'),
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { run } = (await server.ssrLoadModule('/apps/studio/src/balance/command.ts')) as {
    run: (args: readonly string[]) => { readonly exitCode: number; readonly output: string };
  };
  const { exitCode, output } = run(process.argv.slice(2));
  (exitCode === 0 ? process.stdout : process.stderr).write(`${output}\n`);
  process.exitCode = exitCode;
} finally {
  await server.close();
}
