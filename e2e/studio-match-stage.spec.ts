import { expect, test } from '@playwright/test';
import { expectColours, type Rgb } from './canvas';
import { openLab } from './lab';

// Ticket 0565: a rig that is not the mannequin, drawn by the production `mountMatchStage`.
// Player 0 is the tailed test character (`SECOND_CHARACTER`), player 1 the mannequin, at frame 0.
//
// The resting view is the Integration Lab's (same start positions and camera): 960 / 700 px per
// world unit (1.3714), ground on y 460, player 0's origin on x 150.9 and player 1's on 809.1.
// A slot's image (@2x, so half its pixel size in world units) starts at its bone's pivot, runs
// along the bone and is centred across it. The tailed rig at rest (`second-character.ts`):
// hips pivot 80 up, pointing up; spine pivot 100 up; head pivot 135 up; tail-base pivot 4 left
// of the axis at 80 up, at 290 degrees (pointing down and right).
const SCALE = 960 / 700;
const at = (originX: number, x: number, y: number) => ({
  x: Math.round(originX + x * SCALE),
  y: Math.round(460 - y * SCALE),
});
const P1 = 150.9;

// The fixture textures (`apps/studio/public/content/character-tailed/textures/`).
const TAIL: Rgb = [0xe0, 0x40, 0x40];
const BODY: Rgb = [0x40, 0xc0, 0x40];
const HEAD: Rgb = [0xf0, 0x80, 0xe0];
const SLOTS = [
  // `tail` on `tail-base` (30 x 8 world units): 15 along the bone from its pivot,
  // (-4 + 15 cos 290, 80 + 15 sin 290) = (1.1, 65.9): below the body, which starts 100 up.
  { point: at(P1, 1.1, 65.9), colour: TAIL },
  // `body` on `spine` (35 x 24): x -12..12, y 100..135; its middle, 117 up.
  { point: at(P1, 0, 117), colour: BODY },
  // `head` on `head` (22 x 20): x -10..10, y 135..157; its middle, 146 up.
  { point: at(P1, 0, 146), colour: HEAD },
];
// The mannequin's body attachment at rest, as in `studio-integration.spec.ts`.
const MANNEQUIN_BODY = { point: { x: 809, y: 282 }, colour: [0x4f, 0x8f, 0xd9] as Rgb };

const TAILED = '/content/character-tailed/';
const EXPECTED_REQUESTS = [
  `${TAILED}manifest.json`,
  `${TAILED}textures/tail-plain@2x.png`,
  `${TAILED}textures/body-plain@2x.png`,
  `${TAILED}textures/head-plain@2x.png`,
  '/content/character-mannequin/manifest.json',
];

test('match stage lab draws the tailed rig on its bones next to the mannequin', async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const requested: string[] = [];
  page.on('request', (request) => requested.push(new URL(request.url()).pathname));

  await openLab(page, '/labs/match-stage', 'Match Stage Lab');
  const main = page.getByRole('main');
  // StrictMode mounts twice in development: a leaked stage would leave a second canvas.
  await expect(main.locator('canvas')).toHaveCount(1);
  await expectColours(page, [...SLOTS, MANNEQUIN_BODY]);
  await expect(main.getByRole('alert')).toHaveCount(0);
  expect(requested).toEqual(expect.arrayContaining(EXPECTED_REQUESTS));
  await page.screenshot({ path: testInfo.outputPath('match-stage-lab.png'), fullPage: true });
  expect(errors).toEqual([]);
});
