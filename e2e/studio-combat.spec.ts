import { expect, test, type Page } from '@playwright/test';

const COMBAT_LAB = '/labs/combat';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const boxes = (page: Page, kind: 'pushbox' | 'hurtbox' | 'hitbox') =>
  page.getByTestId('combat-view').locator(`[data-kind="${kind}"]`);

async function stepTo(page: Page, frame: number) {
  const readout = page.getByTestId('combat-frame');
  const current = Number(await readout.textContent());
  for (let i = current; i < frame; i++) await button(page, 'Step').click();
  await expect(readout).toHaveText(String(frame));
}

async function expectNeutralAtFrameZero(page: Page) {
  await expect(page.getByTestId('combat-frame')).toHaveText('0');
  await expect(page.getByTestId('combat-p1-move')).toHaveText('neutral');
  await expect(page.getByTestId('combat-p1-move-frame')).toHaveText('-');
  await expect(page.getByTestId('combat-p1-phase')).toHaveText('neutral');
  await expect(boxes(page, 'hitbox')).toHaveCount(0);
  await expect(page.getByTestId('combat-hitboxes')).toHaveText('0');
}

test('combat lab is listed under Simulation and loads directly, paused at frame 0', async ({
  page,
}) => {
  await page.goto('/');
  // The nav groups labs by category: the link sits in the Simulation group.
  const simulation = page
    .getByRole('navigation', { name: 'Labs' })
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Simulation', exact: true }) });
  await expect(simulation.getByRole('link', { name: 'Combat Lab' })).toHaveAttribute(
    'href',
    COMBAT_LAB,
  );

  await page.goto(COMBAT_LAB);
  await expect(page.getByRole('heading', { name: 'Combat Lab' })).toBeVisible();
  // StrictMode mounts twice in development: exactly one view must remain.
  await expect(page.getByTestId('combat-view')).toHaveCount(1);
  await expect(button(page, 'Play')).toBeVisible();
  await expect(button(page, 'Step')).toBeEnabled();
  await expect(button(page, 'Reset')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Move' })).toHaveValue('jab');
  await expectNeutralAtFrameZero(page);
  // The readouts are a named group, and the note by the controls says when the command fires.
  await expect(page.getByRole('group', { name: 'Player 1 action' })).toContainText('P1 move');
  await expect(
    page.getByText('command fires on frame 2: move frame 0 shows after 3 steps'),
  ).toBeVisible();

  // Both fighters' pushboxes and default hurtboxes, each with a text label.
  await expect(boxes(page, 'pushbox')).toHaveCount(2);
  await expect(boxes(page, 'hurtbox')).toHaveCount(2);
  await expect(page.getByTestId('combat-view').locator('text')).toHaveText([
    'P1 push',
    'P1 hurt',
    'P2 push',
    'P2 hurt',
  ]);
  // The jab's timeline: 3 startup, 2 active, 4 recovery, nothing current yet.
  const cells = page.getByTestId('combat-timeline').getByRole('listitem');
  await expect(cells).toHaveText(['S', 'S', 'S', 'A', 'A', 'R', 'R', 'R', 'R']);
  await expect(page.getByTestId('combat-timeline').locator('[aria-current]')).toHaveCount(0);
});

test('jab: startup on the frame before, active with a hitbox on the first active frame, Reset', async ({
  page,
}) => {
  await page.goto(COMBAT_LAB);
  await page.getByRole('combobox', { name: 'Move' }).selectOption('jab');
  await expectNeutralAtFrameZero(page);
  const move = page.getByTestId('combat-p1-move');
  const moveFrame = page.getByTestId('combat-p1-move-frame');
  const phase = page.getByTestId('combat-p1-phase');
  const current = page.getByTestId('combat-timeline').locator('[aria-current]');

  // The jab's command fires on frame 2, so 3 steps show move frame 0. Startup is 3 frames:
  // move frame 2 (5 steps) is the last startup frame, move frame 3 (6 steps) the first active.
  await stepTo(page, 2);
  await expect(move).toHaveText('neutral');
  await stepTo(page, 3);
  await expect(move).toHaveText('jab');
  await expect(moveFrame).toHaveText('0');
  await expect(phase).toHaveText('startup');
  await stepTo(page, 5);
  await expect(moveFrame).toHaveText('2');
  await expect(phase).toHaveText('startup');
  await expect(boxes(page, 'hitbox')).toHaveCount(0);
  await expect(current).toHaveText('S▲');

  await stepTo(page, 6);
  await expect(moveFrame).toHaveText('3');
  await expect(phase).toHaveText('active');
  await expect(boxes(page, 'hitbox')).toHaveCount(1);
  await expect(boxes(page, 'hitbox')).toHaveAttribute('data-player', '1');
  await expect(page.getByTestId('combat-hitboxes')).toHaveText('1');
  // World units: fighter x 100 + box x 30, 50 wide; top = -(80 + 20).
  await expect(boxes(page, 'hitbox')).toHaveAttribute('x', '130');
  await expect(boxes(page, 'hitbox')).toHaveAttribute('y', '-100');
  await expect(boxes(page, 'hitbox')).toHaveAttribute('width', '50');
  await expect(current).toHaveText('A▲');
  await expect(current).toHaveAttribute('data-phase', 'active');

  // Recovery from move frame 5, neutral after the ninth frame.
  await stepTo(page, 8);
  await expect(phase).toHaveText('recovery');
  await expect(boxes(page, 'hitbox')).toHaveCount(0);
  await stepTo(page, 12);
  await expect(move).toHaveText('neutral');

  await button(page, 'Reset').click();
  await expectNeutralAtFrameZero(page);
  await expect(page.getByRole('combobox', { name: 'Move' })).toHaveValue('jab');
  await expect(page.getByTestId('combat-view')).toHaveCount(1);
});

test('play runs the selected move to its end; an airborne move ends on landing', async ({
  page,
}) => {
  await page.goto(COMBAT_LAB);
  await page.getByRole('combobox', { name: 'Move' }).selectOption('air-kick');
  await expectNeutralAtFrameZero(page);
  await expect(page.getByTestId('combat-timeline').getByRole('listitem')).toHaveCount(60);
  // Jump on frame 0, kick on frame 10: move frame 4 (15 steps) is the first active frame.
  await stepTo(page, 15);
  await expect(page.getByTestId('combat-p1-move')).toHaveText('air-kick');
  await expect(page.getByTestId('combat-p1-phase')).toHaveText('active');
  await expect(boxes(page, 'hitbox')).toHaveCount(1);

  await button(page, 'Play').click();
  const frame = page.getByTestId('combat-frame');
  await expect.poll(async () => Number(await frame.textContent())).toBeGreaterThan(40);
  await button(page, 'Pause').click();
  // The fighter landed on frame 39, which ended the 60-frame move.
  await expect(page.getByTestId('combat-p1-move')).toHaveText('neutral');
});

test('review evidence: two-hit startup, active and recovery frames with boxes', async ({
  page,
}, testInfo) => {
  await page.goto(COMBAT_LAB);
  await page.getByRole('combobox', { name: 'Move' }).selectOption('two-hit');
  await expectNeutralAtFrameZero(page);
  const phase = page.getByTestId('combat-p1-phase');
  // Command on frame 2; 2 startup, 5 active, 3 recovery: move frame k shows after 3 + k steps.
  const shots: [steps: number, phase: string, hitboxes: number][] = [
    [4, 'startup', 0], // move frame 1: the hurtbox override
    [5, 'active', 1], // move frame 2: first hitbox range
    [8, 'active', 2], // move frame 5: second range, two boxes
    [10, 'recovery', 0], // move frame 7
  ];
  for (const [steps, expected, hitboxes] of shots) {
    await stepTo(page, steps);
    await expect(phase).toHaveText(expected);
    await expect(boxes(page, 'hitbox')).toHaveCount(hitboxes);
    await expect(page.getByTestId('combat-hitboxes')).toHaveText(String(hitboxes));
    await page.screenshot({
      path: testInfo.outputPath(`combat-lab-two-hit-frame-${steps}-${expected}.png`),
      fullPage: true,
    });
  }
});

test('jab after walking in: P2 health drops by 50 on the hit frame, marked once', async ({
  page,
}, testInfo) => {
  await page.goto(COMBAT_LAB);
  await page.getByRole('combobox', { name: 'Move' }).selectOption('jab-close');
  await expectNeutralAtFrameZero(page);
  const p1Health = page.getByTestId('combat-p1-health');
  const p2Health = page.getByTestId('combat-p2-health');
  const hit = page.getByTestId('combat-hit');
  const contact = page.getByTestId('combat-view').locator('[data-kind="contact"]');
  await expect(p2Health).toHaveText('1000 / 1000');
  await expect(hit).toHaveText('none');

  // P1 walks in on frames 0..27 and jabs on frame 30; move frame 3, the first active frame,
  // shows after 34 steps, the result of processing frame 33.
  await stepTo(page, 33);
  await expect(page.getByTestId('combat-p1-phase')).toHaveText('startup');
  await expect(p2Health).toHaveText('1000 / 1000');
  await expect(contact).toHaveCount(0);

  await stepTo(page, 34);
  await expect(page.getByTestId('combat-p1-phase')).toHaveText('active');
  await expect(p2Health).toHaveText('950 / 1000');
  await expect(p1Health).toHaveText('1000 / 1000');
  await expect(hit).toHaveText('frame 33: P1 jab hits P2 for 50');
  await expect(contact).toHaveCount(1);
  await expect(page.getByTestId('combat-view').getByText('HIT 50')).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('combat-lab-jab-close-hit-frame-34.png'),
    fullPage: true,
  });

  // Still overlapping on the second active frame, but the group already hit: no new hit, the
  // readout and marker keep showing frame 33's.
  await stepTo(page, 35);
  await expect(boxes(page, 'hitbox')).toHaveCount(1);
  await expect(p2Health).toHaveText('950 / 1000');
  await expect(hit).toHaveText('frame 33: P1 jab hits P2 for 50');
  await expect(contact).toHaveCount(1);

  await button(page, 'Reset').click();
  await expect(hit).toHaveText('none');
  await expect(contact).toHaveCount(0);
});

