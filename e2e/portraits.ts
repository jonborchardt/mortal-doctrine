import { expect, type Page } from '@playwright/test';
import { countPixels, type Rgb } from './canvas';

// The game's character select draws a portrait per fighter (`apps/game/src/portrait.ts`).
// Each is drawn once it shows the flat fill of the fighter's largest garment: the Bishop's
// robe's plum and the Dervish's jacket's teal, the colours `studio-sandbox.spec.ts` reads.
const DRAWN: readonly (readonly [id: string, colour: Rgb])[] = [
  ['bishop', [0x6b, 0x2f, 0x6f]],
  ['dervish', [0x1f, 0x6f, 0x78]],
];

/** The portrait canvas of fighter `id` on the select screen. */
export const portraitCanvas = (page: Page, id: string) =>
  page.getByTestId(`portrait-${id}`).locator('canvas');

/** Waits until both portraits are drawn: each canvas shows its fighter's garment colour. */
export async function expectPortraitsDrawn(page: Page) {
  for (const [id, colour] of DRAWN) {
    await expect(portraitCanvas(page, id)).toHaveCount(1, { timeout: 30_000 });
    await expect
      .poll(() => countPixels(page, colour, portraitCanvas(page, id)), {
        message: `${id} portrait`,
        timeout: 30_000,
      })
      .toBeGreaterThan(100);
  }
}
