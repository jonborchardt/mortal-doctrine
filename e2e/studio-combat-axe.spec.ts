import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openLab } from './lab';

// An accessibility pass (axe, WCAG 2.0, 2.1 and 2.2 at levels A and AA, no rule disabled) over
// the Combat Lab: at rest on frame 0, and on the jab's first active frame, with its hitbox shown.
// Regression for ticket 0301: `role="group"` on the readout `<dl>`s made every `dt`/`dd` a
// `dlitem` violation.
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

test('the combat lab has no axe violations, at rest and with a hitbox shown', async ({ page }) => {
  await openLab(page, '/labs/combat', 'Combat Lab');
  const frame = page.getByTestId('combat-frame');
  await expect(frame).toHaveText('0');
  await expect(page.getByTestId('combat-p1-move')).toHaveText('neutral');
  // The readout rows are named groups that hold their readouts.
  await expect(page.getByRole('group', { name: 'Health and hits' })).toContainText('P1 health');
  expect(await violations(page)).toEqual([]);

  // The jab's command fires on frame 2 and its startup is 3 frames: 6 steps show the first
  // active frame.
  await page.getByRole('button', { name: 'Step', exact: true }).focus();
  for (let tick = 0; tick < 6; tick++) await page.keyboard.press('Enter');
  await expect(frame).toHaveText('6');
  await expect(page.getByTestId('combat-view').locator('[data-kind="hitbox"]')).toHaveCount(1);
  expect(await violations(page)).toEqual([]);
});
