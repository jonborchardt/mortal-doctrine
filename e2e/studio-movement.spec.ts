import { expect, test, type Page } from '@playwright/test';
import { openLab } from './lab';

const MOVEMENT_LAB = '/labs/movement';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/**
 * Steps the lab to `frame`. One actionability-checked focus, then one Enter per tick: a click per
 * tick waits for stability every time and overran the test timeout on a loaded machine (0212).
 */
async function stepTo(page: Page, frame: number) {
  const readout = page.getByTestId('movement-frame');
  const current = Number(await readout.textContent());
  const step = button(page, 'Step');
  await expect(step).toBeEnabled();
  await step.focus();
  for (let i = current; i < frame; i++) await page.keyboard.press('Enter');
  await expect(readout).toHaveText(String(frame));
}

test('movement lab is listed under Simulation and loads directly, paused at the fixture', async ({
  page,
}) => {
  await page.goto('/');
  const link = page.getByRole('navigation', { name: 'Labs' }).getByRole('link', {
    name: 'Movement Lab',
  });
  await expect(link).toHaveAttribute('href', MOVEMENT_LAB);

  await openLab(page, MOVEMENT_LAB, 'Movement Lab');
  await expect(page.getByRole('heading', { name: 'Movement Lab' })).toBeVisible();
  // StrictMode mounts twice in development: exactly one view must remain.
  await expect(page.getByTestId('movement-view')).toHaveCount(1);
  await expect(page.getByTestId('movement-frame')).toHaveText('0');
  await expect(button(page, 'Play')).toBeVisible();
  await expect(page.getByTestId('movement-p1-x')).toHaveText('24000');
  await expect(page.getByTestId('movement-p2-x')).toHaveText('72000');
  await expect(page.getByTestId('movement-p1-facing')).toHaveText('right');
  await expect(page.getByTestId('movement-p2-facing')).toHaveText('left');
  await expect(page.getByTestId('movement-p1-state')).toHaveText('standing');
  // Readouts are a table with named rows and columns, and they describe the view.
  const readouts = page.getByRole('table', { name: 'Fighter readouts' });
  await expect(readouts.getByRole('rowheader')).toHaveText(['Player 1', 'Player 2']);
  await expect(readouts.getByRole('columnheader')).toHaveText([
    'x',
    'y',
    'vx',
    'vy',
    'facing',
    'state',
  ]);
  await expect(page.getByTestId('movement-view')).toHaveAttribute(
    'aria-describedby',
    'movement-readouts',
  );
  // Player identity is not colour only: each box carries a text label.
  await expect(page.getByTestId('movement-view').locator('text')).toHaveText(['P1', 'P2']);
});

test('neutral jump: apex on the expected frame, landing, parameter set, Reset', async ({
  page,
}) => {
  await openLab(page, MOVEMENT_LAB, 'Movement Lab');
  await page.getByRole('combobox', { name: 'Scenario' }).selectOption('neutral-jump');
  const y = page.getByTestId('movement-p1-y');
  const state = page.getByTestId('movement-p1-state');
  const events = page.getByTestId('movement-events').getByRole('listitem');
  await expect(page.getByTestId('movement-frame')).toHaveText('0');

  // Default set: jumpVelocity 1950, gravity 100 → y_n = 1950n − 50n(n − 1): 19950 on ticks 19
  // and 21, the apex 20000 only on tick 20.
  await stepTo(page, 1);
  await expect(y).toHaveText('1950');
  await expect(state).toHaveText('airborne');
  await expect(events).toHaveText(['frame 0: jump P1']);
  await stepTo(page, 19);
  await expect(y).toHaveText('19950');
  await stepTo(page, 20);
  await expect(y).toHaveText('20000');
  await stepTo(page, 21);
  await expect(y).toHaveText('19950');
  await stepTo(page, 40);
  await expect(y).toHaveText('0');
  await expect(state).toHaveText('standing');
  await expect(events).toHaveText(['frame 0: jump P1', 'frame 39: land P1']);

  // Ramped set: jumpVelocity 1750, gravity 90 → apex 17900, also at n = 20.
  await page.getByRole('combobox', { name: 'Parameter set' }).selectOption('ramped');
  await expect(page.getByTestId('movement-frame')).toHaveText('0');
  await expect(events).toHaveCount(0);
  await stepTo(page, 20);
  await expect(y).toHaveText('17900');

  await button(page, 'Reset').click();
  await expect(page.getByTestId('movement-frame')).toHaveText('0');
  await expect(y).toHaveText('0');
  await expect(page.getByTestId('movement-p1-x')).toHaveText('24000');
  await expect(events).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Parameter set' })).toHaveValue('ramped');
  await expect(page.getByTestId('movement-view')).toHaveCount(1);
});

