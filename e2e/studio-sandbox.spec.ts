import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  arenaCanvas,
  contrast,
  countPixels,
  expectColours,
  sampleColours,
  type Rgb,
} from './canvas';
import { expectArrowKeysDoNotScroll, expectFitsAcross, restingPushboxes } from './playground';

const SANDBOX = '/labs/sandbox';
// Both fighters standing at their start positions at full health. The lab starts running, so
// the frame is not part of it.
const FIXTURE = {
  'p1-x': '24000',
  'p1-y': '0',
  'p1-state': 'idle',
  'p1-health': '1.000',
  'p1-combo-hits': '-',
  'p2-x': '72000',
  'p2-y': '0',
  'p2-state': 'idle',
  'p2-health': '1.000',
  'p2-combo-hits': '-',
  // The move set's resources at their starts: meter 0 of 100, focus 1 of 3.
  'p1-resources': 'meter 0/100 focus 1/3',
  'p2-resources': 'meter 0/100 focus 1/3',
  // The move set's named state at its starts: no flag, no streak, the default stance.
  'p1-named-state': 'marked 0/1 streak 0/3 stance neutral',
  'p2-named-state': 'marked 0/1 streak 0/3 stance neutral',
  hits: '0',
  blocks: '0',
  'effects-spawned': '0',
  cues: '0',
} as const;

// The mannequins' body attachments at rest on the 960 px canvas, as in `game.spec.ts`.
const BODY_PLAIN: Rgb = [0x4f, 0x8f, 0xd9];
// Player 2 of a mirror match wears the mannequin's alternate colours (ticket 0670): the body's
// blue multiplied by its tint `0xc070ff` (`characters/mannequin/src/presentation.ts`).
const BODY_ALTERNATE: Rgb = [0x3b, 0x3f, 0xd9];
const BOTH_MANNEQUINS = [
  { point: { x: 151, y: 282 }, colour: BODY_PLAIN },
  { point: { x: 809, y: 282 }, colour: BODY_ALTERNATE },
];
// Player 2's mannequin opposite another character: not a mirror match, so in its own colours.
const P2_MANNEQUIN_PLAIN = [{ point: { x: 809, y: 282 }, colour: BODY_PLAIN }];

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const readout = (page: Page, key: string) => page.getByTestId(`sandbox-${key}`);
const numberOf = (page: Page, key: string) => async () =>
  Number(await readout(page, key).textContent());

/** Every readout in `expected` shows its text; waited for together, not one after another. */
async function expectReadouts(
  page: Page,
  expected: Readonly<Record<string, string | number | RegExp>>,
) {
  await Promise.all(
    Object.entries(expected).map(([key, text]) =>
      expect(readout(page, key), key).toHaveText(typeof text === 'number' ? String(text) : text),
    ),
  );
}

const expectFixture = (page: Page) => expectReadouts(page, FIXTURE);

