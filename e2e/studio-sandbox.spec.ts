import { expect, test, type Page } from '@playwright/test';
import { expectColours, type Rgb } from './canvas';
import { expectArrowKeysDoNotScroll, expectBindings, restingPushboxes } from './playground';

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
  hits: '0',
  blocks: '0',
  'effects-spawned': '0',
  cues: '0',
} as const;

// The mannequins' body attachments at rest on the 960 px canvas, as in `game.spec.ts`.
const BODY_PLAIN: Rgb = [0x4f, 0x8f, 0xd9];
const BOTH_MANNEQUINS = [
  { point: { x: 151, y: 282 }, colour: BODY_PLAIN },
  { point: { x: 809, y: 282 }, colour: BODY_PLAIN },
];

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const readout = (page: Page, key: string) => page.getByTestId(`sandbox-${key}`);
const numberOf = (page: Page, key: string) => async () =>
  Number(await readout(page, key).textContent());

async function expectFixture(page: Page) {
  for (const [key, text] of Object.entries(FIXTURE)) {
    await expect(readout(page, key), key).toHaveText(text);
  }
}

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

/** Runs one paused tick and waits for its drawn frame. */
async function stepTo(page: Page, frame: number) {
  await button(page, 'Step').click();
  await expect(readout(page, 'frame')).toHaveText(String(frame));
}

/** Runs `count` paused ticks with `keys` held throughout. */
async function stepHolding(page: Page, keys: readonly string[], count: number) {
  const start = await numberOf(page, 'frame')();
  for (const key of keys) await page.keyboard.down(key);
  for (let tick = 1; tick <= count; tick++) await stepTo(page, start + tick);
  for (const key of keys) await page.keyboard.up(key);
}

/**
 * From a paused sandbox: plays while `walk` runs until the pushboxes (6000 wide) are about to
 * touch, then pauses. Only the gap is waited for; every value asserted afterwards comes from
 * stepped ticks. Returns the paused frame.
 */
async function approach(page: Page, walk: { start(): Promise<void>; stop(): Promise<void> }) {
  await walk.start();
  await button(page, 'Play').click();
  await expect
    .poll(async () => (await numberOf(page, 'p2-x')()) - (await numberOf(page, 'p1-x')()))
    .toBeLessThan(7000);
  await pause(page);
  await walk.stop();
  return numberOf(page, 'frame')();
}
const holding = (page: Page, key: string) => ({
  start: () => page.keyboard.down(key),
  stop: () => page.keyboard.up(key),
});

const COUNTS = ['hits', 'blocks', 'effects-spawned', 'cues'] as const;
type Counts = Record<(typeof COUNTS)[number], number>;
async function countsOf(page: Page): Promise<Counts> {
  const entries = await Promise.all(
    COUNTS.map(async (key) => [key, await numberOf(page, key)()] as const),
  );
  return Object.fromEntries(entries) as Counts;
}
async function expectCounts(page: Page, expected: Counts) {
  for (const key of COUNTS) await expect(readout(page, key), key).toHaveText(String(expected[key]));
}

