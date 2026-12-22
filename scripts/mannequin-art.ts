// Rasterizes the placeholder mannequin's part textures from their SVG sources
// (`scripts/mannequin-art/*.svg`) into the Studio skeleton fixture and the mannequin character
// package's assets, each at the path its own manifest names. The PNGs are committed: no
// build or CI step runs this. See docs/development.md#placeholder-mannequin-art.
// Runs directly under Node 24 type stripping: erasable syntax only.
//
// Usage: node scripts/mannequin-art.ts   (needs Playwright's Chromium: pnpm exec playwright install chromium)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HERE = import.meta.dirname;
export const SOURCES = join(HERE, 'mannequin-art');
export const FIXTURE = join(HERE, '../apps/studio/public/fixtures/skeleton');
export const PACKAGE_ASSETS = join(HERE, '../characters/mannequin/assets');

/** Texture id to its SVG source. `flip`: the left arm is the right arm's source mirrored top to bottom. */
export const PARTS: Readonly<Record<string, { readonly source: string; readonly flip?: true }>> = {
  'body-plain': { source: 'body-plain.svg' },
  'face-neutral': { source: 'face-neutral.svg' },
  'face-angry': { source: 'face-angry.svg' },
  staff: { source: 'staff.svg' },
  'hips-plain': { source: 'hips-plain.svg' },
  'pelvis-plain': { source: 'pelvis-plain.svg' },
  'thigh-left-plain': { source: 'thigh.svg' },
  'thigh-right-plain': { source: 'thigh.svg' },
  'shin-left-plain': { source: 'shin.svg' },
  'shin-right-plain': { source: 'shin.svg' },
  'upper-arm-left-plain': { source: 'upper-arm.svg', flip: true },
  'upper-arm-right-plain': { source: 'upper-arm.svg' },
  'forearm-left-plain': { source: 'forearm.svg', flip: true },
  'forearm-right-plain': { source: 'forearm.svg' },
};

/** The texture paths of the manifest in `dir` (`FIXTURE` or `PACKAGE_ASSETS`), relative to it. */
export function manifestTextures(dir = FIXTURE): Record<string, string> {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as {
    textures: Record<string, string>;
  };
  return manifest.textures;
}

if (import.meta.main) {
  // Resolve every output path before drawing: a missing texture id writes nothing.
  const outputs = new Map<string, string[]>();
  for (const dir of [FIXTURE, PACKAGE_ASSETS]) {
    const textures = manifestTextures(dir);
    for (const id of Object.keys(PARTS)) {
      const path = textures[id];
      if (path === undefined) throw new Error(`Texture "${id}" is not in ${dir}/manifest.json`);
      outputs.set(id, [...(outputs.get(id) ?? []), join(dir, path)]);
    }
  }
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    for (const [id, { source, flip }] of Object.entries(PARTS)) {
      const svg = readFileSync(join(SOURCES, source), 'utf8');
      const drawn = flip ? svg.replace('<svg ', '<svg style="transform:scaleY(-1)" ') : svg;
      await page.setContent(`<body style="margin:0">${drawn}</body>`);
      const png = await page.locator('svg').screenshot({ omitBackground: true, type: 'png' });
      for (const path of outputs.get(id) ?? []) {
        writeFileSync(path, png);
        console.log(`${source} -> ${path}`);
      }
    }
  } finally {
    await browser.close();
  }
}
