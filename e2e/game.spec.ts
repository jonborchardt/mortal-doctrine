import { expect, test, type Page } from '@playwright/test';
import { contrast, expectColours, sampleColours, type Rgb } from './canvas';
import {
  expectArrowKeysDoNotScroll,
  expectBindings,
  expectFitsAcross,
  restingPushboxes,
} from './playground';

// What the page requested and what went wrong, collected from before the navigation.
const requested = new WeakMap<Page, string[]>();
const problems = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const urls: string[] = [];
  const errors: string[] = [];
  requested.set(page, urls);
  problems.set(page, errors);
  page.on('request', (request) => urls.push(request.url()));
  page.on('requestfailed', (request) => errors.push(`request failed: ${request.url()}`));
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`HTTP ${response.status()}: ${response.url()}`);
  });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  // `?debug`: the match screen shows the readouts and the Combat boxes toggle.
  await page.goto('/?debug');
});

/**
 * From the title through character select to the match screen, on the keyboard: Enter on the
 * focused Start, then player 1 confirms on U and player 2 on 1. Returns once the match screen is
 * shown; the match module may still be loading.
 */
async function toMatch(page: Page) {
  await expect(page.getByRole('button', { name: 'Start' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Character select' })).toBeVisible();
  await page.keyboard.press('KeyU');
  await page.keyboard.press('Digit1');
  await expect(page.getByTestId('arena')).toBeAttached();
}

test('loads the game with a rendered canvas and advancing counters', async ({ page }) => {
  await toMatch(page);
  await expect(page.getByRole('heading', { name: 'Mortal Doctrine' })).toBeVisible();
  await expect(page.getByTestId('arena').locator('canvas')).toBeVisible();
  // StrictMode mounts, unmounts and remounts in development: a leaked loop would leave two.
  await expect(page.getByTestId('arena').locator('canvas')).toHaveCount(1);
  await expect(page.getByTestId('arena').locator('canvas')).toHaveAttribute('width', '960');

  const frame = page.getByTestId('sim-frame');
  await expect(frame).toHaveText(/\d+/);
  const firstFrame = Number(await frame.textContent());
  await expect.poll(async () => Number(await frame.textContent())).toBeGreaterThan(firstFrame);
  await expect(page.getByTestId('render-fps')).toHaveText(/\d+/);
});

test('keyboard input moves player one', async ({ page }) => {
  await toMatch(page);
  const x = page.getByTestId('p1-x');
  await expect(x).toHaveText(/\d+/);
  const start = Number(await x.textContent());

  await page.keyboard.down('ArrowRight');
  await expect.poll(async () => Number(await x.textContent())).toBeGreaterThan(start);
  await page.keyboard.up('ArrowRight');

  const afterRight = Number(await x.textContent());
  await page.keyboard.down('KeyA');
  await expect.poll(async () => Number(await x.textContent())).toBeLessThan(afterRight);
  await page.keyboard.up('KeyA');
});

// The match at rest: the fighters' pushbox edges (210 and 750 world units) plus the
// 80-unit margin a side, so the camera shows 700 world units across the 960 px canvas (960 / 700
// = 1.3714 px per world unit), centred on x = 480 between the fighters at 240 and 720, ground
// line at y = 460. A mannequin's body attachment is centred 130 world units above its feet:
// x = 480 -/+ 240 x 1.3714 = 150.9 and 809.1, y = 460 - 130 x 1.3714 = 281.7.
const GROUND: Rgb = [120, 84, 56];
const BODY_PLAIN: Rgb = [0x4f, 0x8f, 0xd9];
// Player 2 of a mirror match wears the mannequin's alternate colours (ticket 0670): the body's
// blue multiplied by its tint `0xc070ff` (`characters/mannequin/src/presentation.ts`).
const BODY_ALTERNATE: Rgb = [0x3b, 0x3f, 0xd9];
const BACKGROUND: Rgb = [0x15, 0x13, 0x1c];
const AT_REST = [
  { point: { x: 480, y: 520 }, colour: GROUND },
  { point: { x: 151, y: 282 }, colour: BODY_PLAIN },
  { point: { x: 809, y: 282 }, colour: BODY_ALTERNATE },
  { point: { x: 480, y: 282 }, colour: BACKGROUND },
];

/**
 * Waits for the stage, then samples it. The frame counter is written only by a fully built
 * stage, so the colour poll does not spend its time on a cold dev server or texture loading.
 */
async function expectMatchAtRest(page: Page) {
  await expect(page.getByTestId('sim-frame')).toHaveText(/\d+/, { timeout: 30_000 });
  await expectColours(page, AT_REST);
  // The two bodies differ in lightness, not in hue alone (ticket 0670).
  const [one = BACKGROUND, two = BACKGROUND] = await sampleColours(page, [
    { x: 151, y: 282 },
    { x: 809, y: 282 },
  ]);
  expect(contrast(one, two)).toBeGreaterThanOrEqual(1.5);
}

test('draws the arena and both mannequins with live textures, also after a reload', async ({
  page,
}, testInfo) => {
  // The dev server renders in StrictMode: this stage is the second mount, built after the first
  // one was disposed. Released or missing textures would not draw these colours.
  await toMatch(page);
  await expectMatchAtRest(page);
  await expect(page.getByTestId('arena').locator('canvas')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('game-screen.png'), fullPage: true });

  await page.reload();
  await toMatch(page);
  await expectMatchAtRest(page);
  await expect(page.getByTestId('arena').locator('canvas')).toHaveCount(1);
});

test('a jump spawns effects and triggers audio cues', async ({ page }) => {
  await toMatch(page);
  const effects = page.getByTestId('effects-spawned');
  const cues = page.getByTestId('audio-cues');
  await expect(effects).toHaveText(/\d+/);
  await expect(cues).toHaveText(/\d+/);
  const effectsBefore = Number(await effects.textContent());
  const cuesBefore = Number(await cues.textContent());

  // The key press is also the gesture that unlocks audio.
  await page.keyboard.down('ArrowUp');
  await expect.poll(async () => Number(await effects.textContent())).toBeGreaterThan(effectsBefore);
  await expect.poll(async () => Number(await cues.textContent())).toBeGreaterThan(cuesBefore);
  await page.keyboard.up('ArrowUp');
});

test('loads the Training Hall and its fixtures from its own origin without errors', async ({
  page,
  baseURL,
}) => {
  // The stage has loaded both manifests and every texture once it draws.
  await toMatch(page);
  await expectMatchAtRest(page);
  const urls = requested.get(page) ?? [];
  const href = (path: string) => new URL(path, baseURL).href;
  expect(urls).toContain(href('/content/arena-training-hall/manifest.json'));
  expect(urls.some((url) => url.startsWith(href('/content/arena-training-hall/textures/')))).toBe(
    true,
  );
  expect(urls.filter((url) => url.startsWith(href('/fixtures/arena/')))).toEqual([]);
  expect(urls).toContain(href('/content/character-mannequin/manifest.json'));
  expect(urls.some((url) => url.startsWith(href('/content/character-mannequin/textures/')))).toBe(
    true,
  );
  // Both fighters come from the mannequin character package, not the Studio fixtures.
  expect(urls.filter((url) => url.startsWith(href('/fixtures/')))).toEqual([]);
  for (const url of urls.filter((url) => /^https?:/.test(url))) {
    expect(new URL(url).origin, url).toBe(new URL(baseURL ?? '').origin);
  }
  expect(problems.get(page)).toEqual([]);
});

// ADR 0008: the game serves the church too, before it plays in it (M4.15).
test('serves the church manifest and every texture it names', async ({ request }) => {
  const response = await request.get('/content/arena-church/manifest.json');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('application/json');
  const { textures } = (await response.json()) as { textures: Record<string, string> };
  const paths = Object.values(textures);
  expect(paths.length).toBeGreaterThan(0);
  for (const path of paths) {
    const texture = await request.get(new URL(path, response.url()).href);
    expect(texture.status(), path).toBe(200);
    expect(texture.headers()['content-type'], path).toBe('image/png');
  }
});

// The Training Hall is 960 world units wide and the standing pushbox 60, so a fighter at a wall
// stands 30 units from it. With both fighters at a wall the camera frames them at its closest
// zoom, clamped to the arena's visual bounds: the canvas's left edge is `visualBounds.left` at
// the left wall and its right edge `visualBounds.right` at the right wall. The ground image must
// cover the view there, at both canvas edges below the ground line (y = 460).
const EDGES = [
  { x: 2, y: 520 },
  { x: 958, y: 520 },
].map((point) => ({ point, colour: GROUND }));

test('the ground covers the view at both camera extremes', async ({ page }, testInfo) => {
  await toMatch(page);
  await expect(page.getByTestId('sim-frame')).toHaveText(/\d+/, { timeout: 30_000 });
  const p1 = page.getByTestId('p1-x');
  const p2 = page.getByTestId('p2-x');

  await page.keyboard.down('ArrowLeft');
  await page.keyboard.down('Numpad4');
  await expect(p1).toHaveText('30');
  await expect.poll(async () => Number(await p2.textContent())).toBeLessThan(200);
  await expectColours(page, EDGES);
  await page.screenshot({
    path: testInfo.outputPath('game-training-hall-left.png'),
    fullPage: true,
  });
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.up('Numpad4');

  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('Numpad6');
  await expect(p2).toHaveText('930');
  await expect.poll(async () => Number(await p1.textContent())).toBeGreaterThan(760);
  await expectColours(page, EDGES);
  await page.screenshot({
    path: testInfo.outputPath('game-training-hall-right.png'),
    fullPage: true,
  });
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('Numpad6');
});

test('shows a hit: the hits, effects and cue counts rise when player one lands a light', async ({
  page,
}) => {
  await toMatch(page);
  await expect(page.getByTestId('sim-frame')).toHaveText(/\d+/, { timeout: 30_000 });
  const number = (id: string) => async () => Number(await page.getByTestId(id).textContent());
  const counts = ['hits', 'effects-spawned', 'audio-cues'] as const;
  // Each count only ever rises, whenever it is read.
  const last: Record<string, number> = {};
  const read = async (id: string) => {
    const now = await number(id)();
    expect(now, id).toBeGreaterThanOrEqual(last[id] ?? 0);
    last[id] = now;
    return now;
  };
  await expect(page.getByTestId('hits')).toHaveText('0');
  await expect(page.getByTestId('blocks')).toHaveText('0');

  // Player one walks in until the pushboxes (60 wide) are about to touch.
  await page.keyboard.down('KeyD');
  await expect
    .poll(async () => (await number('p2-x')()) - (await number('p1-x')()))
    .toBeLessThan(70);
  await page.keyboard.up('KeyD');
  const before: Record<string, number> = {};
  for (const id of counts) before[id] = await read(id);

  await page.keyboard.press('KeyU');
  for (const id of counts) await expect.poll(() => read(id), id).toBeGreaterThan(before[id]!);
  await expect(page.getByTestId('blocks')).toHaveText('0');
  expect(problems.get(page)).toEqual([]);
});

test('shows the bindings of both players and the gamepad', async ({ page }) => {
  await expectBindings(page);
});

test('the combat boxes toggle is off on load and draws the pushboxes when pressed', async ({
  page,
}, testInfo) => {
  await toMatch(page);
  await expectMatchAtRest(page);
  const toggle = page.getByRole('button', { name: 'Combat boxes' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expectColours(page, restingPushboxes(true));
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expectColours(page, restingPushboxes(false));
  await page.screenshot({ path: testInfo.outputPath('game-boxes-on.png'), fullPage: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expectColours(page, restingPushboxes(true));
  await expect(page.getByTestId('arena').locator('canvas')).toHaveCount(1);
});

test('the combat boxes toggle is disabled until the match has loaded', async ({ page }) => {
  // Hold the lazily loaded match module back: before it arrives there is no match to show boxes.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/src/match.ts*', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/?debug');
  await toMatch(page);
  const toggle = page.getByRole('button', { name: 'Combat boxes' });
  await expect(toggle).toBeDisabled();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');

  release();
  await expect(toggle).toBeEnabled();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expectMatchAtRest(page);
  await expectColours(page, restingPushboxes(false));
});

test('arrow keys do not scroll the game screen', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 300 });
  await toMatch(page);
  await expectArrowKeysDoNotScroll(page, page.getByTestId('sim-frame'));
});

test('the readout row wraps inside a 375px viewport', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await toMatch(page);
  await expect(page.getByTestId('sim-frame')).toHaveText(/\d+/, { timeout: 30_000 });
  const row = page.getByTestId('readouts');
  await expectFitsAcross(row, () => ({ x: 0, width: 375 }));
  await page.screenshot({ path: testInfo.outputPath('game-375.png'), fullPage: true });
});

test('a real match: health does not refill after a combo ends', async ({ page }) => {
  await toMatch(page);
  await expect(page.getByTestId('sim-frame')).toHaveText(/\d+/, { timeout: 30_000 });
  const number = (id: string) => async () => Number(await page.getByTestId(id).textContent());
  await expect(page.getByTestId('p2-health')).toHaveText('1000');

  // After the round's intro player one walks in and lands one heavy (O).
  await page.keyboard.down('KeyD');
  await expect
    .poll(async () => (await number('p2-x')()) - (await number('p1-x')()), { timeout: 15_000 })
    .toBeLessThan(70);
  await page.keyboard.up('KeyD');
  await page.keyboard.press('KeyO');
  await expect(page.getByTestId('hits')).toHaveText('1');
  await expect.poll(number('p2-health')).toBeLessThan(1000);
  const health = await number('p2-health')();

  // Two seconds on, long after the hitstun (and so the combo) has ended, it is still down.
  const frame = await number('sim-frame')();
  await expect.poll(number('sim-frame'), { timeout: 15_000 }).toBeGreaterThan(frame + 120);
  expect(await number('p2-health')()).toBe(health);
});
