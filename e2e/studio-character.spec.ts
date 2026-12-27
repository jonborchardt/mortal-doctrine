import { expect, test, type Page } from '@playwright/test';
import { arenaCanvas, COLOUR_POLL_TIMEOUT_MS, countPixels, type Rgb } from './canvas';
import {
  CLIP_FIXTURES_SOURCE,
  MANNEQUIN_SOURCE,
  openLab,
  rewriteModule,
  SHORT_LIGHT_CLIP,
  UNKNOWN_CANCEL,
} from './lab';

// The Character Lab (ticket 0547) on the mannequin: its listing, validation, move list, stepped
// pose with boxes, key poses, availability under a chosen state and resources, cancel graph and
// its renderer's lifecycle. Review screenshots go to the test's output path.
const CHARACTER_LAB = '/labs/character';
// The mannequin: 18 moves (the fixture's 17 and the fury-jab) and 6 cancel entries (light 2,
// heavy 2, special 1, fury-jab 1).
const MOVES = 18;
const CANCELS = 6;
const BODY_PLAIN: Rgb = [0x4f, 0x8f, 0xd9];
const HITBOX: Rgb = [0xff, 0x7a, 0x66];

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const readout = (page: Page, key: string) => page.getByTestId(`character-${key}`);
const table = (page: Page, name: string) => page.getByRole('table', { name });
/** The body row of `name`'s table whose row header is `id`. */
const row = (page: Page, name: string, id: string) =>
  table(page, name)
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: id, exact: true }) });
const AVAILABILITY = 'Move availability at rest';

/** Collects page errors and console errors; a test ends expecting none. */
function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

/** Polls until the canvas shows (`more`) or lacks pixels of `colour`. */
async function expectPixels(page: Page, colour: Rgb, more: boolean) {
  const poll = expect.poll(() => countPixels(page, colour), { timeout: COLOUR_POLL_TIMEOUT_MS });
  await (more ? poll.toBeGreaterThan(0) : poll.toBe(0));
}

/** Presses Step `times` times (focus once, Enter each time) and waits for the frame. */
async function stepTo(page: Page, frame: number) {
  const current = Number(await readout(page, 'frame').textContent());
  await button(page, 'Step').focus();
  for (let i = current; i < frame; i++) await page.keyboard.press('Enter');
  await expect(readout(page, 'frame')).toHaveText(String(frame));
}

test('character lab is listed under Content, loads valid, and keeps one canvas across navigation', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Labs' });
  const content = nav
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Content', exact: true }) });
  await expect(content.getByRole('link', { name: 'Character Lab' })).toHaveAttribute(
    'href',
    CHARACTER_LAB,
  );
  // Listed once, as available: the planned placeholder is replaced.
  await expect(nav.getByText('Character Lab')).toHaveCount(1);

  await openLab(page, CHARACTER_LAB, 'Character Lab');
  await expect(readout(page, 'validation')).toHaveText('valid');
  // React StrictMode mounts twice in development: a leaked renderer would leave a second canvas.
  await expect(page.getByRole('main').locator('canvas')).toHaveCount(1);
  await expectPixels(page, BODY_PLAIN, true);

  // The move list: every move with its frame data; the light spot-checked.
  await expect(table(page, 'Moves (frame data)').locator('tbody tr')).toHaveCount(MOVES);
  await expect(row(page, 'Moves (frame data)', 'light').getByRole('cell')).toHaveText([
    'punch',
    'standing',
    '3',
    '2',
    '6',
    '11',
    '',
    '',
  ]);

  // Away to another lab and back: one canvas again, textures drawn again.
  await nav.getByRole('link', { name: 'Skeleton Lab' }).click();
  await expect(page.getByRole('heading', { name: 'Skeleton Lab' })).toBeVisible();
  await nav.getByRole('link', { name: 'Character Lab' }).click();
  await expect(page.getByRole('heading', { name: 'Character Lab' })).toBeVisible();
  await expect(page.getByRole('main').locator('canvas')).toHaveCount(1);
  await expectPixels(page, BODY_PLAIN, true);

  // One Step press advances exactly one frame.
  await expect(readout(page, 'frame')).toHaveText('0');
  await button(page, 'Step').click();
  await expect(readout(page, 'frame')).toHaveText('1');
  expect(errors).toEqual([]);
});

