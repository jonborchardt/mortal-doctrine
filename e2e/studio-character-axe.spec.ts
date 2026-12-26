import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openLab } from './lab';

// An accessibility pass (axe, WCAG 2.0, 2.1 and 2.2 at levels A and AA, no rule disabled) over
// the Character Lab: at rest, and on the light's first active frame. The flow there (select the
// move, step, set a named state value) is driven by the keyboard only. Two tests, not one long
// scenario (docs/testing.md, ticket 0212): together they timed out under full-suite load (0648).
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
