import { expect, test, type Page } from '@playwright/test';
import {
  arenaCanvas,
  COLOUR_POLL_TIMEOUT_MS,
  countPixels,
  expectCaptionedViews,
  expectColours,
  type Point,
  type Rgb,
} from './canvas';
import {
  CLIP_FIXTURES_SOURCE,
  MANNEQUIN_SOURCE,
  openLab,
  rewriteModule,
  SHORT_LIGHT_CLIP,
  UNKNOWN_CANCEL,
} from './lab';

const ANIMATION_LAB = '/labs/animation';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const angle = (page: Page, bone: string) => page.getByTestId(`animation-angle-${bone}`);

test('animation lab is listed as available, loads directly and starts paused at frame 0', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.getByRole('navigation', { name: 'Labs' }).getByRole('link', { name: 'Animation Lab' }),
  ).toHaveAttribute('href', ANIMATION_LAB);

  await openLab(page, ANIMATION_LAB, 'Animation Lab');
  await expect(page.getByRole('heading', { name: 'Animation Lab' })).toBeVisible();
  await expect(page.getByRole('main').locator('svg')).toHaveCount(1);
  await expect(page.getByTestId('animation-view').locator('[data-bone]')).toHaveCount(14);
  await expect(page.getByTestId('animation-frame')).toHaveText('0.00');
  await expect(page.getByTestId('animation-mode')).toHaveText('paused');

  await expect(page.getByLabel('Rig', { exact: true })).toHaveValue('mannequin');
  await expect(page.getByLabel('Clip', { exact: true })).toHaveValue('walk-cycle');
  await expect(page.getByLabel('Second clip')).toHaveValue('');
  await expect(page.getByLabel('Blend weight')).toBeDisabled();
  await expect(page.getByLabel('Frame', { exact: true })).toHaveValue('0');
  for (const name of ['Play', 'Step forward', 'Step back', 'Reset']) {
    await expect(button(page, name)).toBeEnabled();
  }
  await expect(button(page, 'Pause')).toBeDisabled();
});

test('scrubbing and stepping the walk cycle report the keyed bone angles', async ({
  page,
}, testInfo) => {
  await openLab(page, ANIMATION_LAB, 'Animation Lab');
  const frame = page.getByTestId('animation-frame');
  const thigh = angle(page, 'thigh-left');
  await expect(thigh).toHaveText('205.00°');

  // Frame 16 is a key: thigh-left 155, upper-arm-right -160.
  await page.getByLabel('Frame', { exact: true }).fill('16');
  await expect(frame).toHaveText('16.00');
  await expect(thigh).toHaveText('155.00°');
  await expect(angle(page, 'upper-arm-right')).toHaveText('-160.00°');
  // A bone the clip does not key reports its rest rotation.
  await expect(angle(page, 'head')).toHaveText('0.00°');
  // Review evidence: the walk-cycle fixture paused on a key frame.
  await page.screenshot({ path: testInfo.outputPath('animation-lab-walk-16.png'), fullPage: true });

  await button(page, 'Step forward').click();
  await expect(frame).toHaveText('17.00');
  await button(page, 'Step back').click();
  await button(page, 'Step back').click();
  await expect(frame).toHaveText('15.00');

  // Frame 8 is halfway through the eased swing from 205 to 155; the shin key is 30.
  await page.getByLabel('Frame', { exact: true }).fill('8');
  await expect(thigh).toHaveText('180.00°');
  await expect(angle(page, 'shin-left')).toHaveText('30.00°');
  await page.screenshot({ path: testInfo.outputPath('animation-lab-walk-08.png'), fullPage: true });

  await button(page, 'Reset').click();
  await expect(frame).toHaveText('0.00');
  await expect(thigh).toHaveText('205.00°');
});

