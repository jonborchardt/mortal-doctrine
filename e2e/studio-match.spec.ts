import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openLab } from './lab';

// The Match Flow Lab (ticket 0578): the production runner under match rules, with short phases
// (30 ticks of intro, 60 of round end). Since M4.04 (ticket 0580) it draws the production match
// stage (the mannequin for both players with lab-local 60 health in the Training Hall, the
// camera, effects, audio and HUD): both fighters walk in from frame 30 until the light reaches,
// then the scripted attacker (player 1) presses the light (30 damage) on every 20th frame: the
// lights of frames 80 and 100 hit on 83 and 103, so player 2 is knocked out on frame 103
// (`apps/studio/tests/match-session.test.ts` runs the same session).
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
  const announcement = page.getByTestId('match-announcement');
  const markers = page.getByTestId('match-hud-markers');
  await expect(announcement).toHaveAttribute('aria-live', 'polite');
  await expect(announcement).toHaveText('Round 1');
  await expect(markers).toHaveText('P1 0 of 2 · P2 0 of 2');
  await expect(phase).toHaveText('intro');
  await expect(round).toHaveText('1');
  await expect(wins).toHaveText('0–0');
  await expect(events).toHaveCount(0);

  // Step runs exactly one tick; the intro's first tick announces the round.
  await page.getByRole('button', { name: 'Step', exact: true }).click();
  await expect(frame).toHaveText('1');
  await expect(events).toHaveText(['frame 0: round-start round 1']);

  // Eleven times ten ticks: frame 111, past the KO on frame 103; mid-round at frame 91.
  const advance = page.getByRole('button', { name: 'Advance 10' });
  for (let click = 1; click <= 11; click++) {
    await advance.click();
    await expect(frame).toHaveText(String(1 + 10 * click));
    if (click === 3) await expect(phase).toHaveText('fight');
    if (click === 9) {
      // Mid-round: one light in (60 / 30), the Fight announcement over, no marker lit.
      await expect(page.getByTestId('match-health')).toHaveText('60 / 30');
      await expect(announcement).toHaveText('');
      await expect(markers).toHaveText('P1 0 of 2 · P2 0 of 2');
      await page.screenshot({
        path: testInfo.outputPath('match-lab-mid-round.png'),
        fullPage: true,
      });
    }
  }
  await expect(phase).toHaveText('round-end');
  await expect(round).toHaveText('1');
  await expect(wins).toHaveText('1–0');
  await expect(page.getByTestId('match-health')).toHaveText('60 / 0');
  await expect(page.getByTestId('match-result')).toHaveText('undecided');
  await expect(events.first()).toHaveText('frame 103: round-end round 1: P1');
  await expect(events.nth(1)).toHaveText('frame 103: ko P2');
  // M4.04: the HUD announces the KO in the live region and lights player 1's first marker.
  await expect(announcement).toHaveText('KO');
  await expect(markers).toHaveText('P1 1 of 2 · P2 0 of 2');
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
  await expect(announcement).toHaveText('P1 wins the match');
  await expect(markers).toHaveText('P1 2 of 2 · P2 0 of 2');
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
  for (let click = 1; click <= 11; click++) {
    await advance.click();
    await expect(page.getByTestId('match-frame')).toHaveText(String(10 * click));
  }
  await expect(page.getByTestId('match-wins')).toHaveText('1–0');
  await expect(page.getByTestId('match-announcement')).toHaveText('KO');
  expect(await violations()).toEqual([]);
});

test('match flow lab ends a round by time-out with the short timer', async ({ page }, testInfo) => {
  // M4.03 (ticket 0579): the short timer, 60 frames since M4.04. Fight runs from frame 30; the
  // light of frame 80 hits on 83 (60 / 30), and the 60th fight tick, frame 89, is the time-out:
  // P1 wins on health.
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openPaused(page);
  const timer = page.getByTestId('match-timer');
  await expect(timer).toHaveText('–');
  // Enabled only once the runner exists, so the Rules line never names a timer the runner lacks.
  await expect(page.getByRole('combobox', { name: 'Timer' })).toBeEnabled();
  await page.getByRole('combobox', { name: 'Timer' }).selectOption({ label: '60 frames' });
  await expect(page.getByTestId('match-frame')).toHaveText('0');
  await expect(timer).toHaveText('1 (60 frames)');
  await expect(page.getByTestId('match-rules')).toContainText('timer 60 frames');
  await expect(page.getByTestId('match-hud-timer')).toHaveText('1');

  const advance = page.getByRole('button', { name: 'Advance 10' });
  for (let click = 1; click <= 9; click++) {
    await advance.click();
    await expect(page.getByTestId('match-frame')).toHaveText(String(10 * click));
  }
  await expect(page.getByTestId('match-phase')).toHaveText('round-end');
  await expect(timer).toHaveText('0 (0 frames)');
  await expect(page.getByTestId('match-wins')).toHaveText('1–0');
  const events = page.getByTestId('match-events').getByRole('listitem');
  await expect(events.first()).toHaveText('frame 89: round-end round 1: P1');
  await expect(events.nth(1)).toHaveText('frame 89: time-up round 1');
  // M4.04: the HUD's stopped timer, the announcement and player 1's lit marker.
  await expect(page.getByTestId('match-hud-timer')).toHaveText('0');
  await expect(page.getByTestId('match-announcement')).toHaveText('Time up');
  await expect(page.getByTestId('match-hud-markers')).toHaveText('P1 1 of 2 · P2 0 of 2');
  await page.screenshot({ path: testInfo.outputPath('match-lab-time-out.png'), fullPage: true });

  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
    .analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.length}`)).toEqual([]);
  expect(errors).toEqual([]);
});