test('stepping the light to its first active frame shows its hitbox; key poses', async ({
  page,
}, testInfo) => {
  const errors = collectErrors(page);
  await openLab(page, CHARACTER_LAB, 'Character Lab');
  await page.getByRole('combobox', { name: 'Move' }).selectOption('light');
  await expect(readout(page, 'frame')).toHaveText('0');
  await expect(readout(page, 'phase')).toHaveText('startup');
  await expectPixels(page, BODY_PLAIN, true);
  await expectPixels(page, HITBOX, false);
  // The legend names every box kind the overlay draws, in text.
  await expect(
    page.getByRole('list', { name: 'Combat box colours' }).getByRole('listitem'),
  ).toHaveText(['hitbox', 'hurtbox', 'pushbox', 'throw box', 'proximity guard box']);
  // The caption names the kinds on the stepped frame, so colour is not the only cue.
  const caption = page.getByTestId('character-poses').locator('figcaption');
  await expect(caption).toContainText('boxes on frame 0: hurtbox, pushbox)');

  // The light's startup is 3: frame 3 is its first active frame.
  await stepTo(page, 3);
  await expect(readout(page, 'phase')).toHaveText('active');
  await expectPixels(page, HITBOX, true);
  await expect(caption).toContainText('boxes on frame 3: hitbox, hurtbox, pushbox)');
  await page
    .getByTestId('character-poses')
    .screenshot({ path: testInfo.outputPath('character-first-active.png') });

  // Step back leaves the active window; the shortcut returns to it.
  await button(page, 'Step back').click();
  await expect(readout(page, 'frame')).toHaveText('2');
  await expectPixels(page, HITBOX, false);

  // Key poses of the overhead (12 / 3 / 15): frames 0, 12 and 15, beside its stepped pose.
  await page.getByRole('combobox', { name: 'Move' }).selectOption('overhead');
  await expect(readout(page, 'frame')).toHaveText('0');
  await expect(page.getByTestId('character-poses')).toContainText(
    'startup (frame 0), active (frame 12), recovery (frame 15)',
  );
  await button(page, 'First active frame').click();
  await expect(readout(page, 'frame')).toHaveText('12');
  await expect(readout(page, 'phase')).toHaveText('active');
  await expectPixels(page, HITBOX, true);
  await page
    .getByTestId('character-poses')
    .screenshot({ path: testInfo.outputPath('character-key-poses.png') });
  expect(errors).toEqual([]);
});

test('availability follows the resources and named state; the cancel graph lists every entry', async ({
  page,
}, testInfo) => {
  await openLab(page, CHARACTER_LAB, 'Character Lab');
  const superRow = row(page, AVAILABILITY, 'super').getByRole('cell');
  const furyRow = row(page, AVAILABILITY, 'fury-jab').getByRole('cell');
  await expect(table(page, AVAILABILITY).locator('tbody tr')).toHaveCount(MOVES);
  await expect(superRow).toHaveText(['no', 'cost: not enough meter']);
  await expect(furyRow).toHaveText(['no', 'requires stance = fury']);
  await expect(row(page, AVAILABILITY, 'light').getByRole('cell')).toHaveText(['yes', '']);
  await table(page, AVAILABILITY).screenshot({
    path: testInfo.outputPath('character-availability-rest.png'),
  });

  // A cleared field stays empty while typing (the value is kept), then takes the typed number.
  const meter = page.getByLabel('meter');
  await meter.fill('');
  await expect(meter).toHaveValue('');
  await expect(superRow).toHaveText(['no', 'cost: not enough meter']);
  await meter.pressSequentially('50');
  await expect(meter).toHaveValue('50');
  await expect(superRow).toHaveText(['yes', '']);
  // A number past the maximum shows clamped while the field still has the focus.
  await meter.fill('');
  await meter.pressSequentially('1000');
  await expect(meter).toBeFocused();
  await expect(meter).toHaveValue('100');
  await expect(superRow).toHaveText(['yes', '']);
  await page.getByLabel('stance').selectOption('fury');
  await expect(furyRow).toHaveText(['yes', '']);
  await table(page, AVAILABILITY).screenshot({
    path: testInfo.outputPath('character-availability-changed.png'),
  });

  // The cancel graph: one row per cancel entry; the fury-jab's shows its condition.
  await expect(table(page, 'Cancel graph').locator('tbody tr')).toHaveCount(CANCELS);
  await expect(row(page, 'Cancel graph', 'fury-jab').getByRole('cell')).toHaveText([
    'heavy',
    '4..7',
    'always',
    'marked = 1',
    '',
  ]);

  // Reset returns to the fixture.
  await button(page, 'Reset').click();
  await expect(page.getByLabel('meter')).toHaveValue('0');
  await expect(page.getByLabel('stance')).toHaveValue('0');
  await expect(superRow).toHaveText(['no', 'cost: not enough meter']);
  await expect(furyRow).toHaveText(['no', 'requires stance = fury']);
  await expect(arenaCanvas(page)).toHaveCount(1);
});