test('play advances the frame and pause stops it on a whole frame', async ({ page }) => {
  await openLab(page, ANIMATION_LAB, 'Animation Lab');
  const frame = page.getByTestId('animation-frame');
  const mode = page.getByTestId('animation-mode');

  await button(page, 'Play').click();
  await expect(mode).toHaveText('playing');
  await expect(frame).not.toHaveText('0.00');

  await button(page, 'Pause').click();
  await expect(mode).toHaveText('paused');
  await expect(frame).toHaveText(/^\d+\.00$/);
  // Paused: the frame only moves by the step.
  const paused = Number(await frame.textContent());
  await button(page, 'Step forward').click();
  await expect(frame).toHaveText(`${paused + 1}.00`);
  await expect(mode).toHaveText('paused');
});

test('a clip that does not loop stops on its last frame', async ({ page }) => {
  await openLab(page, ANIMATION_LAB, 'Animation Lab');
  await page.getByLabel('Clip', { exact: true }).selectOption('raise-staff');
  await expect(angle(page, 'upper-arm-right')).toHaveText('-90.00°');
  await expect(page.getByTestId('animation-slots')).toHaveText(
    'body: body-plain, face: face-neutral, held-right: none',
  );

  await button(page, 'Play').click();
  await expect(page.getByTestId('animation-frame')).toHaveText('20.00');
  await expect(page.getByTestId('animation-mode')).toHaveText('paused');
  await expect(angle(page, 'upper-arm-right')).toHaveText('0.00°');
  // The attachment and draw-order keys at frame 10 are in effect.
  await expect(page.getByTestId('animation-slots')).toHaveText(
    'held-right: staff, body: body-plain, face: face-angry',
  );
});

// Ticket 0538: playback moved the playhead without React, so Reset at the end changed no state.
test('reset after a clip that does not loop played to its end returns to frame 0', async ({
  page,
}) => {
  await openLab(page, ANIMATION_LAB, 'Animation Lab');
  await page.getByLabel('Clip', { exact: true }).selectOption('raise-staff');
  await button(page, 'Play').click();
  await expect(page.getByTestId('animation-frame')).toHaveText('20.00');
  await expect(page.getByTestId('animation-mode')).toHaveText('paused');
  await expect(page).toHaveURL(/\?rig=mannequin&clip=raise-staff&frame=20$/);

  await button(page, 'Reset').click();
  await expect(page.getByTestId('animation-frame')).toHaveText('0.00');
  await expect(angle(page, 'upper-arm-right')).toHaveText('-90.00°');
  await expect(page).toHaveURL(/\?rig=mannequin&clip=raise-staff&frame=0$/);
});

test('blending a second clip changes the reported angle with the weight', async ({
  page,
}, testInfo) => {
  await openLab(page, ANIMATION_LAB, 'Animation Lab');
  const arm = angle(page, 'upper-arm-right');
  const slots = page.getByTestId('animation-slots');
  const weight = page.getByLabel('Blend weight');

  await page.getByLabel('Frame', { exact: true }).fill('16');
  await expect(arm).toHaveText('-160.00°');

  // raise-staff holds upper-arm-right at 0 from frame 10: halfway from -160 is -80.
  await page.getByLabel('Second clip').selectOption('raise-staff');
  await expect(page.getByTestId('animation-weight')).toHaveText('0.50');
  await expect(arm).toHaveText('-80.00°');
  await expect(angle(page, 'forearm-right')).toHaveText('30.00°');
  await expect(slots).toHaveText('held-right: staff, body: body-plain, face: face-angry');
  await page.screenshot({
    path: testInfo.outputPath('animation-lab-blend-half.png'),
    fullPage: true,
  });

  await weight.fill('0.25');
  await expect(arm).toHaveText('-120.00°');
  await expect(slots).toHaveText('body: body-plain, face: face-neutral, held-right: none');
  await weight.fill('0');
  await expect(arm).toHaveText('-160.00°');
  await weight.fill('1');
  await expect(arm).toHaveText('0.00°');

  await button(page, 'Reset').click();
  await expect(page.getByLabel('Second clip')).toHaveValue('');
  await expect(page.getByTestId('animation-frame')).toHaveText('0.00');
  await expect(arm).toHaveText('-200.00°');
});

