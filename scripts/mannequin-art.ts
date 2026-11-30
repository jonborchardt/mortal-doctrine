// Rasterizes the placeholder mannequin's part textures from their SVG sources
// (`scripts/mannequin-art/*.svg`) into the Studio skeleton fixture. The PNGs are committed: no
// build or CI step runs this. See docs/development.md#placeholder-mannequin-art.
// Runs directly under Node 24 type stripping: erasable syntax only.
//
// Usage: node scripts/mannequin-art.ts   (needs Playwright's Chromium: pnpm exec playwright install chromium)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HERE = import.meta.dirname;
export const SOURCES = join(HERE, 'mannequin-art');
export const FIXTURE = join(HERE, '../apps/studio/public/fixtures/skeleton');

/**
 * Texture id to its SVG source. A source is in the part's bone space at 2 px per world unit:
 * pivot at the left centre, +x along the bone, image up = bone-local +y. `flip` mirrors the
 * image top to bottom: the arms are drawn once, as the right arm, and the left arm's bone is
 * that bone turned half a circle.
 */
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

/** The manifest's texture paths, relative to `FIXTURE`. */
export function manifestTextures(): Record<string, string> {
  const manifest = JSON.parse(readFileSync(join(FIXTURE, 'manifest.json'), 'utf8')) as {
    textures: Record<string, string>;
  };
  return manifest.textures;
}

if (import.meta.main) {
  const textures = manifestTextures();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    for (const [id, { source, flip }] of Object.entries(PARTS)) {
      const path = textures[id];
      if (path === undefined) throw new Error(`Texture "${id}" is not in the skeleton manifest`);
      const svg = readFileSync(join(SOURCES, source), 'utf8');
      const drawn = flip ? svg.replace('<svg ', '<svg style="transform:scaleY(-1)" ') : svg;
      await page.setContent(`<body style="margin:0">${drawn}</body>`);
      const element = page.locator('svg');
      writeFileSync(
        join(FIXTURE, path),
        await element.screenshot({ omitBackground: true, type: 'png' }),
      );
      console.log(`${source} -> ${path}`);
    }
  } finally {
    await browser.close();
  }
}
