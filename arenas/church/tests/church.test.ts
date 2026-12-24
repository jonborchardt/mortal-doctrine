/// <reference types="node" />
// Content-layer test: reads the package's own asset files (Node only here; `src/` stays Node-free).
import { existsSync, readFileSync } from 'node:fs';
import { parallaxToScreen, parseArena } from '@mortal-doctrine/arena';
import { FIXTURE_CAMERA_CONFIG } from '@mortal-doctrine/camera/testing';
import { arenaRulesSchema } from '@mortal-doctrine/movement';
import { parseTextureManifest } from '@mortal-doctrine/renderer';
import { createInitialState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { CHURCH } from '../src/index';

const { rules, arena } = CHURCH;
const manifestUrl = new URL('../assets/manifest.json', import.meta.url);
const urls = parseTextureManifest(JSON.parse(readFileSync(manifestUrl, 'utf8')), manifestUrl.href);
const parts = JSON.parse(
  readFileSync(new URL('../art/parts.json', import.meta.url), 'utf8'),
) as Record<string, { source: string }>;

/** The pixel width and height of a texture's PNG, from its IHDR chunk. */
function pngSize(texture: string): [number, number] {
  const png = readFileSync(new URL(urls[texture] ?? ''));
  expect(png.toString('latin1', 12, 16)).toBe('IHDR');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

describe('church arena', () => {
  it('has rules and presentation data that pass their schemas unchanged', () => {
    expect(arenaRulesSchema.parse(rules)).toEqual(rules);
    expect(parseArena(structuredClone(arena))).toEqual(arena);
    expect(arena.id).toBe('church');
  });

  it('has visual bounds that contain the gameplay range and are centred on it', () => {
    const { left, right } = arena.visualBounds;
    expect(left).toBeLessThanOrEqual(0);
    expect(right).toBeGreaterThanOrEqual(rules.width);
    // The parallax reference is the centre of the gameplay arena.
    expect((left + right) / 2).toBe(rules.width / 2);
  });

  it('has a front-most gameplay-plane layer, so the drawn floor moves with the fighters', () => {
    expect(arena.layers.at(-1)?.parallax).toBe(1);
  });

  it('creates a match with its own rules', () => {
    expect(createInitialState({ arena: rules }).arena).toEqual(rules);
  });

  it('names only manifest textures, and every manifest path exists', () => {
    const used = arena.layers.flatMap((layer) => layer.images.map((image) => image.texture));
    expect(Object.keys(urls)).toEqual(expect.arrayContaining([...new Set(used)]));
    for (const url of Object.values(urls)) {
      expect(url.startsWith(new URL('../assets/', import.meta.url).href)).toBe(true);
      expect(existsSync(new URL(url)), url).toBe(true);
    }
  });

  it.each(Object.keys(urls))('%s: the PNG has the size its SVG declares, at most 4096', (id) => {
    const svg = readFileSync(new URL(`../art/${parts[id]?.source}`, import.meta.url), 'utf8');
    const declared = /<svg[^>]*\swidth="(\d+)"\s+height="(\d+)"/.exec(svg);
    expect(declared, 'the source declares integer pixel width and height').not.toBeNull();
    const size = pngSize(id);
    expect(size).toEqual([Number(declared?.[1]), Number(declared?.[2])]);
    expect(Math.max(...size)).toBeLessThanOrEqual(4096);
  });

  // The back wall covers the view above the ground line and the floor covers it below, at the
  // closest and the widest zoom, for every camera centre the bounds allow.
  const { viewport, groundMargin, minVisibleWidth, maxVisibleWidth } = FIXTURE_CAMERA_CONFIG;
  const groundY = viewport.height - groundMargin;
  /** A layer's first image, which is its cover image, with its right and top edges. */
  function cover(layer: (typeof arena.layers)[number] | undefined) {
    const image = layer?.images[0];
    if (!layer || !image) throw new Error('The wall and floor layers start with their cover image');
    // `@2x` art: 2 px per world unit, 100 sub-units per world unit.
    const [width, height] = pngSize(image.texture).map((px) => (px / 2) * 100) as [number, number];
    return { parallax: layer.parallax, ...image, right: image.x + width, top: image.y + height };
  }
  type Cover = ReturnType<typeof cover>;
  const wall = cover(arena.layers[0]);
  const floor = cover(arena.layers.at(-1));

  it.each([minVisibleWidth, maxVisibleWidth])(
    'covers the %i sub-unit wide view with the wall and the floor at every camera centre',
    (visible) => {
      const { left, right } = arena.visualBounds;
      const scale = (viewport.width * 100) / visible;
      const first = left + visible / 2;
      const last = right - visible / 2;
      const steps = 56;
      for (let step = 0; step <= steps; step++) {
        const centre = first + ((last - first) * step) / steps;
        const view = {
          scale,
          originX: (-(centre - visible / 2) * scale) / 100,
          originY: groundY,
        };
        const at = (cover: Cover, x: number, y: number) =>
          parallaxToScreen(view, viewport.width, arena, cover.parallax, x, y);

        const wallMin = at(wall, wall.x, wall.top);
        const wallMax = at(wall, wall.right, wall.y);
        expect(wallMin.x, `wall left, centre ${centre}`).toBeLessThanOrEqual(0);
        expect(wallMin.y, `wall top, centre ${centre}`).toBeLessThanOrEqual(0);
        expect(wallMax.x, `wall right, centre ${centre}`).toBeGreaterThanOrEqual(viewport.width);
        expect(wallMax.y, `wall bottom, centre ${centre}`).toBeGreaterThanOrEqual(groundY);

        const floorMin = at(floor, floor.x, floor.top);
        const floorMax = at(floor, floor.right, floor.y);
        expect(floorMin.x, `floor left, centre ${centre}`).toBeLessThanOrEqual(0);
        expect(floorMin.y, `floor top, centre ${centre}`).toBeLessThanOrEqual(groundY);
        expect(floorMax.x, `floor right, centre ${centre}`).toBeGreaterThanOrEqual(viewport.width);
        expect(floorMax.y, `floor bottom, centre ${centre}`).toBeGreaterThanOrEqual(
          viewport.height,
        );
      }
    },
  );
});
