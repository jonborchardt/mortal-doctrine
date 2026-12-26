import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { contrast, expectColours, sampleColours, type Rgb } from './canvas';
import { expectArrowKeysDoNotScroll, expectFitsAcross, restingPushboxes } from './playground';
import { expectPortraitsDrawn } from './portraits';

/** The axe violations (WCAG 2.0 to 2.2, A and AA) on the whole page, one line per node. */
async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
    .analyze();
  return found.flatMap(({ id, nodes }) => nodes.map(({ target }) => `${id}: ${target.join(' ')}`));
}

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
  await expect(page.getByTestId('frame-ms')).toHaveText(/^\d+\.\d\d$/);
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
// line at y = 460. The default picks are the Bishop twice. His mitre's cream base fill
// (`characters/bishop/art/mitre.svg`, the reference part of `tests/alternate.test.ts`) is solid
// at (148, 224) after the round's intro, measured on a screenshot of this rest view; player 2,
// mirrored about the canvas centre, at (812, 224). Below the ground line is the church's stone
// floor, and between the fighters a pew of its nave, each measured there too.
const FLOOR: Rgb = [0x3a, 0x35, 0x40];
const PEW: Rgb = [0x45, 0x3c, 0x36];
const MITRE_PLAIN: Rgb = [0xfb, 0xf5, 0xe0];
// Player 2 of a mirror match wears the Bishop's alternate colours (ticket 0670): the mitre's
// cream multiplied by its tint (`characters/bishop/src/presentation.ts`).
const MITRE_ALTERNATE: Rgb = [0xad, 0xb5, 0xc5];
// The renderer's clear colour: what a gap in the arena would show.
const BACKGROUND: Rgb = [0x15, 0x13, 0x1c];
const AT_REST = [
  { point: { x: 480, y: 520 }, colour: FLOOR },
  { point: { x: 148, y: 224 }, colour: MITRE_PLAIN },
  { point: { x: 812, y: 224 }, colour: MITRE_ALTERNATE },
  { point: { x: 480, y: 380 }, colour: PEW },
];

/**
 * Waits for the stage, then samples it. The frame counter is written only by a fully built
 * stage, so the colour poll does not spend its time on a cold dev server or texture loading.
 */
async function expectMatchAtRest(page: Page) {
  await expect(page.getByTestId('sim-frame')).toHaveText(/\d+/, { timeout: 30_000 });
  await expectColours(page, AT_REST);
  // The two mitres differ in lightness, not in hue alone (ticket 0670).
  const [one = BACKGROUND, two = BACKGROUND] = await sampleColours(page, [
    { x: 148, y: 224 },
    { x: 812, y: 224 },
  ]);
  expect(contrast(one, two)).toBeGreaterThanOrEqual(1.5);
}

