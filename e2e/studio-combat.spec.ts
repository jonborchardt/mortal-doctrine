import { expect, test, type Page } from '@playwright/test';
import { openLab } from './lab';

const COMBAT_LAB = '/labs/combat';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const boxes = (page: Page, kind: 'pushbox' | 'hurtbox' | 'hitbox' | 'throw') =>
  page.getByTestId('combat-view').locator(`[data-kind="${kind}"]`);

// Focus Step once and press Enter per tick: a click per tick (one actionability check each)
// overran the test timeout under full-suite load (tickets 0333, 0343).
async function stepTo(page: Page, frame: number) {
  const readout = page.getByTestId('combat-frame');
  const current = Number(await readout.textContent());
  if (current < frame) await button(page, 'Step').focus();
  for (let i = current; i < frame; i++) await page.keyboard.press('Enter');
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

  await openLab(page, COMBAT_LAB, 'Combat Lab');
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
  await openLab(page, COMBAT_LAB, 'Combat Lab');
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
  await openLab(page, COMBAT_LAB, 'Combat Lab');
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
  await openLab(page, COMBAT_LAB, 'Combat Lab');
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
  await openLab(page, COMBAT_LAB, 'Combat Lab');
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
  // readout and marker keep showing frame 33's. The jab's hitstop (3) holds the first active
  // frame on frames 34..36, so the second active frame shows after 38 steps.
  await stepTo(page, 35);
  await expect(page.getByTestId('combat-p1-move-frame')).toHaveText('3');
  await stepTo(page, 38);
  await expect(page.getByTestId('combat-p1-move-frame')).toHaveText('4');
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
  await openLab(page, COMBAT_LAB, 'Combat Lab');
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
  await openLab(page, COMBAT_LAB, 'Combat Lab');
  await page.getByRole('combobox', { name: 'Move' }).selectOption('two-hit-close');
  const p2Health = page.getByTestId('combat-p2-health');
  const hit = page.getByTestId('combat-hit');
  // Command on frame 30: group 0 hits on frame 32 (33 steps); its hitstop (2) delays move frame
  // 5, so group 1 hits on frame 37 (38 steps).
  const shots: [steps: number, health: string, hitText: string][] = [
    [33, '960 / 1000', 'frame 32: P1 two-hit hits P2 for 40'],
    [36, '960 / 1000', 'frame 32: P1 two-hit hits P2 for 40'],
    [38, '900 / 1000', 'frame 37: P1 two-hit hits P2 for 60'],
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

test('jab after walking in: P2 is stunned, both freeze for the hitstop, advantage is +3', async ({
  page,
}, testInfo) => {
  await openLab(page, COMBAT_LAB, 'Combat Lab');
  await page.getByRole('combobox', { name: 'Move' }).selectOption('jab-close');
  await expectNeutralAtFrameZero(page);
  const stun = page.getByTestId('combat-p2-stun');
  const hitstop = page.getByTestId('combat-hitstop');
  const advantage = page.getByTestId('combat-advantage');
  const moveFrame = page.getByTestId('combat-p1-move-frame');
  const p2Pushbox = boxes(page, 'pushbox').and(page.locator('[data-player="2"]'));
  await expect(page.getByRole('group', { name: 'Hit reaction' })).toContainText('P2 stun');
  await expect(stun).toHaveText('none');
  await expect(hitstop).toHaveText('0');
  await expect(advantage).toHaveText('-');

  // The hit registers on frame 33 (34 steps): hitstun 8 and hitstop 3 from the jab's data.
  await stepTo(page, 33);
  await expect(stun).toHaveText('none');
  await stepTo(page, 34);
  await expect(page.getByTestId('combat-hit')).toHaveText('frame 33: P1 jab hits P2 for 50');
  await expect(stun).toHaveText('hitstun 8');
  await expect(hitstop).toHaveText('3');
  await expect(moveFrame).toHaveText('3');
  // World units: P2 at x 300, pushbox 60 wide.
  await expect(p2Pushbox).toHaveAttribute('x', '270');

  // Frozen for three frames: the move frame, the stun counter and P2's position hold.
  await stepTo(page, 37);
  await expect(hitstop).toHaveText('0');
  await expect(moveFrame).toHaveText('3');
  await expect(stun).toHaveText('hitstun 8');
  await expect(p2Pushbox).toHaveAttribute('x', '270');

  // Unfrozen: the stun counts down and the pushback (1000 + 600 + 200 sub-units) slides P2.
  await stepTo(page, 38);
  await expect(moveFrame).toHaveText('4');
  await expect(stun).toHaveText('hitstun 7');
  await expect(p2Pushbox).toHaveAttribute('x', '280');
  await stepTo(page, 41);
  await expect(p2Pushbox).toHaveAttribute('x', '288');
  await expect(advantage).toHaveText('-');
  await page.screenshot({
    path: testInfo.outputPath('combat-lab-jab-close-pushback-frame-41.png'),
    fullPage: true,
  });

  // P1's jab ends on frame 42, P2's stun on frame 45: hitstun 8 − (9 − 1 − 3) = +3.
  await stepTo(page, 43);
  await expect(page.getByTestId('combat-p1-move')).toHaveText('neutral');
  await expect(stun).toHaveText('hitstun 2');
  await expect(advantage).toHaveText('-');
  await stepTo(page, 46);
  await expect(stun).toHaveText('none');
  await expect(advantage).toHaveText('+3');
  await expect(p2Pushbox).toHaveAttribute('x', '288');

  await button(page, 'Reset').click();
  await expect(advantage).toHaveText('-');
  await expect(stun).toHaveText('none');
});

test('review evidence: jab in the corner pushes P1 back instead of P2', async ({
  page,
}, testInfo) => {
  await openLab(page, COMBAT_LAB, 'Combat Lab');
  await page.getByRole('combobox', { name: 'Move' }).selectOption('jab-corner');
  await expectNeutralAtFrameZero(page);
  const pushbox = (player: 1 | 2) =>
    boxes(page, 'pushbox').and(page.locator(`[data-player="${player}"]`));
  await button(page, 'Play').click();
  // P1 walks P2 into the right wall, jabs on frame 80 and hits on frame 83.
  await expect(page.getByTestId('combat-hit')).toHaveText('frame 83: P1 jab hits P2 for 50');
  await expect(page.getByTestId('combat-advantage')).toHaveText('+3');
  await button(page, 'Pause').click();
  // World units, pushboxes 60 wide: P2 is still at the wall (x 370), P1 went from x 310 to 292,
  // the jab's full 18 units of pushback.
  await expect(pushbox(2)).toHaveAttribute('x', '340');
  await expect(pushbox(1)).toHaveAttribute('x', '262');
  await expect(page.getByTestId('combat-p2-health')).toHaveText('950 / 1000');
  await page.screenshot({
    path: testInfo.outputPath('combat-lab-jab-corner-pushback.png'),
    fullPage: true,
  });
});

test('a P2 guard blocks: standing against the jab in the corner, crouching against the sweep', async ({
  page,
}, testInfo) => {
  await openLab(page, COMBAT_LAB, 'Combat Lab');
  const guard = page.getByRole('combobox', { name: 'P2 guard' });
  await expect(guard).toHaveValue('none');
  const block = page.getByTestId('combat-block');
  const hit = page.getByTestId('combat-hit');
  const health = page.getByTestId('combat-p2-health');
  const advantage = page.getByTestId('combat-advantage');

  // Standing guard: P2 holds back (right) from frame 0, so it waits at the right wall.
  await page.getByRole('combobox', { name: 'Move' }).selectOption('jab-corner');
  await guard.selectOption('stand');
  await expectNeutralAtFrameZero(page);
  await expect(block).toHaveText('none');
  await stepTo(page, 84);
  await expect(block).toHaveText('frame 83: P2 blocks P1 jab, chip 5');
  await expect(hit).toHaveText('none');
  await expect(health).toHaveText('995 / 1000');
  await expect(page.getByTestId('combat-p2-stun')).toHaveText('blockstun 4');
  await expect(page.getByTestId('combat-view').getByText('BLOCK 5')).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('combat-lab-jab-corner-blocked.png'),
    fullPage: true,
  });
  // Block advantage: blockstun 4 − (9 − 1 − 3) = −1.
  await button(page, 'Play').click();
  await expect(advantage).toHaveText('-1');
  await button(page, 'Pause').click();
  await expect(health).toHaveText('995 / 1000');

  // Crouching guard against the low sweep: blocked, chip 7.
  await page.getByRole('combobox', { name: 'Move' }).selectOption('sweep-close');
  await expect(guard).toHaveValue('stand');
  await guard.selectOption('crouch');
  await expectNeutralAtFrameZero(page);
  await button(page, 'Play').click();
  await expect(block).toHaveText('frame 35: P2 blocks P1 sweep, chip 7');
  // blockstun 6 − (16 − 1 − 5) = −4.
  await expect(advantage).toHaveText('-4');
  await button(page, 'Pause').click();
  await expect(hit).toHaveText('none');
  await expect(health).toHaveText('993 / 1000');

  // No guard: the same sweep hits for its full damage.
  await guard.selectOption('none');
  await expectNeutralAtFrameZero(page);
  await button(page, 'Play').click();
  await expect(hit).toHaveText('frame 35: P1 sweep hits P2 for 70');
  await expect(block).toHaveText('none');
  await expect(health).toHaveText('930 / 1000');
});

