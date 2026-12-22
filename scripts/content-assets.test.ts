import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { build, createServer, type ViteDevServer } from 'vite';
import { contentAssets } from './content-assets';

// ADR 0008. A real Vite dev server on a free port, serving a fixture package written into a
// uniquely named temporary directory.
const SECRET = 'outside-the-assets-directory';
const MANIFEST = '{"schemaVersion":1,"textures":{"dot":"textures/dot@2x.png"}}';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

let tmp: string;
let configUrl: string;
let server: ViteDevServer;

/** A raw request: `node:http` sends the path as written, where `fetch` would normalise it. */
function get(path: string): Promise<{ status: number; type: string | undefined; body: Buffer }> {
  const { port } = server.httpServer?.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () =>
        resolve({
          status: res.statusCode ?? 0,
          type: res.headers['content-type'],
          body: Buffer.concat(chunks),
        }),
      );
    })
      .on('error', reject)
      .end();
  });
}

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'content-assets-test-'));
  configUrl = pathToFileURL(join(tmp, 'vite.config.ts')).href;
  mkdirSync(join(tmp, 'pkg/assets/textures'), { recursive: true });
  mkdirSync(join(tmp, 'empty/assets'), { recursive: true });
  writeFileSync(join(tmp, 'pkg/assets/manifest.json'), MANIFEST);
  writeFileSync(join(tmp, 'pkg/assets/textures/dot@2x.png'), PNG);
  writeFileSync(join(tmp, 'pkg/secret.txt'), SECRET);
  writeFileSync(join(tmp, 'index.html'), '<!doctype html><title>fixture</title>');
  server = await createServer({
    root: tmp,
    configFile: false,
    cacheDir: join(tmp, '.vite'),
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0, strictPort: false, ws: false },
    optimizeDeps: { noDiscovery: true },
    plugins: [contentAssets('fixture', './pkg', configUrl)],
  });
  await server.listen();
});

afterAll(async () => {
  await server?.close();
  rmSync(tmp, { recursive: true, force: true });
  expect(server.httpServer?.listening).toBe(false);
  expect(existsSync(tmp)).toBe(false);
});

it('fails with an error naming the directory when it has no manifest.json', async () => {
  const plugins = [contentAssets('empty', './empty', configUrl)];
  await expect(
    createServer({ root: tmp, configFile: false, logLevel: 'silent', plugins }),
  ).rejects.toThrow(`no manifest.json in ${join(tmp, 'empty', 'assets')}`);
});

it('serves the files of the directory with their content type', async () => {
  const manifest = await get('/content/fixture/manifest.json?v=1');
  expect(manifest.status).toBe(200);
  expect(manifest.type).toBe('application/json');
  expect(manifest.body.toString()).toBe(MANIFEST);

  const texture = await get('/content/fixture/textures/dot%402x.png');
  expect(texture.status).toBe(200);
  expect(texture.type).toBe('image/png');
  expect(texture.body.equals(PNG)).toBe(true);
});

it('answers 404, with none of the file, for a path that decodes to outside the directory', async () => {
  const outside = join(tmp, 'pkg/secret.txt');
  const paths = [
    '/content/fixture/..%2fsecret.txt', // encoded slash: survives URL normalisation
    '/content/fixture/..%5csecret.txt',
    '/content/fixture/textures%2f..%2f..%2fsecret.txt',
    `/content/fixture/${encodeURIComponent(outside)}`, // absolute path
  ];
  for (const path of paths) {
    const response = await get(path);
    expect(response.status, path).toBe(404);
    expect(response.body.toString(), path).toBe('');
  }
});

it('answers 404 for a malformed percent escape, a directory and a missing file', async () => {
  for (const path of ['%E0%A4%A', 'textures', 'textures/', '', 'missing.png']) {
    const response = await get(`/content/fixture/${path}`);
    expect(response.status, path).toBe(404);
    expect(response.body.toString(), path).toBe('');
  }
});

it('passes on a URL outside the prefix', async () => {
  // Answered by Vite (the fixture index.html), not by the plugin's bodiless 404.
  for (const path of ['/', '/content/other/manifest.json']) {
    const response = await get(path);
    expect(response.type, path).toMatch(/^text\/html/);
    expect(response.body.toString(), path).toContain('<title>fixture</title>');
  }
});

it('copies the directory to <outDir>/content/<name>/ at build', async () => {
  const outDir = join(tmp, 'dist');
  await build({
    root: tmp,
    configFile: false,
    logLevel: 'silent',
    build: { outDir },
    plugins: [contentAssets('fixture', './pkg', configUrl)],
  });
  expect(readFileSync(join(outDir, 'content/fixture/manifest.json'), 'utf8')).toBe(MANIFEST);
  expect(readFileSync(join(outDir, 'content/fixture/textures/dot@2x.png')).equals(PNG)).toBe(true);
  expect(existsSync(join(outDir, 'content/fixture/secret.txt'))).toBe(false);
});
