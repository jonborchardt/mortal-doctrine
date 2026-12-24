import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { arenaCanvas, expectColours, sampleColours, type Point, type Rgb } from './canvas';
import { openLab } from './lab';

const ARENA_LAB = '/labs/arena';
// The 960×540 viewport, its ground line (80 px above the bottom) and the placeholder arena's
// parallax reference: the centre of its visual bounds −4000…100000 (sub-units).
const WIDTH = 960;
const GROUND_Y = 460;
const REFERENCE = 48_000;

const GROUND: Rgb = [120, 84, 56];
// Renderer placeholders, which the lab must not draw.
const PLACEHOLDER_FLOOR: Rgb = [0x4a, 0x44, 0x58];
const PLACEHOLDER_FIGHTERS: readonly Rgb[] = [
  [0xe0, 0x53, 0x3d],
  [0x3d, 0x8f, 0xe0],
];

interface Feature {
  readonly colour: Rgb;
  readonly parallax: number;
  /** Authored left and right edges in sub-units. */
  readonly left: number;
  readonly right: number;
  /** Sampled this many world units above the ground, where no nearer layer covers it. */
  readonly height: number;
}
// One image per layer of the placeholder arena fixture; the sun is fixed on screen.
const SUN: Feature = {
  colour: [250, 240, 200],
  parallax: 0,
  left: 45_000,
  right: 51_000,
  height: 180,
};
const FAR: Feature = {
  colour: [110, 80, 160],
  parallax: 0.25,
  left: 24_000,
  right: 34_000,
  height: 160,
};
const MID: Feature = {
  colour: [60, 150, 110],
  parallax: 0.5,
  left: 38_000,
  right: 45_000,
  height: 100,
};
const POST: Feature = {
  colour: [240, 200, 70],
  parallax: 1,
  left: 46_500,
  right: 49_500,
  height: 35,
};
const FEATURES = [SUN, FAR, MID, POST];

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const readout = (page: Page, key: string) => page.getByTestId(`arena-${key}`);
const layerToggle = (page: Page, id: string) =>
  page.getByRole('checkbox', { name: new RegExp(`^${id} `) });

interface Camera {
  /** Camera centre in sub-units and logical pixels per sub-unit, from the visible span. */
  readonly centre: number;
  readonly perSubUnit: number;
}

async function readCamera(page: Page): Promise<Camera> {
  const left = Number(await readout(page, 'left').textContent());
  const right = Number(await readout(page, 'right').textContent());
  return { centre: (left + right) / 2, perSubUnit: WIDTH / (right - left) };
}

/** Where the arena package's parallax rule puts authored x of a layer with factor `parallax`. */
const screenX = ({ centre, perSubUnit }: Camera, parallax: number, x: number) =>
  WIDTH / 2 + (x - REFERENCE - parallax * (centre - REFERENCE)) * perSubUnit;

const featureY = (camera: Camera, { height }: Feature) =>
  GROUND_Y - height * 100 * camera.perSubUnit;

/** The feature's colour 3 px inside both predicted edges and not 3 px outside them. */
function edgeChecks(camera: Camera, feature: Feature) {
  const { colour, parallax } = feature;
  const y = featureY(camera, feature);
  const left = screenX(camera, parallax, feature.left);
  const right = screenX(camera, parallax, feature.right);
  return [
    { point: { x: left + 3, y }, colour },
    { point: { x: right - 3, y }, colour },
    { point: { x: left - 3, y }, colour, not: true },
    { point: { x: right + 3, y }, colour, not: true },
  ];
}

/** The ground's top edge is at the ground line, whatever stands on it. */
const groundChecks = (x: number) => [
  { point: { x, y: GROUND_Y + 4 }, colour: GROUND },
  { point: { x, y: GROUND_Y - 4 }, colour: GROUND, not: true },
];

async function expectFixture(page: Page) {
  await expect(readout(page, 'frame')).toHaveText('0');
  // Fighters at 24000 and 72000: 70000 sub-units visible, centred on the parallax reference.
  await expect(readout(page, 'left')).toHaveText('13000');
  await expect(readout(page, 'right')).toHaveText('83000');
  await expect(readout(page, 'midpoint')).toHaveText('48000');
}