test('the rig picker switches to the second rig and its clip', async ({ page }, testInfo) => {
  await openLab(page, ANIMATION_LAB, 'Animation Lab');
  await page.getByLabel('Rig', { exact: true }).selectOption({ label: 'Four arms and wings' });
  await expect(page.getByTestId('animation-view').locator('[data-bone]')).toHaveCount(9);
  await expect(page.getByLabel('Clip', { exact: true })).toHaveValue('wing-flap');
  await expect(angle(page, 'wing-left-1')).toHaveText('45.00°');

  await page.getByLabel('Frame', { exact: true }).fill('10');
  await expect(angle(page, 'wing-left-1')).toHaveText('90.00°');
  await expect(page.getByTestId('animation-slots')).toHaveText(
    'wing-left: wing-left-membrane, wing-right: wing-right-membrane, shell: shell-plain',
  );
  await page.screenshot({
    path: testInfo.outputPath('animation-lab-wing-flap-10.png'),
    fullPage: true,
  });
});

// The rendered view (ticket 0219): the Skeleton Lab's 520×420 canvas at 2 px per world unit with
// the rig origin at (260, 390), drawing the pose the readouts report.
const at = (x: number, y: number): Point => ({ x: 260 + 2 * x, y: 390 - 2 * y });
const BACKGROUND: Rgb = [0x15, 0x13, 0x1c];
const BODY_PLAIN: Rgb = [0x4f, 0x8f, 0xd9];
const SHELL_PLAIN: Rgb = [0xd9, 0xc2, 0x3f];
const STAFF: Rgb = [0x8f, 0xd9, 0x4f];
const FEATHERS: Rgb = [0xe0, 0xe0, 0xa0];
// Mannequin: spine from (0, 110) to (0, 150). Non-humanoid: core from (0, 60) to (0, 110).
const BODY = at(0, 130);
const SHELL = at(0, 75);
const MANNEQUIN_DRAWN = [{ point: BODY, colour: BODY_PLAIN }];

/** Polls the number of canvas pixels in `colour`. */
const pixels = (page: Page, colour: Rgb) =>
  expect.poll(() => countPixels(page, colour), { timeout: COLOUR_POLL_TIMEOUT_MS });

test('the rendered view is one canvas beside the one bone view, across rigs and reset', async ({
  page,
}) => {
  await openLab(page, ANIMATION_LAB, 'Animation Lab');
  const main = page.getByRole('main');
  const rig = page.getByLabel('Rig', { exact: true });
  const expectOneOfEach = async () => {
    await expect(main.locator('canvas')).toHaveCount(1);
    await expect(main.locator('svg')).toHaveCount(1);
  };
  // React StrictMode remounts in development: a leaked renderer would leave a second canvas.
  await expectOneOfEach();
  await expect(arenaCanvas(page)).toHaveAttribute('width', '520');
  await expect(page.getByTestId('arena')).toHaveAttribute('role', 'img');
  await expect(page.getByTestId('arena')).toHaveAccessibleName('mannequin rig rendered view');
  await expectColours(page, MANNEQUIN_DRAWN);

  await rig.selectOption({ label: 'Four arms and wings' });
  await expectColours(page, [{ point: SHELL, colour: SHELL_PLAIN }]);
  await rig.selectOption({ label: 'Mannequin' });
  await expectColours(page, MANNEQUIN_DRAWN);
  await expectOneOfEach();

  await button(page, 'Reset').click();
  await expectColours(page, MANNEQUIN_DRAWN);
  await expectOneOfEach();
});

