import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openLab } from './lab';

// The Match Flow Lab (ticket 0578): the production runner under match rules, with lab-local 100
// health and short phases (30 ticks of intro, 60 of round end). The scripted attacker (player 1)
// jabs on every 20th frame: the jabs of frames 40 and 60 hit on 43 and 63, so player 2 is
// knocked out on frame 63 (`apps/studio/tests/match-session.test.ts` runs the same session).
async function openPaused(page: Page) {
  await openLab(page, '/labs/match', 'Match Flow Lab');
  // The controls stay disabled until the renderer is initialised.
  await expect(page.getByRole('button', { name: 'Pause' })).toBeEnabled({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByTestId('match-frame')).toHaveText('0');
}

test('match flow lab plays a scripted round to a KO and counts the round win', async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openPaused(page);
  // StrictMode mounts twice in development: a leaked renderer would leave a second canvas.
  await expect(page.getByTestId('arena').locator('canvas')).toHaveCount(1);

  const frame = page.getByTestId('match-frame');
  const phase = page.getByTestId('match-phase');
  const round = page.getByTestId('match-round');
  const wins = page.getByTestId('match-wins');
  const events = page.getByTestId('match-events').getByRole('listitem');
  await expect(phase).toHaveText('intro');
  await expect(round).toHaveText('1');
  await expect(wins).toHaveText('0–0');
  await expect(events).toHaveCount(0);

  // Step runs exactly one tick; the intro's first tick announces the round.
  await page.getByRole('button', { name: 'Step', exact: true }).click();
  await expect(frame).toHaveText('1');
  await expect(events).toHaveText(['frame 0: round-start round 1']);

  // Seven times ten ticks: frame 71, past the KO on frame 63.
  const advance = page.getByRole('button', { name: 'Advance 10' });
  for (let click = 1; click <= 7; click++) {
    await advance.click();
    await expect(frame).toHaveText(String(1 + 10 * click));
    if (click === 3) await expect(phase).toHaveText('fight');
  }
  await expect(phase).toHaveText('round-end');
  await expect(round).toHaveText('1');
  await expect(wins).toHaveText('1–0');
  await expect(page.getByTestId('match-health')).toHaveText('100 / 0');
  await expect(page.getByTestId('match-result')).toHaveText('undecided');
  await expect(events.first()).toHaveText('frame 63: round-end round 1: P1');
  await expect(events.nth(1)).toHaveText('frame 63: ko P2');
  await page.screenshot({ path: testInfo.outputPath('match-lab-round-won.png'), fullPage: true });

  // Reset returns to the fixture and stays paused.
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(frame).toHaveText('0');
  await expect(wins).toHaveText('0–0');
  await expect(phase).toHaveText('intro');
  await expect(events).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();

  // Resumed, the match runs to its end: the second round is won after the round reset.
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(phase).toHaveText('match-end', { timeout: 30_000 });
  await expect(wins).toHaveText('2–0');
  await expect(round).toHaveText('2');
  await expect(page.getByTestId('match-result')).toHaveText('P1 wins');
  await page.screenshot({ path: testInfo.outputPath('match-lab-match-end.png'), fullPage: true });
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('match flow lab has no axe violations, at rest and after a KO', async ({ page }) => {
  // WCAG 2.0, 2.1 and 2.2 at levels A and AA, no rule disabled, over the whole page.
  const violations = async () => {
    const { violations: found } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
      .analyze();
    return found.flatMap(({ id, nodes }) =>
      nodes.map(
        ({ target, html, failureSummary }) =>
          `${id}: ${target.join(' ')} ${html} ${failureSummary}`,
      ),
    );
  };
  await openPaused(page);
  expect(await violations()).toEqual([]);
  const advance = page.getByRole('button', { name: 'Advance 10' });
  for (let click = 1; click <= 7; click++) {
    await advance.click();
    await expect(page.getByTestId('match-frame')).toHaveText(String(10 * click));
  }
  await expect(page.getByTestId('match-wins')).toHaveText('1–0');
  expect(await violations()).toEqual([]);
});

test('match flow lab ends a round by time-out with the short timer', async ({ page }, testInfo) => {
  // M4.03 (ticket 0579): the 20-frame timer. Fight runs from frame 30; the jab of frame 40
  // hits on 43 (100 / 50), and the 20th fight tick, frame 49, is the time-out: P1 wins on health.
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openPaused(page);
  const timer = page.getByTestId('match-timer');
  await expect(timer).toHaveText('–');
  await page.getByRole('combobox', { name: 'Timer' }).selectOption({ label: '20 frames' });
  await expect(page.getByTestId('match-frame')).toHaveText('0');
  await expect(timer).toHaveText('1 (20 frames)');
  await expect(page.getByTestId('match-rules')).toContainText('timer 20 frames');

  const advance = page.getByRole('button', { name: 'Advance 10' });
  for (let click = 1; click <= 5; click++) {
    await advance.click();
    await expect(page.getByTestId('match-frame')).toHaveText(String(10 * click));
  }
  await expect(page.getByTestId('match-phase')).toHaveText('round-end');
  await expect(timer).toHaveText('0 (0 frames)');
  await expect(page.getByTestId('match-wins')).toHaveText('1–0');
  const events = page.getByTestId('match-events').getByRole('listitem');
  await expect(events.first()).toHaveText('frame 49: round-end round 1: P1');
  await expect(events.nth(1)).toHaveText('frame 49: time-up round 1');
  await page.screenshot({ path: testInfo.outputPath('match-lab-time-out.png'), fullPage: true });

  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
    .analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.length}`)).toEqual([]);
  expect(errors).toEqual([]);
});
