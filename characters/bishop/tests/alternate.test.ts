// The Bishop's alternate colours (ticket 0670): the scheme player 2 is drawn in when both players
// use this character. Measured on one reference part: its base colour multiplied by its tint (what
// the renderer draws) differs from the base in lightness, and stays clear of the renderer's
// clear colour. And (ticket 0660) his lilac and gold effect colours against the placeholder arena.
import { loadCharacter } from '@mortal-doctrine/match-view';
import { describe, expect, it } from 'vitest';
import { BISHOP } from '../src/index';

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

// The reference part: the mitre, his tall cap (attachment `mitre`). The robe's plum is too dark
// to differ from itself by 1.5 and still stand 1.5 clear of the clear colour.
const REFERENCE = 'mitre';
// Its dominant colour: the cap's cream base fill in `art/mitre.svg`.
const BASE = rgb(0xfbf5e0);
/** The renderer's clear colour. */
const CLEAR = rgb(0x15131c);

describe("Bishop's alternate colours", () => {
  const { alternate } = loadCharacter(BISHOP).presentation;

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

// Ticket 0660: the colours of his flashes against the placeholder arena's blocks and its sky.
describe("Bishop's effect colours on the placeholder arena", () => {
  const { effects } = loadCharacter(BISHOP).presentation;
  const colourOf = (id: string) => rgb(effects.find((effect) => effect.id === id)!.colour);
  const PURPLE = rgb(0x6e50a0);
  const GREEN = rgb(0x3c966e);

  it('draws the Old Testament flash in a lilac 3:1 clear of the purple block and the sky', () => {
    const lilac = colourOf('bishop/turn-old');
    expect(contrast(lilac, PURPLE)).toBeGreaterThanOrEqual(3);
    expect(contrast(lilac, CLEAR)).toBeGreaterThanOrEqual(3);
    expect(contrast(lilac, GREEN)).toBeGreaterThanOrEqual(1.1);
    const [red, green, blue] = lilac;
    expect(Math.min(red, blue)).toBeGreaterThan(green);
  });

  it('draws his gold 2.75:1 clear of the green block, 3:1 of the purple block and the sky', () => {
    const gold = colourOf('bishop/hit-glint');
    expect(contrast(gold, GREEN)).toBeGreaterThanOrEqual(2.75);
    expect(contrast(gold, PURPLE)).toBeGreaterThanOrEqual(3);
    expect(contrast(gold, CLEAR)).toBeGreaterThanOrEqual(3);
    const [red, green, blue] = gold;
    expect(red).toBeGreaterThanOrEqual(green);
    expect(green).toBeGreaterThan(blue);
    // Clearly yellower than the cream of his collar (blue 0xe0).
    expect(blue).toBeLessThanOrEqual(0x90);
    for (const id of [
      'collection-call',
      'purse-toss',
      'coin-burst',
      'appeal-flash',
      'appeal-burst',
    ]) {
      expect(colourOf(`bishop/${id}`), id).toEqual(gold);
    }
  });
});