test('arena lab is listed under Presentation, loads paused at the fixture and toggles its layers', async ({
  page,
}) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Labs' });
  await expect(nav.getByRole('link', { name: 'Arena Lab' })).toHaveAttribute('href', ARENA_LAB);

  await openLab(page, ARENA_LAB, 'Arena Lab');
  await expect(page.getByRole('heading', { name: 'Arena Lab' })).toBeVisible();
  // StrictMode mounts twice in development: a leaked renderer would leave a second canvas.
  await expect(page.getByRole('main').locator('canvas')).toHaveCount(1);
  await expect(arenaCanvas(page)).toHaveAttribute('width', String(WIDTH));
  await expectFixture(page);
  await expect(button(page, 'Play')).toBeEnabled();
  await expect(button(page, 'Step')).toBeEnabled();
  await expect(button(page, 'Reset')).toBeEnabled();
  for (const name of ['Left', 'Right']) {
    await expect(page.getByRole('radio', { name, exact: true })).not.toBeChecked();
  }
  await expect(page.getByRole('radio', { name: 'Hold', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox')).toHaveCount(4);
  for (const id of ['sky', 'far', 'mid', 'ground']) {
    await expect(layerToggle(page, id)).toBeChecked();
  }

  // The arena is drawn; the renderer's placeholder floor and fighters (at 24000 and 72000) are not.
  const camera = await readCamera(page);
  const fighterY = GROUND_Y - 10_000 * camera.perSubUnit;
  const fighters: Point[] = [24_000, 72_000].map((x) => ({
    x: screenX(camera, 1, x),
    y: fighterY,
  }));
  await expectColours(page, [
    { point: { x: 200, y: 500 }, colour: GROUND },
    { point: { x: 200, y: 500 }, colour: PLACEHOLDER_FLOOR, not: true },
    ...fighters.flatMap((point) =>
      PLACEHOLDER_FIGHTERS.map((colour) => ({ point, colour, not: true })),
    ),
  ]);

  // A layer toggle hides and shows that layer only.
  const centre = (feature: Feature): Point => ({
    x: screenX(camera, feature.parallax, (feature.left + feature.right) / 2),
    y: featureY(camera, feature),
  });
  const shown = [
    { point: centre(MID), colour: MID.colour },
    { point: centre(FAR), colour: FAR.colour },
  ];
  await expectColours(page, shown);
  await layerToggle(page, 'mid').uncheck();
  await expectColours(page, [
    { point: centre(MID), colour: MID.colour, not: true },
    { point: centre(FAR), colour: FAR.colour },
  ]);
  await layerToggle(page, 'mid').check();
  await expectColours(page, shown);
  await expect(page.getByRole('main').locator('canvas')).toHaveCount(1);

  // Leaving the lab leaves no canvas behind.
  await nav.getByRole('link', { name: 'Audio Lab' }).click();
  await expect(page.getByRole('heading', { name: 'Audio Lab' })).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('panning moves each layer by its parallax factor, the ground line stays put, Reset restores', async ({
  page,
}, testInfo) => {
  await openLab(page, ARENA_LAB, 'Arena Lab');
  await expectFixture(page);
  const before = await readCamera(page);
  const fixtureChecks = [
    ...FEATURES.flatMap((feature) => edgeChecks(before, feature)),
    ...groundChecks(100),
  ];
  await expectColours(page, fixtureChecks);
  // Review evidence: the lab at two camera positions.
  await page.screenshot({ path: testInfo.outputPath('arena-lab-frame-0.png') });

  // Both fighters walk right for 12 frames; the smoothed camera follows their midpoint.
  await page.getByRole('radio', { name: 'Right', exact: true }).check();
  // One focus, then Enter per tick: a click per tick overran the test timeout on a loaded
  // machine (0256). Focus moves off the radio, so Enter activates Step.
  const step = button(page, 'Step');
  await expect(step).toBeEnabled();
  await step.focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press('Enter');
  await expect(readout(page, 'frame')).toHaveText('12');
  await expect(readout(page, 'midpoint')).toHaveText('52800');
  const after = await readCamera(page);
  // The camera moved right by well over the sampling tolerance, at the same zoom.
  expect(after.centre - before.centre).toBeGreaterThan(2500);
  expect(after.perSubUnit).toBeCloseTo(before.perSubUnit, 6);

  // Each feature is where its factor predicts for the new readouts...
  await expectColours(page, [
    ...FEATURES.flatMap((feature) => edgeChecks(after, feature)),
    ...groundChecks(100),
  ]);
  // ...which is a smaller move the farther the layer: none for the sun, then far < mid < ground,
  // all to the left.
  const [sun = 0, far = 0, mid = 0, ground = 0] = FEATURES.map(
    ({ parallax, left }) => screenX(before, parallax, left) - screenX(after, parallax, left),
  );
  expect(sun).toBe(0);
  expect(far).toBeGreaterThan(6);
  expect(mid).toBeGreaterThan(far + 6);
  expect(ground).toBeGreaterThan(mid + 6);
  await page.screenshot({ path: testInfo.outputPath('arena-lab-frame-12-panned-right.png') });

  await button(page, 'Reset').click();
  await expectFixture(page);
  await expect(page.getByRole('radio', { name: 'Hold', exact: true })).toBeChecked();
  await expectColours(page, fixtureChecks);
  await expect(page.getByRole('main').locator('canvas')).toHaveCount(1);
});

// The church content package (`arenas/church`), chosen in the lab.

// The renderer's clear colour: what a gap in the arena would show.
const CLEAR: Rgb = [0x15, 0x13, 0x1c];
// The debug overlay's outline colours (`BOX_COLOURS` in `@mortal-doctrine/match-view`) and the
// HUD's text colour. Non-text needs 3:1 against its background and text 4.5:1 (WCAG 2.x).
const BOX_COLOURS = ['#b8b0c8', '#e6c84a', '#5aa9ff', '#ff7a66', '#ff9cf0'];
const HUD_TEXT = '#f2efe6';

const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
function luminance(colour: Rgb): number {
  const [r = 0, g = 0, b = 0] = colour.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: Rgb, b: Rgb): number {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const range = (from: number, to: number, step: number) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, index) => from + index * step);
const COLUMNS = [...range(0, 920, 40), WIDTH - 1];
const grid = (rows: readonly number[]): Point[] =>
  rows.flatMap((y) => COLUMNS.map((x) => ({ x, y })));
// Where fighters and their boxes are drawn (above the ground line), and where the HUD is.
const FIGHTER_BAND = grid([...range(100, 440, 20), 456]);
const HUD_BAND = grid([...range(0, 80, 20), 90]);

/**
 * The lowest contrast of the arena alone, with no overlay casing: every box colour against each
 * fighter-band sample, and the HUD text against each HUD-band sample.
 */
async function measureContrast(page: Page) {
  const lowest = (samples: readonly Rgb[], foregrounds: readonly string[]) =>
    Math.min(...samples.flatMap((sample) => foregrounds.map((hex) => contrast(rgb(hex), sample))));
  return {
    boxes: lowest(await sampleColours(page, FIGHTER_BAND), BOX_COLOURS),
    hudText: lowest(await sampleColours(page, HUD_BAND), [HUD_TEXT]),
  };
}

test('church: draws its layers, covers the view at both extremes and keeps overlay and HUD contrast', async ({
  page,
}, testInfo) => {
  test.slow();
  await openLab(page, ARENA_LAB, 'Arena Lab');
  await expect(page.getByRole('radio', { name: 'Placeholder', exact: true })).toBeChecked();
  const church = page.getByRole('radio', { name: 'Church', exact: true });
  await church.check();
  await expect(church).toBeFocused();
  await expect(page.getByTestId('arena')).toHaveAttribute(
    'aria-label',
    'Church arena through the camera',
  );
  await expect(button(page, 'Play')).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByRole('main').locator('canvas')).toHaveCount(1);
  await expect(page.getByRole('checkbox')).toHaveCount(4);
  for (const id of ['wall', 'arcade', 'nave', 'floor']) {
    await expect(layerToggle(page, id)).toBeChecked();
  }
  await expectFixture(page);

  // The view's left and right edges, above and below the ground line.
  const edges = [2, WIDTH - 3].flatMap((x) =>
    [120, 300, 440, 500].map((y) => ({ point: { x, y }, colour: CLEAR, not: true })),
  );
  const measured: Record<string, { boxes: number; hudText: number }> = {};
  const review = async (name: string) => {
    await expectColours(page, edges);
    measured[name] = await measureContrast(page);
    await arenaCanvas(page).screenshot({ path: testInfo.outputPath(`arena-church-${name}.png`) });
  };
  await review('centre');

  // Both fighters walk to a wall: the camera ends at its closest zoom, clamped to the bounds.
  const pans = [
    ['Left', 'left', '-4000', '44000'],
    ['Right', 'right', '52000', '100000'],
  ] as const;
  for (const [pan, side, left, right] of pans) {
    await page.getByRole('radio', { name: pan, exact: true }).check();
    await button(page, 'Play').click();
    // Both readouts: the bound is reached before the zoom has settled.
    await expect(readout(page, 'left')).toHaveText(left, { timeout: 60_000 });
    await expect(readout(page, 'right')).toHaveText(right, { timeout: 60_000 });
    await button(page, 'Pause').click();
    await expect(button(page, 'Step')).toBeEnabled();
    await review(side);
  }

  writeFileSync(testInfo.outputPath('church-contrast.json'), JSON.stringify(measured, null, 2));
  for (const [name, { boxes, hudText }] of Object.entries(measured)) {
    expect(boxes, `box outlines on the arena, ${name}`).toBeGreaterThanOrEqual(3);
    expect(hudText, `HUD text on the arena, ${name}`).toBeGreaterThanOrEqual(4.5);
  }
  await expect(page.getByRole('main').locator('canvas')).toHaveCount(1);
});