/** Loads the lab and waits for its first drawn frame; it is running. */
async function openLab(page: Page) {
  await page.goto(SANDBOX);
  // The first load compiles the lab on a cold dev server and fetches two texture manifests.
  await expect(page.getByRole('heading', { name: 'Combat Sandbox' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(button(page, 'Pause')).toBeEnabled({ timeout: 30_000 });
  await expect(readout(page, 'frame')).toHaveText(/\d+/);
}

async function pause(page: Page) {
  await button(page, 'Pause').click();
  await expect(button(page, 'Step')).toBeEnabled();
}

/** Loads the lab, pauses it and resets: paused on frame 0 at the fixture. */
async function openPaused(page: Page) {
  await openLab(page);
  await pause(page);
  await button(page, 'Reset').click();
  await expect(readout(page, 'frame')).toHaveText('0');
  await expectFixture(page);
}

/**
 * Presses a button `times` times: focus once, then Enter each time. Not `click()` or
 * `locator.press()`, which re-check the button on every call.
 */
async function pressButton(page: Page, name: string, times: number) {
  if (times < 1) return;
  await button(page, name).focus();
  for (let press = 0; press < times; press++) await page.keyboard.press('Enter');
}

/** Runs one paused tick and waits for its drawn frame. */
async function stepTo(page: Page, frame: number) {
  await pressButton(page, 'Step', 1);
  await expect(readout(page, 'frame')).toHaveText(String(frame));
}

/**
 * Runs `count` paused ticks with `keys` held throughout (Advance 10 for the tens, Step for the
 * rest) and waits for the last one's drawn frame only. The ticks and the counts are the same as
 * `count` single steps. Returns the frame it ends on.
 */
async function stepHolding(page: Page, keys: readonly string[], count: number) {
  const [start] = await Promise.all([
    numberOf(page, 'frame')(),
    ...keys.map((key) => page.keyboard.down(key)),
  ]);
  const end = start + count;
  await pressButton(page, 'Advance 10', Math.floor(count / 10));
  await pressButton(page, 'Step', count % 10);
  await expect(readout(page, 'frame')).toHaveText(String(end));
  await Promise.all(keys.map((key) => page.keyboard.up(key)));
  return end;
}

/**
 * From a paused sandbox at the start positions (48000 apart): both players walk toward each
 * other, 400 a tick each, for 60 stepped ticks, so their pushboxes (6000 wide) meet mid-arena and
 * no later pushback reaches a wall (a wall contact has its own effect and cue). Returns the frame
 * it ends on.
 */
async function approach(page: Page) {
  const frame = await stepHolding(page, ['KeyD', 'Numpad4'], 60);
  const [p1, p2] = await Promise.all([numberOf(page, 'p1-x')(), numberOf(page, 'p2-x')()]);
  expect(p2 - p1).toBeLessThan(7000);
  return frame;
}

const COUNTS = ['hits', 'blocks', 'effects-spawned', 'cues'] as const;
type Counts = Record<(typeof COUNTS)[number], number>;
/** The text of each readout in `keys`, read together. */
async function readoutsOf(page: Page, keys: readonly string[]): Promise<Record<string, string>> {
  const texts = await Promise.all(keys.map((key) => readout(page, key).textContent()));
  return Object.fromEntries(keys.map((key, index) => [key, texts[index] ?? '']));
}
async function countsOf(page: Page): Promise<Counts> {
  const texts = await readoutsOf(page, COUNTS);
  return Object.fromEntries(COUNTS.map((key) => [key, Number(texts[key])])) as Counts;
}

/** Collects page errors and console errors; each test ends expecting none. */
function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

/** The Controls table's cells for button `id` (`A1`..`A6`): player 1, player 2, the pad. */
const buttonCells = (page: Page, id: string) =>
  page
    .getByTestId('bindings')
    .getByRole('row', { name: new RegExp(`^${id} `) })
    .getByRole('cell');

/** `player`'s move list row for `move`. */
const moveRow = (page: Page, player: 1 | 2, move: string) =>
  page.getByTestId(`sandbox-p${player}-moves`).getByRole('row', { name: new RegExp(`^${move} `) });

/**
 * `player`'s move list row for `move` shows `input` (the motion, then the button), `keys` and
 * `stance`, and `needs` when given; its live status is not checked here.
 */
async function expectMove(
  page: Page,
  player: 1 | 2,
  move: string,
  [input, keys, stance]: readonly [string, string, string],
  needs: string | RegExp = /.*/,
) {
  await expect(moveRow(page, player, move).getByRole('cell'), move).toHaveText([
    input,
    keys,
    stance,
    needs,
    /.*/,
  ]);
}

/**
 * The on-screen bindings with two mannequins: the direction rows, one row per button with each
 * player's key and the mannequin's name for the button, and the pad; and in each player's move
 * list the mannequin's normals and specials with that player's keys and their stance.
 */
async function expectSandboxBindings(page: Page) {
  const bindings = page.getByTestId('bindings');
  await expect(bindings).toBeVisible();
  const rows: [RegExp, string[]][] = [
    [/^Walk/, ['A / D or ← →', 'Numpad 4 / 6', 'D-pad or left stick']],
    [/^Jump/, ['W or ↑', 'Numpad 8', 'Up']],
    [/^Crouch/, ['S or ↓', 'Numpad 5', 'Down']],
    [/^A1 /, ['U punch', '1 punch', 'X']],
    [/^A2 /, ['I kick', '2 kick', 'Y']],
    [/^A3 /, ['O heavy', '3 heavy', 'RB']],
    [/^A4 /, ['J lunge', '4 lunge', 'A']],
    [/^A5 /, ['K throw', '5 throw', 'B']],
    [/^A6 /, ['L launcher', '6 launcher', 'RT']],
  ];
  for (const [name, cells] of rows) {
    await expect(bindings.getByRole('row', { name }).getByRole('cell'), String(name)).toHaveText(
      cells,
    );
  }
  await expect(bindings.getByRole('row', { name: /^Action/ }).getByRole('columnheader')).toHaveText(
    ['Action', 'Player 1', 'Player 2', 'Gamepad'],
  );
  await expect(bindings).toContainText('Block: hold back (away from the opponent).');
  await expect(bindings).toContainText('the first pad drives player 2, the second pad player 1');
  // Each move's button, key and stance, and the specials' motion, for each player's keys.
  for (const [player, punch, kick, heavy] of [
    [1, 'U', 'I', 'O'],
    [2, '1', '2', '3'],
  ] as const) {
    await expectMove(page, player, 'light', ['punch', punch, 'standing']);
    await expectMove(page, player, 'low', ['punch', punch, 'crouching']);
    await expectMove(page, player, 'overhead', ['kick', kick, 'standing']);
    await expectMove(page, player, 'jump-attack', ['kick', kick, 'airborne']);
    await expectMove(page, player, 'heavy', ['heavy', heavy, 'standing']);
    await expectMove(page, player, 'sweep', ['heavy', heavy, 'crouching']);
    await expectMove(page, player, 'special', ['↓ ↘ → kick', kick, 'standing']);
    await expectMove(page, player, 'super', ['↓ ↘ → punch', punch, 'standing'], '50 meter');
    await expectMove(page, player, 'fireball', ['↓ ↘ → heavy', heavy, 'standing']);
  }
}

const labsNav = (page: Page) => page.getByRole('navigation', { name: 'Labs' });

// The original single scenario overran the 30 s timeout under full-suite load, so it is split
// into three independent tests (0320, docs/testing.md).
// It is also slow: its two page loads can still overrun 30 s under full-suite load (0550).
test('combat sandbox is listed, runs, pauses, steps and resets', async ({ page }, testInfo) => {
  test.slow();
  const errors = collectErrors(page);

  await page.goto('/');
  await expect(labsNav(page).getByRole('link', { name: 'Combat Sandbox' })).toHaveAttribute(
    'href',
    SANDBOX,
  );

  // Opened directly, it is running from the fixture.
  await openLab(page);
  // React StrictMode mounts, unmounts and remounts in development: a leaked renderer would
  // leave a second canvas behind.
  await expect(arenaCanvas(page)).toHaveCount(1);
  await expectFixture(page);
  await expectColours(page, BOTH_MANNEQUINS);
  await expect(button(page, 'Step')).toBeDisabled();
  const running = await numberOf(page, 'frame')();
  await expect.poll(numberOf(page, 'frame')).toBeGreaterThan(running);
  await expect(readout(page, 'fps')).toHaveText(/^\d+$/);
  await expect(readout(page, 'frame-ms')).toHaveText(/^\d+\.\d\d$/);

  // Paused, Step runs exactly one tick.
  await pause(page);
  const paused = await numberOf(page, 'frame')();
  await stepTo(page, paused + 1);
  await stepTo(page, paused + 2);

  // Play makes the frame rise again, and only rise.
  await button(page, 'Play').click();
  await expect(button(page, 'Step')).toBeDisabled();
  let last = paused + 2;
  await expect
    .poll(async () => {
      const now = await numberOf(page, 'frame')();
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
      return now;
    })
    .toBeGreaterThan(paused + 10);

  // Reset while paused: frame 0, start positions, full health.
  await pause(page);
  await button(page, 'Reset').click();
  await expect(readout(page, 'frame')).toHaveText('0');
  await expectFixture(page);
  await page.screenshot({ path: testInfo.outputPath('sandbox-resting.png'), fullPage: true });
  expect(errors).toEqual([]);
});

test('combat sandbox toggles the combat boxes while paused at rest', async ({ page }, testInfo) => {
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openPaused(page);

  // Combat boxes, paused at rest: the pushbox outlines appear on the canvas.
  const toggle = button(page, 'Combat boxes');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expectColours(page, restingPushboxes(true));
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expectColours(page, restingPushboxes(false));
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-boxes-on.png') });
  await expect(readout(page, 'frame')).toHaveText('0');
  await expect(canvas).toHaveCount(1);
  expect(errors).toEqual([]);
});

/** The few browser APIs the contrast reading uses (e2e code is typed without the DOM lib). */
interface StyleBrowser {
  getComputedStyle(element: unknown): { color: string; backgroundColor: string };
  OffscreenCanvas: new (
    width: number,
    height: number,
  ) => {
    getContext(type: '2d'): {
      fillStyle: string;
      fillRect(x: number, y: number, w: number, h: number): void;
      getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
    } | null;
  };
}

/** The WCAG contrast of an element's computed text colour against its own background colour. */
async function labelContrast(control: Locator): Promise<number> {
  const [text, background] = await control.evaluate((element: unknown) => {
    const browser = globalThis as unknown as StyleBrowser;
    const context = new browser.OffscreenCanvas(1, 1).getContext('2d');
    if (!context) throw new Error('No 2D context');
    // Any CSS colour syntax (the theme's are oklch), read back as sRGB bytes.
    const bytes = (colour: string): [number, number, number] => {
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
      return [r, g, b];
    };
    const style = browser.getComputedStyle(element);
    return [bytes(style.color), bytes(style.backgroundColor)] as const;
  });
  return contrast(text, background);
}

test('church arena: loads from its package and draws behind the fighters, boxes and HUD', async ({
  page,
  request,
  baseURL,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const requested: string[] = [];
  page.on('request', (sent) => requested.push(sent.url()));
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`HTTP ${response.status()}: ${response.url()}`);
  });
  const canvas = arenaCanvas(page);
  await openLab(page);
  await expect(button(page, 'Placeholder')).toHaveAttribute('aria-pressed', 'true');
  expect(requested.filter((url) => url.includes('/content/arena-church/'))).toEqual([]);

  // Choosing the church builds a new stage and a new, running match; the button keeps focus.
  const church = button(page, 'Church');
  await church.click();
  await expect(church).toHaveAttribute('aria-pressed', 'true');
  await expect(church).toBeFocused();
  await expect(button(page, 'Placeholder')).toHaveAttribute('aria-pressed', 'false');
  await expect(button(page, 'Pause')).toBeEnabled({ timeout: 30_000 });
  // The unpressed arena button's label keeps 4.5:1 on its hover background (WCAG 1.4.3).
  await button(page, 'Placeholder').hover();
  await expect.poll(() => labelContrast(button(page, 'Placeholder'))).toBeGreaterThanOrEqual(4.5);
  await expect.poll(() => labelContrast(church)).toBeGreaterThanOrEqual(4.5);
  await page.mouse.move(0, 0);
  await expect(page.getByTestId('arena')).toHaveAttribute(
    'aria-label',
    'Two mannequin fighters in the church arena',
  );
  await expect(canvas).toHaveCount(1);
  await expectFixture(page);
  await expectColours(page, BOTH_MANNEQUINS);

  // The stage loaded the church manifest and every texture it names.
  const manifestUrl = new URL('/content/arena-church/manifest.json', baseURL).href;
  expect(requested).toContain(manifestUrl);
  const manifest = (await (await request.get(manifestUrl)).json()) as {
    textures: Record<string, string>;
  };
  for (const path of Object.values(manifest.textures)) {
    expect(requested, path).toContain(new URL(path, manifestUrl).href);
  }

  // Review evidence: both mannequins, the combat boxes and the HUD on the church, at the left
  // wall, the start positions and the right wall.
  await pause(page);
  const boxes = button(page, 'Combat boxes');
  await boxes.click();
  await expect(boxes).toHaveAttribute('aria-pressed', 'true');
  const shots = [
    ['left', 'Reset left corner', '3000', '9000'],
    ['centre', 'Reset', '24000', '72000'],
    ['right', 'Reset right corner', '87000', '93000'],
  ] as const;
  for (const [name, reset, p1, p2] of shots) {
    await button(page, reset).click();
    await expectReadouts(page, { 'p1-x': p1, 'p2-x': p2, 'p1-health': '1.000' });
    // The pushbox outlines are drawn: the reset frame is on the canvas.
    await expect.poll(() => countPixels(page, [0xb8, 0xb0, 0xc8])).toBeGreaterThan(100);
    await canvas.screenshot({ path: testInfo.outputPath(`sandbox-church-${name}.png`) });
  }
  await expect(canvas).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('combat sandbox survives leaving and comes back running from the fixture', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  const labs = labsNav(page);
  await openLab(page);
  // Boxes on before leaving, so the reset check after returning means something.
  const toggle = button(page, 'Combat boxes');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');

  // Leaving unmounts the lab; coming back builds one new, running session from the fixture.
  await labs.getByRole('link', { name: 'Simulation Lab' }).click();
  await expect(page.getByRole('heading', { name: 'Combat Sandbox' })).toHaveCount(0);
  await labs.getByRole('link', { name: 'Combat Sandbox' }).click();
  await expect(button(page, 'Pause')).toBeEnabled({ timeout: 30_000 });
  await expectFixture(page);
  await expect(canvas).toHaveCount(1);
  await expect(button(page, 'Combat boxes')).toHaveAttribute('aria-pressed', 'false');
  // The stage released its textures on leaving; the new one loaded and draws them again.
  await expectColours(page, BOTH_MANNEQUINS);
  expect(errors).toEqual([]);
});

// The stepped-input, proximity, chain and training scenarios were one test each until 0336: they
// timed out under parallel load, so each is split at its resets and steps in runs.
test('both players move on stepped keyboard input', async ({ page }) => {
  test.slow();
  await openPaused(page);

  // Each player: a held direction changes x, down crouches, up leaves the ground.
  const players = [
    { id: 'p1', toward: 'KeyD', away: 'KeyA', up: 'KeyW', down: 'KeyS', sign: 1 },
    { id: 'p2', toward: 'Numpad4', away: 'Numpad6', up: 'Numpad8', down: 'Numpad5', sign: -1 },
  ] as const;
  for (const { id, toward, away, up, down, sign } of players) {
    const start = Number(FIXTURE[`${id}-x`]);
    await stepHolding(page, [toward], 3);
    const walked = await numberOf(page, `${id}-x`)();
    expect((walked - start) * sign).toBeGreaterThan(0);
    await stepHolding(page, [away], 3);
    expect(((await numberOf(page, `${id}-x`)()) - walked) * sign).toBeLessThan(0);
    await stepHolding(page, [down], 2);
    await expect(readout(page, `${id}-state`)).toHaveText('crouch');
    await stepHolding(page, [up], 3);
    await expect(readout(page, `${id}-state`)).toHaveText('air');
    expect(await numberOf(page, `${id}-y`)()).toBeGreaterThan(0);
  }
});

// Each player in turn walks in and lands its light (P1 `U`, P2 `1`): it connects on the fourth
// tick, for 30 of 1000, with one spark and one cue.
for (const { light, defender, attacker } of [
  { light: 'KeyU', defender: 'p2', attacker: 'p1' },
  { light: 'Digit1', defender: 'p1', attacker: 'p2' },
] as const) {
  test(`${attacker} walks in and lands its light on ${defender}`, async ({ page }) => {
    test.slow();
    await openPaused(page);
    const start = await approach(page);
    await stepHolding(page, [light], 1);
    await stepHolding(page, [], 2);
    await expect(readout(page, `${defender}-health`)).toHaveText('1.000');
    const before = await countsOf(page);
    expect(before.hits).toBe(0);

    await stepTo(page, start + 4);
    const after = {
      ...before,
      hits: 1,
      'effects-spawned': before['effects-spawned'] + 1,
      cues: before.cues + 1,
    };
    await expectReadouts(page, {
      ...after,
      [`${defender}-health`]: '0.970',
      [`${attacker}-combo-hits`]: '1',
      [`${attacker}-combo-damage`]: '30',
    });
    // Nothing more comes of the same hit in the next four ticks.
    await stepHolding(page, [], 4);
    await expectReadouts(page, after);
  });
}

test('the lunge carries player one forward with its boxes, in open space and into the corner', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openPaused(page);
  await expect(buttonCells(page, 'A4')).toHaveText(['J lunge', '4 lunge', 'A']);
  await expectMove(page, 1, 'lunge', ['lunge', 'J', 'standing']);
  const toggle = button(page, 'Combat boxes');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');

  // Open space: J on tick 1 starts the lunge (move frame 0, no motion); move frames 1..6 move
  // 1000 each, then friction leaves 600 and 200 (`MOVE_SET_LUNGE`).
  await stepHolding(page, ['KeyJ'], 1);
  await expect(readout(page, 'p1-x')).toHaveText('24000');
  const expected = [25_000, 26_000, 27_000, 28_000, 29_000, 30_000, 30_600, 30_800];
  for (const [index, x] of expected.entries()) {
    await stepTo(page, index + 2);
    await expect(readout(page, 'p1-x')).toHaveText(String(x));
    // Review evidence: the boxes travel with the fighter (the hitbox is out on frames 4..6).
    if (index === 1 || index === 3) {
      await canvas.screenshot({ path: testInfo.outputPath(`sandbox-lunge-open-${index + 1}.png`) });
    }
  }
  await expect(readout(page, 'p2-x')).toHaveText('72000');
  await expect(readout(page, 'hits')).toHaveText('0');

  // Into the corner: player two stands pinned against the right wall, so the lunge stops at its
  // pushbox, connects, and the pushback moves player one back instead.
  await button(page, 'Reset right corner').click();
  await expect(readout(page, 'frame')).not.toHaveText('0');
  await expect(readout(page, 'p1-x')).toHaveText('87000');
  await expect(readout(page, 'p2-x')).toHaveText('93000');
  const start = await numberOf(page, 'frame')();
  await stepHolding(page, ['KeyJ'], 1);
  for (let tick = 2; tick <= 12; tick++) {
    await stepTo(page, start + tick);
    expect(await numberOf(page, 'p1-x')()).toBeLessThanOrEqual(87_000);
    await expect(readout(page, 'p2-x')).toHaveText('93000');
    if (tick === 5) {
      await canvas.screenshot({ path: testInfo.outputPath('sandbox-lunge-corner.png') });
    }
  }
  await expect(readout(page, 'hits')).toHaveText('1');
  await expect(canvas).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('outside the proximity guard box, player two walks back', async ({ page }) => {
  const errors = collectErrors(page);
  await openPaused(page);

  // Outside the overhead's proximity box (16000 ahead; the fighters start 48000 apart), player
  // two holding back (numpad 6) walks back as always.
  await stepHolding(page, ['KeyI', 'Numpad6'], 1);
  await expectReadouts(page, { 'p1-action': 'move overhead 0', 'p2-x': '72400' });
  await stepHolding(page, ['Numpad6'], 1);
  await expect(readout(page, 'p2-x')).toHaveText('72800');
  expect(errors).toEqual([]);
});

test('named state: the overhead enters the fury stance for 90 ticks, the low sets the flag', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  await openPaused(page);
  const initial = FIXTURE['p2-named-state'];

  // Far apart the overhead (I) whiffs, so nothing freezes: it starts on tick 0 and enters fury.
  await stepHolding(page, ['KeyI'], 1);
  await expectReadouts(page, {
    'p1-action': 'move overhead 0',
    'p1-named-state': 'marked 0/1 streak 0/3 stance fury 90',
    'p2-named-state': initial,
  });
  await stepHolding(page, [], 10);
  await expectReadouts(page, { 'p1-named-state': 'marked 0/1 streak 0/3 stance fury 80' });
  await page.screenshot({ path: testInfo.outputPath('sandbox-named-state.png'), fullPage: true });
  // The move ended long ago (30 frames): the stance outlasts it, to tick 89.
  await stepHolding(page, [], 79);
  await expectReadouts(page, {
    'p1-action': 'neutral',
    'p1-named-state': 'marked 0/1 streak 0/3 stance fury 1',
  });
  await stepHolding(page, [], 1);
  await expectReadouts(page, { 'p1-named-state': initial });
  // Crouching (S), then the low (S + U): its start sets the flag.
  await stepHolding(page, ['KeyS'], 1);
  await stepHolding(page, ['KeyS', 'KeyU'], 1);
  await expectReadouts(page, {
    'last-move': 'P1 low',
    'p1-named-state': 'marked 1/1 streak 0/3 stance neutral',
    'p2-named-state': initial,
  });
  expect(errors).toEqual([]);
});

/** Loads the lab paused at the fixture with the combat boxes shown, for review screenshots. */
async function openPausedWithBoxes(page: Page) {
  await openPaused(page);
  const toggle = button(page, 'Combat boxes');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
}

test('proximity guard holds player two in place until it blocks the overhead', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openPausedWithBoxes(page);

  // Inside the box, player two stays put from the overhead's move frame 0 until the hit on
  // frame 12, which it then blocks standing.
  const start = await approach(page);
  await stepHolding(page, [], 1);
  const guardedAt = (await readout(page, 'p2-x').textContent()) ?? '';
  await page.keyboard.down('Numpad6');
  await stepHolding(page, ['KeyI'], 1);
  await expect(readout(page, 'p1-action')).toHaveText('move overhead 0');
  for (let frame = 1; frame <= 11; frame++) {
    await stepTo(page, start + 2 + frame);
    await expectReadouts(page, {
      'p1-action': `move overhead ${frame}`,
      'p2-x': guardedAt,
      'p2-action': 'neutral',
    });
    // Review evidence: the yellow proximity box and player two's guard pose.
    if (frame === 6) {
      await canvas.screenshot({ path: testInfo.outputPath('sandbox-proximity-guard.png') });
    }
  }
  await expect(readout(page, 'blocks')).toHaveText('0');
  await stepTo(page, start + 14);
  await expectReadouts(page, { blocks: '1', hits: '0', 'p2-action': 'stun blockstun 10' });
  await page.keyboard.up('Numpad6');
  await expect(canvas).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('in the air, player two blocks the heavy and lands in recovery', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openPausedWithBoxes(page);

  // Air block: the heavy (O) is out on its move frame 4; player two jumps back one tick before
  // (numpad 8 + 6) and keeps holding back, so it blocks at 3800 up.
  await approach(page);
  await stepHolding(page, [], 1);
  await stepHolding(page, ['KeyO'], 1);
  await stepHolding(page, [], 2);
  await stepHolding(page, ['Numpad8', 'Numpad6'], 1);
  await expect(readout(page, 'p2-y')).toHaveText('1950');
  await stepHolding(page, ['Numpad6'], 1);
  await expectReadouts(page, {
    'p1-action': 'move heavy 4',
    'p2-y': '3800',
    blocks: '1',
    hits: '0',
    'p2-action': 'stun air-blockstun 10',
    'p2-health': '0.995',
  });
  // Hitstop 5: the next unfrozen tick is 6 ticks on. Review evidence: the block spark and the
  // blockstun pose in the air.
  await stepHolding(page, [], 2);
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-air-block.png') });
  await stepHolding(page, [], 4);
  await expectReadouts(page, { 'p2-action': 'stun air-blockstun 9', 'p2-y': '3800' });
  // It falls 100 + 200 + … and lands on the ninth tick after that, still in air blockstun:
  // landing recovery.
  await stepHolding(page, [], 8);
  await expectReadouts(page, { 'p2-action': 'stun air-blockstun 1', 'p2-y': '200' });
  await stepHolding(page, [], 1);
  await expectReadouts(page, { 'p2-y': '0', 'p2-action': 'stun landing 6' });
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-air-block-landing.png') });
  await stepHolding(page, [], 7);
  await expectReadouts(page, { 'p2-action': 'neutral', hits: '0' });
  await expect(canvas).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('in the air, player two cannot block the overhead', async ({ page }, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openPausedWithBoxes(page);

  // Air-unblockable: the overhead (I) is out on its move frame 12; player two jumps back two
  // ticks before and holds back, and is hit at 5550 up.
  await approach(page);
  await stepHolding(page, [], 1);
  await stepHolding(page, ['KeyI'], 1);
  await stepHolding(page, [], 9);
  await stepHolding(page, ['Numpad8', 'Numpad6'], 1);
  await stepHolding(page, ['Numpad6'], 2);
  await expectReadouts(page, {
    'p1-action': 'move overhead 12',
    'p2-y': '5550',
    hits: '1',
    blocks: '0',
    'p2-action': 'stun air 0',
  });
  await stepHolding(page, [], 2);
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-air-unblockable.png') });
  await expect(canvas).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a guarded light is blocked', async ({ page }, testInfo) => {
  test.slow();
  await openPaused(page);

  // Player two holds back (numpad 6, away from player one) on the tick the light connects.
  await approach(page);
  await stepHolding(page, ['KeyU'], 1);
  await stepHolding(page, [], 2);
  const before = await countsOf(page);
  await stepHolding(page, ['Numpad6'], 1);
  const blocked = {
    ...before,
    blocks: before.blocks + 1,
    'effects-spawned': before['effects-spawned'] + 1,
    cues: before.cues + 1,
  };
  expect(blocked.hits).toBe(0);
  await expectReadouts(page, {
    ...blocked,
    'p2-health': '0.998',
    'p1-combo-hits': '-',
    'p1-combo-damage': '-',
  });
  // Nothing more comes of it in the next three ticks.
  await stepHolding(page, [], 3);
  await expectReadouts(page, blocked);
  await arenaCanvas(page).screenshot({ path: testInfo.outputPath('sandbox-block-spark.png') });
});

/**
 * The chain as `combatChainScript` times it, from `approach()`: light, heavy four ticks later (in
 * the light's hitstop, so it waits in the buffer), and the special's motion on ticks 16 to 18.
 * The light hits on tick 3, the heavy on 11 and the special on 24. Returns a function that runs
 * the ticks up to the drawn frame `offset` after the approach: a tick with keys alone, the ticks
 * without up to the next one with keys as one run.
 */
function chainStepper(page: Page) {
  const keys: Record<number, string[]> = {
    0: ['KeyU'],
    4: ['KeyO'],
    16: ['KeyS'],
    17: ['KeyS', 'KeyD'],
    18: ['KeyD', 'KeyI'],
  };
  let tick = 0;
  return async (offset: number) => {
    while (tick < offset) {
      let next = tick + 1;
      if (!keys[tick]) while (next < offset && !keys[next]) next++;
      await stepHolding(page, keys[tick] ?? [], next - tick);
      tick = next;
    }
  };
}

test('the unguarded chain shows its combo', async ({ page }, testInfo) => {
  test.slow();
  await openPaused(page);
  await approach(page);
  const stepThrough = chainStepper(page);
  /**
   * Steps to just before tick `offset`, then runs it: that tick's hit adds one hit, one spark
   * and one cue. (Button presses flash and sound too, on their own ticks: 0, 4 and 18.)
   */
  const expectHitOn = async (offset: number) => {
    await stepThrough(offset);
    const before = await countsOf(page);
    await stepThrough(offset + 1);
    await expectReadouts(page, {
      ...before,
      hits: before.hits + 1,
      'effects-spawned': before['effects-spawned'] + 1,
      cues: before.cues + 1,
    });
  };

  await expect(readout(page, 'hits')).toHaveText('0');
  await expectHitOn(3);
  await expect(readout(page, 'p2-health')).toHaveText('0.970');
  await expectHitOn(11);
  await expect(readout(page, 'p1-combo-damage')).toHaveText('100');
  await arenaCanvas(page).screenshot({ path: testInfo.outputPath('sandbox-mid-chain.png') });
  await expectHitOn(24);
  await expectReadouts(page, {
    hits: '3',
    'p1-combo-hits': '3',
    'p1-combo-damage': '220',
    'p2-health': '0.780',
    'p1-health': '1.000',
  });
  await page.screenshot({ path: testInfo.outputPath('sandbox-chain.png'), fullPage: true });
});

test('health refills on the tick the chain combo ends, 27 after its last hit', async ({ page }) => {
  test.slow();
  await openPaused(page);
  const start = await approach(page);
  await chainStepper(page)(25);
  const afterChain = await countsOf(page);
  expect(afterChain.hits).toBe(3);

  // Player two's health is full again on the 27th tick, and on none before. The frame and the
  // health are read as one list (in page order), so each health is the one drawn with its frame.
  const frameAndHealth = page.locator(
    '[data-testid="sandbox-frame"], [data-testid="sandbox-p2-health"]',
  );
  await button(page, 'Step').focus();
  for (let step = 1; step <= 27; step++) {
    await page.keyboard.press('Enter');
    await expect(frameAndHealth, `tick ${step}`).toHaveText([
      String(start + 25 + step),
      step < 27 ? '0.780' : '1.000',
    ]);
  }
  // Nothing more came of the chain meanwhile.
  await expectReadouts(page, afterChain);
});

test('training: refill and empty set the resources, and a super spends its meter', async ({
  page,
}, testInfo) => {
  test.slow();
  await openPaused(page);
  const resources = page.getByRole('group', { name: 'Resources' });
  const press = (name: string) => resources.getByRole('button', { name, exact: true }).click();

  // Paused, the sets show on the next drawn frame; the frame does not move.
  await press('P2 refill');
  await expectReadouts(page, { 'p2-resources': 'meter 100/100 focus 3/3', frame: '0' });
  await press('P2 empty');
  await expectReadouts(page, {
    'p1-resources': 'meter 0/100 focus 1/3',
    'p2-resources': 'meter 0/100 focus 0/3',
  });
  // Without meter, the super's input starts the light.
  await approach(page);
  await pressSuper(page);
  await expectReadouts(page, { 'last-move': 'P1 light', 'p1-resources': 'meter 0/100 focus 1/3' });
  // It hits: player 2 gains 5 meter for being hit.
  await stepHolding(page, [], 40);
  await expectReadouts(page, { 'p2-resources': 'meter 5/100 focus 0/3' });

  await press('P1 refill');
  await expectReadouts(page, { 'p1-resources': 'meter 100/100 focus 3/3' });
  await arenaCanvas(page).screenshot({ path: testInfo.outputPath('sandbox-resources-full.png') });
  const before = await countsOf(page);
  // Quarter circle forward + light with 100 meter: the super starts on the last of the four
  // ticks and spends 50.
  await pressSuper(page);
  await expectReadouts(page, { 'last-move': 'P1 super', 'p1-resources': 'meter 50/100 focus 3/3' });
  // 8 frames of startup: it hits, and player 2 gains 5 more meter.
  await stepHolding(page, [], 9);
  await expectReadouts(page, {
    hits: before.hits + 1,
    contact: 'P1 super hit',
    'contact-damage': '200',
    'p2-resources': 'meter 10/100 focus 0/3',
  });
  await arenaCanvas(page).screenshot({ path: testInfo.outputPath('sandbox-super-hit.png') });
  await page.screenshot({ path: testInfo.outputPath('sandbox-resources.png'), fullPage: true });
});

/** Quarter circle forward + heavy, one frame per step: the fireball's input. */
async function pressFireball(page: Page) {
  for (const keys of [['KeyS'], ['KeyS', 'KeyD'], ['KeyD'], ['KeyD', 'KeyO']]) {
    await stepHolding(page, keys, 1);
  }
}
// The orb of the mannequin's fireball texture (`characters/mannequin/art/fireball.svg`), which
// the stage draws instead of the tinted disc (ticket 0581). Only the projectile has it: the
// fireball's flash and burst are a paler mint (#b9f2de, red 93 above the orb's against a
// tolerance of 24), and fading over the stage only takes them further from it.
const P1_PROJECTILE: Rgb = [0x5c, 0xf2, 0xc0];

test('the fireball crosses the arena and hits; the block dummy blocks it', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openPaused(page);
  const toggle = button(page, 'Combat boxes');

  // From the start positions, 48000 apart: the fireball starts on the fourth tick, and its
  // projectile leaves on move frame 12 and flies 600 a tick.
  await pressFireball(page);
  await expectReadouts(page, { 'last-move': 'P1 fireball', 'p1-action': 'move fireball 0' });
  await stepHolding(page, [], 31);
  await expectReadouts(page, { 'p1-action': 'move fireball 31', hits: '0', 'p2-health': '1.000' });
  const flying = await countPixels(page, P1_PROJECTILE);
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-fireball-flying.png') });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await stepHolding(page, [], 1);
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-fireball-boxes.png') });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  // It reaches player two on tick 79 (frame 80), after the move has ended.
  await stepHolding(page, [], 44);
  await expectReadouts(page, {
    frame: '80',
    hits: '1',
    contact: 'P1 fireball hit',
    'contact-damage': '60',
    'p2-health': '0.940',
    'p1-action': 'neutral',
  });
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-fireball-hit.png') });
  // The projectile is gone: its texture is no longer drawn.
  expect(flying).toBeGreaterThan(0);
  await stepHolding(page, [], 1);
  expect(await countPixels(page, P1_PROJECTILE)).toBeLessThan(flying);

  // Block all: the dummy guards while the projectile flies and blocks it at the wall.
  await button(page, 'Reset').click();
  await expect(readout(page, 'frame')).toHaveText('0');
  await selectDummy(page, 'Block all');
  await pressFireball(page);
  await stepHolding(page, [], 150);
  await expectReadouts(page, {
    hits: '0',
    blocks: '1',
    contact: 'P1 fireball block',
    'contact-damage': '6',
    'p2-health': '0.994',
  });
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-fireball-block.png') });
  expect(errors).toEqual([]);
});

test('training: Set puts one resource at a typed amount; its keys stay out of play', async ({
  page,
}, testInfo) => {
  test.slow();
  await openPaused(page);
  const form = page.getByRole('form', { name: 'P1 set resource' });
  const amount = form.getByRole('spinbutton', { name: 'P1 amount' });
  // 49 meter: one short of the super. Typing 4 and 9 (player 2's lunge and nothing) into the
  // field must not reach player 2's key capture.
  await form.getByRole('combobox', { name: 'P1 resource' }).selectOption('meter');
  await amount.fill('');
  await amount.pressSequentially('49');
  await form.getByRole('button', { name: 'P1 set' }).click();
  await expectReadouts(page, { 'p1-resources': 'meter 49/100 focus 1/3', frame: '0' });
  // A blank amount is no amount: neither the button nor Enter sets it to 0.
  await amount.fill('');
  await form.getByRole('button', { name: 'P1 set' }).click();
  await amount.press('Enter');
  // The browser refuses the submit: the field is required.
  await expect(amount).toHaveAttribute('required', '');
  await expect(form.locator('input:invalid')).toHaveCount(1);
  await expectReadouts(page, { 'p1-resources': 'meter 49/100 focus 1/3', frame: '0' });
  await stepTo(page, 1);
  await expectReadouts(page, { 'last-move': '-', 'p2-action': 'neutral' });
  // At 49 the super's input starts the light; set to 50 (Enter submits), it is the super.
  await pressSuper(page);
  await expectReadouts(page, { 'last-move': 'P1 light', 'p1-resources': 'meter 49/100 focus 1/3' });
  await stepHolding(page, [], 20);
  await amount.fill('50');
  await amount.press('Enter');
  await expectReadouts(page, { 'p1-resources': 'meter 50/100 focus 1/3' });
  // Out of the field again: keys typed while it has focus would stay in it.
  await button(page, 'Step').focus();
  await pressSuper(page);
  await expectReadouts(page, { 'last-move': 'P1 super', 'p1-resources': 'meter 0/100 focus 1/3' });
  // Focus, above its max of 3: clamped.
  await form.getByRole('combobox', { name: 'P1 resource' }).selectOption('focus');
  await amount.fill('9');
  await form.getByRole('button', { name: 'P1 set' }).click();
  await expectReadouts(page, { 'p1-resources': 'meter 0/100 focus 3/3' });
  await page.screenshot({ path: testInfo.outputPath('sandbox-resource-set.png'), fullPage: true });
});

const dummy = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Player 2 dummy' }).getByRole('button', { name, exact: true });
/** Quarter circle forward + light, one frame per step: the super's input. */
async function pressSuper(page: Page) {
  for (const keys of [['KeyS'], ['KeyS', 'KeyD'], ['KeyD'], ['KeyD', 'KeyU']]) {
    await stepHolding(page, keys, 1);
  }
}

async function selectDummy(page: Page, name: string) {
  await dummy(page, name).click();
  await expect(dummy(page, name)).toHaveAttribute('aria-pressed', 'true');
}

test('training: the block dummy guards the heavy, a standing one is hit; corner resets', async ({
  page,
}, testInfo) => {
  test.slow();
  await openPaused(page);
  await expect(dummy(page, 'Off')).toHaveAttribute('aria-pressed', 'true');
  await expectReadouts(page, {
    'last-move': '-',
    startup: '-',
    contact: '-',
    'contact-damage': '-',
    advantage: '-',
    combo: '-',
    'p1-action': 'neutral',
    'p2-action': 'neutral',
  });

  // Block all: player one's heavy (`O`, startup 4) at close range is blocked, and is -4.
  await approach(page);
  await selectDummy(page, 'Block all');
  const before = await countsOf(page);
  await stepHolding(page, ['KeyO'], 1);
  await expectReadouts(page, {
    'last-move': 'P1 heavy',
    startup: '4',
    'p1-action': 'move heavy 0',
  });
  await stepHolding(page, [], 4);
  await expectReadouts(page, {
    blocks: before.blocks + 1,
    contact: 'P1 heavy block',
    'contact-damage': '5',
    'p2-action': 'stun blockstun 10',
    advantage: '-',
  });
  await stepHolding(page, [], 30);
  await expectReadouts(page, {
    advantage: '-4',
    blocks: before.blocks + 1,
    hits: before.hits,
    combo: '-',
  });
  await page.screenshot({
    path: testInfo.outputPath('sandbox-readouts-block.png'),
    fullPage: true,
  });

  // Stand: after walking back in, the same heavy hits, for 70 and +2.
  await selectDummy(page, 'Stand');
  await stepHolding(page, ['KeyD'], 12);
  await stepHolding(page, ['KeyO'], 1);
  await stepHolding(page, [], 4);
  await expectReadouts(page, {
    hits: before.hits + 1,
    contact: 'P1 heavy hit',
    'contact-damage': '70',
    combo: 'P1 1 hits 70 live',
    'p2-action': 'stun hitstun 16',
  });
  await stepHolding(page, [], 30);
  await expectReadouts(page, {
    advantage: '+2',
    combo: 'P1 1 hits 70 ended',
    blocks: before.blocks + 1,
  });
  await page.screenshot({ path: testInfo.outputPath('sandbox-readouts-hit.png'), fullPage: true });

  // Each corner reset leaves both fighters standing at that wall, at full health. Here, after
  // the fight above, so the cleared advantage and hits mean something.
  for (const [name, p1, p2] of [
    ['Reset left corner', '3000', '9000'],
    ['Reset right corner', '87000', '93000'],
  ] as const) {
    await button(page, name).click();
    await expectReadouts(page, {
      'p1-x': p1,
      'p2-x': p2,
      'p1-state': 'idle',
      'p2-state': 'idle',
      'p1-health': '1.000',
      'p2-health': '1.000',
      advantage: '-',
      hits: '0',
    });
  }
});

test('training: a recording of player two loops as Playback', async ({ page }) => {
  test.slow();
  await openPaused(page);
  const sources = ['Off', 'Stand', 'Block all', 'Playback'];

  // From the start positions (nobody to push): record three ticks of player two walking left
  // (numpad 4) and two of nothing; Stop plays them back in a loop.
  await selectDummy(page, 'Stand');
  await button(page, 'Record').click();
  // The control keeps keyboard focus, and the selector shows what drives player two: its own
  // device, with no other choice until Stop.
  await expect(button(page, 'Stop')).toBeFocused();
  await expect(dummy(page, 'Off')).toHaveAttribute('aria-pressed', 'true');
  await expect(dummy(page, 'Stand')).toHaveAttribute('aria-pressed', 'false');
  for (const name of sources) await expect(dummy(page, name), name).toBeDisabled();
  await expect(readout(page, 'recording')).toHaveText('recording 0');
  await stepHolding(page, ['Numpad4'], 3);
  await expect(readout(page, 'recording')).toHaveText('recording 3');
  await stepHolding(page, [], 2);
  await button(page, 'Stop').click();
  await expect(button(page, 'Record')).toBeFocused();
  await expect(dummy(page, 'Playback')).toHaveAttribute('aria-pressed', 'true');
  for (const name of sources) await expect(dummy(page, name), name).toBeEnabled();
  await stepHolding(page, [], 1);
  await expect(readout(page, 'recording')).toHaveText('5');
  // One step of the loop has run; nine more complete two loops: six ticks walking at 400.
  const from = await numberOf(page, 'p2-x')();
  await stepHolding(page, [], 9);
  expect(await numberOf(page, 'p2-x')()).toBe(from - 2 * 400 - 3 * 400);
});

test('a recorded player 2 fight plays back from Reset to the same frame, health and combo', async ({
  page,
}, testInfo) => {
  test.slow();
  await openPaused(page);
  // Player one holds nothing throughout, so player two's take is the only input.
  await button(page, 'Record').click();
  await expect(readout(page, 'recording')).toHaveText('recording 0');
  // Player two walks in (numpad 4) for 100 ticks, then its light (1) and, four ticks later in
  // the light's hitstop, its heavy (3): the light hits on tick 103 and the heavy on 111, a
  // two-hit combo that is still live when the take ends on frame 120.
  const TICKS = 120;
  await stepHolding(page, ['Numpad4'], 100);
  await stepHolding(page, ['Digit1'], 1);
  await stepHolding(page, [], 3);
  await stepHolding(page, ['Digit3'], 1);
  await stepHolding(page, [], TICKS - 105);
  await expect(readout(page, 'frame')).toHaveText(String(TICKS));
  await expect(readout(page, 'recording')).toHaveText(`recording ${TICKS}`);

  const KEYS = [
    'frame',
    'p1-health',
    'p2-health',
    'p1-combo-hits',
    'p1-combo-damage',
    'p2-combo-hits',
    'p2-combo-damage',
    'hits',
    'blocks',
    'combo',
  ] as const;
  const recorded = await readoutsOf(page, KEYS);
  // Not trivially the fixture: the combo is live and player one has not refilled.
  expect(recorded).toMatchObject({
    'p1-health': '0.900',
    'p2-health': '1.000',
    'p2-combo-hits': '2',
    'p2-combo-damage': '100',
    'p1-combo-hits': '-',
    hits: '2',
    blocks: '0',
  });
  await button(page, 'Stop').click();
  await expect(dummy(page, 'Playback')).toHaveAttribute('aria-pressed', 'true');

  // Reset keeps Playback and restarts its loop: the same ticks give the same readouts.
  await button(page, 'Reset').click();
  await expect(readout(page, 'frame')).toHaveText('0');
  await expectFixture(page);
  await expect(dummy(page, 'Playback')).toHaveAttribute('aria-pressed', 'true');
  await stepHolding(page, [], TICKS);
  await expectReadouts(page, recorded);
  await page.screenshot({ path: testInfo.outputPath('sandbox-playback.png'), fullPage: true });
});

test('Advance 10 runs ten ticks with the held input, and only while paused', async ({ page }) => {
  await openPaused(page);
  const advance = button(page, 'Advance 10');
  await page.keyboard.down('KeyD');
  await advance.click();
  await expectReadouts(page, { frame: '10', 'p1-x': '28000', 'p2-x': FIXTURE['p2-x'] });

  // Running, it is disabled like Step, and the held key keeps walking player one.
  await button(page, 'Play').click();
  await expect(advance).toBeDisabled();
  await expect.poll(numberOf(page, 'p1-x')).toBeGreaterThan(28_000);
  await page.keyboard.up('KeyD');
});

// The page's global object as the gamepad stub sees it (this file is typechecked without DOM).
interface Host {
  __pads: unknown[];
  navigator: { getGamepads: () => unknown[] };
}

/** Sets the pads `navigator.getGamepads` returns: per pad, the pressed button indices. */
async function setGamepads(page: Page, pads: readonly (readonly number[])[]) {
  await page.evaluate((states) => {
    (globalThis as unknown as Host).__pads = states.map((pressed) => ({
      connected: true,
      buttons: Array.from({ length: 17 }, (_, index) => ({ pressed: pressed.includes(index) })),
      axes: [0, 0, 0, 0],
    }));
  }, pads);
}

test('shows the bindings, and the first gamepad drives player two', async ({ page }) => {
  test.slow();
  // Headless browsers have no gamepads: serve them from a page global the test can set.
  await page.addInitScript(() => {
    const host = globalThis as unknown as Host;
    host.__pads = [];
    host.navigator.getGamepads = () => host.__pads;
  });
  await openPaused(page);
  await expectSandboxBindings(page);

  // Pad 0, d-pad left (button 14): player two walks left, player one stays.
  const LEFT = 14;
  const X = 2;
  await setGamepads(page, [[LEFT]]);
  await stepHolding(page, [], 3);
  expect(await numberOf(page, 'p2-x')()).toBeLessThan(Number(FIXTURE['p2-x']));
  await expect(readout(page, 'p1-x')).toHaveText(FIXTURE['p1-x']);

  // Both walk in (on the keys); then the pad's X button is player two's light, which hits.
  await setGamepads(page, [[]]);
  const start = await approach(page);
  await expect(readout(page, 'hits')).toHaveText('0');
  await setGamepads(page, [[X]]);
  await stepTo(page, start + 1);
  await setGamepads(page, [[]]);
  await stepHolding(page, [], 2);
  await expect(readout(page, 'hits')).toHaveText('0');
  await stepTo(page, start + 4);
  await expect(readout(page, 'hits')).toHaveText('1');
  await expect(readout(page, 'p1-health')).toHaveText('0.970');
});

test('arrow keys do not scroll the sandbox', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 300 });
  await page.goto(SANDBOX);
  await expectArrowKeysDoNotScroll(page, readout(page, 'frame'));
});

