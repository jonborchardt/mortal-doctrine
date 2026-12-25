// Rasterizes a content package's SVG sources (`<package>/art/*.svg`) into the PNG textures its
// manifest names (`<package>/assets/manifest.json`), as the part list `<package>/art/parts.json`
// maps them. The PNGs are committed: no build or CI step runs this. See docs/development.md#content-art.
// Runs directly under Node 24 type stripping: erasable syntax only.
//
// Usage: node scripts/content-art.ts <package folder>   e.g. characters/<id>
// (needs Playwright's Chromium: pnpm exec playwright install chromium)
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** One manifest texture: its SVG source and output PNG, or both `null` when committed by hand. */
export interface PlannedTexture {
  readonly id: string;
  readonly source: string | null;
  readonly output: string | null;
  readonly flip: boolean;
}

type PartList = Record<string, { source: string | null; flip?: boolean }>;

function readJson(path: string): unknown {
  if (!existsSync(path)) throw new Error(`Missing ${path}`);
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`Invalid JSON in ${path}: ${(error as Error).message}`, { cause: error });
  }
}

/** Writes one PNG, creating its parent folders first. */
export function writeTexture(output: string, png: Uint8Array): void {
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, png);
}

/**
 * Checks the package's part list against its manifest and its `art/` folder and returns one
 * entry per manifest texture. Throws, naming the texture id or file, on a missing or unlisted source.
 */
export function planContentArt(packageDir: string): PlannedTexture[] {
  const dir = resolve(packageDir);
  const assets = join(dir, 'assets');
  const art = join(dir, 'art');
  const manifestPath = join(assets, 'manifest.json');
  const partsPath = join(art, 'parts.json');
  const { textures } = readJson(manifestPath) as { textures: Record<string, string> };
  const parts = readJson(partsPath) as PartList;

  const plan: PlannedTexture[] = [];
  for (const [id, path] of Object.entries(textures)) {
    const part = parts[id];
    if (part === undefined) {
      throw new Error(`Texture "${id}" of ${manifestPath} has no entry in ${partsPath}`);
    }
    if (typeof part.source !== 'string' && part.source !== null) {
      throw new Error(`Texture "${id}" in ${partsPath}: source must be a file name or null`);
    }
    if (part.source === null) {
      plan.push({ id, source: null, output: null, flip: false });
      continue;
    }
    const source = join(art, part.source);
    if (!existsSync(source)) {
      throw new Error(`Texture "${id}" in ${partsPath}: source ${part.source} does not exist`);
    }
    plan.push({ id, source, output: join(assets, path), flip: part.flip === true });
  }
  for (const id of Object.keys(parts)) {
    if (!(id in textures)) {
      throw new Error(`Texture "${id}" in ${partsPath} is not in ${manifestPath}`);
    }
  }
  const used = new Set(Object.values(parts).map((part) => part.source));
  for (const file of readdirSync(art)) {
    if (file.endsWith('.svg') && !used.has(file)) {
      throw new Error(`Source ${file} in ${art} is used by no entry of ${partsPath}`);
    }
  }
  return plan;
}

if (import.meta.main) {
  const packageDir = process.argv[2];
  if (packageDir === undefined) {
    console.error('Usage: node scripts/content-art.ts <package folder>   e.g. characters/<id>');
    process.exit(1);
  }
  // Validate everything before drawing: a failure writes nothing.
  const plan = planContentArt(packageDir);
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    for (const { source, output, flip } of plan) {
      if (source === null || output === null) continue;
      const svg = readFileSync(source, 'utf8');
      const drawn = flip ? svg.replace('<svg ', '<svg style="transform:scaleY(-1)" ') : svg;
      await page.setContent(`<body style="margin:0">${drawn}</body>`);
      const png = await page.locator('svg').screenshot({ omitBackground: true, type: 'png' });
      writeTexture(output, png);
      console.log(`${source} -> ${output}`);
    }
  } finally {
    await browser.close();
  }
}