test('the canvas follows playback to the last frame of a clip that does not loop', async ({
  page,
}, testInfo) => {
  await openLab(page, ANIMATION_LAB, 'Animation Lab');
  await page.getByLabel('Clip', { exact: true }).selectOption('raise-staff');
  // Drawn (textures loaded), and without the staff at frame 0.
  await expectColours(page, MANNEQUIN_DRAWN);
  await pixels(page, STAFF).toBe(0);

  await button(page, 'Play').click();
  await expect(page.getByTestId('animation-frame')).toHaveText('20.00');
  await expect(page.getByTestId('animation-slots')).toHaveText(
    'held-right: staff, body: body-plain, face: face-angry',
  );
  // From frame 10 the arm points straight up and the forearm 45 past it: the hand is at
  // (10 - 28 cos 45, 176 + 28 sin 45) = (-9.8, 195.8), above the canvas's top edge (y = 195), so
  // the staff is not in the picture here. The blend test below shows it on the canvas.
  await expectColours(page, MANNEQUIN_DRAWN);
  // Review evidence: the canvas beside the bone view, paused on the clip's last frame. The two
  // panels wrap onto two rows at the default viewport, so widen it for the picture only.
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.screenshot({
    path: testInfo.outputPath('animation-lab-rendered-raise-staff-20.png'),
    fullPage: true,
  });
});

test('a blended attachment reaches the canvas only at the weight that switches it', async ({
  page,
}) => {
  await openLab(page, ANIMATION_LAB, 'Animation Lab');
  const slots = page.getByTestId('animation-slots');
  await page.getByLabel('Frame', { exact: true }).fill('16');
  await page.getByLabel('Second clip').selectOption('raise-staff');
  await expect(slots).toHaveText('held-right: staff, body: body-plain, face: face-angry');
  await pixels(page, STAFF).toBeGreaterThan(0);

  await page.getByLabel('Blend weight').fill('0.25');
  await expect(slots).toHaveText('body: body-plain, face: face-neutral, held-right: none');
  await pixels(page, STAFF).toBe(0);
  await expectColours(page, MANNEQUIN_DRAWN);

  // Reset drops the second clip: a staff drawn at weight 0.50 goes with it.
  await page.getByLabel('Blend weight').fill('0.5');
  await pixels(page, STAFF).toBeGreaterThan(0);
  await button(page, 'Reset').click();
  await expect(page.getByTestId('animation-frame')).toHaveText('0.00');
  await pixels(page, STAFF).toBe(0);
  await expectColours(page, MANNEQUIN_DRAWN);
});

test('a bone the clip rotates moves its attachment on the canvas', async ({ page }, testInfo) => {
  await openLab(page, ANIMATION_LAB, 'Animation Lab');
  await page.getByLabel('Rig', { exact: true }).selectOption({ label: 'Four arms and wings' });
  // `wing-left-1` starts at (-5, 100); its feathers are 40 long and 10 wide along the bone
  // (core is rotated 90, so a local rotation r points the bone at 90 + r).
  // Frame 0, r = 45: 30 along the bone is (-5 - 30 cos 45, 100 + 30 sin 45) = (-26.2, 121.2).
  // Frame 5, r = 67.5: 30 along it is (-5 - 30 cos 22.5, 100 + 30 sin 22.5) = (-32.7, 111.5).
  // Each point is 30 sin 22.5 = 11.5 from the other frame's bone axis: outside the 5 half-width.
  const onWingAt0 = at(-26.2, 121.2);
  const onWingAt5 = at(-32.7, 111.5);
  await expect(angle(page, 'wing-left-1')).toHaveText('45.00°');
  await expectColours(page, [
    { point: onWingAt0, colour: FEATHERS },
    { point: onWingAt5, colour: BACKGROUND },
  ]);

  // Same attachments (feathers until frame 10); only the bone moved.
  await page.getByLabel('Frame', { exact: true }).fill('5');
  await expect(angle(page, 'wing-left-1')).toHaveText('67.50°');
  await expect(page.getByTestId('animation-slots')).toHaveText(
    'wing-left: wing-left-feathers, wing-right: wing-right-feathers, shell: shell-plain',
  );
  await expectColours(page, [
    { point: onWingAt5, colour: FEATHERS },
    { point: onWingAt0, colour: BACKGROUND },
  ]);
  await page.screenshot({
    path: testInfo.outputPath('animation-lab-rendered-wing-flap-05.png'),
    fullPage: true,
  });
});