/** The overlay's hurtbox outline colour (`BOX_COLOURS.hurtbox`, #5aa9ff). */
const HURTBOX: Rgb = [0x5a, 0xa9, 0xff];

test('a sweep knocks player two down; it wakes up and the advantage shows', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openPausedWithBoxes(page);
  await expect(buttonCells(page, 'A6')).toHaveText(['L launcher', '6 launcher', 'RT']);
  await expectMove(page, 1, 'launcher', ['launcher', 'L', 'standing']);
  await button(page, 'Reset right corner').click();
  await expectReadouts(page, { 'p1-x': '87000', 'p2-x': '93000', advantage: '-' });

  // Crouch (S) for a tick, then the sweep (S + O): it hits on its move frame 6, six ticks on,
  // and player two is down for 30 (hitstop 4 first). Player one stands up once it is free.
  await stepHolding(page, ['KeyS'], 1);
  await stepHolding(page, ['KeyS', 'KeyO'], 1);
  await stepHolding(page, ['KeyS'], 6);
  await expectReadouts(page, {
    contact: 'P1 sweep hit',
    'p2-action': 'stun down 30',
    advantage: '-',
  });
  // Tick 35 of the knockdown: down 6, both players' boxes drawn but player two has no hurtbox.
  await stepHolding(page, [], 28);
  await expectReadouts(page, { 'p1-action': 'neutral', 'p2-action': 'stun down 6' });
  const downPixels = await countPixels(page, HURTBOX);
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-sweep-down.png') });
  await stepHolding(page, [], 7);
  await expectReadouts(page, { 'p2-action': 'stun wakeup 11', advantage: '-' });
  const wakeupPixels = await countPixels(page, HURTBOX);
  await stepHolding(page, [], 5);
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-sweep-wakeup.png') });
  await stepHolding(page, [], 6);
  await expectReadouts(page, { 'p2-action': 'stun wakeup 0', advantage: '-' });
  // Control returns on the next tick: knockdown 30 + wake-up 12 − (27 − 1 − 6) = +22.
  await stepHolding(page, [], 1);
  await expectReadouts(page, { 'p2-action': 'neutral', advantage: '+22' });
  // Standing again, player two's hurtbox is back: its outline about doubles the hurtbox pixels,
  // which while it was down and waking up were player one's alone.
  expect(downPixels).toBeGreaterThan(0);
  const standingPixels = await countPixels(page, HURTBOX);
  expect(standingPixels).toBeGreaterThan(Math.max(downPixels, wakeupPixels) * 1.5);
  await expect(canvas).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a launcher launches player two, which falls and goes down on landing', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openPausedWithBoxes(page);
  await button(page, 'Reset right corner').click();
  await expectReadouts(page, { 'p1-x': '87000', 'p2-x': '93000' });

  // The launcher (L) hits on its move frame 6; after the hitstop (5) player two lifts off.
  await stepHolding(page, ['KeyL'], 1);
  await stepHolding(page, [], 6);
  await expectReadouts(page, {
    contact: 'P1 launcher hit',
    'p2-action': 'stun falling 0',
    'p2-y': '0',
  });
  await stepHolding(page, [], 20);
  await expect(readout(page, 'p2-action')).toHaveText('stun falling 0');
  expect(await numberOf(page, 'p2-y')()).toBeGreaterThan(10_000);
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-launcher-air.png') });
  // It lands on the 48th tick after the press and is down for 12 (the launcher's knockdown).
  await stepHolding(page, [], 22);
  await expectReadouts(page, { 'p2-y': '0', 'p2-action': 'stun down 12', advantage: '-' });
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-launcher-down.png') });
  // Control on landing + 12 + 1 + 12; the launcher freed player one on tick 28: +45.
  await stepHolding(page, [], 25);
  await expectReadouts(page, { 'p2-action': 'neutral', advantage: '+45' });
  await expect(canvas).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a throw beats the block dummy and puts it down, a back throw behind; out of range it whiffs', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openPausedWithBoxes(page);
  const bindings = page.getByTestId('bindings');
  await expect(buttonCells(page, 'A5')).toHaveText(['K throw', '5 throw', 'B']);
  // The back throw is the same button with back held: a move list row, not a row of its own in
  // the Controls table.
  await expect(bindings.getByRole('row', { name: /^Back throw/i })).toHaveCount(0);
  await expectMove(page, 1, 'throw', ['throw', 'K', 'standing']);
  await expectMove(page, 1, 'back-throw', ['← throw', 'K', 'standing']);
  await bindings.screenshot({ path: testInfo.outputPath('sandbox-throw-help.png') });
  await page
    .getByText(/active throw boxes \(pink\)/)
    .screenshot({ path: testInfo.outputPath('sandbox-box-legend.png') });
  await selectDummy(page, 'Block all');
  await button(page, 'Reset right corner').click();
  await expectReadouts(page, { 'p1-x': '87000', 'p2-x': '93000', 'p2-health': '1.000' });

  // The throw (K) connects on its first active frame, three ticks on, though player two guards.
  await stepHolding(page, ['KeyK'], 1);
  await stepHolding(page, [], 3);
  await expectReadouts(page, {
    'p1-action': 'throw throw 0',
    'p2-action': 'stun thrown 40',
    blocks: '0',
    contact: '-',
  });
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-throw-held.png') });
  // Sequence frame 20 deals the 90 damage: a one-hit combo that ends on that tick, so the
  // sandbox's refilling health is full again on the same tick.
  await stepHolding(page, [], 20);
  await expectReadouts(page, {
    'p1-action': 'throw throw 20',
    'p2-action': 'stun thrown 20',
    contact: 'P1 throw hit',
    'contact-damage': '90',
    combo: 'P1 1 hits 90 ended',
    hits: '1',
    'p2-health': '1.000',
  });
  // The release on sequence frame 40: player two is down 8000 in front, clamped at the wall.
  await stepHolding(page, [], 20);
  await expectReadouts(page, {
    'p1-action': 'neutral',
    'p2-action': 'stun down 30',
    'p2-x': '93000',
  });
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-throw-down.png') });

  // Back + throw (A + K) from the corner: the back throw, which puts player two 8000 behind.
  await button(page, 'Reset right corner').click();
  await expectReadouts(page, { 'p1-x': '87000', 'p2-x': '93000' });
  await stepHolding(page, ['KeyA', 'KeyK'], 1);
  await stepHolding(page, [], 3);
  await expectReadouts(page, { 'p1-action': 'throw back-throw 0', 'p2-action': 'stun thrown 40' });
  await stepHolding(page, [], 22);
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-back-throw-swing.png') });
  await stepHolding(page, [], 18);
  await expectReadouts(page, { 'p2-action': 'stun down 30', 'p1-x': '87000', 'p2-x': '79000' });
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-back-throw-down.png') });

  // From the start positions (48000 apart) the same throw whiffs: its box shows on move frames
  // 3 and 4, nothing connects, and it runs its 25 frames (move frames 0..24, then neutral).
  await button(page, 'Reset').click();
  await expect(readout(page, 'frame')).toHaveText('0');
  await stepHolding(page, ['KeyK'], 1);
  await stepHolding(page, [], 3);
  await expectReadouts(page, { 'p1-action': 'move throw 3', 'p2-action': 'neutral', hits: '0' });
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-throw-whiff.png') });
  await stepHolding(page, [], 21);
  await expect(readout(page, 'p1-action')).toHaveText('move throw 24');
  await stepHolding(page, [], 1);
  await expectReadouts(page, { 'p1-action': 'neutral', 'p2-action': 'neutral', hits: '0' });
  await expect(canvas).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a crouching lunge counter-hits player two in its overhead startup and wall-bounces it', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openPausedWithBoxes(page);
  // The lunge and launcher buttons, crouching: the wall bounce and the ground bounce.
  await expectMove(page, 1, 'wall-bounce', ['lunge', 'J', 'crouching']);
  await expectMove(page, 1, 'ground-bounce', ['launcher', 'L', 'crouching']);
  await button(page, 'Reset right corner').click();
  await expectReadouts(page, { 'p1-x': '87000', 'p2-x': '93000' });

  // Player two starts its overhead (12 frames of startup) as player one crouches; then S + J,
  // the wall bounce, hits seven ticks on, in the overhead's startup: a counter-hit with the
  // wall bounce's counter bonus (80 damage, 10 frames of hitstop).
  await stepHolding(page, ['KeyS', 'Digit2'], 1);
  await stepHolding(page, ['KeyS', 'KeyJ'], 1);
  await stepHolding(page, [], 7);
  await expectReadouts(page, {
    contact: 'P1 wall-bounce hit counter',
    'contact-damage': '80',
    'p2-action': 'stun falling 0',
    'p2-x': '93000',
  });
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-counter-hit.png') });
  // Against the wall already: on the first tick after the hitstop it rebounds (still falling,
  // the airborne pushbox at the wall), and the next tick it leaves the wall 700 a tick.
  await stepHolding(page, [], 11);
  await expectReadouts(page, { 'p2-x': '94000', 'p2-y': '700', 'p2-action': 'stun falling 0' });
  await stepHolding(page, [], 1);
  await expectReadouts(page, { 'p2-x': '93300', 'p2-y': '2000', 'p2-action': 'stun falling 0' });
  await stepHolding(page, [], 4);
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-wall-bounce.png') });
  // It flies back over player one and lands down for the bounce's knockdown (20).
  await stepHolding(page, [], 23);
  await expectReadouts(page, { 'p2-y': '0', 'p2-action': 'stun down 20' });
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-wall-bounce-down.png') });
  await expect(canvas).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a crouching launcher ground-bounces player two, which goes down on the second landing', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openPausedWithBoxes(page);
  await button(page, 'Reset right corner').click();
  await expectReadouts(page, { 'p1-x': '87000', 'p2-x': '93000' });

  // Crouch, then S + L: the ground bounce hits eight ticks on and launches player two.
  await stepHolding(page, ['KeyS'], 1);
  await stepHolding(page, ['KeyS', 'KeyL'], 1);
  await stepHolding(page, [], 8);
  await expectReadouts(page, {
    contact: 'P1 ground-bounce hit',
    'p2-action': 'stun falling 0',
    'p2-y': '0',
  });
  // It comes down on the 36th tick and rebounds off the ground instead of going down.
  await stepHolding(page, [], 26);
  await expectReadouts(page, { 'p2-y': '0', 'p2-action': 'stun falling 0' });
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-ground-bounce-contact.png') });
  await stepHolding(page, [], 1);
  await expectReadouts(page, { 'p2-y': '1200', 'p2-action': 'stun falling 0' });
  await stepHolding(page, [], 6);
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-ground-bounce.png') });
  // The second landing is the knockdown (16).
  await stepHolding(page, [], 25);
  await expect(readout(page, 'p2-action')).toHaveText(/^stun down \d+$/);
  await expect(readout(page, 'p2-y')).toHaveText('0');
  await expect(canvas).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('player two bursts out of hitstun for 1 focus and guard cancels out of blockstun for 25 meter', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openPausedWithBoxes(page);
  // Burst: lunge + launcher together in hitstun, standing, for 1 focus. Guard cancel: heavy +
  // lunge together in blockstun, standing, for 25 meter.
  await expectMove(
    page,
    2,
    'burst',
    ['lunge + launcher', '4 + 6', 'standing'],
    'from hitstun for 1 focus',
  );
  await expectMove(
    page,
    2,
    'guard-cancel',
    ['heavy + lunge', '3 + 4', 'standing'],
    'from blockstun for 25 meter',
  );

  // Player one's light hits on the fourth tick; 3 frames of hitstop follow. Player two presses
  // lunge + launcher (4 + 6) in the hitstop: nothing starts while frozen.
  await approach(page);
  await stepHolding(page, ['KeyU'], 1);
  await stepHolding(page, [], 3);
  await expectReadouts(page, { contact: 'P1 light hit', 'p2-action': 'stun hitstun 12' });
  await stepHolding(page, [], 1);
  await stepHolding(page, ['Digit4', 'Digit6'], 1);
  await stepHolding(page, [], 1);
  await expectReadouts(page, {
    'p2-action': 'stun hitstun 12',
    'p2-resources': 'meter 5/100 focus 1/3',
  });
  // The first unfrozen tick: the burst starts out of the hitstun and spends the focus.
  await stepHolding(page, [], 1);
  await expectReadouts(page, {
    'last-move': 'P2 burst',
    'p2-action': 'move burst 0',
    'p2-resources': 'meter 5/100 focus 0/3',
  });
  // Its third frame is active: it hits player one in the light's recovery and knocks it down.
  await stepHolding(page, [], 3);
  await expectReadouts(page, {
    contact: 'P2 burst hit',
    'contact-damage': '20',
    'p1-action': 'stun down 30',
  });
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-burst.png') });

  // Again with player two guarding (numpad 6) and 100 meter: player one's heavy is blocked on
  // its fifth tick; 5 frames of hitstop follow. Heavy + lunge (3 + 4) in the hitstop.
  await button(page, 'Reset').click();
  await expectFixture(page);
  await page
    .getByRole('group', { name: 'Resources' })
    .getByRole('button', { name: 'P2 refill', exact: true })
    .click();
  await expectReadouts(page, { 'p2-resources': 'meter 100/100 focus 3/3' });
  await approach(page);
  await stepHolding(page, ['KeyO'], 1);
  await stepHolding(page, [], 3);
  await stepHolding(page, ['Numpad6'], 1);
  await expectReadouts(page, { contact: 'P1 heavy block', 'p2-action': 'stun blockstun 10' });
  await stepHolding(page, [], 1);
  await stepHolding(page, ['Digit3', 'Digit4'], 1);
  await stepHolding(page, [], 3);
  await expectReadouts(page, { 'p2-action': 'stun blockstun 10' });
  // The first unfrozen tick: the guard cancel starts out of the blockstun and spends 25 meter.
  await stepHolding(page, [], 1);
  await expectReadouts(page, {
    'last-move': 'P2 guard-cancel',
    'p2-action': 'move guard-cancel 0',
    'p2-resources': 'meter 75/100 focus 3/3',
  });
  // Its fifth frame is active: it hits player one in the heavy's recovery.
  await stepHolding(page, [], 4);
  await expectReadouts(page, {
    contact: 'P2 guard-cancel hit',
    'contact-damage': '40',
    'p1-action': 'stun hitstun 24',
  });
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-guard-cancel.png') });
  await page.screenshot({ path: testInfo.outputPath('sandbox-out-of-stun.png'), fullPage: true });
  expect(errors).toEqual([]);
});

