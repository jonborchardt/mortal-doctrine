import { expect, test, type Page } from '@playwright/test';
import { arenaCanvas, COLOUR_POLL_TIMEOUT_MS, countPixels, type Rgb } from './canvas';
import { openLab } from './lab';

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

  // The light's startup is 3: frame 3 is its first active frame.
  await stepTo(page, 3);
  await expect(readout(page, 'phase')).toHaveText('active');
  await expectPixels(page, HITBOX, true);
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
