import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIXTURE, manifestTextures, PARTS, SOURCES } from './mannequin-art';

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

describe('placeholder mannequin art', () => {
  it('has a source for every in-scope texture', () => {
    expect(Object.keys(PARTS).sort()).toEqual([...IN_SCOPE].sort());
  });

  it.each(IN_SCOPE)('%s: the committed PNG has the size its SVG source declares', (id) => {
    const svg = readFileSync(join(SOURCES, PARTS[id]!.source), 'utf8');
    const declared = /<svg[^>]*\swidth="(\d+)"\s+height="(\d+)"/.exec(svg);
    expect(declared, 'the source declares integer pixel width and height').not.toBeNull();

    const path = manifestTextures()[id];
    expect(path, 'the skeleton manifest names the texture').toEqual(expect.any(String));
    // PNG: 8 signature bytes, then the IHDR chunk (length, type, width, height).
    const png = readFileSync(join(FIXTURE, path!));
    expect(png.toString('latin1', 12, 16)).toBe('IHDR');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([
      Number(declared![1]),
      Number(declared![2]),
    ]);
  });
});