test('the header and diagnostics readouts fit the lab column at a 375px viewport', async ({
  page,
}, testInfo) => {
  await openLab(page);
  await expect(readout(page, 'p1-resources')).toHaveText(/\S/);
  const heading = page.getByRole('heading', { name: 'Combat Sandbox' });
  const header = page.locator('header', { has: heading });
  const list = page.getByRole('group', { name: /^Diagnostics/ }).locator('dl');
  // At the desktop width the list keeps its four columns: label, value, label, value.
  await expect(list).toHaveCSS('grid-template-columns', /^\S+ \S+ \S+ \S+$/);

  await page.setViewportSize({ width: 375, height: 700 });
  const lab = page.locator('section', { has: heading });
  for (const row of [header, list]) await expectFitsAcross(row, () => lab.boundingBox());
  await page.screenshot({ path: testInfo.outputPath('sandbox-375.png'), fullPage: true });

  // The Bishop's move list, the longest, and the mannequin's: each scrolls sideways inside its
  // own block, which lies in the column, and the page itself does not scroll sideways.
  await button(page, 'P1 The Bishop').click();
  await expect(page.getByTestId('sandbox-p1-moves')).toContainText('P1 moves: The Bishop');
  await expect(readout(page, 'p1-move-outreach')).toHaveText(/\S/, { timeout: 30_000 });
  for (const player of [1, 2]) {
    const table = page.getByTestId(`sandbox-p${player}-moves`);
    const scroller = table.locator('xpath=..');
    await expect(scroller).toHaveCSS('overflow-x', 'auto');
    await expect
      .poll(async () => {
        const [box, outer] = await Promise.all([scroller.boundingBox(), lab.boundingBox()]);
        return !!box && !!outer && box.x >= outer.x && box.x + box.width <= outer.x + outer.width;
      })
      .toBe(true);
    // No move name, input, key or stance breaks across lines: each is one line box.
    const cells = await table
      .locator('tbody tr > :not(:nth-child(n + 5))')
      .evaluateAll((elements: unknown[]) => {
        const { document } = globalThis as unknown as {
          document: {
            createRange(): {
              selectNodeContents(node: unknown): void;
              getClientRects(): { length: number };
            };
          };
        };
        return elements.map((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return {
            text: (element as { textContent: string }).textContent,
            lines: range.getClientRects().length,
          };
        });
      });
    expect(cells.filter(({ lines }) => lines > 1)).toEqual([]);
    if (player === 1) {
      expect(cells).toContainEqual({ text: 'outreach', lines: 1 });
      expect(cells).toContainEqual({ text: 'final-appeal', lines: 1 });
    }
  }
  expect(
    await page.evaluate(() => {
      const { scrollWidth, clientWidth } = (
        globalThis as unknown as {
          document: { documentElement: { scrollWidth: number; clientWidth: number } };
        }
      ).document.documentElement;
      return scrollWidth <= clientWidth;
    }),
  ).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('sandbox-375-bishop.png'), fullPage: true });

  // By keyboard: each block is a named tab stop with a focus ring (Tab from the lab's last
  // button reaches player 1's, one more Tab player 2's), End brings its Now column into view
  // and Home takes it back.
  const lastButton = lab.getByRole('button').last();
  await lastButton.focus();
  await expect(lastButton).toBeFocused();
  for (const player of [1, 2]) {
    const region = page.getByRole('region', { name: new RegExp(`^P${player} moves: `) });
    const now = readout(page, `p${player}-move-${player === 1 ? 'outreach' : 'special'}`);
    await expect(now).toHaveText(/\S/);
    await page.keyboard.press('Tab');
    await expect(region).toBeFocused();
    await expect(region).toHaveCSS('outline-style', 'solid');
    // Measured across only, against the block: the list can be taller than the viewport (it is
    // with Linux's fonts), so whether this row is on screen top to bottom says nothing here.
    const nowShown = async () => {
      const [cell, block] = await Promise.all([now.boundingBox(), region.boundingBox()]);
      if (!cell || !block) return null;
      return cell.x >= block.x - 1 && cell.x + cell.width <= block.x + block.width + 1;
    };
    await expect.poll(nowShown).toBe(false);
    await page.keyboard.press('End');
    await expect.poll(nowShown).toBe(true);
    await page.keyboard.press('Home');
    await expect.poll(nowShown).toBe(false);
  }
  await page.screenshot({ path: testInfo.outputPath('sandbox-375-focus.png') });
});

