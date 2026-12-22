import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIXTURE, manifestTextures, PACKAGE_ASSETS, PARTS, SOURCES } from './mannequin-art';

// Every texture the placeholder match draws (ticket 0319).
const IN_SCOPE = [
  'body-plain',
  'face-neutral',
  'face-angry',
  'staff',
  'hips-plain',
  'pelvis-plain',
  'thigh-left-plain',
  'thigh-right-plain',
  'shin-left-plain',
  'shin-right-plain',
  'upper-arm-left-plain',
  'upper-arm-right-plain',
  'forearm-left-plain',
  'forearm-right-plain',
];

/** The pixel width and height of a PNG: 8 signature bytes, then the IHDR chunk (length, type, width, height). */
function pngSize(png: Buffer): number[] {
  expect(png.toString('latin1', 12, 16)).toBe('IHDR');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

/** The committed PNG of texture `id` in the manifest directory `dir`. */
function pngOf(dir: string, id: string): Buffer {
  const path = manifestTextures(dir)[id];
  expect(path, `${dir}/manifest.json names the texture`).toBeDefined();
  return readFileSync(join(dir, path!));
}

describe('placeholder mannequin art', () => {
  it.each(IN_SCOPE)('%s: the committed PNGs have the size its SVG source declares', (id) => {
    expect(PARTS, 'the texture has a source').toHaveProperty([id]);
    const svg = readFileSync(join(SOURCES, PARTS[id]!.source), 'utf8');
    const declared = /<svg[^>]*\swidth="(\d+)"\s+height="(\d+)"/.exec(svg);
    expect(declared, 'the source declares integer pixel width and height').not.toBeNull();
    const size = [Number(declared![1]), Number(declared![2])];

    expect(pngSize(pngOf(FIXTURE, id)), 'the Studio fixture PNG').toEqual(size);
    expect(pngSize(pngOf(PACKAGE_ASSETS, id)), 'the character package PNG').toEqual(size);
  });

  it.each(IN_SCOPE)('%s: the character package PNG is the Studio fixture PNG', (id) => {
    expect(pngOf(PACKAGE_ASSETS, id).equals(pngOf(FIXTURE, id))).toBe(true);
  });
});