// Ticket 0581: a move's own effect and cue are named, and played, on the frame they happen.
// The effect fades in real time, so the canvas is not sampled for it: the screenshot is review
// evidence of the mannequin's fireball flash where the projectile leaves the hand.
test('stepping the fireball to its spawn frame names its own effect and cue', async ({
  page,
}, testInfo) => {
  const errors = collectErrors(page);
  await openLab(page, CHARACTER_LAB, 'Character Lab');
  const move = page.getByRole('combobox', { name: 'Move' });
  // The first frame is the move's start, which neither the mannequin nor the core maps for a
  // normal; a special has its own (docs/content-conventions.md, "Specials and normals").
  await move.selectOption('light');
  await expect(readout(page, 'effect')).toHaveText('move-start: none');
  await expect(readout(page, 'cue')).toHaveText('move-start: none');
  await move.selectOption('fireball');
  await expect(readout(page, 'effect')).toHaveText('move-start: mannequin/fireball-charge');
  await expect(readout(page, 'cue')).toHaveText('move-start: mannequin/fireball-charge');
  await expectPixels(page, BODY_PLAIN, true);

  await stepTo(page, 11);
  await expect(readout(page, 'effect')).toHaveText('no event on this frame');
  await expect(readout(page, 'cue')).toHaveText('no event on this frame');

  // The projectile spawns on move frame 12.
  await stepTo(page, 12);
  await expect(readout(page, 'effect')).toHaveText('projectile-spawn: mannequin/fireball-flash');
  await expect(readout(page, 'cue')).toHaveText('projectile-spawn: mannequin/fireball-cast');
  await page
    .getByTestId('character-poses')
    .screenshot({ path: testInfo.outputPath('character-fireball-effect.png') });

  // Away and back onto the frame: named again, and the canvas is still the one renderer.
  await button(page, 'Step').click();
  await expect(readout(page, 'effect')).toHaveText('no event on this frame');
  await button(page, 'Step back').click();
  await expect(readout(page, 'cue')).toHaveText('projectile-spawn: mannequin/fireball-cast');
  await expect(page.getByRole('main').locator('canvas')).toHaveCount(1);
  expect(errors).toEqual([]);
});

// Ticket 0607: the fireball's projectile is drawn, with its texture and hitbox, from its spawn
// frame on. The orb's colour is the one `studio-sandbox.spec.ts` counts as `P1_PROJECTILE`
// (`characters/mannequin/art/fireball.svg`); the fireball's flash is a paler mint, outside the
// tolerance. The screenshots are review evidence: the orb with its hitbox outline, then further
// right.
const FIREBALL_ORB: Rgb = [0x5c, 0xf2, 0xc0];

test('the fireball projectile is drawn from its spawn frame on', async ({ page }, testInfo) => {
  const errors = collectErrors(page);
  await openLab(
    page,
    `${CHARACTER_LAB}?character=mannequin&move=fireball&frame=12`,
    'Character Lab',
  );
  await expect(readout(page, 'frame')).toHaveText('12');
  await expectPixels(page, FIREBALL_ORB, true);
  await expectPixels(page, HITBOX, true);
  const poses = page.getByTestId('character-poses');
  await poses.screenshot({ path: testInfo.outputPath('character-fireball-spawn.png') });

  await stepTo(page, 18);
  await expectPixels(page, FIREBALL_ORB, true);
  await poses.screenshot({ path: testInfo.outputPath('character-fireball-flying.png') });

  // Back before the spawn frame: no projectile.
  for (let frame = 17; frame >= 11; frame--) {
    await button(page, 'Step back').click();
    await expect(readout(page, 'frame')).toHaveText(String(frame));
  }
  await expectPixels(page, FIREBALL_ORB, false);
  await expectPixels(page, HITBOX, false);
  expect(errors).toEqual([]);
});

interface AudioHost {
  __contexts: { readonly state: string }[];
  AudioContext: new () => { readonly state: string };
}