// Ticket 0585 (M4.09): each player picks a loaded character package; the mannequin stays the
// default. The Bishop's robe's plum is the flat fill of his torso, skirt and sleeves.
const BISHOP_ROBE: Rgb = [0x6b, 0x2f, 0x6f];
// The russet leather of his coin purse (`characters/bishop/art/coin-purse.svg`), and the warm
// tint of player 1's fallback projectile disc (`packages/match-view/src/projectiles.ts`).
const BISHOP_PURSE: Rgb = [0xb5, 0x65, 0x2a];
const P1_DISC: Rgb = [0xff, 0xa0, 0x40];

test('fighters: the Bishop mounts as player 1, is drawn and starts his own moves', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const requested: string[] = [];
  page.on('request', (sent) => requested.push(new URL(sent.url()).pathname));
  const stage = page.getByTestId('arena');
  await openLab(page);
  await expect(button(page, 'P1 Mannequin')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'P2 Mannequin')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'P1 The Bishop')).toHaveAttribute('aria-pressed', 'false');
  expect(requested.filter((path) => path.startsWith('/content/character-bishop/'))).toEqual([]);

  // Choosing him builds a new stage and a new, running match; the button keeps focus.
  const bishop = button(page, 'P1 The Bishop');
  await bishop.click();
  await expect(bishop).toHaveAttribute('aria-pressed', 'true');
  await expect(bishop).toBeFocused();
  await expect(button(page, 'P1 Mannequin')).toHaveAttribute('aria-pressed', 'false');
  await expect(button(page, 'P2 Mannequin')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'Pause')).toBeEnabled({ timeout: 30_000 });
  // The unpressed fighter button's label keeps 4.5:1 on its hover background (WCAG 1.4.3).
  await button(page, 'P1 Mannequin').hover();
  await expect.poll(() => labelContrast(button(page, 'P1 Mannequin'))).toBeGreaterThanOrEqual(4.5);
  await expect.poll(() => labelContrast(bishop)).toBeGreaterThanOrEqual(4.5);
  await page.mouse.move(0, 0);
  await expect(stage).toHaveAttribute(
    'aria-label',
    'The Bishop and Mannequin in the placeholder arena',
  );
  await expect(arenaCanvas(page)).toHaveCount(1);
  expect(requested).toContain('/content/character-bishop/manifest.json');

  // He is drawn, with the mannequin still opposite; the readouts are his own.
  await expect.poll(() => countPixels(page, BISHOP_ROBE), { timeout: 15_000 }).toBeGreaterThan(100);
  await expectColours(page, P2_MANNEQUIN_PLAIN);
  await expectReadouts(page, {
    'p1-resources': 'meter 0/100',
    'p1-named-state': 'testament new',
    'p2-resources': FIXTURE['p2-resources'],
    'p2-named-state': FIXTURE['p2-named-state'],
  });

  // Scripted input: his light is the open hand; A4 (J) then switches his Testament.
  await pause(page);
  await button(page, 'Reset').click();
  await expect(readout(page, 'frame')).toHaveText('0');
  // Ticket 0659: his Testament on the fighter. Idle in the New one: the smug face.
  await expectReadouts(page, { 'p1-action': 'neutral', 'p1-named-state': 'testament new' });
  await arenaCanvas(page).screenshot({
    path: testInfo.outputPath('sandbox-bishop-testament-new.png'),
  });
  await stepHolding(page, ['KeyU'], 1);
  await expectReadouts(page, { 'p1-action': 'move open-hand 0', 'p2-action': 'neutral' });
  await stepHolding(page, [], 14);
  await expectReadouts(page, { 'p1-action': 'neutral' });
  await stepHolding(page, ['KeyJ'], 1);
  await expectReadouts(page, {
    'p1-action': 'move turn-old 0',
    'p1-named-state': 'testament old',
  });
  await arenaCanvas(page).screenshot({ path: testInfo.outputPath('sandbox-bishop.png') });

  // In the Old Testament, quarter circle forward + light is `collection`: the purse leaves his
  // hand on move frame 16, drawn with its own texture (ticket 0586), not the tinted disc.
  await stepHolding(page, [], 15);
  await expectReadouts(page, { 'p1-action': 'neutral' });
  // Idle in the Old Testament, the switch over: the stern face, the pole and the box in hand.
  await expectReadouts(page, { 'p1-action': 'neutral', 'p1-named-state': 'testament old' });
  await arenaCanvas(page).screenshot({
    path: testInfo.outputPath('sandbox-bishop-testament-old.png'),
  });
  const before = {
    purse: await countPixels(page, BISHOP_PURSE),
    disc: await countPixels(page, P1_DISC),
  };
  for (const keys of [['KeyS'], ['KeyS', 'KeyD'], ['KeyD'], ['KeyD', 'KeyU']]) {
    await stepHolding(page, keys, 1);
  }
  await expectReadouts(page, { 'p1-action': 'move collection 0' });
  await stepHolding(page, [], 26);
  await expectReadouts(page, { 'p1-action': 'move collection 26', 'p1-projectiles': /collection/ });
  expect(await countPixels(page, BISHOP_PURSE)).toBeGreaterThan(before.purse + 100);
  expect(await countPixels(page, P1_DISC)).toBeLessThanOrEqual(before.disc);
  await arenaCanvas(page).screenshot({ path: testInfo.outputPath('sandbox-bishop-purse.png') });

  // An air normal works in both Testaments and has one clip: in the Old one he keeps the stern
  // face in it (ticket 0659); the pole and the box are stowed for as long as it lasts.
  await stepHolding(page, [], 22);
  await expectReadouts(page, { 'p1-action': 'neutral' });
  await stepHolding(page, ['KeyW'], 1);
  await stepHolding(page, ['KeyU'], 1);
  await expectReadouts(page, { 'p1-action': 'move air-knee 0' });
  await stepHolding(page, [], 5);
  await expectReadouts(page, {
    'p1-action': 'move air-knee 5',
    'p1-named-state': 'testament old',
  });
  await arenaCanvas(page).screenshot({
    path: testInfo.outputPath('sandbox-bishop-testament-old-air.png'),
  });

  // Back to the mannequin: the default match again.
  await button(page, 'P1 Mannequin').click();
  await expect(button(page, 'Pause')).toBeEnabled({ timeout: 30_000 });
  await expect(stage).toHaveAttribute(
    'aria-label',
    'Two mannequin fighters in the placeholder arena',
  );
  await expectFixture(page);
  await expectColours(page, BOTH_MANNEQUINS);
  await expect(arenaCanvas(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});