test('chain: P1’s combo readout counts the three hits to 220 damage and clears at stun-end', async ({
  page,
}, testInfo) => {
  await openLab(page, COMBAT_LAB, 'Combat Lab');
  await page.getByRole('combobox', { name: 'Move' }).selectOption('chain');
  await expectNeutralAtFrameZero(page);
  const p1Combo = page.getByTestId('combat-p1-combo');
  const p2Combo = page.getByTestId('combat-p2-combo');
  await expect(p1Combo).toHaveText('-');
  await expect(p2Combo).toHaveText('-');
  // Hits on frames 33 (light, 30), 41 (heavy, 70) and 54 (special, 120).
  await stepTo(page, 34);
  await expect(p1Combo).toHaveText('1 hit, 30 damage');
  await stepTo(page, 42);
  await expect(p1Combo).toHaveText('2 hits, 100 damage');
  await stepTo(page, 55);
  await expect(p1Combo).toHaveText('3 hits, 220 damage');
  await expect(p2Combo).toHaveText('-');
  await page.screenshot({ path: testInfo.outputPath('combat-lab-chain-combo-frame-55.png') });
  // P2's hitstun ends on frame 81: the combo ends with it.
  await stepTo(page, 81);
  await expect(p1Combo).toHaveText('3 hits, 220 damage');
  await stepTo(page, 82);
  await expect(p1Combo).toHaveText('-');
});