test('combat sandbox is listed, runs, pauses, steps, resets, toggles the boxes and survives leaving', async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const canvas = page.getByTestId('arena').locator('canvas');

  await page.goto('/');
  const labs = page.getByRole('navigation', { name: 'Labs' });
  await expect(labs.getByRole('link', { name: 'Combat Sandbox' })).toHaveAttribute('href', SANDBOX);

  // Opened directly, it is running from the fixture.
  await openLab(page);
  // React StrictMode mounts, unmounts and remounts in development: a leaked renderer would
  // leave a second canvas behind.
  await expect(canvas).toHaveCount(1);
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

test('both players move on stepped keyboard input, and each lands a light on the other', async ({
  page,
}) => {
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

  // Each player in turn walks in and lands its light (P1 `U`, P2 `1`): it connects on the
  // fourth tick, for 30 of 1000, with one spark and one cue.
  const strikes = [
    { walk: 'KeyD', light: 'KeyU', defender: 'p2', attacker: 'p1' },
    { walk: 'Numpad4', light: 'Digit1', defender: 'p1', attacker: 'p2' },
  ] as const;
  for (const { walk, light, defender, attacker } of strikes) {
    await button(page, 'Reset').click();
    await expect(readout(page, 'frame')).toHaveText('0');
    await expectFixture(page);
    const start = await approach(page, holding(page, walk));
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
    await expectCounts(page, after);
    await expect(readout(page, `${defender}-health`)).toHaveText('0.970');
    await expect(readout(page, `${attacker}-combo-hits`)).toHaveText('1');
    await expect(readout(page, `${attacker}-combo-damage`)).toHaveText('30');
    // Nothing more comes of the same hit.
    for (let tick = 5; tick <= 8; tick++) {
      await stepTo(page, start + tick);
      await expectCounts(page, after);
    }
  }
});

test('a guarded light is blocked; the unguarded chain shows its combo and the health refills', async ({
  page,
}, testInfo) => {
  test.slow();
  await openPaused(page);
  const canvas = page.getByTestId('arena').locator('canvas');

  // Player two holds back (numpad 6, away from player one) on the tick the light connects.
  let start = await approach(page, holding(page, 'KeyD'));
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
  await expectCounts(page, blocked);
  expect(blocked.hits).toBe(0);
  await expect(readout(page, 'p2-health')).toHaveText('0.998');
  await expect(readout(page, 'p1-combo-hits')).toHaveText('-');
  await expect(readout(page, 'p1-combo-damage')).toHaveText('-');
  for (let tick = 5; tick <= 7; tick++) {
    await stepTo(page, start + tick);
    await expectCounts(page, blocked);
  }
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-block-spark.png') });

  // Unguarded, the chain as `combatChainScript` times it: light, heavy four ticks later (in the
  // light's hitstop, so it waits in the buffer), and the special's motion on ticks 16 to 18.
  await button(page, 'Reset').click();
  await expect(readout(page, 'frame')).toHaveText('0');
  await expectFixture(page);
  start = await approach(page, holding(page, 'KeyD'));
  const keys: Record<number, string[]> = {
    0: ['KeyU'],
    4: ['KeyO'],
    16: ['KeyS'],
    17: ['KeyS', 'KeyD'],
    18: ['KeyD', 'KeyI'],
  };
  let tick = 0;
  /** Runs ticks up to the drawn frame `start + offset`, each with its keys held. */
  const stepThrough = async (offset: number) => {
    for (; tick < offset; tick++) await stepHolding(page, keys[tick] ?? [], 1);
  };
  /**
   * Steps to just before tick `offset`, then runs it: that tick's hit adds one hit, one spark
   * and one cue. (Button presses flash and sound too, on their own ticks: 0, 4 and 18.)
   */
  const expectHitOn = async (offset: number) => {
    await stepThrough(offset);
    const before = await countsOf(page);
    await stepThrough(offset + 1);
    await expectCounts(page, {
      ...before,
      hits: before.hits + 1,
      'effects-spawned': before['effects-spawned'] + 1,
      cues: before.cues + 1,
    });
  };

  // The light hits on tick 3, the heavy on 11 and the special on 24.
  await expect(readout(page, 'hits')).toHaveText('0');
  await expectHitOn(3);
  await expect(readout(page, 'p2-health')).toHaveText('0.970');
  await expectHitOn(11);
  await expect(readout(page, 'p1-combo-damage')).toHaveText('100');
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-mid-chain.png') });
  await expectHitOn(24);
  const afterChain = await countsOf(page);
  expect(afterChain.hits).toBe(3);
  await expect(readout(page, 'p1-combo-hits')).toHaveText('3');
  await expect(readout(page, 'p1-combo-damage')).toHaveText('220');
  await expect(readout(page, 'p2-health')).toHaveText('0.780');
  await expect(readout(page, 'p1-health')).toHaveText('1.000');
  await page.screenshot({ path: testInfo.outputPath('sandbox-chain.png'), fullPage: true });

  // The combo ends 27 ticks after the special hits, and player two's health is full again.
  let refilledAfter = 0;
  for (let step = 1; step <= 40 && !refilledAfter; step++) {
    await stepTo(page, start + 25 + step);
    if ((await readout(page, 'p2-health').textContent()) === '1.000') refilledAfter = step;
    else await expect(readout(page, 'p2-health')).toHaveText('0.780');
  }
  expect(refilledAfter).toBe(27);
  // Nothing more came of the chain meanwhile.
  await expectCounts(page, afterChain);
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
  await expectBindings(page);

  // Pad 0, d-pad left (button 14): player two walks left, player one stays.
  const LEFT = 14;
  const X = 2;
  await setGamepads(page, [[LEFT]]);
  await stepHolding(page, [], 3);
  expect(await numberOf(page, 'p2-x')()).toBeLessThan(Number(FIXTURE['p2-x']));
  await expect(readout(page, 'p1-x')).toHaveText(FIXTURE['p1-x']);

  // It walks in next to player one; then its X button is the light, which hits.
  const start = await approach(page, {
    start: () => setGamepads(page, [[LEFT]]),
    stop: () => setGamepads(page, [[]]),
  });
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
