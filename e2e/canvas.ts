import { expect, type Locator, type Page } from '@playwright/test';

// Canvas colour sampling shared by the Studio lab specs and the game's. The sampled canvas is
// the one inside the element with test id `arena` unless another is given.

export type Rgb = readonly [number, number, number];
export type Point = { readonly x: number; readonly y: number };

function luminance(colour: Rgb): number {
  const [r = 0, g = 0, b = 0] = colour.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** The WCAG 2.x contrast ratio of two sRGB colours. */
export function contrast(a: Rgb, b: Rgb): number {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

export const arenaCanvas = (page: Page) => page.getByTestId('arena').locator('canvas');

/** The few browser APIs the in-page sampler uses (e2e code is typed without the DOM lib). */
interface PixelBrowser {
  createImageBitmap(blob: Blob): Promise<{ readonly width: number; readonly height: number }>;
  OffscreenCanvas: new (
    width: number,
    height: number,
  ) => {
    getContext(type: '2d'): {
      drawImage(image: unknown, x: number, y: number): void;
      getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
    } | null;
  };
}

/** Per-channel tolerance for a colour match. */
const TOLERANCE = 24;

/**
 * Reads a screenshot of the canvas (no WebGL readback needed): the colours at logical canvas
 * points and, given `colour`, how many pixels match it.
 */
async function readCanvas(
  page: Page,
  points: readonly Point[],
  colour?: Rgb,
  canvas: Locator = arenaCanvas(page),
): Promise<{ colours: Rgb[]; count: number }> {
  const logicalWidth = Number(await canvas.getAttribute('width'));
  const png = (await canvas.screenshot()).toString('base64');
  return page.evaluate(
    async ({ png, points, logicalWidth, colour, tolerance }) => {
      const browser = globalThis as unknown as PixelBrowser;
      const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
      const bitmap = await browser.createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      // The canvas is CSS-stretched to its host, so scale logical points to screenshot pixels.
      const scale = bitmap.width / logicalWidth;
      const context = new browser.OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
      if (!context) throw new Error('No 2D context');
      context.drawImage(bitmap, 0, 0);
      const colours = points.map(({ x, y }): [number, number, number] => {
        const [r = 0, g = 0, b = 0] = context.getImageData(
          Math.round(x * scale),
          Math.round(y * scale),
          1,
          1,
        ).data;
        return [r, g, b];
      });
      let count = 0;
      if (colour) {
        const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
        for (let i = 0; i < data.length; i += 4) {
          const near = [0, 1, 2].every(
            (channel) => Math.abs((data[i + channel] ?? 0) - (colour[channel] ?? 0)) <= tolerance,
          );
          if (near) count++;
        }
      }
      return { colours, count };
    },
    { png, points, logicalWidth, colour, tolerance: TOLERANCE },
  );
}

/** Number of pixels of `canvas` (default the arena's) within the colour tolerance of `colour`. */
export async function countPixels(page: Page, colour: Rgb, canvas?: Locator): Promise<number> {
  return (await readCanvas(page, [], colour, canvas)).count;
}

/** The colours at logical canvas points, read once (for a canvas that is not changing). */
export async function sampleColours(page: Page, points: readonly Point[]): Promise<Rgb[]> {
  return (await readCanvas(page, points)).colours;
}

/**
 * Budget for the whole colour poll. One sample (attribute read, element screenshot with its
 * stability wait, PNG sent into the page and decoded there) took over 5 s on a starved runner
 * (ticket 0232: orch run 467, 3 workers on SwiftShader), so the default 5 s `expect` budget ended
 * before the first sample returned. 15 s covers several such samples and leaves the two-load
 * game test (about 15 s per cold load there) inside its 30 s test timeout in passing runs.
 */
export const COLOUR_POLL_TIMEOUT_MS = 15_000;

const near = (actual: Rgb, expected: Rgb) =>
  actual.every((channel, index) => Math.abs(channel - (expected[index] ?? 0)) <= TOLERANCE);

/** Polls until every point has (or, with `not`, lacks) its colour. */
export async function expectColours(
  page: Page,
  checks: readonly { point: Point; colour: Rgb; not?: boolean }[],
) {
  await expect
    .poll(
      async () => {
        const { colours } = await readCanvas(
          page,
          checks.map(({ point }) => point),
        );
        return checks.map(
          ({ colour, not = false }, index) => near(colours[index] ?? [0, 0, 0], colour) !== not,
        );
      },
      { timeout: COLOUR_POLL_TIMEOUT_MS },
    )
    .toEqual(checks.map(() => true));
}

/** Top edge of the element, in page pixels. */
const top = async (locator: Locator) => (await locator.boundingBox())?.y ?? Number.NaN;

/**
 * The bone view (test id `boneView`) and the rendered view each sit in a figure whose caption
 * ("Bone view …", "Rendered view …") is above the panel; the canvas fills the arena host's
 * content box (padding-free), and the host keeps that height without its canvas. Removes the canvas: call last.
 */
export async function expectCaptionedViews(page: Page, boneView: string) {
  const main = page.getByRole('main');
  const views = [
    { caption: /^Bone view/, testId: boneView },
    { caption: /^Rendered view/, testId: 'arena' },
  ];
  for (const { caption, testId } of views) {
    const figure = main.getByRole('figure', { name: caption });
    const panel = figure.getByTestId(testId);
    await expect(figure.locator('figcaption')).toBeVisible();
    await expect(panel).toBeVisible();
    expect(await top(figure.locator('figcaption'))).toBeLessThan(await top(panel));
  }

  const arena = page.getByTestId('arena');
  await expect(arenaCanvas(page)).toBeVisible();
  // Border box less the borders: the content-box height, unrounded (`clientHeight` is whole).
  const sizes = async () => {
    const [host, canvas, borders] = await Promise.all([
      arena.boundingBox(),
      arenaCanvas(page).count(),
      arena.evaluate((element: unknown) => {
        const style = (
          globalThis as unknown as {
            getComputedStyle(element: unknown): {
              borderTopWidth: string;
              borderBottomWidth: string;
            };
          }
        ).getComputedStyle(element);
        return parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
      }),
    ]);
    return {
      host: (host?.height ?? Number.NaN) - borders,
      canvas: canvas === 0 ? null : ((await arenaCanvas(page).boundingBox())?.height ?? null),
    };
  };
  const attached = await sizes();
  expect(attached.canvas).not.toBeNull();
  expect(Math.abs((attached.canvas ?? 0) - attached.host)).toBeLessThanOrEqual(0.5);

  await arenaCanvas(page).evaluate((canvas: unknown) => (canvas as { remove(): void }).remove());
  const detached = await sizes();
  expect(detached.canvas).toBeNull();
  expect(Math.abs(detached.host - attached.host)).toBeLessThanOrEqual(1);
}