test('chain: a buffered heavy and a special cancel the previous move; the timeline marks both', async ({
  page,
}, testInfo) => {
  await openLab(page, COMBAT_LAB, 'Combat Lab');
  await page.getByRole('combobox', { name: 'Move' }).selectOption('chain');
  await expectNeutralAtFrameZero(page);
  const sequence = page.getByTestId('combat-p1-sequence');
  const buffer = page.getByTestId('combat-p1-buffer');
  const move = page.getByTestId('combat-p1-move');
  const light = page.getByTestId('combat-timeline').getByRole('listitem');
  const heavy = page.getByTestId('combat-timeline-1').getByRole('listitem');
  await expect(page.getByRole('region', { name: 'Buffer and cancels' })).toContainText('P1 buffer');
  await expect(sequence).toHaveText('none');
  await expect(buffer).toHaveText('none');
  // The light (3 / 2 / 6) cancels on hit on move frames 4..7: labelled in text and attribute.
  await expect(light).toHaveText([
    'S',
    'S',
    'S',
    'A',
    'Ahit',
    'Rhit',
    'Rhit',
    'Rhit',
    'R',
    'R',
    'R',
  ]);
  await expect(page.getByTestId('combat-timeline').locator('[data-cancel="hit"]')).toHaveCount(4);

  // Light on frame 30, hit on 33 (hitstop 3). The heavy is pressed on frame 34, a frozen tick:
  // it waits in the buffer while the light holds move frame 3.
  await stepTo(page, 35);
  await expect(move).toHaveText('light');
  await expect(page.getByTestId('combat-hitstop')).toHaveText('2');
  await expect(buffer).toHaveText('heavy (5 left)');
  await expect(sequence).toHaveText('light (running)');
  await expect(light.nth(3)).toHaveAttribute('data-buffered', 'heavy');
  await expect(light.nth(3)).toHaveText('A▲buf');
  await stepTo(page, 37);
  await expect(buffer).toHaveText('heavy (5 left)');

  // Frame 37 is the first unfrozen tick: instead of the light's move frame 4, the heavy starts.
  await stepTo(page, 38);
  await expect(move).toHaveText('heavy');
  await expect(page.getByTestId('combat-p1-move-frame')).toHaveText('0');
  await expect(buffer).toHaveText('none');
  await expect(sequence).toHaveText('light (cancelled) → heavy (running)');
  await expect(page.getByTestId('combat-timeline').locator('[data-cancelled]')).toHaveCount(1);
  await expect(light.nth(4)).toHaveAttribute('data-cancelled', 'true');
  await expect(light.nth(4)).toHaveText('Ahitcxl');
  await expect(heavy).toHaveCount(19);
  await expect(heavy.first()).toHaveText('S▲');
  await expect(page.getByTestId('combat-timeline-1').locator('[data-cancel="either"]')).toHaveCount(
    5,
  );
  await page.screenshot({
    path: testInfo.outputPath('combat-lab-chain-buffered-cancel-frame-38.png'),
    fullPage: true,
  });

  // The special's motion ends on frame 48, inside the heavy's window: the second cancel.
  await button(page, 'Play').click();
  await expect(sequence).toHaveText('light (cancelled) → heavy (cancelled) → special (completed)');
  await button(page, 'Pause').click();
  await expect(heavy.nth(6)).toHaveAttribute('data-cancelled', 'true');
  await expect(heavy.nth(6)).toHaveText('Ah/bcxl');
  await expect(page.getByTestId('combat-timeline-2').getByRole('listitem')).toHaveCount(29);
  await expect(page.getByTestId('combat-p2-health')).toHaveText('780 / 1000');
  await expect(page.getByTestId('combat-hit')).toHaveText('frame 54: P1 special hits P2 for 120');
  await page.screenshot({
    path: testInfo.outputPath('combat-lab-chain-complete.png'),
    fullPage: true,
  });

  await button(page, 'Reset').click();
  await expect(sequence).toHaveText('none');
  await expect(buffer).toHaveText('none');
  await expect(page.getByTestId('combat-timeline-1')).toHaveCount(0);
});