// Ticket 0588 (M4.12): the Dervish is the third choice. His jacket's teal is the flat fill of
// his torso and sleeves.
const DERVISH_JACKET: Rgb = [0x1f, 0x6f, 0x78];
/** His `spin`: 11 + 4 + 16 frames after its start tick. */
const SPIN_FRAMES = 31;

test('fighters: the Dervish mounts as player 1, is drawn and starts his own moves', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const requested: string[] = [];
  page.on('request', (sent) => requested.push(new URL(sent.url()).pathname));
  const stage = page.getByTestId('arena');
  await openLab(page);
  await expect(button(page, 'P1 Mannequin')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'P1 The Dervish')).toHaveAttribute('aria-pressed', 'false');
  await expect(button(page, 'P2 The Dervish')).toHaveAttribute('aria-pressed', 'false');
  expect(requested.filter((path) => path.startsWith('/content/character-dervish/'))).toEqual([]);
  // What the default match already shows within the tolerance of his teal: he adds to it.
  const before = await countPixels(page, DERVISH_JACKET);

  // Choosing him builds a new stage and a new, running match; the button keeps focus.
  const dervish = button(page, 'P1 The Dervish');
  await dervish.click();
  await expect(dervish).toHaveAttribute('aria-pressed', 'true');
  await expect(dervish).toBeFocused();
  await expect(button(page, 'P1 Mannequin')).toHaveAttribute('aria-pressed', 'false');
  await expect(button(page, 'P2 Mannequin')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'Pause')).toBeEnabled({ timeout: 30_000 });
  await expect.poll(() => labelContrast(dervish)).toBeGreaterThanOrEqual(4.5);
  await page.mouse.move(0, 0);
  await expect(stage).toHaveAttribute(
    'aria-label',
    'The Dervish and Mannequin in the placeholder arena',
  );
  await expect(arenaCanvas(page)).toHaveCount(1);
  expect(requested).toContain('/content/character-dervish/manifest.json');

  // He is drawn, with the mannequin still opposite; the readouts are his own.
  await expect
    .poll(() => countPixels(page, DERVISH_JACKET), { timeout: 15_000 })
    .toBeGreaterThan(before + 100);
  await expectColours(page, P2_MANNEQUIN_PLAIN);
  await expectReadouts(page, {
    'p1-resources': 'meter 0/100',
    'p1-named-state': 'whirl 0/3 trance off',
    'p2-resources': FIXTURE['p2-resources'],
    'p2-named-state': FIXTURE['p2-named-state'],
  });

  // Scripted input: his light is the palm; A4 (J) is then his spin, which builds whirl.
  await pause(page);
  await button(page, 'Reset').click();
  await expect(readout(page, 'frame')).toHaveText('0');
  await stepHolding(page, ['KeyU'], 1);
  await expectReadouts(page, { 'p1-action': 'move palm 0', 'p2-action': 'neutral' });
  await stepHolding(page, [], 14);
  // Ticket 0664: the standing Dervish at each whirl count, 0 to 3 (the tails of his sash).
  const standing = async (whirl: number) => {
    await expectReadouts(page, {
      'p1-action': 'neutral',
      'p1-named-state': `whirl ${whirl}/3 trance off`,
    });
    await arenaCanvas(page).screenshot({
      path: testInfo.outputPath(`sandbox-dervish-whirl-${whirl}.png`),
    });
  };
  await standing(0);
  await stepHolding(page, ['KeyJ'], 1);
  await expectReadouts(page, {
    'p1-action': 'move spin 0',
    'p1-named-state': 'whirl 1/3 trance off',
  });
  await arenaCanvas(page).screenshot({ path: testInfo.outputPath('sandbox-dervish.png') });
  // The spin is 31 frames; whirl has no decay, so the count holds once he stands again.
  await stepHolding(page, [], SPIN_FRAMES);
  await standing(1);
  for (const whirl of [2, 3]) {
    await stepHolding(page, ['KeyJ'], 1);
    await expectReadouts(page, { 'p1-action': 'move spin 0' });
    await stepHolding(page, [], SPIN_FRAMES);
    await standing(whirl);
  }

  // Beside the Bishop: both M4 fighters in one match.
  await button(page, 'P2 The Bishop').click();
  await expect(button(page, 'Pause')).toBeEnabled({ timeout: 30_000 });
  await expect(stage).toHaveAttribute(
    'aria-label',
    'The Dervish and The Bishop in the placeholder arena',
  );
  await expect
    .poll(() => countPixels(page, DERVISH_JACKET), { timeout: 15_000 })
    .toBeGreaterThan(before + 100);
  await expect.poll(() => countPixels(page, BISHOP_ROBE), { timeout: 15_000 }).toBeGreaterThan(100);
  await arenaCanvas(page).screenshot({ path: testInfo.outputPath('sandbox-dervish-bishop.png') });
  await expect(arenaCanvas(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});