test('jab after walking in, played: the hit readout and marker stay after the hit', async ({
  page,
}) => {
  await page.goto(COMBAT_LAB);
  await page.getByRole('combobox', { name: 'Move' }).selectOption('jab-close');
  await expectNeutralAtFrameZero(page);
  await button(page, 'Play').click();
  // Play may run several ticks per animation frame; the hit must still reach the readout.
  await expect(page.getByTestId('combat-hit')).toHaveText('frame 33: P1 jab hits P2 for 50');
  await button(page, 'Pause').click();
  await expect(page.getByTestId('combat-p2-health')).toHaveText('950 / 1000');
  await expect(page.getByTestId('combat-hit')).toHaveText('frame 33: P1 jab hits P2 for 50');
  await expect(page.getByTestId('combat-view').locator('[data-kind="contact"]')).toHaveCount(1);
});

test('review evidence: two-hit after walking in hits on both groups', async ({
  page,
}, testInfo) => {
  await page.goto(COMBAT_LAB);
  await page.getByRole('combobox', { name: 'Move' }).selectOption('two-hit-close');
  const p2Health = page.getByTestId('combat-p2-health');
  const hit = page.getByTestId('combat-hit');
  // Command on frame 30: group 0 hits on frame 32 (33 steps), group 1 on frame 35 (36 steps).
  const shots: [steps: number, health: string, hitText: string][] = [
    [33, '960 / 1000', 'frame 32: P1 two-hit hits P2 for 40'],
    [34, '960 / 1000', 'frame 32: P1 two-hit hits P2 for 40'],
    [36, '900 / 1000', 'frame 35: P1 two-hit hits P2 for 60'],
  ];
  for (const [steps, health, hitText] of shots) {
    await stepTo(page, steps);
    await expect(p2Health).toHaveText(health);
    await expect(hit).toHaveText(hitText);
    await page.screenshot({
      path: testInfo.outputPath(`combat-lab-two-hit-close-frame-${steps}.png`),
      fullPage: true,
    });
  }
});