test('a command buffered in hitstun is marked on the timeline by its frame and comes out', async ({
  page,
}, testInfo) => {
  await openLab(page, COMBAT_LAB, 'Combat Lab');
  await page.getByRole('combobox', { name: 'Move' }).selectOption('chain-stun');
  await expectNeutralAtFrameZero(page);
  const buffer = page.getByTestId('combat-p1-buffer');
  const move = page.getByTestId('combat-p1-move');
  const stunRow = page.getByTestId('combat-timeline-stun');
  await expect(stunRow).toHaveCount(0);

  // P2's light hits P1 on frame 33; P1 is in hitstun on frames 37..48 and presses on frame 46.
  await stepTo(page, 46);
  await expect(page.getByTestId('combat-hit')).toHaveText('frame 33: P2 light hits P1 for 30');
  await expect(buffer).toHaveText('none');
  await expect(stunRow).toHaveCount(0);
  await stepTo(page, 47);
  await expect(move).toHaveText('neutral');
  await expect(buffer).toHaveText('punch (5 left)');
  await expect(stunRow.getByRole('listitem')).toHaveText(['46buf']);
  await expect(stunRow.getByRole('listitem')).toHaveAttribute('data-buffered', 'punch');
  await expect(stunRow.getByRole('listitem')).toHaveAttribute(
    'title',
    'frame 46: command punch entered the buffer during hitstun',
  );
  await stepTo(page, 49);
  await expect(buffer).toHaveText('punch (3 left)');
  await expect(move).toHaveText('neutral');
  await page.screenshot({
    path: testInfo.outputPath('combat-lab-chain-stun-buffered-frame-49.png'),
    fullPage: true,
  });

  // Frame 49 is the tick the hitstun ends: the buffered light starts, exactly once.
  await stepTo(page, 50);
  await expect(move).toHaveText('light');
  await expect(page.getByTestId('combat-p1-move-frame')).toHaveText('0');
  await expect(buffer).toHaveText('none');
  await expect(page.getByTestId('combat-p1-sequence')).toHaveText('light (running)');
  await expect(stunRow.getByRole('listitem')).toHaveText(['46buf']);

  await button(page, 'Reset').click();
  await expect(stunRow).toHaveCount(0);
});

test('fireball: the projectile hitbox flies as player 1 hitbox until it hits', async ({
  page,
}, testInfo) => {
  await openLab(page, COMBAT_LAB, 'Combat Lab');
  await page.getByRole('combobox', { name: 'Move' }).selectOption('fireball');
  await expectNeutralAtFrameZero(page);
  const hitbox = boxes(page, 'hitbox');

  // The fireball starts on frame 3 and spawns its projectile on move frame 12: after 16 steps.
  await stepTo(page, 15);
  await expect(hitbox).toHaveCount(0);
  await stepTo(page, 16);
  await expect(page.getByTestId('combat-p1-move-frame')).toHaveText('12');
  await expect(hitbox).toHaveCount(1);
  await expect(hitbox).toHaveAttribute('data-player', '1');
  await expect(page.getByTestId('combat-hitboxes')).toHaveText('1');
  // 3000 × 3000 around the projectile, 10000 up: 30 wide, top at -(8500 + 3000) / 100.
  await expect(hitbox).toHaveAttribute('width', '30');
  await expect(hitbox).toHaveAttribute('y', '-115');
  const spawnX = Number(await hitbox.getAttribute('x'));
  // 600 a tick: 6 world units.
  await stepTo(page, 20);
  await expect(hitbox).toHaveAttribute('x', String(spawnX + 24));
  await page.screenshot({
    path: testInfo.outputPath('combat-fireball-flying.png'),
    fullPage: true,
  });

  // It reaches player 2 and is gone: player 2 loses the fireball's 60.
  await stepTo(page, 40);
  await expect(hitbox).toHaveCount(0);
  await expect(page.getByTestId('combat-hitboxes')).toHaveText('0');
  await expect(page.getByTestId('combat-hit')).not.toHaveText('-');
  await expect(page.getByTestId('combat-p2-health')).toContainText('940');
});