// Ticket 0662: each player's input display and move list. The Bishop's quarter circle forward +
// medium without its diagonal starts his plain medium: the page shows what was read and why.
test('a failed Bishop special shows in his input display and his move list', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  await openLab(page);
  const lab = page.locator('section', {
    has: page.getByRole('heading', { name: 'Combat Sandbox' }),
  });
  const inputs = (player: 1 | 2) =>
    page.getByTestId(`sandbox-p${player}-inputs`).getByRole('listitem');

  // Two mannequins: both move lists and both players' button cells are the mannequin's.
  await expect(page.getByTestId('sandbox-p1-moves')).toContainText('P1 moves: Mannequin');
  await expect(moveRow(page, 1, 'special')).toHaveCount(1);
  await expect(buttonCells(page, 'A2')).toHaveText(['I kick', '2 kick', 'Y']);

  // Player 1 the Bishop: his list and his cells change, player 2's stay the mannequin's.
  await button(page, 'P1 The Bishop').click();
  await expect(button(page, 'Pause')).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('sandbox-p1-moves')).toContainText('P1 moves: The Bishop');
  await expect(page.getByTestId('sandbox-p2-moves')).toContainText('P2 moves: Mannequin');
  await expectMove(page, 1, 'outreach', ['↓ ↘ → medium', 'I', 'standing'], 'testament = new');
  await expectMove(page, 1, 'final-appeal', ['← ↙ ↓ ↘ → heavy', 'O', 'standing'], /50 meter/);
  await expect(moveRow(page, 1, 'special')).toHaveCount(0);
  await expect(moveRow(page, 2, 'outreach')).toHaveCount(0);
  await expectMove(page, 2, 'special', ['↓ ↘ → kick', '2', 'standing']);
  await expect(buttonCells(page, 'A2')).toHaveText(['I medium', '2 kick', 'Y']);
  await expect(buttonCells(page, 'A4')).toHaveText(['J testament', '4 lunge', 'A']);
  await expect(buttonCells(page, 'A6')).toHaveText(['L', '6 launcher', 'RT']);
  // The hand-written move paragraphs are gone.
  for (const gone of [
    'name the mannequin',
    'The Bishop uses the same buttons',
    'The Dervish uses the same buttons',
  ]) {
    await expect(lab).not.toContainText(gone);
  }
  // The live parts are plain text, not live regions.
  await expect(
    lab.locator('[data-testid^="sandbox-p"] [aria-live], [aria-live][data-testid^="sandbox-p"]'),
  ).toHaveCount(0);

  // Paused on frame 0, in neutral and his starting (New) Testament: outreach can start, his Old
  // Testament moves cannot, and nothing has been read yet.
  await pause(page);
  await button(page, 'Reset').click();
  await expect(readout(page, 'frame')).toHaveText('0');
  const outreach = readout(page, 'p1-move-outreach');
  await expect(outreach).toHaveText('ok');
  await expect(readout(page, 'p1-move-pole-jab')).toHaveText('no: requires testament = old');
  await expect(inputs(1)).toHaveCount(0);

  // S, then D, then D + I: down, forward, forward + medium, with no down-forward between.
  await stepHolding(page, ['KeyS'], 1);
  await stepHolding(page, ['KeyD'], 1);
  await stepHolding(page, ['KeyD', 'KeyI'], 1);
  await expect(inputs(1)).toHaveText(['→ medium 1', '→ 1', '↓ 1']);
  await expect(inputs(2)).toHaveText(['· 3']);
  // The plain medium started, not the special; while it runs, only its cancels count.
  await expectReadouts(page, { 'last-move': 'P1 usher', 'p1-action': 'move usher 0' });
  await expect(outreach).toHaveText(/^no: \S/);
  await page.screenshot({
    path: testInfo.outputPath('sandbox-failed-special.png'),
    fullPage: true,
  });

  // Back in neutral, then the Testament switch (J): outreach now needs the other Testament.
  await stepHolding(page, [], 30);
  await expectReadouts(page, { 'p1-action': 'neutral' });
  await expect(outreach).toHaveText('ok');
  await stepHolding(page, ['KeyJ'], 1);
  await stepHolding(page, [], 30);
  await expectReadouts(page, { 'p1-action': 'neutral', 'p1-named-state': 'testament old' });
  await expect(outreach).toHaveText('no: requires testament = new');
  await expect(readout(page, 'p1-move-pole-jab')).toHaveText('ok');
  await expect(readout(page, 'p1-move-final-appeal')).toHaveText('no: cost: not enough meter');
  await page.screenshot({
    path: testInfo.outputPath('sandbox-move-unavailable.png'),
    fullPage: true,
  });
  await expect(readout(page, 'fps')).toHaveText(/^\d+$/);
  expect(errors).toEqual([]);
});

