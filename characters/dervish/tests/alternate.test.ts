// The Dervish's alternate colours (ticket 0670): the scheme player 2 is drawn in when both players
// use this character. Measured on one reference part: its base colour multiplied by its tint (what
// the renderer draws) differs from the base in lightness, and stays clear of the renderer's
// clear colour.
import { loadCharacter } from '@mortal-doctrine/match-view';
import { describe, expect, it } from 'vitest';
import { DERVISH } from '../src/index';

type Rgb = readonly [number, number, number];
const rgb = (colour: number): Rgb => [colour >> 16, (colour >> 8) & 0xff, colour & 0xff];

function luminance(colour: Rgb): number {
  const [r = 0, g = 0, b = 0] = colour.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** The WCAG 2.x contrast ratio of two sRGB colours (as `contrast` in `e2e/canvas.ts`). */
function contrast(a: Rgb, b: Rgb): number {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}
/** What the renderer draws: the per-channel product `base * tint / 255`. */
const multiplied = (base: Rgb, tint: Rgb): Rgb => [
  Math.round((base[0] * tint[0]) / 255),
  Math.round((base[1] * tint[1]) / 255),
  Math.round((base[2] * tint[2]) / 255),
];

// The reference part: the skirt, his widest garment (attachment `skirt-left`; `skirt-right` has
// the same art and the same tint).
const REFERENCE = 'skirt-left';
// Its cream: the fill of the panel's shaded half and its folds in `art/skirt.svg` (the lit half,
// `#efe6cf`, is lighter and keeps a wider margin on both checks).
const BASE = rgb(0xd2c6a6);
/** The renderer's clear colour. */
const CLEAR = rgb(0x15131c);

describe("Dervish's alternate colours", () => {
  const { alternate } = loadCharacter(DERVISH).presentation;

  it('lists attachments, the reference part among them', () => {
    expect(Object.keys(alternate).length).toBeGreaterThan(0);
    expect(alternate).toHaveProperty(REFERENCE);
  });

  it('draws the reference part lighter or darker than its base, and clear of the background', () => {
    const drawn = multiplied(BASE, rgb(alternate[REFERENCE] ?? 0xffffff));
    expect(contrast(drawn, BASE)).toBeGreaterThanOrEqual(1.5);
    expect(contrast(drawn, CLEAR)).toBeGreaterThanOrEqual(1.5);
  });
});
