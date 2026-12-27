import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openLab } from './lab';

// An accessibility pass (axe, WCAG 2.0, 2.1 and 2.2 at levels A and AA, no rule disabled) over
// the Character Lab: at rest, and on the light's first active frame. The flow there (select the
// move, step, set a named state value) is driven by the keyboard only. Two tests, not one long
// scenario (docs/testing.md, ticket 0212): together they timed out under full-suite load (0648).
// The Routes panel (ticket 0640): axe with a route selected, its flow by keyboard, and its search
// progress as a live region.
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

/** The axe violations on the whole page (Studio shell and lab), as `rule: target html summary` lines. */
async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return found.flatMap(({ id, nodes }) =>
    nodes.map(
      ({ target, html, failureSummary }) => `${id}: ${target.join(' ')} ${html} ${failureSummary}`,
    ),
  );
}

/** Presses Tab until `target` has the focus. */
async function tabTo(page: Page, target: Locator) {
  for (let press = 0; press < 80; press++) {
    if ((await target.and(page.locator(':focus')).count()) === 1) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('Tab never reached the control');
}

/** Loads the lab on its valid fixture, paused on frame 0. */
async function openCharacterLab(page: Page) {
  await openLab(page, '/labs/character', 'Character Lab');
  await expect(page.getByTestId('character-validation')).toHaveText('valid');
  await expect(page.getByTestId('character-frame')).toHaveText('0');
}

test('the character lab has no axe violations at rest', async ({ page }) => {
  await openCharacterLab(page);
  expect(await violations(page)).toEqual([]);
});

test('the character lab flow works by keyboard and has no axe violations there', async ({
  page,
}) => {
  await openCharacterLab(page);

  // Select the light (the sixth move) with the arrow keys.
  const move = page.getByRole('combobox', { name: 'Move' });
  await tabTo(page, move);
  for (let press = 0; press < 5; press++) await page.keyboard.press('ArrowDown');
  await expect(move).toHaveValue('light');

  // Step to its first active frame (startup 3).
  const step = page.getByRole('button', { name: 'Step', exact: true });
  await tabTo(page, step);
  for (let press = 0; press < 3; press++) await page.keyboard.press('Enter');
  await expect(page.getByTestId('character-frame')).toHaveText('3');
  // Focus stays on the button pressed.
  await expect(step).toBeFocused();
  await expect(page.getByTestId('character-phase')).toHaveText('active');

  // Set the stance to fury: the fury-jab becomes available.
  const stance = page.getByLabel('stance');
  await tabTo(page, stance);
  await page.keyboard.press('ArrowDown');
  await expect(stance).toHaveValue('1');
  await expect(stance).toBeFocused();
  await expect(
    page
      .getByRole('table', { name: 'Move availability at rest' })
      .getByRole('row')
      .filter({ has: page.getByRole('rowheader', { name: 'fury-jab', exact: true }) })
      .getByRole('cell')
      .first(),
  ).toHaveText('yes');
  expect(await violations(page)).toEqual([]);
});

// Ticket 0640: the Routes panel. The mannequin's `heavy` lists two routes in a few hundred steps;
// its `launcher` searches the whole default budget, long enough to watch the progress change.
const status = (page: Page) => page.getByTestId('routes-status');

/** Opens the Routes panel, runs the heavy and selects its first route. */
async function openRoute(page: Page) {
  await openCharacterLab(page);
  await page.getByRole('button', { name: 'Show routes' }).click();
  await page.getByLabel('Starter').selectOption('heavy');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(status(page)).toHaveText(/^Done: /, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Route 1', exact: true }).click();
  await expect(page.getByTestId('route-stage').locator('canvas')).toHaveCount(1);
  await expect(page.getByTestId('route-tick')).toHaveText('0', { timeout: 30_000 });
}

test('the routes panel with a route selected has no axe violations', async ({ page }) => {
  await openRoute(page);
  expect(await violations(page)).toEqual([]);
});

test('the routes flow works by keyboard', async ({ page }) => {
  await openCharacterLab(page);
  const show = page.getByRole('button', { name: 'Show routes' });
  await tabTo(page, show);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Hide routes' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );

  // The heavy is the fourth starter (after the super, the special and the fireball).
  const starter = page.getByRole('combobox', { name: 'Starter' });
  await tabTo(page, starter);
  for (let press = 0; press < 3; press++) await page.keyboard.press('ArrowDown');
  await expect(starter).toHaveValue('heavy');

  const run = page.getByRole('button', { name: 'Run', exact: true });
  await tabTo(page, run);
  await page.keyboard.press('Enter');
  await expect(status(page).getByRole('status')).toHaveText(/^Done: /, { timeout: 60_000 });
  await expect(run).toBeFocused();

  const route = page.getByRole('button', { name: 'Route 1', exact: true });
  await tabTo(page, route);
  await page.keyboard.press('Enter');
  await expect(route).toHaveAttribute('aria-pressed', 'true');
  await expect(route).toBeFocused();

  const forward = page.getByRole('button', { name: 'Step forward a tick' });
  await expect(forward).toBeEnabled({ timeout: 30_000 });
  await tabTo(page, forward);
  for (let press = 0; press < 3; press++) await page.keyboard.press('Enter');
  await expect(page.getByTestId('route-tick')).toHaveText('3');
  await expect(forward).toBeFocused();
});

test('the search progress announces its transitions and quarters, not each step', async ({
  page,
}) => {
  await openCharacterLab(page);
  await page.getByRole('button', { name: 'Show routes' }).click();
  // The progress element's announced part is a polite live region; the step count beside it is not.
  const live = status(page).getByRole('status');
  await expect(live).toHaveText(/^Not run\./);
  await page.getByLabel('Starter').selectOption('launcher');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(live).toHaveText('Searching: 0% of the budget.');
  await expect(page.getByTestId('routes-steps')).toHaveText(/^[1-9]\d* of 200000 steps\.$/, {
    timeout: 30_000,
  });
  await expect(live.getByTestId('routes-steps')).toHaveCount(0);
  await expect(live).toHaveText('Searching: 25% of the budget.', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(live).toHaveText(/^Cancelled at /);
});

test('a search that ends while Cancel has the focus gives the focus to Run', async ({ page }) => {
  await openCharacterLab(page);
  await page.getByRole('button', { name: 'Show routes' }).click();
  await page.getByLabel('Starter').selectOption('launcher');
  await page.getByLabel('Budget (steps)').fill('20000');
  const run = page.getByRole('button', { name: 'Run', exact: true });
  await tabTo(page, run);
  await page.keyboard.press('Enter');
  const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
  await tabTo(page, cancel);
  await expect(status(page).getByRole('status')).toHaveText(/^Done: /, { timeout: 60_000 });
  await expect(cancel).toBeDisabled();
  await expect(run).toBeFocused();
});