// Ticket 0670: in a mirror match player 2 wears the character's alternate colours. The Dervish's
// reference part is his skirt (`characters/dervish/tests/alternate.test.ts`): paused on frame 0,
// the shaded cream of player 1's front panel is at (140, 390) and player 2's, mirrored about
// the canvas centre, at (820, 390).
const DERVISH_SKIRT: Rgb = [0xd2, 0xc6, 0xa6];
const P1_SKIRT = { x: 140, y: 390 };
const P2_SKIRT = { x: 960 - P1_SKIRT.x, y: P1_SKIRT.y };

test('mirror match: player 2 is drawn in the alternate colours, in both arenas', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openLab(page);
  for (const fighter of ['P1 The Dervish', 'P2 The Dervish']) {
    await button(page, fighter).click();
    await expect(button(page, fighter)).toHaveAttribute('aria-pressed', 'true');
    await expect(button(page, 'Pause')).toBeEnabled({ timeout: 30_000 });
  }
  // A new stage (a fighter or an arena chosen) starts a new, running match: pause it on frame 0
  // with the box overlay on.
  const boxes = button(page, 'Combat boxes');
  const pausedAtStart = async () => {
    await pause(page);
    if ((await boxes.getAttribute('aria-pressed')) !== 'true') await boxes.click();
    await expect(boxes).toHaveAttribute('aria-pressed', 'true');
    await button(page, 'Reset').click();
    await expect(readout(page, 'frame')).toHaveText('0');
  };

  for (const arena of ['Placeholder', 'Church']) {
    if (arena === 'Church') {
      await button(page, arena).click();
      await expect(button(page, 'Pause')).toBeEnabled({ timeout: 30_000 });
    }
    await expect(button(page, arena)).toHaveAttribute('aria-pressed', 'true');
    await pausedAtStart();
    await expectColours(page, [
      { point: P1_SKIRT, colour: DERVISH_SKIRT },
      { point: P2_SKIRT, colour: DERVISH_SKIRT, not: true },
    ]);
    // The two schemes differ in lightness, not in hue alone.
    const [one = DERVISH_SKIRT, two = DERVISH_SKIRT] = await sampleColours(page, [
      P1_SKIRT,
      P2_SKIRT,
    ]);
    expect(contrast(one, two)).toBeGreaterThanOrEqual(1.5);
    await canvas.screenshot({
      path: testInfo.outputPath(`sandbox-mirror-dervish-${arena.toLowerCase()}.png`),
    });
  }

  // Review evidence: the Bishop's mirror match (church arena, boxes on).
  for (const fighter of ['P1 The Bishop', 'P2 The Bishop']) {
    await button(page, fighter).click();
    await expect(button(page, fighter)).toHaveAttribute('aria-pressed', 'true');
    await expect(button(page, 'Pause')).toBeEnabled({ timeout: 30_000 });
  }
  await pausedAtStart();
  await expect.poll(() => countPixels(page, BISHOP_ROBE), { timeout: 15_000 }).toBeGreaterThan(100);
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-mirror-bishop-church.png') });
  await expect(canvas).toHaveCount(1);
  expect(errors).toEqual([]);
});
