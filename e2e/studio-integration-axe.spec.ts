import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openLab } from './lab';

// An accessibility pass (axe, WCAG 2.0, 2.1 and 2.2 at levels A and AA, no rule disabled) over
// the Integration Lab, paused on its seeded fixture.
// Regression for ticket 0540: `role="group"` on the diagnostics `<dl>` made every `dt`/`dd` a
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

test('the integration lab has no axe violations on its seeded fixture', async ({ page }) => {
  await openLab(page, '/labs/integration', 'Integration Lab');
  // The first load compiles the lab on a cold dev server and fetches two texture manifests.
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({
    timeout: 30_000,
  });
  await expect(page.getByTestId('integration-frame')).toHaveText('0');
  await expect(page.getByTestId('integration-p1-x')).toHaveText('24000');
  // The diagnostics are a named group that holds its readouts.
  await expect(page.getByRole('group', { name: /Diagnostics/ })).toContainText('P1 x');
  expect(await violations(page)).toEqual([]);
});
