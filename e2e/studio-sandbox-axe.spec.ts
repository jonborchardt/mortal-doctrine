import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// An accessibility pass (axe, WCAG 2.0, 2.1 and 2.2 at levels A and AA, no rule disabled) over
// the Combat Sandbox: at rest, and paused mid-scenario with the combat boxes shown, on the tick a
// throw is teched (the review screenshot of the throw tech).
const SANDBOX = '/labs/sandbox';
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const readout = (page: Page, key: string) => page.getByTestId(`sandbox-${key}`);

/** The axe violations on the whole page (Studio shell and lab), as `rule: target html summary` lines. */
async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return found.flatMap(({ id, nodes }) =>
    nodes.map(
      ({ target, html, failureSummary }) => `${id}: ${target.join(' ')} ${html} ${failureSummary}`,
    ),
  );
}

/** Runs one paused tick with all of `keys` held, and waits for its drawn frame. */
async function step(page: Page, keys: readonly string[]) {
  const frame = Number(await readout(page, 'frame').textContent());
  await Promise.all(keys.map((key) => page.keyboard.down(key)));
  await button(page, 'Step').click();
  await expect(readout(page, 'frame')).toHaveText(String(frame + 1));
  await Promise.all(keys.map((key) => page.keyboard.up(key)));
}

test('the combat sandbox has no axe violations, at rest and paused mid-scenario', async ({
  page,
}, testInfo) => {
  test.slow();
  await page.goto(SANDBOX);
  // The first load compiles the lab on a cold dev server and fetches two texture manifests.
  await expect(page.getByRole('heading', { name: 'Combat Sandbox' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(button(page, 'Pause')).toBeEnabled({ timeout: 30_000 });
  await expect(readout(page, 'frame')).toHaveText(/\d+/);
  expect(await violations(page)).toEqual([]);

  // Paused in the right corner with the boxes shown: player one throws (K) on the first tick, it
  // connects three ticks on, and player two breaks it with its own throw (5) on the next tick.
  await button(page, 'Pause').click();
  await expect(button(page, 'Step')).toBeEnabled();
  const boxes = button(page, 'Combat boxes');
  await boxes.click();
  await expect(boxes).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Reset right corner').click();
  await expect(readout(page, 'p2-x')).toHaveText('93000');
  const start = Number(await readout(page, 'frame').textContent());
  await step(page, ['KeyK']);
  for (let tick = 0; tick < 3; tick++) await step(page, []);
  await expect(readout(page, 'p2-action')).toHaveText('stun thrown 40');
  await step(page, ['Digit5']);
  await expect(readout(page, 'tech')).toHaveText(`P2 frame ${start + 4}`);
  await expect(readout(page, 'p1-action')).toHaveText('stun blockstun 12');
  await expect(readout(page, 'p2-action')).toHaveText('stun blockstun 12');
  await page.screenshot({ path: testInfo.outputPath('sandbox-throw-tech.png'), fullPage: true });
  expect(await violations(page)).toEqual([]);
});

// Ticket 0662: at a phone width each move list scrolls sideways inside its own block, a named,
// focusable region. Scanned with the Bishop's list, the longest, and one block focused.
test('the combat sandbox has no axe violations at 375px with the Bishop chosen', async ({
  page,
}) => {
  test.slow();
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto(SANDBOX);
  await expect(page.getByRole('heading', { name: 'Combat Sandbox' })).toBeVisible({
    timeout: 30_000,
  });
  await button(page, 'P1 The Bishop').click();
  await expect(button(page, 'Pause')).toBeEnabled({ timeout: 30_000 });
  await expect(readout(page, 'p1-move-outreach')).toHaveText(/\S/);
  const region = page.getByRole('region', { name: 'P1 moves: The Bishop' });
  await region.focus();
  await expect(region).toBeFocused();
  expect(await violations(page)).toEqual([]);
});
