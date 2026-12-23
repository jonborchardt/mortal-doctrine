import { expect, test, type Locator, type Page } from '@playwright/test';
import { arenaCanvas, expectColours, type Point, type Rgb } from './canvas';

const SIMULATION_LAB = '/labs/simulation';
const readFrame = async (frame: Locator) => Number(await frame.textContent());

/** Loads the lab and waits for it to mount and its controls to be usable. */
async function openLab(page: Page) {
  await page.goto(SIMULATION_LAB);
  // The lab is a lazy chunk and its controls stay disabled until the renderer is initialised:
  // `goto` resolves before either, which can take longer than the default 5 s `expect` budget
  // under full-suite load. Waiting here keeps later assertions measuring only their own behaviour
  // (ticket 0338).
  await expect(page.getByRole('heading', { name: 'Simulation Lab' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole('button', { name: 'Pause' })).toBeEnabled({ timeout: 30_000 });
}

async function pausedAt(page: Page): Promise<number> {
  const frame = page.getByTestId('sim-frame');
  await expect.poll(() => readFrame(frame)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  return readFrame(frame);
}

test('home lists available labs and planned labs are not links', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Labs' });
  await expect(nav.getByRole('link', { name: 'Simulation Lab' })).toHaveAttribute(
    'href',
    SIMULATION_LAB,
  );
  await expect(nav.getByText('Combo Lab')).toHaveAttribute('aria-disabled', 'true');
  await expect(nav.getByRole('link', { name: 'Combo Lab' })).toHaveCount(0);

  await page
    .getByRole('main')
    .getByRole('link', { name: /Simulation Lab/ })
    .click();
  await expect(page).toHaveURL(SIMULATION_LAB);
  await expect(page.getByRole('heading', { name: 'Simulation Lab' })).toBeVisible();
});

test('unknown lab routes report not found', async ({ page }) => {
  await page.goto('/labs/does-not-exist');
  await expect(page.getByRole('alert')).toHaveText('No lab at /labs/does-not-exist.');
});

test('the Labs nav sits beside the lab on desktop and stacks above it at a 375px viewport', async ({
  page,
}, testInfo) => {
  await page.goto('/labs/sandbox');
  await expect(page.getByRole('heading', { name: 'Combat Sandbox' })).toBeVisible({
    timeout: 30_000,
  });
  const nav = page.getByRole('navigation', { name: 'Labs' });
  const main = page.getByRole('main');
  const box = async (locator: Locator) => {
    const b = await locator.boundingBox();
    if (!b) throw new Error('No bounding box');
    return b;
  };

  // Desktop: the 224px nav on the left, the lab to its right.
  await expect.poll(async () => (await box(nav)).width).toBe(224);
  await expect.poll(async () => (await box(main)).x).toBeGreaterThanOrEqual(224);

  // Narrow: the lab gets the viewport width (ticket 0573) and the nav is above it, still usable.
  await page.setViewportSize({ width: 375, height: 700 });
  await expect.poll(async () => (await box(main)).width).toBeGreaterThanOrEqual(300);
  await expect
    .poll(async () => {
      const n = await box(nav);
      return (await box(main)).y - (n.y + n.height);
    })
    .toBeGreaterThanOrEqual(0);
  await expect(nav.getByRole('link', { name: 'Simulation Lab' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('studio-shell-375.png'), fullPage: true });
});

test('simulation lab loads directly with exactly one canvas and live diagnostics', async ({
  page,
}) => {
  await openLab(page);
  // React StrictMode mounts, unmounts and remounts in development: a leaked renderer would
  // leave a second canvas behind.
  await expect(page.getByTestId('arena').locator('canvas')).toHaveCount(1);
  await expect(page.getByTestId('sim-tps')).toHaveText(/^\d+$/);
  await expect(page.getByTestId('render-fps')).toHaveText(/^\d+$/);
});

test('pauses, steps one frame, resets and resumes the simulation', async ({ page }) => {
  await openLab(page);
  const frame = page.getByTestId('sim-frame');
  const state = page.getByTestId('sim-state');

  // Paused: the displayed frame must equal the frame in the state view, and Step adds exactly one.
  const start = await pausedAt(page);
  await expect(state).toContainText(`"frame": ${start}`);
  await page.getByRole('button', { name: 'Step' }).click();
  await expect(frame).toHaveText(String(start + 1));
  await expect(state).toContainText(`"frame": ${start + 1}`);

  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(frame).toHaveText('0');
  await expect(state).toContainText('"x": 24000');
  await page.getByRole('button', { name: 'Step' }).click();
  await expect(frame).toHaveText('1');

  await page.getByRole('button', { name: 'Resume' }).click();
  await expect.poll(() => readFrame(frame)).toBeGreaterThan(1);
});

test('step applies held keyboard input to player one', async ({ page }) => {
  await openLab(page);
  await pausedAt(page);
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByTestId('sim-state')).toContainText('"x": 24000');

  await page.keyboard.down('KeyD');
  await page.getByRole('button', { name: 'Step' }).click();
  await page.keyboard.up('KeyD');
  await expect(page.getByTestId('sim-state')).toContainText('"x": 24400');
});

test('a key tapped between ticks is applied to exactly one step', async ({ page }) => {
  await openLab(page);
  await pausedAt(page);
  await page.getByRole('button', { name: 'Reset' }).click();
  const state = page.getByTestId('sim-state');
  const frame = page.getByTestId('sim-frame');
  await expect(state).toContainText('"x": 24000');

  await page.keyboard.down('KeyD');
  await page.keyboard.up('KeyD');
  await page.getByRole('button', { name: 'Step' }).click();
  await expect(frame).toHaveText('1');
  await expect(state).toContainText('"x": 24400');
  await page.getByRole('button', { name: 'Step' }).click();
  await expect(frame).toHaveText('2');
  await expect(state).toContainText('"x": 24400');
});

test('shows seed, RNG state, raw input history and wall-contact events; Reset clears them', async ({
  page,
}) => {
  await openLab(page);
  await pausedAt(page);
  await page.getByRole('button', { name: 'Reset' }).click();
  const frame = page.getByTestId('sim-frame');
  const seed = page.getByTestId('sim-seed');
  const rng = page.getByTestId('sim-rng');
  const history = page.getByTestId('input-history-p1');
  const events = page.getByTestId('sim-events').getByRole('listitem');
  await expect(frame).toHaveText('0');
  await expect(seed).toHaveText(/^\d+$/);
  const initialSeed = await seed.textContent();
  await expect(rng).toHaveText(/^-?\d+$/);
  const initialRng = await rng.textContent();
  await expect(history).toBeEmpty();
  await expect(events).toHaveCount(0);

  // Player one starts at x 240 and walks 4 per tick: the 53rd step (frame 52) reaches the edge.
  // Advance 10 five times, then single steps: a round-trip per tick overran the test timeout on a
  // loaded machine (0313). Advance 10 is pressed with Enter on the focused button, not clicked
  // (0313, 0345). Enter is unbound, so it never enters the input history.
  const step = page.getByRole('button', { name: 'Step' });
  await expect(step).toBeEnabled();
  await page.keyboard.down('KeyA');
  await page.getByRole('button', { name: 'Advance 10' }).focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('Enter');
  await step.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Enter');
  await page.keyboard.up('KeyA');
  await expect(frame).toHaveText('53');
  await expect(history).toContainText('←');
  await expect(events).toHaveCount(1);
  await expect(events.first()).toHaveText('frame 52: wall-contact P1 left');

  // Holding several keys while single-stepping records the raw frame, opposing directions kept.
  await page.keyboard.down('KeyD');
  await page.keyboard.down('ArrowLeft');
  await page.keyboard.down('KeyU');
  await page.keyboard.press('Enter');
  await page.keyboard.up('KeyU');
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.up('KeyD');
  await expect(history).toContainText(/← ←→1$/);

  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(frame).toHaveText('0');
  await expect(seed).toHaveText(initialSeed ?? '');
  await expect(rng).toHaveText(initialRng ?? '');
  await expect(history).toBeEmpty();
  await expect(events).toHaveCount(0);
});

test('Advance 10 runs ten ticks with the held input', async ({ page }) => {
  await openLab(page);
  await pausedAt(page);
  await page.getByRole('button', { name: 'Reset' }).click();
  const state = page.getByTestId('sim-state');
  const advance = page.getByRole('button', { name: 'Advance 10' });
  await expect(state).toContainText('"x": 24000');

  await page.keyboard.down('KeyD');
  await advance.click();
  await page.keyboard.up('KeyD');
  await expect(page.getByTestId('sim-frame')).toHaveText('10');
  await expect(state).toContainText('"x": 28000');
  await expect(page.getByTestId('input-history-p1')).toHaveText(Array(10).fill('→').join(' '));

  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(advance).toBeDisabled();
});

const PLAYER_ONE: Rgb = [0xe0, 0x53, 0x3d];
const FIXTURE: Rgb = [0x33, 0xff, 0x66];
const BACKGROUND: Rgb = [0x15, 0x13, 0x1c];
const FLOOR: Rgb = [0x4a, 0x44, 0x58];
// Default view at 960×540: 1 world unit = 1 px, ground line at y 460. The fixture is centred on
// world (240, 70) → C; S is 40 units left of C, inside the 96-px fixture but outside the 60-unit
// fighter (x 210..270).
const C: Point = { x: 240, y: 390 };
const S: Point = { x: 200, y: 390 };
const FLOOR_POINT: Point = { x: 480, y: 500 };

const fixtureSelect = (page: Page) => page.getByLabel('Fixture renderable');

interface FixtureLine {
  id: number;
  layer: string;
  updates: number;
  lastFrame: number;
  destroys: number;
  textures: string;
}

async function fixtureLines(page: Page): Promise<FixtureLine[]> {
  const text = (await page.getByTestId('fixture-log').textContent()) ?? '';
  return text.split('\n').flatMap((line) => {
    const match =
      /^#(\d+) (\w+): updates (\d+), last frame (-?\d+), destroyed (\d+), textures ([\w ]+)$/.exec(
        line,
      );
    if (!match) return [];
    const [, id, layer = '', updates, lastFrame, destroys, textures = ''] = match;
    return [
      {
        id: Number(id),
        layer,
        updates: Number(updates),
        lastFrame: Number(lastFrame),
        destroys: Number(destroys),
        textures,
      },
    ];
  });
}

const latestFixture = async (page: Page) => (await fixtureLines(page)).at(-1);
const fixtureById = async (page: Page, id: number) =>
  (await fixtureLines(page)).find((line) => line.id === id);

test('registered renderables draw in the layer they name, composited in declared order', async ({
  page,
}) => {
  await openLab(page);
  await pausedAt(page);
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByTestId('sim-frame')).toHaveText('0');

  // (a) No fixture: C is player one, S is not fixture-coloured; the floor is unchanged.
  await expectColours(page, [
    { point: C, colour: PLAYER_ONE },
    { point: S, colour: FIXTURE, not: true },
    { point: S, colour: BACKGROUND },
    { point: FLOOR_POINT, colour: FLOOR },
  ]);

  // (b) In `effects` (declared after `fighters`) the fixture covers the fighter.
  await fixtureSelect(page).selectOption('effects');
  await expect(page.getByTestId('fixture-size')).toHaveText('96×32');
  await expectColours(page, [
    { point: C, colour: FIXTURE },
    { point: S, colour: FIXTURE },
  ]);

  // (c) In `background` (declared before `fighters`) the fighter covers the fixture.
  await fixtureSelect(page).selectOption('background');
  await expect.poll(async () => (await latestFixture(page))?.layer).toBe('background');
  await expectColours(page, [
    { point: C, colour: PLAYER_ONE },
    { point: S, colour: FIXTURE },
  ]);

  // The fixture receives advancing snapshot frames while running.
  const whilePaused = (await latestFixture(page))?.lastFrame ?? 0;
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect
    .poll(async () => (await latestFixture(page))?.lastFrame ?? -1)
    .toBeGreaterThan(whilePaused + 5);
});

