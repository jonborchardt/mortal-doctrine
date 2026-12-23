import { expect, type Locator, type Page } from '@playwright/test';
import type { Rgb } from './canvas';

// Checks shared by the two screens that run the combat playground: the game (`game.spec.ts`)
// and the Combat Sandbox (`studio-sandbox.spec.ts`).

// The overlay's pushbox outline colour (`BOX_COLOURS.pushbox`) on the left edge of each resting
// pushbox, halfway up, as derived in `studio-integration.spec.ts`: both screens rest on the same
// view (960 / 700 px per world unit, fighters at 240 and 720, ground on y 460).
const PUSHBOX: Rgb = [0xb8, 0xb0, 0xc8];
export const restingPushboxes = (not: boolean) =>
  [
    { x: 110, y: 378 },
    { x: 768, y: 378 },
  ].map((point) => ({ point, colour: PUSHBOX, not }));

/** The on-screen bindings: both players' keys and the pad buttons, by move name. */
export async function expectBindings(page: Page) {
  const bindings = page.getByTestId('bindings');
  await expect(bindings).toBeVisible();
  // Per row: player 1's keys, player 2's keys, the pad.
  const rows: [RegExp, string[]][] = [
    [/^Walk/, ['A / D or ← →', 'Numpad 4 / 6', 'D-pad or left stick']],
    [/^Jump/, ['W or ↑', 'Numpad 8', 'Up']],
    [/^Crouch/, ['S or ↓', 'Numpad 5', 'Down']],
    [/^Light \(low when crouching\)/, ['U', '1', 'X']],
    [/^Overhead \(jump attack in the air\)/, ['I', '2', 'Y']],
    [/^Heavy \(sweep when crouching\)/, ['O', '3', 'RB']],
    [/^Lunge/, ['J', '4', 'A']],
    [/^Launcher/, ['L', '6', 'RT']],
  ];
  for (const [name, cells] of rows) {
    await expect(bindings.getByRole('row', { name }).getByRole('cell'), String(name)).toHaveText(
      cells,
    );
  }
  await expect(bindings.getByRole('row', { name: /^Action/ }).getByRole('columnheader')).toHaveText(
    ['Action', 'Player 1', 'Player 2', 'Gamepad'],
  );
  await expect(bindings).toContainText(
    'Special: down, down-forward, forward, then the overhead button.',
  );
  await expect(bindings).toContainText('Block: hold back (away from the opponent).');
  await expect(bindings).toContainText('the first pad drives player 2, the second pad player 1');
}

interface Scrollable {
  readonly scrollY: number;
  readonly innerHeight: number;
  readonly document: { readonly documentElement: { readonly scrollHeight: number } };
}

/**
 * On a page taller than its window, ArrowDown and ArrowUp (bound keys) do not scroll: the input
 * capture cancels their default action. `frame` is the screen's simulation frame readout, read
 * to know the presses have been sampled. Call with a short viewport set before navigation.
 */
export async function expectArrowKeysDoNotScroll(page: Page, frame: Locator) {
  await expect(frame).toHaveText(/\d+/, { timeout: 30_000 });
  const metrics = await page.evaluate(() => {
    const host = globalThis as unknown as Scrollable;
    return { page: host.document.documentElement.scrollHeight, window: host.innerHeight };
  });
  expect(metrics.page).toBeGreaterThan(metrics.window);
  const frameNow = async () => Number(await frame.textContent());

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  const pressed = await frameNow();
  await expect.poll(frameNow).toBeGreaterThan(pressed + 5);
  expect(await page.evaluate(() => (globalThis as unknown as Scrollable).scrollY)).toBe(0);
}

type Span = { x: number; width: number } | null;

/**
 * `row` lies within the horizontal `bounds` and its content does not overflow it. Retried, since
 * readout text changes every frame.
 */
export async function expectFitsAcross(row: Locator, bounds: () => Span | Promise<Span>) {
  await expect
    .poll(async () => {
      const [box, outer, fits] = await Promise.all([
        row.boundingBox(),
        bounds(),
        row.evaluate((element: unknown) => {
          const { scrollWidth, clientWidth } = element as {
            scrollWidth: number;
            clientWidth: number;
          };
          return scrollWidth <= clientWidth;
        }),
      ]);
      if (!box || !outer) return null;
      return { inside: box.x >= outer.x && box.x + box.width <= outer.x + outer.width, fits };
    })
    .toEqual({ inside: true, fits: true });
}