test('review evidence: forward-jump arc with trace, and a corner push', async ({
  page,
}, testInfo) => {
  await openLab(page, MOVEMENT_LAB, 'Movement Lab');
  const frame = page.getByTestId('movement-frame');
  await page.getByRole('combobox', { name: 'Scenario' }).selectOption('forward-jump');
  await button(page, 'Play').click();
  await expect.poll(async () => Number(await frame.textContent())).toBeGreaterThan(45);
  await button(page, 'Pause').click();
  // Forward jump: 40 airborne ticks at 500 per tick from x 24000; the 500 landing slide stops
  // after one more tick (friction 400).
  await expect(page.getByTestId('movement-p1-x')).toHaveText('44100');
  await expect(page.getByTestId('movement-p1-state')).toHaveText('standing');
  await page.getByTestId('movement-view').screenshot({
    path: testInfo.outputPath('movement-lab-forward-jump-arc.png'),
  });

  await page.getByRole('combobox', { name: 'Scenario' }).selectOption('corner-push');
  await button(page, 'Play').click();
  // Player 1 pushes player 2 into the right corner on frame 209, then stops against it.
  await expect(page.getByTestId('movement-events').getByRole('listitem')).toHaveText(
    ['frame 209: wall-contact P2 right'],
    { timeout: 15_000 },
  );
  await button(page, 'Pause').click();
  await expect(page.getByTestId('movement-p1-x')).toHaveText('87000');
  await expect(page.getByTestId('movement-p2-x')).toHaveText('93000');
  await page.screenshot({ path: testInfo.outputPath('movement-lab-corner-push.png') });
});

const LIVE_LABEL = 'Live input (keyboard / gamepad)';

/** Opens the lab and chooses the live source: paused at frame 0 on the start positions. */
async function openLive(page: Page) {
  await openLab(page, MOVEMENT_LAB, 'Movement Lab');
  await page.getByRole('combobox', { name: 'Scenario' }).selectOption({ label: LIVE_LABEL });
  await expect(page.getByRole('combobox', { name: 'Scenario' })).toHaveValue('live');
  await expect(page.getByTestId('movement-frame')).toHaveText('0');
}

async function expectStart(page: Page) {
  await expect(page.getByTestId('movement-frame')).toHaveText('0');
  await expect(page.getByTestId('movement-events').getByRole('listitem')).toHaveCount(0);
  await expect(page.getByTestId('movement-p1-x')).toHaveText('24000');
  await expect(page.getByTestId('movement-p2-x')).toHaveText('72000');
  for (const player of ['p1', 'p2']) {
    await expect(page.getByTestId(`movement-${player}-y`)).toHaveText('0');
    await expect(page.getByTestId(`movement-${player}-state`)).toHaveText('standing');
  }
}

test('live input: idle at the start, then walking matches the scripted walk', async ({ page }) => {
  await openLab(page, MOVEMENT_LAB, 'Movement Lab');
  const x = page.getByTestId('movement-p1-x');
  // The scripted reference: `walk-forward` (the default scenario) after 5 ticks.
  await stepTo(page, 5);
  const scripted = await x.textContent();
  expect(Number(scripted)).toBeGreaterThan(24000);

  await page.getByRole('combobox', { name: 'Scenario' }).selectOption({ label: LIVE_LABEL });
  await expectStart(page);
  await expect(button(page, 'Play')).toBeVisible();
  // No key held: nothing moves.
  await stepTo(page, 3);
  await expect(x).toHaveText('24000');
  await expect(page.getByTestId('movement-p2-x')).toHaveText('72000');
  await button(page, 'Reset').click();
  await expectStart(page);

  await page.keyboard.down('KeyD');
  await stepTo(page, 5);
  await page.keyboard.up('KeyD');
  await expect(x).toHaveText(scripted ?? '');
  await expect(page.getByTestId('movement-p1-state')).toHaveText('standing');
  await expect(page.getByTestId('movement-p2-x')).toHaveText('72000');
  // Released: the fighter stops (one tick for any slide, then x holds).
  await stepTo(page, 6);
  const stopped = await x.textContent();
  await stepTo(page, 9);
  await expect(x).toHaveText(stopped ?? '');
});

test('live input: crouch while held, and player 2 on the numpad', async ({ page }) => {
  await openLive(page);
  const state = page.getByTestId('movement-p1-state');
  await page.keyboard.down('KeyS');
  await stepTo(page, 1);
  await expect(state).toHaveText('crouching');
  await page.keyboard.up('KeyS');
  await stepTo(page, 2);
  await expect(state).toHaveText('standing');

  await page.keyboard.down('Numpad4');
  await stepTo(page, 4);
  await page.keyboard.up('Numpad4');
  expect(Number(await page.getByTestId('movement-p2-x').textContent())).toBeLessThan(72000);
  await expect(page.getByTestId('movement-p1-x')).toHaveText('24000');
});