test('throw: the whiffing throw draws P1 grab on its active frames only, no hit', async ({
  page,
}, testInfo) => {
  await openLab(page, COMBAT_LAB, 'Combat Lab');
  await page.getByRole('combobox', { name: 'Move' }).selectOption('throw');
  await expectNeutralAtFrameZero(page);
  const grab = boxes(page, 'throw');
  const label = page.getByTestId('combat-view').getByText('P1 grab', { exact: true });
  const p1Pushbox = boxes(page, 'pushbox').and(page.locator('[data-player="1"]'));
  await expect(grab).toHaveCount(0);
  // 3 / 2 / 20: one cell per move frame.
  await expect(page.getByTestId('combat-timeline').getByRole('listitem')).toHaveText([
    ...Array<string>(3).fill('S'),
    ...Array<string>(2).fill('A'),
    ...Array<string>(20).fill('R'),
  ]);

  // The command fires on frame 2: move frame k shows after k + 3 steps.
  await stepTo(page, 5);
  await expect(page.getByTestId('combat-p1-move-frame')).toHaveText('2');
  await expect(grab).toHaveCount(0);
  for (const step of [6, 7]) {
    await stepTo(page, step);
    await expect(page.getByTestId('combat-p1-move')).toHaveText('throw');
    await expect(page.getByTestId('combat-p1-move-frame')).toHaveText(String(step - 3));
    await expect(page.getByTestId('combat-p1-phase')).toHaveText('active');
    await expect(grab).toHaveCount(1);
    await expect(grab).toHaveAttribute('data-player', '1');
    // Box { x: 1000, y: 5000, width: 5000, height: 6000 } in front of P1: 40 past its pushbox.
    await expect(grab).toHaveAttribute('width', '50');
    await expect(grab).toHaveAttribute('height', '60');
    await expect(grab).toHaveAttribute('y', '-110');
    const pushX = Number(await p1Pushbox.getAttribute('x'));
    await expect(grab).toHaveAttribute('x', String(pushX + 40));
    await expect(grab).toHaveAttribute('stroke-dasharray', '6 2 1 2');
    await expect(label).toBeVisible();
    // The label sits 2 past the box's right edge (40 + 50 + 2), clear of P1's box outlines.
    await expect(label).toHaveAttribute('x', String(pushX + 92));
    // A throw box is not a hitbox, and the whiff touches nobody.
    await expect(page.getByTestId('combat-hitboxes')).toHaveText('0');
    await expect(page.getByTestId('combat-hit')).toHaveText('none');
    await expect(page.getByTestId('combat-p2-health')).toHaveText('1000 / 1000');
    if (step === 6) {
      await page.screenshot({
        path: testInfo.outputPath('combat-throw-active.png'),
        fullPage: true,
      });
    }
  }

  await stepTo(page, 8);
  await expect(page.getByTestId('combat-p1-phase')).toHaveText('recovery');
  await expect(grab).toHaveCount(0);
  await expect(label).toHaveCount(0);
  await stepTo(page, 28);
  await expect(page.getByTestId('combat-p1-move')).toHaveText('neutral');
  await expect(page.getByTestId('combat-hit')).toHaveText('none');
  await expect(page.getByTestId('combat-p2-health')).toHaveText('1000 / 1000');

  // Reset clears a box that is out. stepTo reads the frame once, so wait for Reset to land first:
  // read before React re-renders, 28 >= 6 means no steps are pressed at all.
  await button(page, 'Reset').click();
  await expectNeutralAtFrameZero(page);
  await stepTo(page, 6);
  await expect(grab).toHaveCount(1);
  await button(page, 'Reset').click();
  await expectNeutralAtFrameZero(page);
  await expect(grab).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Move' })).toHaveValue('throw');
});
