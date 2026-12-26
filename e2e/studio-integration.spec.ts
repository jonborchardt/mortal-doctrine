import { expect, test, type Page } from '@playwright/test';
import { expectColours, type Rgb } from './canvas';

const INTEGRATION_LAB = '/labs/integration';
// The seeded fixture: both fighters standing at their default positions on frame 0.
const FIXTURE = {
  frame: '0',
  mode: 'live',
  'p1-x': '24000',
  'p1-y': '0',
  'p1-state': 'idle',
  'p2-x': '72000',
  'p2-y': '0',
  'p2-state': 'idle',
  'effects-active': '0',
  'effects-spawned': '0',
  cues: '0',
  'recorded-frame': '—',
  'recorded-hash': '—',
  'played-frame': '—',
  'played-hash': '—',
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
// The lower-body texture (ticket 0302): each mannequin's leg 8 world units left of its origin
// and 25 up, through the resting view (960 / 700 px per world unit, ground on y 460):
// x = 150.9 - 8 x 1.3714 = 139.9 and 809.1 - 11 = 798.1, y = 460 - 25 x 1.3714 = 425.7.
const LIMB: Rgb = [0x9f, 0xb0, 0xcf];
const BOTH_LEGS = [
  { point: { x: 140, y: 426 }, colour: LIMB },
  { point: { x: 798, y: 426 }, colour: LIMB },
];
// The arms (ticket 0304): P1's T-pose upper arms, 25 world units
// either side of its axis at 146 up (the shoulders), clear of the body's shoulder covers (16.5
// units out): x = 150.9 -/+ 25 x 1.3714 = 116.6 and 185.2, y = 460 - 146 x 1.3714 = 259.8.
const P1_ARMS = [
  { point: { x: 117, y: 260 }, colour: LIMB },
  { point: { x: 185, y: 260 }, colour: LIMB },
];

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const readout = (page: Page, key: string) => page.getByTestId(`integration-${key}`);
const numberOf = (page: Page, key: string) => async () =>
  Number(await readout(page, key).textContent());

async function expectFixture(page: Page) {
  for (const [key, text] of Object.entries(FIXTURE)) {
    await expect(readout(page, key), key).toHaveText(text);
  }
}

/** Loads the lab and waits for its first drawn frame. */
async function openLab(page: Page) {
  await page.goto(INTEGRATION_LAB);
  // The first load compiles the lab on a cold dev server and fetches two texture manifests.
  await expect(page.getByRole('heading', { name: 'Integration Lab' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(button(page, 'Play')).toBeEnabled({ timeout: 30_000 });
  await expectFixture(page);
}

test('integration lab is listed under Analysis and loads the seeded fixture', async ({
  page,
}, testInfo) => {
  // Two loads of the whole lab, each followed by canvas colour polls (four in all).
  test.slow();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');
  await expect(
    page.getByRole('navigation', { name: 'Labs' }).getByRole('link', { name: 'Integration Lab' }),
  ).toHaveAttribute('href', INTEGRATION_LAB);

  await openLab(page);
  // React StrictMode mounts, unmounts and remounts in development: a leaked renderer would
  // leave a second canvas behind.
  await expect(page.getByTestId('arena').locator('canvas')).toHaveCount(1);
  // Both skeletons hold their own handle on one texture manifest.
  await expectColours(page, BOTH_MANNEQUINS);
  // The drawn legs reach down from the body to the ground the pushbox stands on.
  await expectColours(page, BOTH_LEGS);
  // The drawn arms reach out from the shoulders to the hands.
  await expectColours(page, P1_ARMS);
  await page
    .getByTestId('arena')
    .locator('canvas')
    .screenshot({ path: testInfo.outputPath('integration-lab-resting-limbs.png') });
  await expect(readout(page, 'seed')).toHaveText('1180199');
  // The move-set help names the crouching-heavy sweep and the launcher's keys (ticket 0346).
  const moves = page.getByTestId('integration-moves');
  await expect(moves).toContainText('O (3): heavy; while crouching, the sweep.');
  await expect(moves).toContainText('L (6): launcher');
  // The camera frames both fighters inside the arena's visual bounds.
  await expect.poll(numberOf(page, 'camera-left')).toBeGreaterThanOrEqual(-4000);
  await expect.poll(numberOf(page, 'camera-left')).toBeLessThan(24000);
  await expect.poll(numberOf(page, 'camera-right')).toBeGreaterThan(72000);
  await expect.poll(numberOf(page, 'camera-right')).toBeLessThanOrEqual(100000);
  // Paused at frame 0: Step runs exactly one tick.
  await button(page, 'Step').click();
  await expect(readout(page, 'frame')).toHaveText('1');

  // Leaving unmounts the lab; coming back builds one new session from the fixture.
  const labs = page.getByRole('navigation', { name: 'Labs' });
  await labs.getByRole('link', { name: 'Simulation Lab' }).click();
  await expect(page.getByRole('heading', { name: 'Integration Lab' })).toHaveCount(0);
  await labs.getByRole('link', { name: 'Integration Lab' }).click();
  await expect(button(page, 'Play')).toBeEnabled({ timeout: 30_000 });
  await expectFixture(page);
  await expect(page.getByTestId('arena').locator('canvas')).toHaveCount(1);
  // The stage released its textures on leaving; the new one loaded and draws them again.
  await expectColours(page, BOTH_MANNEQUINS);
  expect(errors).toEqual([]);
});

test('fighters move on input, a jump triggers an effect and a cue, Reset restores the fixture', async ({
  page,
}) => {
  await openLab(page);
  await button(page, 'Play').click();
  await expect(button(page, 'Pause')).toBeEnabled();

  // Player one walks right while D is held, and the mannequin's state follows.
  await page.keyboard.down('KeyD');
  await expect.poll(numberOf(page, 'p1-x')).toBeGreaterThan(Number(FIXTURE['p1-x']) + 1000);
  await expect(readout(page, 'p1-state')).toHaveText('walk');
  await page.keyboard.up('KeyD');
  await expect(readout(page, 'p1-state')).toHaveText('idle');
  await expect(readout(page, 'effects-spawned')).toHaveText('0');

  // A jump spawns the dust burst and triggers the jump cue; landing adds the ring.
  await page.keyboard.down('KeyW');
  await expect.poll(numberOf(page, 'effects-spawned')).toBeGreaterThanOrEqual(1);
  await expect(readout(page, 'cue-log')).toContainText('jump → jump');
  await page.keyboard.up('KeyW');
  await expect(readout(page, 'p1-state')).toHaveText('idle');
  await expect(readout(page, 'cue-log')).toContainText('land → land');
  await expect(readout(page, 'effects-last')).toHaveText('core/land-ring');
  // Player two was given no input.
  await expect(readout(page, 'p2-x')).toHaveText(FIXTURE['p2-x']);

  await button(page, 'Reset').click();
  await expectFixture(page);
  await expect(button(page, 'Play')).toBeEnabled();
  await expect(button(page, 'Play replay')).toBeDisabled();
});

test('the camera zooms out to keep a jumping fighter in frame', async ({ page }, testInfo) => {
  // Twenty single steps of the whole composition, each waiting for its drawn frame.
  test.slow();
  await openLab(page);
  const visibleWidth = async () =>
    (await numberOf(page, 'camera-right')()) - (await numberOf(page, 'camera-left')());
  // At rest: the fighters' span plus the margins.
  await expect.poll(visibleWidth).toBe(70_000);

  // Paused, so the jump is stepped tick by tick: 20 ticks reach its apex, 200 world units up.
  await page.keyboard.down('KeyW');
  for (let tick = 1; tick <= 20; tick++) {
    await button(page, 'Step').click();
    await expect(readout(page, 'frame')).toHaveText(String(tick));
  }
  await page.keyboard.up('KeyW');
  await expect(readout(page, 'p1-state')).toHaveText('air');
  await expect.poll(numberOf(page, 'p1-y')).toBeGreaterThan(19_000);
  await expect.poll(visibleWidth).toBeGreaterThan(70_000);
  // Review evidence: the whole airborne mannequin, staff included, is below the top edge.
  await page
    .getByTestId('arena')
    .locator('canvas')
    .screenshot({ path: testInfo.outputPath('integration-lab-jump-apex.png') });
});

test('a recorded session replays to the same final frame, hash, effects and cues', async ({
  page,
}) => {
  // A live recording and two real-time playbacks of the whole composition.
  test.slow();
  await openLab(page);
  // Held before Record, so the recording walks from its first tick.
  await page.keyboard.down('KeyD');
  await button(page, 'Record').click();
  await expect(readout(page, 'mode')).toHaveText('recording');
  // The same button is now Stop and keeps keyboard focus; Reset would discard the recording.
  await expect(button(page, 'Stop')).toBeFocused();
  await expect(button(page, 'Reset')).toBeDisabled();
  await expect.poll(numberOf(page, 'frame')).toBeGreaterThan(60);
  await page.keyboard.down('KeyW');
  await expect(readout(page, 'cue-log')).toContainText('jump → jump');
  await page.keyboard.up('KeyW');
  await page.keyboard.up('KeyD');
  await expect(readout(page, 'cue-log')).toContainText('land → land');
  await button(page, 'Stop').click();
  await expect(readout(page, 'mode')).toHaveText('live');
  await expect(button(page, 'Record')).toBeFocused();
  await expect(button(page, 'Reset')).toBeEnabled();
  await expect(readout(page, 'recorded-hash')).toHaveText(/^[0-9a-f]{8}$/);

  // Stopped: the readouts hold still on the recording's last frame.
  const recorded = {
    frame: (await readout(page, 'recorded-frame').textContent()) ?? '',
    hash: (await readout(page, 'recorded-hash').textContent()) ?? '',
    x: (await readout(page, 'p1-x').textContent()) ?? '',
    effects: (await readout(page, 'effects-spawned').textContent()) ?? '',
    cues: (await readout(page, 'cues').textContent()) ?? '',
    cueLog: (await readout(page, 'cue-log').textContent()) ?? '',
  };
  expect(Number(recorded.frame)).toBeGreaterThan(60);
  expect(Number(recorded.x)).toBeGreaterThan(Number(FIXTURE['p1-x']));
  expect(Number(recorded.effects)).toBeGreaterThanOrEqual(2);
  expect(Number(recorded.cues)).toBeGreaterThanOrEqual(2);
  await expect(readout(page, 'frame')).toHaveText(recorded.frame);

  await button(page, 'Play replay').click();
  await expect(button(page, 'Play replay')).toBeFocused();
  await expect(readout(page, 'played-frame')).toHaveText(recorded.frame, { timeout: 30_000 });
  await expect(readout(page, 'played-hash')).toHaveText(recorded.hash);
  await expect(readout(page, 'mode')).toHaveText('playback');
  await expect(readout(page, 'frame')).toHaveText(recorded.frame);
  await expect(readout(page, 'p1-x')).toHaveText(recorded.x);
  // Each effect and cue of the recording came back once: none missing, none doubled.
  await expect(readout(page, 'effects-spawned')).toHaveText(recorded.effects);
  await expect(readout(page, 'cues')).toHaveText(recorded.cues);
  await expect(readout(page, 'cue-log')).toHaveText(recorded.cueLog);
  // The recording is kept, unchanged, next to the playback result.
  await expect(readout(page, 'recorded-hash')).toHaveText(recorded.hash);

  // A finished playback cannot continue: Play starts it over and it ends on the same frame.
  await button(page, 'Play').click();
  await expect(button(page, 'Pause')).toBeFocused();
  await expect(readout(page, 'played-frame')).toHaveText(recorded.frame, { timeout: 30_000 });
  await expect(readout(page, 'played-hash')).toHaveText(recorded.hash);
  await expect(readout(page, 'cues')).toHaveText(recorded.cues);
  // So does Step, paused on frame 1.
  await button(page, 'Step').click();
  await expect(readout(page, 'frame')).toHaveText('1');
  await expect(readout(page, 'played-frame')).toHaveText('—');
  await expect(button(page, 'Step')).toBeFocused();
});

// The overlay's pushbox outline colour (`BOX_COLOURS.pushbox`).
const PUSHBOX: Rgb = [0xb8, 0xb0, 0xc8];
// At rest the camera shows sub-units 13000..83000 across the 960 px canvas with the ground on
// y 460: 960 / 700 px per world unit. A standing pushbox is 6000 wide and 12000 tall, so its
// left edge is 3000 left of the fighter: x (24000 - 3000 - 13000) / 100 * 960 / 700 = 110 and
// (72000 - 3000 - 13000) / 100 * 960 / 700 = 768, sampled halfway up at y 460 - 60 * 960 / 700.
const RESTING_PUSHBOX_EDGES = [
  { x: 110, y: 378 },
  { x: 768, y: 378 },
];

test('the combat boxes toggle draws the pushboxes over the match and they follow the fighter', async ({
  page,
}, testInfo) => {
  // Twenty single steps of the whole composition, each waiting for its drawn frame.
  test.slow();
  await openLab(page);
  const canvas = page.getByTestId('arena').locator('canvas');
  const toggle = page.getByRole('button', { name: 'Combat boxes' });
  const pushboxes = (not: boolean) =>
    RESTING_PUSHBOX_EDGES.map((point) => ({ point, colour: PUSHBOX, not }));

  const background = () =>
    toggle.evaluate(
      (element: unknown) =>
        (
          globalThis as unknown as {
            getComputedStyle(element: unknown): { backgroundColor: string };
          }
        ).getComputedStyle(element).backgroundColor,
    );

  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expectColours(page, pushboxes(true));
  const unpressed = await background();
  // Keyboard-operable: focus and Space.
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expectColours(page, pushboxes(false));
  // The pressed state is visible, not only announced.
  await expect.poll(background).not.toBe(unpressed);
  await toggle
    .locator('..')
    .screenshot({ path: testInfo.outputPath('integration-lab-boxes-toggle-pressed.png') });
  await canvas.screenshot({ path: testInfo.outputPath('integration-lab-boxes-standing.png') });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expectColours(page, pushboxes(true));
  // Paused throughout: toggling ran no tick and built no second canvas.
  await expect(readout(page, 'frame')).toHaveText('0');
  await expect(canvas).toHaveCount(1);

  // On again, then player one's jump is stepped to its apex as in the camera test.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.down('KeyW');
  for (let tick = 1; tick <= 20; tick++) {
    await button(page, 'Step').click();
    await expect(readout(page, 'frame')).toHaveText(String(tick));
  }
  await page.keyboard.up('KeyW');
  await expect(readout(page, 'p1-state')).toHaveText('air');
  // The airborne pushbox (4000 wide, 8000 tall) through the camera's current view: its left
  // edge, halfway up.
  const left = await numberOf(page, 'camera-left')();
  const right = await numberOf(page, 'camera-right')();
  const scale = (960 * 100) / (right - left);
  const x = await numberOf(page, 'p1-x')();
  const y = await numberOf(page, 'p1-y')();
  expect(y).toBeGreaterThan(19_000);
  const edge = { x: ((x - 2000 - left) / 100) * scale, y: 460 - ((y + 4000) / 100) * scale };
  await expectColours(page, [{ point: edge, colour: PUSHBOX }]);
  await canvas.screenshot({ path: testInfo.outputPath('integration-lab-boxes-airborne.png') });
  await expect(readout(page, 'frame')).toHaveText('20');
  await expect(canvas).toHaveCount(1);
});

/** Runs one paused tick and waits for its drawn frame. */
// Focus + Enter, not click: clicks re-run actionability on the WebGL-redrawn page (0345).
async function stepTo(page: Page, frame: number) {
  await button(page, 'Step').focus();
  await page.keyboard.press('Enter');
  await expect(readout(page, 'frame')).toHaveText(String(frame));
}

test('a move shows its clip on the move frame, and the idle clip again when it ends', async ({
  page,
}, testInfo) => {
  test.slow();
  await openLab(page);
  await expect(readout(page, 'p1-clip')).toHaveText('idle');
  await expect(readout(page, 'p1-clip-frame')).toHaveText('0');

  // Paused: U is sampled by the first step, which starts the light (3 / 2 / 6) on move frame 0.
  await page.keyboard.down('KeyU');
  for (let tick = 1; tick <= 6; tick++) {
    await stepTo(page, tick);
    await expect(readout(page, 'p1-clip')).toHaveText('light');
    await expect(readout(page, 'p1-clip-frame')).toHaveText(String(tick - 1));
  }
  await page.keyboard.up('KeyU');
  // Mid-move, in recovery: the movement state is still the standing fighter's, and player two
  // was given no input.
  await expect(readout(page, 'p1-state')).toHaveText('idle');
  await expect(readout(page, 'p2-clip')).toHaveText('idle');
  await page
    .getByTestId('arena')
    .locator('canvas')
    .screenshot({ path: testInfo.outputPath('integration-move-light-frame-5.png') });

  // The light is 11 frames long: move frame 10 on tick 11, neutral on tick 12.
  for (let tick = 7; tick <= 11; tick++) await stepTo(page, tick);
  await expect(readout(page, 'p1-clip')).toHaveText('light');
  await expect(readout(page, 'p1-clip-frame')).toHaveText('10');
  await stepTo(page, 12);
  await expect(readout(page, 'p1-clip')).toHaveText('idle');
  await expect(readout(page, 'p1-clip-frame')).toHaveText('0');
});

// The overlay's hitbox outline colour (`BOX_COLOURS.hitbox`).
const HITBOX: Rgb = [0xff, 0x7a, 0x66];
// The mannequin's moves (`COMBAT` in `characters/mannequin/src/moves.ts`), for player
// one on the keyboard. `keys`: the keys held on each tick up to the one the move starts on (the
// low and the two bounce moves crouch first, the jumping attack jumps first, the special's
// button follows its motion one tick after the first forward tick, inside the motion's 12
// frames). `startup`: the first active move frame. `box`: the hitbox on that frame, in sub-units
// from the fighter's origin, facing right.
const MOVES = [
  {
    id: 'light',
    keys: [['KeyU']],
    startup: 3,
    box: { x: 3000, y: 8000, width: 5000, height: 2000 },
  },
  {
    id: 'heavy',
    keys: [['KeyO']],
    startup: 4,
    box: { x: 3000, y: 6000, width: 7000, height: 3000 },
  },
  {
    id: 'low',
    keys: [['KeyS'], ['KeyS', 'KeyU']],
    startup: 5,
    box: { x: 3000, y: 500, width: 6000, height: 2500 },
  },
  {
    id: 'jump-attack',
    keys: [['KeyW'], ['KeyI']],
    startup: 5,
    box: { x: 3000, y: 3500, width: 3500, height: 6500 },
  },
  {
    id: 'overhead',
    keys: [['KeyI']],
    startup: 12,
    box: { x: 5500, y: 7500, width: 5000, height: 5000 },
  },
  {
    // Moves forward 1000 a frame from move frame 1: the box is drawn where the fighter is.
    id: 'lunge',
    keys: [['KeyJ']],
    startup: 4,
    box: { x: 3000, y: 7000, width: 6000, height: 3000 },
  },
  {
    id: 'special',
    keys: [['KeyS'], ['KeyS', 'KeyD'], ['KeyD'], ['KeyD', 'KeyI']],
    startup: 6,
    box: { x: 3000, y: 5000, width: 9000, height: 4000 },
  },
  {
    // The crouching lunge (#324).
    id: 'wall-bounce',
    keys: [['KeyS'], ['KeyS', 'KeyJ']],
    startup: 7,
    box: { x: 3000, y: 2000, width: 6500, height: 5000 },
  },
  {
    // The crouching launcher (#324).
    id: 'ground-bounce',
    keys: [['KeyS'], ['KeyS', 'KeyL']],
    startup: 8,
    box: { x: 2500, y: 3000, width: 5000, height: 6000 },
  },
];

// One test per move, not one long scenario: each loads the lab and steps only its own ticks
// (docs/testing.md, ticket 0212).
for (const { id, keys, startup, box } of MOVES) {
  test(`${id} draws its hitbox over the striking staff on its first active frame`, async ({
    page,
  }, testInfo) => {
    test.slow();
    await openLab(page);
    const canvas = page.getByTestId('arena').locator('canvas');
    const toggle = page.getByRole('button', { name: 'Combat boxes' });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');

    // Paused on frame 0 of the fixture. Each tick samples the keys held for it.
    let tick = 0;
    let held: string[] = [];
    for (const next of keys) {
      for (const key of held) if (!next.includes(key)) await page.keyboard.up(key);
      for (const key of next) if (!held.includes(key)) await page.keyboard.down(key);
      held = next;
      await stepTo(page, ++tick);
    }
    await expect(readout(page, 'p1-clip'), id).toHaveText(id);
    await expect(readout(page, 'p1-clip-frame'), id).toHaveText('0');
    for (const key of held) await page.keyboard.up(key);
    for (let frame = 1; frame <= startup; frame++) await stepTo(page, ++tick);
    // The first active frame, by the clip readout.
    await expect(readout(page, 'p1-clip'), id).toHaveText(id);
    await expect(readout(page, 'p1-clip-frame'), id).toHaveText(String(startup));

    // The hitbox through the camera's current view, as the airborne pushbox above: the middle
    // of its far (right) edge and of its top edge.
    const left = await numberOf(page, 'camera-left')();
    const right = await numberOf(page, 'camera-right')();
    const scale = (960 * 100) / (right - left);
    const x = await numberOf(page, 'p1-x')();
    const y = await numberOf(page, 'p1-y')();
    const toScreen = (dx: number, dy: number) => ({
      x: ((x + dx - left) / 100) * scale,
      y: 460 - ((y + dy) / 100) * scale,
    });
    await expectColours(page, [
      { point: toScreen(box.x + box.width, box.y + box.height / 2), colour: HITBOX },
      { point: toScreen(box.x + box.width / 2, box.y + box.height), colour: HITBOX },
    ]);
    // Review evidence: the red hitbox over the staff.
    await canvas.screenshot({
      path: testInfo.outputPath(`integration-move-${id}-first-active.png`),
    });

    await button(page, 'Reset').click();
    await expect(readout(page, 'frame')).toHaveText('0');
    await expect(readout(page, 'p1-clip')).toHaveText('idle');
    await expect(canvas).toHaveCount(1);
  });
}

const HUD_READOUTS = [
  'hud-p1-health',
  'hud-p2-health',
  'hud-p1-trail',
  'hud-p2-trail',
  'hud-p1-combo-hits',
  'hud-p1-combo-damage',
  'hud-p2-combo-hits',
  'hud-p2-combo-damage',
];
// The HUD after the chain's special. Player one took nothing and has the only combo.
const HUD_AFTER_CHAIN: Record<string, string> = {
  'hud-p1-health': '1.000',
  'hud-p2-health': '0.780',
  'hud-p1-trail': '1.000',
  'hud-p2-trail': '1.000',
  'hud-p1-combo-hits': '3',
  'hud-p1-combo-damage': '220',
  'hud-p2-combo-hits': '-',
  'hud-p2-combo-damage': '-',
};
// The chain, tick by tick as `combatChainScript` times it: light, heavy four ticks later (in the
// light's hitstop, so it waits in the buffer), and the special's motion on ticks 16 to 18.
const CHAIN_KEYS: Record<number, string[]> = {
  0: ['KeyU'],
  4: ['KeyO'],
  16: ['KeyS'],
  17: ['KeyS', 'KeyD'],
  18: ['KeyD', 'KeyI'],
};

/**
 * Player one walks in, live (`Play`) or recording (`Record`), until the pushboxes (6000 wide)
 * touch, then pauses. It may have pushed player two further meanwhile: the chain lands from
 * wherever that is. Returns the paused frame.
 */
async function walkIn(page: Page, start: 'Play' | 'Record') {
  await page.keyboard.down('KeyD');
  await button(page, start).click();
  await expect(readout(page, 'mode')).toHaveText(start === 'Record' ? 'recording' : 'live');
  await expect
    .poll(async () => (await numberOf(page, 'p2-x')()) - (await numberOf(page, 'p1-x')()))
    .toBeLessThan(7000);
  await button(page, 'Pause').click();
  await expect(button(page, 'Step')).toBeEnabled();
  await page.keyboard.up('KeyD');
  await expect(readout(page, 'hud-p2-health')).toHaveText('1.000');
  await expect(readout(page, 'hud-p1-combo-hits')).toHaveText('-');
  return numberOf(page, 'frame')();
}

/** Runs the chain's ticks `from` to `to - 1` after the paused frame `start`, each with its keys held. */
async function stepChain(page: Page, start: number, from: number, to: number) {
  for (let tick = from; tick < to; tick++) {
    const held = CHAIN_KEYS[tick] ?? [];
    for (const key of held) await page.keyboard.down(key);
    await stepTo(page, start + tick + 1);
    for (const key of held) await page.keyboard.up(key);
  }
}

// The chain and its replay are two tests, not one long scenario (docs/testing.md, ticket 0212):
// together they timed out under full-suite load (ticket 0648).
test('the HUD shows the chain on player two: health, trail and combo', async ({
  page,
}, testInfo) => {
  // A lab load, a real-time walk-in and twenty-five single steps, each waiting for its drawn
  // frame: 23 to 40 s with 3 workers (ticket 0648). The chain's last hit needs all 25 steps.
  test.slow();
  await openLab(page);
  const evidence = (name: string) =>
    page.screenshot({ path: testInfo.outputPath(name), fullPage: true });
  for (const key of HUD_READOUTS) {
    await expect(readout(page, key), key).toHaveText(key.includes('combo') ? '-' : '1.000');
  }
  await evidence('hud-full-health.png');
  const start = await walkIn(page, 'Play');

  // The light hits on tick 3: 30 of 1000. The trail stays where the bar was.
  await stepChain(page, start, 0, 4);
  await expect.poll(numberOf(page, 'hud-p2-health')).toBeLessThan(1);
  await expect(readout(page, 'hud-p2-health')).toHaveText('0.970');
  await expect(readout(page, 'hud-p2-trail')).toHaveText('1.000');
  await expect(readout(page, 'hud-p1-combo-hits')).toHaveText('1');
  await evidence('hud-after-damage.png');

  // The heavy hits on tick 11: two hits, 100 damage.
  await stepChain(page, start, 4, 12);
  await expect.poll(numberOf(page, 'hud-p1-combo-hits')).toBeGreaterThanOrEqual(2);
  await expect.poll(numberOf(page, 'hud-p1-combo-damage')).toBeGreaterThan(0);
  await expect(readout(page, 'hud-p1-combo-damage')).toHaveText('100');
  await evidence('hud-mid-combo.png');

  // The special hits on tick 24.
  await stepChain(page, start, 12, 25);
  for (const key of HUD_READOUTS) {
    await expect(readout(page, key), key).toHaveText(HUD_AFTER_CHAIN[key]!);
  }
});

test('the HUD shows the same chain in the replay of its recording', async ({ page }) => {
  // The same walk-in and steps, recorded, then a real-time replay: 24 to 54 s with 3 workers
  // (ticket 0648). The replay must compare against a recording made in the same test.
  test.slow();
  await openLab(page);
  const start = await walkIn(page, 'Record');
  await stepChain(page, start, 0, 25);

  // Stopped on the recording's last frame, the readouts hold still.
  await button(page, 'Stop').click();
  await expect(readout(page, 'mode')).toHaveText('live');
  await expect(readout(page, 'recorded-frame')).toHaveText(String(start + 25));
  const recorded: Record<string, string> = {};
  for (const key of HUD_READOUTS) recorded[key] = (await readout(page, key).textContent()) ?? '';
  expect(recorded).toEqual(HUD_AFTER_CHAIN);

  // The replay starts from frame 0 (the HUD starts over) and runs in display-sized batches, not
  // single steps: on its last frame the HUD shows what the recording showed.
  await button(page, 'Play replay').click();
  await expect(readout(page, 'played-frame')).toHaveText(String(start + 25), { timeout: 30_000 });
  await expect(readout(page, 'frame')).toHaveText(String(start + 25));
  for (const key of HUD_READOUTS) await expect(readout(page, key), key).toHaveText(recorded[key]!);
});

test('a hit and a block each show their own spark and play their own cue', async ({
  page,
}, testInfo) => {
  // About twenty single steps of the whole composition, each waiting for its drawn frame.
  test.slow();
  await openLab(page);
  const canvas = page.getByTestId('arena').locator('canvas');

  /**
   * Player one walks in until the pushboxes touch, pauses and starts the light, which connects
   * on its fourth tick. Paused just before that tick; returns its frame and the counts so far.
   */
  const approachAndStrike = async () => {
    await page.keyboard.down('KeyD');
    await button(page, 'Play').click();
    await expect
      .poll(async () => (await numberOf(page, 'p2-x')()) - (await numberOf(page, 'p1-x')()))
      .toBeLessThan(7000);
    await button(page, 'Pause').click();
    await expect(button(page, 'Step')).toBeEnabled();
    await page.keyboard.up('KeyD');
    const start = await numberOf(page, 'frame')();
    await page.keyboard.down('KeyU');
    await stepTo(page, start + 1);
    await page.keyboard.up('KeyU');
    await stepTo(page, start + 2);
    await stepTo(page, start + 3);
    await expect(readout(page, 'p1-clip')).toHaveText('light');
    await expect(readout(page, 'hud-p2-health')).toHaveText('1.000');
    return {
      frame: start + 3,
      effects: await numberOf(page, 'effects-spawned')(),
      cues: await numberOf(page, 'cues')(),
    };
  };

  // Unguarded: the hit spark and the hit cue, one of each, on the tick the light connects.
  const hit = await approachAndStrike();
  await stepTo(page, hit.frame + 1);
  await expect(readout(page, 'hud-p2-health')).toHaveText('0.970');
  await expect(readout(page, 'effects-last')).toHaveText('core/hit-spark');
  await expect(readout(page, 'effects-spawned')).toHaveText(String(hit.effects + 1));
  await expect(readout(page, 'cues')).toHaveText(String(hit.cues + 1));
  await expect(readout(page, 'cue-log')).toContainText(`frame ${hit.frame} · hit → hit`);
  await expect(readout(page, 'cue-log')).not.toContainText('block');
  // Review evidence: the spark a few ticks into its burst (frozen in hitstop or not, it ages).
  for (let tick = 2; tick <= 5; tick++) await stepTo(page, hit.frame + tick);
  await canvas.screenshot({ path: testInfo.outputPath('integration-hit-spark.png') });
  // Nothing more came of the same hit.
  await expect(readout(page, 'effects-spawned')).toHaveText(String(hit.effects + 1));
  await expect(readout(page, 'cues')).toHaveText(String(hit.cues + 1));

  // Guarded: player two holds back (numpad 6, away from player one) on the tick it connects.
  await button(page, 'Reset').click();
  await expectFixture(page);
  const block = await approachAndStrike();
  await page.keyboard.down('Numpad6');
  await stepTo(page, block.frame + 1);
  await page.keyboard.up('Numpad6');
  await expect(readout(page, 'effects-last')).toHaveText('core/block-spark');
  await expect(readout(page, 'effects-spawned')).toHaveText(String(block.effects + 1));
  await expect(readout(page, 'cues')).toHaveText(String(block.cues + 1));
  await expect(readout(page, 'cue-log')).toContainText(`frame ${block.frame} · block → block`);
  await expect(readout(page, 'cue-log')).not.toContainText('hit → hit');
  await expect(readout(page, 'p2-clip')).toHaveText('blockstun-standing');
  for (let tick = 2; tick <= 4; tick++) await stepTo(page, block.frame + tick);
  await canvas.screenshot({ path: testInfo.outputPath('integration-block-spark.png') });
  await expect(readout(page, 'effects-spawned')).toHaveText(String(block.effects + 1));
  await expect(readout(page, 'cues')).toHaveText(String(block.cues + 1));
});
