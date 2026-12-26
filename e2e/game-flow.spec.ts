import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { expectPortraitsDrawn } from './portraits';

// The game's flow for two players on one machine (ticket 0583): title → character select →
// match → result → rematch or back to select, without `?debug`, once on the keyboard and once
// on gamepads alone; no mouse. The match is a real one (`DEFAULT_MATCH_RULES`: first to two
// rounds, 90-frame intro, 180-frame round end), so a scripted fight takes tens of seconds.
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const FIGHT = { timeout: 120_000, intervals: [50] };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const canvas = (page: Page) => page.getByTestId('arena').locator('canvas');
/** The match screen's announcement text (the HUD's, for screen readers). */
const announcement = (page: Page) => page.getByRole('status');

/** The axe violations on the whole page, as `rule: target html summary` lines. */
async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return found.flatMap(({ id, nodes }) =>
    nodes.map(
      ({ target, html, failureSummary }) => `${id}: ${target.join(' ')} ${html} ${failureSummary}`,
    ),
  );
}

/** `control` has focus and draws a visible focus outline. */
async function expectFocusRing(control: Locator) {
  await expect(control).toBeFocused();
  await expect(control).not.toHaveCSS('outline-style', 'none');
  await expect(control).toHaveCSS('outline-width', '2px');
}

/** A picked character shows by a check mark and a ring, not by its fill colour alone. */
async function expectPressedCue(pick: Locator) {
  await expect(pick).toHaveAttribute('aria-pressed', 'true');
  await expect(pick).toContainText('✓');
  await expect(pick).not.toHaveCSS('box-shadow', 'none');
}

/** Full-page screenshots at 1280 and at 375 px wide; at 375 the page does not scroll across. */
async function screenshots(page: Page, testInfo: TestInfo, screen: string) {
  const { height } = page.viewportSize() ?? { height: 720 };
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() =>
        page.evaluate(() => {
          const { scrollWidth, clientWidth } = (
            globalThis as unknown as {
              document: { documentElement: { scrollWidth: number; clientWidth: number } };
            }
          ).document.documentElement;
          return scrollWidth <= clientWidth;
        }),
      )
      .toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`game-${screen}-${width}.png`),
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 1280, height });
}

/**
 * Player 1 presses the heavy at most this often (wall clock, not polls): longer than the heavy's
 * 31 frames, so the polls between are neutral frames he walks on, however slow a poll is.
 */
const HEAVY_GAP_MS = 2000;

// This file is typechecked without DOM: what the announcement recorder uses of the page.
interface Announcer {
  __announced: string[];
  __recorder?: { disconnect: () => void };
  document: { body: unknown; querySelector: (s: string) => { textContent: string | null } | null };
  MutationObserver: new (callback: () => void) => {
    observe: (target: unknown, options: object) => void;
    disconnect: () => void;
  };
}

/**
 * Records in the page every text the announcement shows from now on: `KO` shows for 90 frames
 * only, which a slow poll can step over.
 */
async function recordAnnouncements(page: Page) {
  await page.evaluate(() => {
    const host = globalThis as unknown as Announcer;
    host.__recorder?.disconnect();
    host.__announced = [];
    const recorder = new host.MutationObserver(() => {
      const text = host.document.querySelector('[role="status"]')?.textContent ?? '';
      if (host.__announced[host.__announced.length - 1] !== text) host.__announced.push(text);
    });
    recorder.observe(host.document.body, { childList: true, characterData: true, subtree: true });
    host.__recorder = recorder;
  });
}

/**
 * Player 1 walks in and presses the heavy once every `HEAVY_GAP_MS` until the announcement has
 * shown `KO`; see docs/testing.md (tickets 0654, 0671).
 */
async function knockOut(page: Page, walk: () => Promise<void>, heavy: () => Promise<void>) {
  await recordAnnouncements(page);
  let pressed = Date.now();
  await expect
    .poll(async () => {
      if (Date.now() - pressed >= HEAVY_GAP_MS) {
        pressed = Date.now();
        await heavy();
      } else {
        await walk();
      }
      return page.evaluate(() => (globalThis as unknown as Announcer).__announced);
    }, FIGHT)
    .toContain('KO');
}

/**
 * Player 1 (the Bishop) walks in holding D and presses the heavy (O) with D released for that
 * poll: forward + heavy is his overhead.
 */
async function knockOutOnKeys(page: Page) {
  let held = false;
  await knockOut(
    page,
    async () => {
      if (!held) await page.keyboard.down('KeyD');
      held = true;
    },
    async () => {
      await page.keyboard.up('KeyD');
      held = false;
      await page.keyboard.press('KeyO');
    },
  );
  await page.keyboard.up('KeyD');
}