// Player one's placeholder is its pushbox with the feet at its (x, y): standing 60×120 (y 340..460),
// crouching 60×70 (y 390..460). UPPER is inside the standing body but above crouch height; FEET is
// just above the ground line, left behind after one tick of a jump (feet 19.5 px up).
const UPPER: Point = { x: 240, y: 360 };
const FEET: Point = { x: 240, y: 455 };

test('placeholder fighters draw from y and the current pushbox (crouch, jump)', async ({
  page,
}, testInfo) => {
  await openLab(page);
  await pausedAt(page);
  await page.getByRole('button', { name: 'Reset' }).click();
  const frame = page.getByTestId('sim-frame');
  const state = page.getByTestId('sim-state');
  const step = page.getByRole('button', { name: 'Step' });
  await expect(frame).toHaveText('0');
  await expectColours(page, [
    { point: UPPER, colour: PLAYER_ONE },
    { point: FEET, colour: PLAYER_ONE },
  ]);

  await page.keyboard.down('KeyS');
  await step.click();
  await page.keyboard.up('KeyS');
  await expect(frame).toHaveText('1');
  await expect(state).toContainText('"crouching": true');
  await expectColours(page, [
    { point: UPPER, colour: PLAYER_ONE, not: true },
    { point: FEET, colour: PLAYER_ONE },
  ]);
  // Review evidence: player one crouching, then mid-jump.
  await page.screenshot({ path: testInfo.outputPath('simulation-lab-crouch.png') });

  await page.keyboard.down('KeyW');
  await step.click();
  await page.keyboard.up('KeyW');
  await expect(frame).toHaveText('2');
  await expect(state).toContainText('"grounded": false');
  await expectColours(page, [{ point: FEET, colour: PLAYER_ONE, not: true }]);
  await page.screenshot({ path: testInfo.outputPath('simulation-lab-jump.png') });
});

