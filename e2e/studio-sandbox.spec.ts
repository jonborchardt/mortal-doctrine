import { expect, test, type Page } from '@playwright/test';
import { arenaCanvas, expectColours, type Rgb } from './canvas';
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

/**
 * Runs one paused tick and waits for its drawn frame. Focus + Enter, not a click: a click per tick
 * waits for stability every time and overran the test timeout on a loaded machine (0333). Focus is
 * taken on every call because `approach()` and `pause()` click other buttons.
 */
async function stepTo(page: Page, frame: number) {
  await button(page, 'Step').focus();
  await page.keyboard.press('Enter');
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
 * From a paused sandbox: plays while both players walk toward each other until the pushboxes
 * (6000 wide) are about to touch, then pauses. They meet mid-arena however long the pause takes
 * to land, so no later pushback reaches a wall (a wall contact has its own effect and cue). Only
 * the gap is waited for; every value asserted afterwards comes from stepped ticks. Returns the
 * paused frame.
 */
async function approach(page: Page) {
  const keys = ['KeyD', 'Numpad4'];
  for (const key of keys) await page.keyboard.down(key);
  await button(page, 'Play').click();
  await expect
    .poll(async () => (await numberOf(page, 'p2-x')()) - (await numberOf(page, 'p1-x')()))
    .toBeLessThan(7000);
  await pause(page);
  for (const key of keys) await page.keyboard.up(key);
  return numberOf(page, 'frame')();
}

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

/** Collects page errors and console errors; each test ends expecting none. */
function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

const labsNav = (page: Page) => page.getByRole('navigation', { name: 'Labs' });

// The original single scenario overran the 30 s timeout under full-suite load, so it is split
// into three independent tests (0320, docs/testing.md).
test('combat sandbox is listed, runs, pauses, steps and resets', async ({ page }, testInfo) => {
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
    { light: 'KeyU', defender: 'p2', attacker: 'p1' },
    { light: 'Digit1', defender: 'p1', attacker: 'p2' },
  ] as const;
  for (const { light, defender, attacker } of strikes) {
    await button(page, 'Reset').click();
    await expect(readout(page, 'frame')).toHaveText('0');
    await expectFixture(page);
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

test('the lunge carries player one forward with its boxes, in open space and into the corner', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openPaused(page);
  await expect(
    page
      .getByTestId('bindings')
      .getByRole('row', { name: /^Lunge/ })
      .getByRole('cell'),
  ).toHaveText(['J', '4', 'A']);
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

test('proximity guard holds player two in place; in the air it blocks the heavy but not the overhead', async ({
  page,
}, testInfo) => {
  test.slow();
  const errors = collectErrors(page);
  const canvas = arenaCanvas(page);
  await openPaused(page);
  const toggle = button(page, 'Combat boxes');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');

  // Outside the overhead's proximity box (16000 ahead; the fighters start 48000 apart), player
  // two holding back (numpad 6) walks back as always.
  await stepHolding(page, ['KeyI', 'Numpad6'], 1);
  await expect(readout(page, 'p1-action')).toHaveText('move overhead 0');
  await expect(readout(page, 'p2-x')).toHaveText('72400');
  await stepHolding(page, ['Numpad6'], 1);
  await expect(readout(page, 'p2-x')).toHaveText('72800');

  // Inside it, player two stays put from the overhead's move frame 0 until the hit on frame 12,
  // which it then blocks standing.
  await button(page, 'Reset').click();
  await expect(readout(page, 'frame')).toHaveText('0');
  const start = await approach(page);
  await stepHolding(page, [], 1);
  const guardedAt = await readout(page, 'p2-x').textContent();
  await page.keyboard.down('Numpad6');
  await stepHolding(page, ['KeyI'], 1);
  await expect(readout(page, 'p1-action')).toHaveText('move overhead 0');
  for (let frame = 1; frame <= 11; frame++) {
    await stepTo(page, start + 2 + frame);
    await expect(readout(page, 'p1-action')).toHaveText(`move overhead ${frame}`);
    await expect(readout(page, 'p2-x')).toHaveText(guardedAt ?? '');
    await expect(readout(page, 'p2-action')).toHaveText('neutral');
    // Review evidence: the yellow proximity box and player two's guard pose.
    if (frame === 6) {
      await canvas.screenshot({ path: testInfo.outputPath('sandbox-proximity-guard.png') });
    }
  }
  await expect(readout(page, 'blocks')).toHaveText('0');
  await stepTo(page, start + 14);
  await expect(readout(page, 'blocks')).toHaveText('1');
  await expect(readout(page, 'hits')).toHaveText('0');
  await expect(readout(page, 'p2-action')).toHaveText('stun blockstun 10');
  await page.keyboard.up('Numpad6');

  // Air block: the heavy (O) is out on its move frame 4; player two jumps back one tick before
  // (numpad 8 + 6) and keeps holding back, so it blocks at 3800 up.
  await button(page, 'Reset').click();
  await expect(readout(page, 'frame')).toHaveText('0');
  await approach(page);
  await stepHolding(page, [], 1);
  await stepHolding(page, ['KeyO'], 1);
  await stepHolding(page, [], 2);
  await stepHolding(page, ['Numpad8', 'Numpad6'], 1);
  await expect(readout(page, 'p2-y')).toHaveText('1950');
  await stepHolding(page, ['Numpad6'], 1);
  await expect(readout(page, 'p1-action')).toHaveText('move heavy 4');
  await expect(readout(page, 'p2-y')).toHaveText('3800');
  await expect(readout(page, 'blocks')).toHaveText('1');
  await expect(readout(page, 'hits')).toHaveText('0');
  await expect(readout(page, 'p2-action')).toHaveText('stun air-blockstun 10');
  await expect(readout(page, 'p2-health')).toHaveText('0.995');
  // Hitstop 5: the next unfrozen tick is 6 ticks on. Review evidence: the block spark and the
  // blockstun pose in the air.
  await stepHolding(page, [], 2);
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-air-block.png') });
  await stepHolding(page, [], 4);
  await expect(readout(page, 'p2-action')).toHaveText('stun air-blockstun 9');
  await expect(readout(page, 'p2-y')).toHaveText('3800');
  // It falls 100 + 200 + … and lands on the ninth tick after that, still in air blockstun:
  // landing recovery.
  await stepHolding(page, [], 8);
  await expect(readout(page, 'p2-action')).toHaveText('stun air-blockstun 1');
  await expect(readout(page, 'p2-y')).toHaveText('200');
  await stepHolding(page, [], 1);
  await expect(readout(page, 'p2-y')).toHaveText('0');
  await expect(readout(page, 'p2-action')).toHaveText('stun landing 6');
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-air-block-landing.png') });
  await stepHolding(page, [], 7);
  await expect(readout(page, 'p2-action')).toHaveText('neutral');
  await expect(readout(page, 'hits')).toHaveText('0');

  // Air-unblockable: the overhead (I) is out on its move frame 12; player two jumps back two
  // ticks before and holds back, and is hit at 5550 up.
  await button(page, 'Reset').click();
  await expect(readout(page, 'frame')).toHaveText('0');
  await approach(page);
  await stepHolding(page, [], 1);
  await stepHolding(page, ['KeyI'], 1);
  await stepHolding(page, [], 9);
  await stepHolding(page, ['Numpad8', 'Numpad6'], 1);
  await stepHolding(page, ['Numpad6'], 2);
  await expect(readout(page, 'p1-action')).toHaveText('move overhead 12');
  await expect(readout(page, 'p2-y')).toHaveText('5550');
  await expect(readout(page, 'hits')).toHaveText('1');
  await expect(readout(page, 'blocks')).toHaveText('0');
  await expect(readout(page, 'p2-action')).toHaveText('stun air 0');
  await stepHolding(page, [], 2);
  await canvas.screenshot({ path: testInfo.outputPath('sandbox-air-unblockable.png') });
  await expect(canvas).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a guarded light is blocked; the unguarded chain shows its combo and the health refills', async ({
  page,
}, testInfo) => {
  test.slow();
  await openPaused(page);
  const canvas = page.getByTestId('arena').locator('canvas');

  // Player two holds back (numpad 6, away from player one) on the tick the light connects.
  let start = await approach(page);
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
  start = await approach(page);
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

test('training: the block dummy guards the heavy, a standing one is hit; recording loops; corner resets', async ({
  page,
}, testInfo) => {
  test.slow();
  await openPaused(page);
  const dummy = (name: string) =>
    page.getByRole('group', { name: 'Player 2 dummy' }).getByRole('button', { name, exact: true });
  const select = async (name: string) => {
    await dummy(name).click();
    await expect(dummy(name)).toHaveAttribute('aria-pressed', 'true');
  };
  await expect(dummy('Off')).toHaveAttribute('aria-pressed', 'true');
  for (const key of ['last-move', 'startup', 'contact', 'contact-damage', 'advantage', 'combo']) {
    await expect(readout(page, key), key).toHaveText('-');
  }
  await expect(readout(page, 'p1-action')).toHaveText('neutral');
  await expect(readout(page, 'p2-action')).toHaveText('neutral');

  // Block all: player one's heavy (`O`, startup 4) at close range is blocked, and is -4.
  await approach(page);
  await select('Block all');
  const before = await countsOf(page);
  await stepHolding(page, ['KeyO'], 1);
  await expect(readout(page, 'last-move')).toHaveText('P1 heavy');
  await expect(readout(page, 'startup')).toHaveText('4');
  await expect(readout(page, 'p1-action')).toHaveText('move heavy 0');
  await stepHolding(page, [], 4);
  await expect(readout(page, 'blocks')).toHaveText(String(before.blocks + 1));
  await expect(readout(page, 'contact')).toHaveText('P1 heavy block');
  await expect(readout(page, 'contact-damage')).toHaveText('5');
  await expect(readout(page, 'p2-action')).toHaveText('stun blockstun 10');
  await expect(readout(page, 'advantage')).toHaveText('-');
  await stepHolding(page, [], 30);
  await expect(readout(page, 'advantage')).toHaveText(/^-\d+$/);
  await expect(readout(page, 'advantage')).toHaveText('-4');
  await expect(readout(page, 'blocks')).toHaveText(String(before.blocks + 1));
  await expect(readout(page, 'hits')).toHaveText(String(before.hits));
  await expect(readout(page, 'combo')).toHaveText('-');
  await page.screenshot({
    path: testInfo.outputPath('sandbox-readouts-block.png'),
    fullPage: true,
  });

  // Stand: after walking back in, the same heavy hits, for 70 and +2.
  await select('Stand');
  await stepHolding(page, ['KeyD'], 12);
  await stepHolding(page, ['KeyO'], 1);
  await stepHolding(page, [], 4);
  await expect(readout(page, 'hits')).toHaveText(String(before.hits + 1));
  await expect(readout(page, 'contact')).toHaveText('P1 heavy hit');
  await expect(readout(page, 'contact-damage')).toHaveText('70');
  await expect(readout(page, 'combo')).toHaveText('P1 1 hits 70 live');
  await expect(readout(page, 'p2-action')).toHaveText('stun hitstun 16');
  await stepHolding(page, [], 30);
  await expect(readout(page, 'advantage')).toHaveText('+2');
  await expect(readout(page, 'combo')).toHaveText('P1 1 hits 70 ended');
  await expect(readout(page, 'blocks')).toHaveText(String(before.blocks + 1));
  await page.screenshot({ path: testInfo.outputPath('sandbox-readouts-hit.png'), fullPage: true });

  // Each corner reset leaves both fighters standing at that wall, at full health.
  for (const [name, p1, p2] of [
    ['Reset left corner', '3000', '9000'],
    ['Reset right corner', '87000', '93000'],
  ] as const) {
    await button(page, name).click();
    await expect(readout(page, 'p1-x'), name).toHaveText(p1);
    await expect(readout(page, 'p2-x'), name).toHaveText(p2);
    for (const id of ['p1', 'p2']) {
      await expect(readout(page, `${id}-state`)).toHaveText('idle');
      await expect(readout(page, `${id}-health`)).toHaveText('1.000');
    }
    await expect(readout(page, 'advantage')).toHaveText('-');
    await expect(readout(page, 'hits')).toHaveText('0');
  }

  // From the start positions (nobody to push): record three ticks of player two walking left
  // (numpad 4) and two of nothing; Stop plays them back in a loop.
  await button(page, 'Reset').click();
  await expect(readout(page, 'frame')).toHaveText('0');
  await select('Stand');
  await button(page, 'Record').click();
  // The control keeps keyboard focus, and the selector shows what drives player two: its own
  // device, with no other choice until Stop.
  await expect(button(page, 'Stop')).toBeFocused();
  await expect(dummy('Off')).toHaveAttribute('aria-pressed', 'true');
  await expect(dummy('Stand')).toHaveAttribute('aria-pressed', 'false');
  for (const name of ['Off', 'Stand', 'Block all', 'Playback'])
    await expect(dummy(name), name).toBeDisabled();
  await expect(readout(page, 'recording')).toHaveText('recording 0');
  await stepHolding(page, ['Numpad4'], 3);
  await expect(readout(page, 'recording')).toHaveText('recording 3');
  await stepHolding(page, [], 2);
  await button(page, 'Stop').click();
  await expect(button(page, 'Record')).toBeFocused();
  await expect(dummy('Playback')).toHaveAttribute('aria-pressed', 'true');
  for (const name of ['Off', 'Stand', 'Block all', 'Playback'])
    await expect(dummy(name), name).toBeEnabled();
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
  /**
   * `stepHolding` for long runs: Step runs its tick, sampling the held keys, in its click
   * handler, so the same ticks run when the clicks are dispatched without Playwright's per-click
   * actionability wait and only the last drawn frame is awaited. Step is checked enabled first.
   */
  const step = button(page, 'Step');
  const stepRun = async (keys: readonly string[], count: number) => {
    await expect(step).toBeEnabled();
    const start = await numberOf(page, 'frame')();
    for (const key of keys) await page.keyboard.down(key);
    for (let tick = 0; tick < count; tick++) await step.dispatchEvent('click');
    for (const key of keys) await page.keyboard.up(key);
    await expect(readout(page, 'frame')).toHaveText(String(start + count));
  };
  await openPaused(page);
  // Player one holds nothing throughout, so player two's take is the only input.
  await button(page, 'Record').click();
  await expect(readout(page, 'recording')).toHaveText('recording 0');
  // Player two walks in (numpad 4) for 100 ticks, then its light (1) and, four ticks later in
  // the light's hitstop, its heavy (3): the light hits on tick 103 and the heavy on 111, a
  // two-hit combo that is still live when the take ends on frame 120.
  const TICKS = 120;
  await stepRun(['Numpad4'], 100);
  await stepHolding(page, ['Digit1'], 1);
  await stepHolding(page, [], 3);
  await stepHolding(page, ['Digit3'], 1);
  await stepRun([], TICKS - 105);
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
  const read = async () =>
    Object.fromEntries(
      await Promise.all(KEYS.map(async (key) => [key, await readout(page, key).textContent()])),
    ) as Record<(typeof KEYS)[number], string | null>;
  const recorded = await read();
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
  const dummy = page
    .getByRole('group', { name: 'Player 2 dummy' })
    .getByRole('button', { name: 'Playback', exact: true });
  await expect(dummy).toHaveAttribute('aria-pressed', 'true');

  // Reset keeps Playback and restarts its loop: the same ticks give the same readouts.
  await button(page, 'Reset').click();
  await expect(readout(page, 'frame')).toHaveText('0');
  await expectFixture(page);
  await expect(dummy).toHaveAttribute('aria-pressed', 'true');
  await stepRun([], TICKS);
  for (const key of KEYS) await expect(readout(page, key), key).toHaveText(recorded[key] ?? '');
  await page.screenshot({ path: testInfo.outputPath('sandbox-playback.png'), fullPage: true });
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