/** In round 1, player 1 wins two rounds by KO. */
async function playToResult(page: Page, knockOut: (page: Page) => Promise<void>) {
  await knockOut(page);
  await expect(announcement(page)).toHaveText('Round 2', { timeout: 30_000 });
  await knockOut(page);
  await expect(heading(page, 'Player 1 wins')).toBeVisible({ timeout: 30_000 });
}

test('two players play a match through the flow on the keyboard, rematch and go back to select', async ({
  page,
}, testInfo) => {
  test.setTimeout(400_000);
  await page.goto('/');

  // Title: Start has focus; Enter (native) starts.
  await expect(heading(page, 'Mortal Doctrine')).toBeVisible();
  await expectFocusRing(button(page, 'Start'));
  await expect(page.getByTestId('bindings')).toBeVisible();
  expect(await violations(page)).toEqual([]);
  // At 375 every binding stacks under its action: player 2's and the pad's are on screen whole,
  // with no scrolling, and the stacked controls are clean too.
  await page.setViewportSize({ width: 375, height: page.viewportSize()?.height ?? 720 });
  const walk = page.getByTestId('bindings').getByRole('listitem').filter({ hasText: /^Walk/ });
  await expect(walk.getByText('Numpad 4 / 6', { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(walk.getByText('D-pad or left stick', { exact: true })).toBeInViewport({ ratio: 1 });
  expect(await violations(page)).toEqual([]);
  await screenshots(page, testInfo, 'title');
  await page.keyboard.press('Enter');

  // Select: player 1's pick has focus; each player confirms with an attack key of their own.
  await expect(heading(page, 'Character select')).toBeVisible();
  const player1 = page.getByRole('region', { name: 'Player 1' });
  const player2 = page.getByRole('region', { name: 'Player 2' });
  await expectFocusRing(button(page, 'Player 1: The Bishop'));
  await expectPressedCue(button(page, 'Player 1: The Bishop'));
  await expectPressedCue(button(page, 'Player 2: The Bishop'));
  // Each fighter's portrait is drawn beside its name; the page is clean with them.
  await expectPortraitsDrawn(page);
  expect(await violations(page)).toEqual([]);
  await screenshots(page, testInfo, 'select');
  await page.keyboard.press('KeyU');
  await expect(player1).toContainText('Ready');
  await expect(player2).toContainText('Choosing');
  await expectFocusRing(button(page, 'Player 2: The Bishop'));
  // Player 2 moves to the other fighter with their own direction (Numpad 6), then confirms.
  await page.keyboard.press('Numpad6');
  await expectPressedCue(button(page, 'Player 2: The Dervish'));
  const church = page.waitForRequest((request) =>
    request.url().endsWith('/content/arena-church/manifest.json'),
  );
  await page.keyboard.press('Digit1');

  // Match: a real one in the church, without the debug readouts or the Combat boxes toggle.
  await church;
  await expect(canvas(page)).toBeVisible({ timeout: 30_000 });
  await expect(canvas(page)).toHaveCount(1);
  await expect(page.getByTestId('arena')).toHaveAttribute(
    'aria-label',
    "Player 1's The Bishop against player 2's The Dervish",
  );
  await expect(announcement(page)).toHaveText('Round 1', { timeout: 30_000 });
  // Focus rests on the arena, not the page body, so the next Tab starts from the match.
  await expectFocusRing(page.getByTestId('arena'));
  await expect(page.getByTestId('readouts')).toHaveCount(0);
  await expect(button(page, 'Combat boxes')).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  await screenshots(page, testInfo, 'match');
  await playToResult(page, knockOutOnKeys);

  // Result: the match is gone, the winner is announced and Rematch has focus; Enter starts a new
  // match, same picks.
  await expect(canvas(page)).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('Player 1 wins');
  await expectFocusRing(button(page, 'Rematch'));
  expect(await violations(page)).toEqual([]);
  await screenshots(page, testInfo, 'result');
  await page.keyboard.press('Enter');
  await expect(canvas(page)).toBeVisible({ timeout: 30_000 });
  await expect(canvas(page)).toHaveCount(1);
  await expect(page.getByTestId('arena')).toHaveAttribute(
    'aria-label',
    "Player 1's The Bishop against player 2's The Dervish",
  );
  await expect(announcement(page)).toHaveText('Round 1', { timeout: 30_000 });
  await playToResult(page, knockOutOnKeys);

  // Player 1's directions move focus, Tab still does, and an attack key activates.
  const back = button(page, 'Character select');
  await expectFocusRing(button(page, 'Rematch'));
  await page.keyboard.press('ArrowRight');
  await expectFocusRing(back);
  await page.keyboard.press('ArrowLeft');
  await expect(button(page, 'Rematch')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(back).toBeFocused();
  await page.keyboard.press('KeyU');

  // Back on select with nobody confirmed.
  await expect(heading(page, 'Character select')).toBeVisible();
  await expectFocusRing(button(page, 'Player 1: The Bishop'));
  await expect(player1).toContainText('Choosing');
  await expect(player2).toContainText('Choosing');
  await expect(button(page, 'Confirm player 1')).toBeEnabled();
  await expect(button(page, 'Confirm player 2')).toBeEnabled();
});

// Headless browsers have no gamepads: `navigator.getGamepads` serves them from a page global,
// as in `studio-sandbox.spec.ts`. This file is typechecked without DOM.
interface Host {
  __pads: unknown[];
  navigator: { getGamepads: () => unknown[] };
  requestAnimationFrame: (callback: () => void) => number;
}
// W3C standard mapping: X (A1, a light), RB (A3, the heavy), d-pad right.
const X = 2;
const RB = 5;
const RIGHT = 15;

/** Sets pad 0 (player 2) and pad 1 (player 1) pressed buttons; resolves after one animation frame. */
async function setPads(page: Page, player2: readonly number[], player1: readonly number[]) {
  await page.evaluate(
    (states) =>
      new Promise<void>((done) => {
        const host = globalThis as unknown as Host;
        host.__pads = states.map((pressed) => ({
          connected: true,
          buttons: Array.from({ length: 17 }, (_, index) => ({ pressed: pressed.includes(index) })),
          axes: [0, 0, 0, 0],
        }));
        host.requestAnimationFrame(() => done());
      }),
    [player2, player1],
  );
}

/**
 * Player 1 (the Bishop) holds right on pad 1 and presses RB (the heavy) with right released, as
 * `knockOutOnKeys` does on the keyboard, until KO.
 */
async function knockOutOnPad(page: Page) {
  await knockOut(
    page,
    () => setPads(page, [], [RIGHT]),
    () => setPads(page, [], [RB]),
  );
  await setPads(page, [], []);
}

test('title, select, match and result work on gamepads alone', async ({ page }) => {
  test.setTimeout(300_000);
  await page.addInitScript(() => {
    const host = globalThis as unknown as Host;
    host.__pads = [];
    host.navigator.getGamepads = () => host.__pads;
  });
  await page.goto('/');
  await setPads(page, [], []);

  // Title: player 1's X activates the focused Start.
  await expectFocusRing(button(page, 'Start'));
  await setPads(page, [], [X]);
  await expect(heading(page, 'Character select')).toBeVisible();
  await setPads(page, [], []);

  // Select: X still held from the title does not confirm; each pad's X confirms its player.
  await expectFocusRing(button(page, 'Player 1: The Bishop'));
  await expect(page.getByRole('region', { name: 'Player 1' })).toContainText('Choosing');
  await setPads(page, [], [X]);
  await expect(page.getByRole('region', { name: 'Player 1' })).toContainText('Ready');
  await setPads(page, [], []);
  await setPads(page, [X], []);
  await expect(canvas(page)).toBeVisible({ timeout: 30_000 });
  await setPads(page, [], []);
  await expect(announcement(page)).toHaveText('Round 1', { timeout: 30_000 });

  await playToResult(page, knockOutOnPad);

  // Result: Rematch has focus; d-pad right moves to Character select, X activates it.
  await expectFocusRing(button(page, 'Rematch'));
  await setPads(page, [], [RIGHT]);
  await expectFocusRing(button(page, 'Character select'));
  await setPads(page, [], []);
  await setPads(page, [], [X]);
  await expect(heading(page, 'Character select')).toBeVisible();
  await setPads(page, [], []);
  await expectFocusRing(button(page, 'Player 1: The Bishop'));
});

test('a match that cannot start says so and offers the way back to select', async ({ page }) => {
  // The match module is held, then fails to load: the screen shows it is loading, then the error.
  let fail = () => {};
  const failed = new Promise<void>((done) => (fail = done));
  await page.route('**/src/match.ts*', async (route) => {
    await failed;
    await route.abort();
  });
  await page.goto('/');
  await page.keyboard.press('Enter');
  await page.keyboard.press('KeyU');
  await page.keyboard.press('Digit1');
  await expect(page.getByText('Loading match…')).toBeVisible();

  fail();
  await expect(page.getByRole('alert')).toHaveText('The match could not start.');
  await expect(page.getByText('Loading match…')).toHaveCount(0);
  await expectFocusRing(button(page, 'Character select'));
  expect(await violations(page)).toEqual([]);
  // Player 1's attack key activates it, as on every menu.
  await page.keyboard.press('KeyU');
  await expect(heading(page, 'Character select')).toBeVisible();
  await expectFocusRing(button(page, 'Player 1: The Bishop'));
});