test('draws the church and both fighters with live textures, also after a reload', async ({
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

test('loads the church and its fighters from its own origin without errors', async ({
  page,
  baseURL,
}) => {
  // The stage has loaded both manifests and every texture once it draws.
  await toMatch(page);
  await expectMatchAtRest(page);
  const urls = requested.get(page) ?? [];
  const href = (path: string) => new URL(path, baseURL).href;
  expect(urls).toContain(href('/content/arena-church/manifest.json'));
  expect(urls.some((url) => url.startsWith(href('/content/arena-church/textures/')))).toBe(true);
  expect(urls.filter((url) => url.startsWith(href('/fixtures/arena/')))).toEqual([]);
  expect(urls).toContain(href('/content/character-bishop/manifest.json'));
  expect(urls.some((url) => url.startsWith(href('/content/character-bishop/textures/')))).toBe(
    true,
  );
  // Both fighters come from the Bishop's character package, not the Studio fixtures, and
  // nothing of the mannequin or the Training Hall is fetched.
  expect(urls.filter((url) => url.startsWith(href('/fixtures/')))).toEqual([]);
  expect(urls.filter((url) => /character-mannequin|arena-training-hall/.test(url))).toEqual([]);
  for (const url of urls.filter((url) => /^https?:/.test(url))) {
    expect(new URL(url).origin, url).toBe(new URL(baseURL ?? '').origin);
  }
  expect(problems.get(page)).toEqual([]);
});

// ADR 0008: the game serves the church and both fighters' assets, each manifest and every
// texture it names (the production build copies the same directories into `dist/content/`).
for (const name of ['arena-church', 'character-bishop', 'character-dervish']) {
  test(`serves the ${name} manifest and every texture it names`, async ({ request }) => {
    const response = await request.get(`/content/${name}/manifest.json`);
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
}

// The church is 960 world units wide and the standing pushbox 60, so a fighter at a wall stands
// 30 units from it. With both fighters at a wall the camera frames them at its closest zoom,
// clamped to the arena's visual bounds: the canvas's left edge is `visualBounds.left` at the
// left wall and its right edge `visualBounds.right` at the right wall. The church's images must
// cover the view there, at both canvas edges: the floor below the ground line (y = 460) and the
// wall above it. Its stone is textured, so each point is checked against the clear colour a gap
// would show, as the Arena Lab's church test does.
const EDGES = [2, 958].flatMap((x) =>
  [120, 300, 440, 500, 520].map((y) => ({ point: { x, y }, colour: BACKGROUND, not: true })),
);

test('the church covers the view at both camera extremes', async ({ page }, testInfo) => {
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
    path: testInfo.outputPath('game-church-left.png'),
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
    path: testInfo.outputPath('game-church-right.png'),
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
  // The roster's buttons by what they are for (docs/universal-mechanics.md, "Buttons and
  // controls"), true for the Bishop and the Dervish alike.
  // Each row: its name, then player 1's keys, player 2's keys, the pad.
  const bindings = page.getByTestId('bindings');
  await expect(bindings).toBeVisible();
  for (const [name, cells] of [
    [/^Walk/, ['A / D or ← →', 'Numpad 4 / 6', 'D-pad or left stick']],
    [/^Jump/, ['W or ↑', 'Numpad 8', 'Up']],
    [/^Crouch/, ['S or ↓', 'Numpad 5', 'Down']],
    [/^Light/, ['U', '1', 'X']],
    [/^Medium/, ['I', '2', 'Y']],
    [/^Heavy/, ['O', '3', 'RB']],
    [/^Mechanic \(.*Testament.*whirl/, ['J', '4', 'A']],
    [/^Throw/, ['K', '5', 'B']],
  ] as const) {
    await expect(bindings.getByRole('row', { name }).getByRole('cell'), String(name)).toHaveText(
      cells,
    );
  }
  await expect(bindings.getByRole('row', { name: /^Action/ }).getByRole('columnheader')).toHaveText(
    ['Action', 'Player 1', 'Player 2', 'Gamepad'],
  );
  await expect(bindings).toContainText('Block: hold back (away from the opponent).');
  await expect(bindings).toContainText('the first pad drives player 2, the second pad player 1');
  await expect(bindings).toContainText('Guard cancel: heavy + mechanic while blocking.');
  // Exactly these rows, in order: no mannequin move and no A6 (L / 6 / RT) row.
  await expect(bindings.getByRole('rowheader')).toHaveText([
    'Walk',
    'Jump',
    'Crouch',
    /^Light/,
    /^Medium/,
    /^Heavy/,
    /^Mechanic/,
    /^Throw/,
  ]);
  for (const stale of ['Lunge', 'Launcher', 'Overhead', 'overhead button', 'sweep', 'bounce']) {
    await expect(bindings, stale).not.toContainText(stale);
  }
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

// Character select (M4.15): a portrait per fighter beside its name, drawn from its rig and its
// served textures. Each texture is requested once while the screen is shown: StrictMode's double
// mount in development must not load a portrait twice.
test('character select shows each fighter with a drawn portrait, each texture fetched once', async ({
  page,
  baseURL,
}) => {
  await expect(page.getByRole('button', { name: 'Start' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Character select' })).toBeVisible();
  const fighters = page.getByRole('list', { name: 'Fighters' });
  for (const [id, name] of [
    ['bishop', 'The Bishop'],
    ['dervish', 'The Dervish'],
  ] as const) {
    const figure = fighters.getByRole('figure', { name });
    await expect(figure.locator('figcaption')).toHaveText(name);
    await expect(figure.getByRole('img', { name: `Portrait of ${name}` })).toBeVisible();
    await expect(page.getByTestId(`portrait-${id}`)).toBeVisible();
  }
  await expectPortraitsDrawn(page);
  expect(await violations(page)).toEqual([]);

  const textures = (requested.get(page) ?? []).filter((url) =>
    url.startsWith(new URL('/content/character-', baseURL).href),
  );
  expect(textures.some((url) => url.includes('/textures/'))).toBe(true);
  expect(repeated(textures.filter((url) => url.includes('/textures/')))).toEqual([]);
  expect(problems.get(page)).toEqual([]);
});

/** The entries of `urls` that appear more than once. */
const repeated = (urls: readonly string[]) =>
  [...new Set(urls)].filter((url) => urls.indexOf(url) !== urls.lastIndexOf(url));

// The three pairings (M4.15), each from the select screen on the keyboard: player 1 moves to
// their pick with D, player 2 with Numpad 6, then U and 1 confirm. Textures are counted over the
// match-load window only, from the confirm until the match canvas draws: the portraits' own
// requests come before it, and the match fetches each texture of a character once, also when
// both players picked it.
const PAIRINGS = [
  ['bishop', 'dervish'],
  ['bishop', 'bishop'],
  ['dervish', 'dervish'],
] as const;
const INDEX = { bishop: 0, dervish: 1 } as const;

for (const [one, two] of PAIRINGS) {
  test(`plays ${one} against ${two} in the church: drawn, running, a hit lands`, async ({
    page,
    baseURL,
  }) => {
    await expect(page.getByRole('button', { name: 'Start' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Character select' })).toBeVisible();
    for (let step = 0; step < INDEX[one]; step++) await page.keyboard.press('KeyD');
    for (let step = 0; step < INDEX[two]; step++) await page.keyboard.press('Numpad6');
    const name = { bishop: 'The Bishop', dervish: 'The Dervish' };
    await expect(
      page.getByRole('button', { name: `Player 1: ${name[one]}`, exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.getByRole('button', { name: `Player 2: ${name[two]}`, exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expectPortraitsDrawn(page);

    const window: string[] = [];
    const record = (request: { url(): string }) => window.push(request.url());
    page.on('request', record);
    await page.keyboard.press('KeyU');
    await page.keyboard.press('Digit1');
    // The frame counter is written only by a fully built stage, after its first draw.
    const frame = page.getByTestId('sim-frame');
    await expect(frame).toHaveText(/\d+/, { timeout: 30_000 });
    await expect(page.getByTestId('arena').locator('canvas')).toBeVisible();
    page.off('request', record);

    const textures = window.filter((url) =>
      new RegExp(`^${new URL('/content/', baseURL).href}character-[a-z]+/textures/`).test(url),
    );
    expect(repeated(textures)).toEqual([]);
    if (one === two) {
      const own = new URL(`/content/character-${one}/textures/`, baseURL).href;
      expect(textures.filter((url) => !url.startsWith(own))).toEqual([]);
    }
    await expect(page.getByTestId('arena')).toHaveAttribute(
      'aria-label',
      `Player 1's ${name[one]} against player 2's ${name[two]}`,
    );

    // Running: the frame counter advances.
    const first = Number(await frame.textContent());
    await expect.poll(async () => Number(await frame.textContent())).toBeGreaterThan(first);

    // A hit lands: after the round's intro player one walks in and lands a light (U).
    const number = (id: string) => async () => Number(await page.getByTestId(id).textContent());
    await page.keyboard.down('KeyD');
    await expect
      .poll(async () => (await number('p2-x')()) - (await number('p1-x')()), { timeout: 15_000 })
      .toBeLessThan(70);
    await page.keyboard.up('KeyD');
    await page.keyboard.press('KeyU');
    await expect.poll(number('hits')).toBeGreaterThan(0);
    await expect.poll(number('p2-health')).toBeLessThan(1000);

    const urls = requested.get(page) ?? [];
    expect(urls.filter((url) => /character-mannequin|arena-training-hall/.test(url))).toEqual([]);
    expect(problems.get(page)).toEqual([]);
  });
}
