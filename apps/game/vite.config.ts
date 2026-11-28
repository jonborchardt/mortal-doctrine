import { cpSync, createReadStream, existsSync, statSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const CONTENT_TYPES: Record<string, string> = {
  '.json': 'application/json',
  '.png': 'image/png',
};

/**
 * Serves a content package's `assets/` directory unmodified at `/content/<name>/` on this app's
 * origin: a dev-server middleware, and a copy into `dist/content/<name>/` at build. ADR 0008.
 */
function contentAssets(name: string, packageDir: string): Plugin {
  const assets = fileURLToPath(new URL(`${packageDir}/assets`, import.meta.url));
  const prefix = `/content/${name}/`;
  let outDir = '';
  const checkAssets = () => {
    if (!existsSync(join(assets, 'manifest.json'))) {
      throw new Error(`content assets: no manifest.json in ${assets}`);
    }
  };
  return {
    name: 'mortal-doctrine-content-assets',
    configResolved(config) {
      checkAssets();
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? '').split('?')[0] ?? '');
        if (!path.startsWith(prefix)) return next();
        const file = resolve(assets, path.slice(prefix.length));
        // Never serve anything outside the assets directory (`..` traversal).
        const inside = relative(assets, file);
        const outside = inside.startsWith('..') || isAbsolute(inside);
        if (outside || !existsSync(file) || !statSync(file).isFile()) {
          res.statusCode = 404;
          return res.end();
        }
        res.setHeader('Content-Type', CONTENT_TYPES[extname(file)] ?? 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
    writeBundle() {
      checkAssets();
      cpSync(assets, join(outDir, 'content', name), { recursive: true });
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    contentAssets('arena-training-hall', '../../arenas/training-hall'),
  ],
  // The mannequin skeleton textures are the Studio fixtures, served from this app's own origin
  // without copying them (until a character package exists).
  publicDir: '../studio/public',
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