test('texture resolution selects the fixture texture logical size', async ({ page }) => {
  await openLab(page);
  const size = page.getByTestId('fixture-size');
  await expect(size).toHaveText('off');
  await fixtureSelect(page).selectOption('effects');
  await expect(size).toHaveText('96×32');
  await page.getByLabel('Texture resolution').selectOption('1');
  await expect(size).toHaveText('192×64');
  await page.getByLabel('Texture resolution').selectOption('2');
  await expect(size).toHaveText('96×32');
});

test('a texture that fails to load reports its id and URL without leaking a canvas', async ({
  page,
}) => {
  await page.route('**/fixture-block@2x.png', (route) => route.fulfill({ status: 404 }));
  await openLab(page);
  await expect(arenaCanvas(page)).toHaveCount(1);
  await fixtureSelect(page).selectOption('effects');
  const error = page.getByTestId('fixture-error');
  await expect(error).toContainText('fixture-block');
  await expect(error).toContainText('/fixtures/renderer/textures/fixture-block@2x.png');
  await expect(page.getByTestId('fixture-size')).toHaveText('failed');
  await expect(arenaCanvas(page)).toHaveCount(1);
});

test('the viewport select recreates the loop at the chosen size, leaving one canvas', async ({
  page,
}) => {
  await openLab(page);
  await expect(arenaCanvas(page)).toHaveCount(1);
  await expect(arenaCanvas(page)).toHaveAttribute('width', '960');
  await expect(arenaCanvas(page)).toHaveAttribute('height', '540');
  await page.getByLabel('Viewport').selectOption('640x360');
  await expect(arenaCanvas(page)).toHaveCount(1);
  await expect(arenaCanvas(page)).toHaveAttribute('width', '640');
  await expect(arenaCanvas(page)).toHaveAttribute('height', '360');
  await expect.poll(() => readFrame(page.getByTestId('sim-frame'))).toBeGreaterThan(0);
});