test('live input: a jump lands on the scripted frame; Reset drains held keys; a scripted scenario then plays its script', async ({
  page,
}, testInfo) => {
  await openLive(page);
  const scenario = page.getByRole('combobox', { name: 'Scenario' });
  const y = page.getByTestId('movement-p1-y');
  const state = page.getByTestId('movement-p1-state');
  const events = page.getByTestId('movement-events').getByRole('listitem');
  await page.keyboard.down('KeyW');
  await stepTo(page, 1);
  await page.keyboard.up('KeyW');
  await expect(state).toHaveText('airborne');
  await expect(y).toHaveText('1950');
  await expect(events).toHaveText(['frame 0: jump P1']);
  await stepTo(page, 20);
  await expect(y).toHaveText('20000');
  await page.screenshot({ path: testInfo.outputPath('movement-lab-live-jump.png') });
  await stepTo(page, 40);
  await expect(state).toHaveText('standing');
  await expect(events).toHaveText(['frame 0: jump P1', 'frame 39: land P1']);

  // A key held across Reset, and one tapped before it, are gone by the next Step.
  await page.keyboard.press('KeyW');
  await page.keyboard.down('KeyD');
  await button(page, 'Reset').click();
  await page.keyboard.up('KeyD');
  await expect(scenario).toHaveValue('live');
  await expectStart(page);
  await stepTo(page, 2);
  await expect(page.getByTestId('movement-p1-x')).toHaveText('24000');
  await expect(y).toHaveText('0');
  await expect(events).toHaveCount(0);

  // Back on a scripted scenario the script drives player 1 again, whatever the keyboard does.
  await scenario.selectOption('neutral-jump');
  await expect(page.getByTestId('movement-frame')).toHaveText('0');
  await stepTo(page, 1);
  await expect(y).toHaveText('1950');
  await expect(events).toHaveText(['frame 0: jump P1']);
});

test('live input: gameplay keys on a focused select drive the fighter, not the select', async ({
  page,
}) => {
  await openLive(page);
  const scenario = page.getByRole('combobox', { name: 'Scenario' });
  const set = page.getByRole('combobox', { name: 'Parameter set' });
  const frame = page.getByTestId('movement-frame');
  // `live` is the last option: without the guard ArrowUp would select the scenario above it.
  await scenario.focus();
  await page.keyboard.down('ArrowUp');
  await expect(scenario).toHaveValue('live');
  await button(page, 'Step').click();
  await page.keyboard.up('ArrowUp');
  await expect(scenario).toHaveValue('live');
  await expect(frame).toHaveText('1');
  await expect(page.getByTestId('movement-p1-state')).toHaveText('airborne');

  // `default` is the first set: without the guard ArrowDown would select `ramped` and reload.
  await stepTo(page, 3);
  await expect(set).toHaveValue('default');
  await set.focus();
  await page.keyboard.press('ArrowDown');
  await expect(set).toHaveValue('default');
  await expect(frame).toHaveText('3');
  await expect(scenario).toHaveValue('live');
});

test('live input: an opened select is changed with the arrows and Enter, as the help says', async ({
  page,
}) => {
  await openLive(page);
  const scenario = page.getByRole('combobox', { name: 'Scenario' });
  const set = page.getByRole('combobox', { name: 'Parameter set' });
  await expect(page.getByText('open it with Alt+↓ or Space')).toBeVisible();
  // The help is each select's accessible description, so it is heard at the control it explains.
  const help =
    /While live, those keys do not change a focused Scenario or Parameters list: open it with Alt\+↓ or Space, then choose with the arrows and Enter\./;
  await expect(page.locator('p#movement-help')).toHaveCount(1);
  await expect(page.locator('[id="movement-help"]')).toHaveCount(1);
  for (const select of [scenario, set]) {
    await expect(select).toHaveAttribute('aria-describedby', 'movement-help');
    await expect(select).toHaveAccessibleDescription(help);
  }

  // `live` is the last option: ArrowUp in the open list moves to the last scripted scenario.
  await scenario.focus();
  await page.keyboard.press('Alt+ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(scenario).toHaveValue('max-separation');
  await expect(scenario).toBeFocused();
  await expect(page.getByTestId('movement-frame')).toHaveText('0');

  // Live again, the other opener on the other select: `default` is first, `ramped` below it.
  await scenario.selectOption({ label: LIVE_LABEL });
  await expect(scenario).toHaveValue('live');
  await set.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(set).toHaveValue('ramped');
  await expect(set).toBeFocused();
  await expect(scenario).toHaveValue('live');
});