test('the canvas follows the rig picker, also when switched back without waiting', async ({
  page,
}) => {
  const pageErrors: Error[] = [];
  page.on('pageerror', (error) => pageErrors.push(error));
  await openLab(page, ANIMATION_LAB, 'Animation Lab');
  const rig = page.getByLabel('Rig', { exact: true });
  await expectColours(page, MANNEQUIN_DRAWN);

  await rig.selectOption({ label: 'Four arms and wings' });
  await expectColours(page, [{ point: SHELL, colour: SHELL_PLAIN }]);
  await pixels(page, BODY_PLAIN).toBe(0);

  await rig.selectOption({ label: 'Mannequin' });
  await expectColours(page, MANNEQUIN_DRAWN);
  await rig.selectOption({ label: 'Four arms and wings' });
  await rig.selectOption({ label: 'Mannequin' });

  // The shell's place is empty again (the mannequin has nothing below its body).
  await expectColours(page, [...MANNEQUIN_DRAWN, { point: SHELL, colour: BACKGROUND }]);
  await expect(page.getByRole('main').locator('canvas')).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

// Ticket 0548: a character package as a "Rig" entry, its clips under their clip table keys.
const CHARACTER_RIG = 'character-mannequin';
// The mannequin's clip table, flattened: 18 move keys (the fixture's 17 clips and the fury-jab,
// which reuses the light's), 2 hitstun, 2 blockstun, 2 throws, 10 single clips and the 4 match
// clips (M4.04: intro, win, timeOutLoss, ko).
const CHARACTER_CLIPS = 38;

test('a character package rig lists its clip table keys and plays them with its own textures', async ({
  page,
}, testInfo) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await openLab(page, ANIMATION_LAB, 'Animation Lab');
  const clip = page.getByLabel('Clip', { exact: true });
  const frame = page.getByTestId('animation-frame');
  const mode = page.getByTestId('animation-mode');
  await page.getByLabel('Rig', { exact: true }).selectOption(CHARACTER_RIG);

  await expect(clip.locator('option')).toHaveCount(CHARACTER_CLIPS);
  // Two keys of one clip (`light`) are two options, by key.
  await expect(clip.locator('option[value="moves.light"]')).toHaveText('moves.light');
  await expect(clip.locator('option[value="moves.fury-jab"]')).toHaveText('moves.fury-jab');
  await expect(page.getByLabel('Second clip').locator('option')).toHaveCount(CHARACTER_CLIPS + 1);

  // The package's own textures, on the one canvas.
  await expectColours(page, MANNEQUIN_DRAWN);
  expect(requests).toContain('/content/character-mannequin/manifest.json');
  await expect(page.getByRole('main').locator('canvas')).toHaveCount(1);

  // The light's clip is 11 frames and does not loop: Play stops on its last frame.
  await clip.selectOption('moves.fury-jab');
  await expect(clip).toHaveValue('moves.fury-jab');
  await button(page, 'Play').click();
  await expect(frame).toHaveText('11.00');
  await expect(mode).toHaveText('paused');
  await page.screenshot({
    path: testInfo.outputPath('animation-lab-character-fury-jab-11.png'),
    fullPage: true,
  });

  // The walk cycle loops: it keeps playing until paused.
  await clip.selectOption('walk');
  await expect(frame).toHaveText('0.00');
  await button(page, 'Play').click();
  await expect(mode).toHaveText('playing');
  await expect(frame).not.toHaveText('0.00');
  await button(page, 'Pause').click();
  await expect(mode).toHaveText('paused');
  await expectColours(page, MANNEQUIN_DRAWN);
  await expect(page.getByRole('main').locator('canvas')).toHaveCount(1);
});

test('the URL query selects the rig, clip and frame, and the controls keep it current', async ({
  page,
}) => {
  const rig = page.getByLabel('Rig', { exact: true });
  const clip = page.getByLabel('Clip', { exact: true });
  await openLab(
    page,
    `${ANIMATION_LAB}?rig=${CHARACTER_RIG}&clip=moves.fury-jab&frame=4`,
    'Animation Lab',
  );
  await expect(rig).toHaveValue(CHARACTER_RIG);
  // The key the URL names, not the other key of the same clip.
  await expect(clip).toHaveValue('moves.fury-jab');
  await expect(page.getByTestId('animation-frame')).toHaveText('4.00');
  await expect(page.getByTestId('animation-mode')).toHaveText('paused');
  await expect(page.getByLabel('Frame', { exact: true })).toHaveValue('4');

  await button(page, 'Step forward').click();
  await expect(page).toHaveURL(/\?rig=character-mannequin&clip=moves\.fury-jab&frame=5$/);
  await clip.selectOption('moves.heavy');
  await expect(page).toHaveURL(/\?rig=character-mannequin&clip=moves\.heavy&frame=0$/);
  await rig.selectOption({ label: 'Mannequin' });
  await expect(page).toHaveURL(/\?rig=mannequin&clip=walk-cycle&frame=0$/);

  // A clip key the rig does not have is its first clip; a frame past the end is the last.
  await openLab(
    page,
    `${ANIMATION_LAB}?rig=mannequin&clip=no-such-clip&frame=999`,
    'Animation Lab',
  );
  await expect(clip).toHaveValue('walk-cycle');
  await expect(page.getByTestId('animation-frame')).toHaveText('32.00');
});

// Ticket 0548: an invalid edit, served as the dev server would serve the edited file.
for (const { name, file, edit, problem } of [
  {
    name: 'a cancel into an unknown move',
    file: MANNEQUIN_SOURCE,
    edit: UNKNOWN_CANCEL,
    problem: /^character\.gameplay\..+: .*no-such-move/,
  },
  {
    name: 'an invalid clip, with its definition path,',
    file: CLIP_FIXTURES_SOURCE,
    edit: SHORT_LIGHT_CLIP,
    problem:
      /^character\.presentation\.clips\.moves\.light: Invalid clip "light": .+ is beyond duration 10/,
  },
]) {
  test(`${name} is listed in place of the character rig's view`, async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (error) => pageErrors.push(error));
    const expectRewritten = await rewriteModule(page, file, edit);
    await openLab(
      page,
      `${ANIMATION_LAB}?rig=${CHARACTER_RIG}&clip=moves.light&frame=4`,
      'Animation Lab',
    );
    await expect(page.getByTestId('animation-problems').getByRole('listitem').first()).toHaveText(
      problem,
    );
    expectRewritten();
    // Announced: the list is inside the lab's one alert, under a visible heading.
    const alert = page.getByRole('main').getByRole('alert');
    await expect(alert).toHaveCount(1);
    await expect(alert.getByRole('heading', { name: 'Validation' })).toBeVisible();
    await expect(
      alert.getByRole('list', { name: 'Problems' }).getByRole('listitem').first(),
    ).toHaveText(problem);
    // The lab, its rig picker and the Studio shell are still there; the view is not.
    await expect(page.getByRole('navigation', { name: 'Labs' })).toBeVisible();
    await expect(page.getByLabel('Rig', { exact: true })).toHaveValue(CHARACTER_RIG);
    await expect(page.getByRole('main').locator('canvas')).toHaveCount(0);
    // The selection stays in the URL for when the definition is valid again.
    await expect(page).toHaveURL(/clip=moves\.light&frame=4/);
    // Another rig plays, and the picker keeps the keyboard focus across the switch.
    const rig = page.getByLabel('Rig', { exact: true });
    await rig.focus();
    await rig.selectOption({ label: 'Mannequin' });
    await expect(page.getByLabel('Clip', { exact: true })).toHaveValue('walk-cycle');
    await expect(rig).toBeFocused();
    await expect(alert).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
}

test('a caption sits above each view, and the canvas host keeps its height without the canvas', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openLab(page, ANIMATION_LAB, 'Animation Lab');
  // Review evidence: both captions at 1280 px wide.
  await expectColours(page, [{ point: BODY, colour: BODY_PLAIN }]);
  await page.screenshot({
    path: testInfo.outputPath('animation-lab-captions.png'),
    fullPage: true,
  });
  await expectCaptionedViews(page, 'animation-view');
});