// Ticket 0581: the lab canvas owns an audio player, and with it an `AudioContext`. Every context
// the page opens is recorded. React StrictMode mounts the canvas twice in development, so the
// first mount's context must be closed by its cleanup: a leaked one would stay open.
test('the lab canvas closes the audio context of a mount it replaced', async ({ page }) => {
  await page.addInitScript(() => {
    const host = globalThis as unknown as AudioHost;
    const contexts: AudioHost['__contexts'] = [];
    host.__contexts = contexts;
    host.AudioContext = class extends host.AudioContext {
      constructor() {
        super();
        contexts.push(this);
      }
    };
  });
  await openLab(page, CHARACTER_LAB, 'Character Lab');
  await expectPixels(page, BODY_PLAIN, true);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const all = (globalThis as unknown as AudioHost).__contexts;
        const open = all.filter(({ state }) => state !== 'closed').length;
        return { open, replaced: all.length > 1 };
      }),
    )
    .toEqual({ open: 1, replaced: true });
});

// Ticket 0548: the selection lives in the URL query, so it survives a hot update and a reload.
test('the URL query selects the move and frame, and the controls keep it current', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const move = page.getByRole('combobox', { name: 'Move' });
  await openLab(page, `${CHARACTER_LAB}?character=mannequin&move=heavy&frame=3`, 'Character Lab');
  await expect(move).toHaveValue('heavy');
  await expect(readout(page, 'frame')).toHaveText('3');
  await expectPixels(page, BODY_PLAIN, true);

  // A navigation would drop this mark: the query changes in place.
  await page.evaluate(() => Object.assign(globalThis, { sameDocument: true }));
  await button(page, 'Step').click();
  await expect(readout(page, 'frame')).toHaveText('4');
  await expect(page).toHaveURL(/\?character=mannequin&move=heavy&frame=4$/);
  await move.selectOption('light');
  await expect(page).toHaveURL(/\?character=mannequin&move=light&frame=0$/);
  expect(await page.evaluate(() => 'sameDocument' in globalThis)).toBe(true);

  // A move the definition does not have is the first move; a frame past the end is the last.
  await openLab(page, `${CHARACTER_LAB}?move=no-such-move&frame=999`, 'Character Lab');
  const first = await move.locator('option').first().getAttribute('value');
  expect(first).not.toBeNull();
  await expect(move).toHaveValue(first ?? '');
  const frames = Number(await readout(page, 'frames').textContent());
  await expect(readout(page, 'frame')).toHaveText(String(frames - 1));
  await expect(page).toHaveURL(new RegExp(`[?&]move=${first}&frame=${frames - 1}`));
  expect(errors).toEqual([]);
});