test('destroying a loop tears down its registered renderable and releases its textures', async ({
  page,
}) => {
  await openLab(page);
  await fixtureSelect(page).selectOption('effects');
  await expect.poll(async () => (await latestFixture(page))?.updates ?? 0).toBeGreaterThan(0);
  const old = await latestFixture(page);
  if (!old) throw new Error('No fixture record');
  expect(old).toMatchObject({ destroys: 0, textures: 'loaded' });

  await page.getByLabel('Viewport').selectOption('640x360');
  await expect(arenaCanvas(page)).toHaveCount(1);
  await expect(arenaCanvas(page)).toHaveAttribute('width', '640');
  await expect
    .poll(() => fixtureById(page, old.id))
    .toMatchObject({ destroys: 1, textures: 'released' });
  const frozen = await fixtureById(page, old.id);

  // The new loop's fixture keeps updating while the destroyed one stays frozen.
  await expect.poll(async () => (await latestFixture(page))?.id ?? 0).toBeGreaterThan(old.id);
  const frame = page.getByTestId('sim-frame');
  const start = await readFrame(frame);
  await expect.poll(() => readFrame(frame)).toBeGreaterThan(start + 30);
  expect(await fixtureById(page, old.id)).toEqual(frozen);
  expect((await latestFixture(page))?.updates).toBeGreaterThan(0);
});

test('gameplay arrow keys on a focused lab select change neither the select nor the viewport', async ({
  page,
}) => {
  await openLab(page);
  const paused = await pausedAt(page);
  for (const [label, value] of [
    ['Viewport', '960x540'],
    ['Fixture renderable', 'off'],
    ['Texture resolution', '2'],
  ] as const) {
    const select = page.getByLabel(label);
    await select.focus();
    await page.keyboard.press('ArrowDown');
    await expect(select).toHaveValue(value);
  }
  await expect(arenaCanvas(page)).toHaveAttribute('width', '960');
  await expect(page.getByTestId('sim-frame')).toHaveText(String(paused));
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
});

test('the interpolation checkbox switches the alpha readout', async ({ page }) => {
  await openLab(page);
  const alpha = page.getByTestId('render-alpha');
  const checkbox = page.getByLabel('Interpolation');
  await expect(alpha).toHaveText('off');
  await checkbox.check();
  await expect(alpha).toHaveText(/^0\.\d{3}$/);
  await checkbox.uncheck();
  await expect(alpha).toHaveText('off');
});