// Ticket 0548: an invalid edit, served as the dev server would serve the edited file.
test('a cancel into an unknown move is listed with its definition path', async ({ page }) => {
  const pageErrors: Error[] = [];
  page.on('pageerror', (error) => pageErrors.push(error));
  const expectRewritten = await rewriteModule(page, MANNEQUIN_SOURCE, UNKNOWN_CANCEL);
  await openLab(page, `${CHARACTER_LAB}?move=fury-jab&frame=2`, 'Character Lab');
  const problems = readout(page, 'validation').getByRole('listitem');
  await expect(problems.first()).toHaveText(/^character\.gameplay\..+: .*no-such-move/);
  expectRewritten();
  // The result is announced when it changes: its section is a polite live region.
  await expect(page.getByRole('region', { name: /^Validation/ })).toHaveAttribute(
    'aria-live',
    'polite',
  );
  // The lab and the Studio shell are still there; only the review is replaced by the list.
  await expect(page.getByRole('navigation', { name: 'Labs' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Move' })).toHaveCount(0);
  // The selection stays in the URL for when the definition is valid again.
  await expect(page).toHaveURL(/move=fury-jab&frame=2/);
  expect(pageErrors).toEqual([]);
});

test('an invalid clip is listed with its definition path', async ({ page }) => {
  const pageErrors: Error[] = [];
  page.on('pageerror', (error) => pageErrors.push(error));
  const expectRewritten = await rewriteModule(page, CLIP_FIXTURES_SOURCE, SHORT_LIGHT_CLIP);
  await openLab(page, `${CHARACTER_LAB}?move=light&frame=2`, 'Character Lab');
  await expect(readout(page, 'validation').getByRole('listitem')).toHaveText([
    /^character\.presentation\.clips\.moves\.light: Invalid clip "light": .+ is beyond duration 10$/,
    /^character\.presentation\.clips\.moves\.fury-jab: Invalid clip "light": .+ is beyond duration 10$/,
    /^character\.presentation\.clips\.moves\.fury-jab: Clip for move "fury-jab" is 10 frames long; the move is 11$/,
    /^character\.presentation\.clips\.moves\.light: Clip for move "light" is 10 frames long; the move is 11$/,
  ]);
  expectRewritten();
  await expect(page.getByRole('navigation', { name: 'Labs' })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

// Ticket 0585 (M4.09): the Bishop's full definition in the lab. His robe's plum is the flat
// fill of his torso, skirt and sleeves (`characters/bishop/art`).
const BISHOP_ROBE: Rgb = [0x6b, 0x2f, 0x6f];

test('the Bishop loads valid, is drawn, and open-hand steps to its first active frame with its hitbox', async ({
  page,
}, testInfo) => {
  const errors = collectErrors(page);
  const requests: string[] = [];
  page.on('request', (sent) => requests.push(new URL(sent.url()).pathname));
  await openLab(page, `${CHARACTER_LAB}?character=bishop`, 'Character Lab');
  await expect(page.getByRole('combobox', { name: 'Character' })).toHaveValue('bishop');
  await expect(readout(page, 'validation')).toHaveText('valid');
  // His 27 moves, drawn with his own textures.
  await expect(table(page, 'Moves (frame data)').locator('tbody tr')).toHaveCount(27);
  await expectPixels(page, BISHOP_ROBE, true);
  expect(requests).toContain('/content/character-bishop/manifest.json');

  // open-hand is 4 / 2 / 7: no hitbox in its startup, its hitbox on frame 4.
  await page.getByRole('combobox', { name: 'Move' }).selectOption('open-hand');
  await expect(readout(page, 'frame')).toHaveText('0');
  await expect(readout(page, 'frames')).toHaveText('13');
  await expect(readout(page, 'phase')).toHaveText('startup');
  await expect(page.getByTestId('character-poses')).toContainText(
    'startup (frame 0), active (frame 4), recovery (frame 6)',
  );
  await expectPixels(page, HITBOX, false);
  await stepTo(page, 4);
  await expect(readout(page, 'phase')).toHaveText('active');
  await expectPixels(page, HITBOX, true);
  await expectPixels(page, BISHOP_ROBE, true);
  await expect(page.getByTestId('character-poses').locator('figcaption')).toContainText(
    'boxes on frame 4: hitbox, hurtbox, pushbox',
  );
  await expect(page).toHaveURL(/\?character=bishop&move=open-hand&frame=4$/);
  await page
    .getByTestId('character-poses')
    .screenshot({ path: testInfo.outputPath('character-bishop-open-hand.png') });
  await expect(page.getByRole('main').locator('canvas')).toHaveCount(1);
  expect(errors).toEqual([]);
});

// Ticket 0588 (M4.12): the Dervish's full definition in the lab. His jacket's teal is the flat
// fill of his torso and sleeves (`characters/dervish/art`).
const DERVISH_JACKET: Rgb = [0x1f, 0x6f, 0x78];

test('the Dervish loads valid, is drawn, and palm steps to its first active frame with its hitbox', async ({
  page,
}, testInfo) => {
  const errors = collectErrors(page);
  const requests: string[] = [];
  page.on('request', (sent) => requests.push(new URL(sent.url()).pathname));
  await openLab(page, `${CHARACTER_LAB}?character=dervish`, 'Character Lab');
  await expect(page.getByRole('combobox', { name: 'Character' })).toHaveValue('dervish');
  await expect(readout(page, 'validation')).toHaveText('valid');
  // His 26 moves, drawn with his own textures.
  await expect(table(page, 'Moves (frame data)').locator('tbody tr')).toHaveCount(26);
  await expectPixels(page, DERVISH_JACKET, true);
  expect(requests).toContain('/content/character-dervish/manifest.json');

  // palm is 4 / 2 / 7: no hitbox in its startup, its hitbox on frame 4.
  await page.getByRole('combobox', { name: 'Move' }).selectOption('palm');
  await expect(readout(page, 'frame')).toHaveText('0');
  await expect(readout(page, 'frames')).toHaveText('13');
  await expect(readout(page, 'phase')).toHaveText('startup');
  await expect(page.getByTestId('character-poses')).toContainText(
    'startup (frame 0), active (frame 4), recovery (frame 6)',
  );
  await expectPixels(page, HITBOX, false);
  await stepTo(page, 4);
  await expect(readout(page, 'phase')).toHaveText('active');
  await expectPixels(page, HITBOX, true);
  await expectPixels(page, DERVISH_JACKET, true);
  await expect(page.getByTestId('character-poses').locator('figcaption')).toContainText(
    'boxes on frame 4: hitbox, hurtbox, pushbox',
  );
  await expect(page).toHaveURL(/\?character=dervish&move=palm&frame=4$/);
  await page
    .getByTestId('character-poses')
    .screenshot({ path: testInfo.outputPath('character-dervish-palm.png') });
  await expect(page.getByRole('main').locator('canvas')).toHaveCount(1);
  expect(errors).toEqual([]);
});
