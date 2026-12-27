import { expect, test, type Page, type Worker } from '@playwright/test';
import { openLab } from './lab';

// The Character Lab's Routes panel (ticket 0640) on the mannequin: a search in a worker, the route
// list, a route stepped to its second hit and played to its end on the match stage, Cancel, the
// release of the worker, the stage and its loop, the copied replay in the Replay Lab and a linked
// URL. The mannequin's `heavy` finds `heavy > special` (2 hits) and `heavy` in a few hundred
// steps; its `launcher` uses the whole default budget (about 25 s in Node), so a search of it is
// still running when a test cancels it or changes the selection. Review screenshots go to the
// test's output path. `page.workers()` also lists the texture loader's workers, which PixiJS keeps
// for the page's life once any canvas loads textures: the worker checks count the search's own
// workers (`routes.worker`), by URL.
const CHARACTER_LAB = '/labs/character';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const status = (page: Page) => page.getByTestId('routes-status');
const readout = (page: Page, key: string) => page.getByTestId(`route-${key}`);
const routesTable = (page: Page) => page.getByRole('table', { name: 'Routes, by damage' });
const stageCanvas = (page: Page) => page.getByTestId('route-stage').locator('canvas');
const nav = (page: Page) => page.getByRole('navigation', { name: 'Labs' });
const isSearch = (worker: Worker) => worker.url().includes('routes.worker');
/** The search workers alive in the page. */
const searchWorkers = (page: Page) => page.workers().filter(isSearch);

/** Collects page errors and console errors; a test ends expecting none. */
function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

/** Opens the lab on the mannequin with the Routes panel open. */
async function openRoutes(page: Page) {
  await openLab(page, CHARACTER_LAB, 'Character Lab');
  await expect(page.getByTestId('character-validation')).toHaveText('valid');
  await button(page, 'Show routes').click();
  await expect(status(page)).toHaveText(/^Not run\./, { timeout: 30_000 });
}

/** Chooses `starter` and runs; with `listed`, waits for the route list. */
async function run(page: Page, starter: string, listed = true) {
  await page.getByLabel('Starter').selectOption(starter);
  await button(page, 'Run').click();
  if (listed) {
    await expect(status(page)).toHaveText(/^Done: /, { timeout: 60_000 });
    await expect(button(page, 'Route 1')).toBeVisible();
  }
}

/** Selects route `n` and waits for its stage and its first readout. */
async function selectRoute(page: Page, n: number) {
  await button(page, `Route ${n}`).click();
  await expect(button(page, `Route ${n}`)).toHaveAttribute('aria-pressed', 'true');
  await expect(stageCanvas(page)).toHaveCount(1);
  await expect(readout(page, 'tick')).toHaveText('0', { timeout: 30_000 });
}

/** The few browser APIs the page functions use (e2e code is typed without the DOM lib). */
interface Browser {
  requestAnimationFrame(callback: () => void): number;
  navigator: { clipboard: { readText(): Promise<string> } };
}

/** Two animation frames of the page: whatever a frame loop does has run in between. */
const twoFrames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const browser = globalThis as unknown as Browser;
        browser.requestAnimationFrame(() => browser.requestAnimationFrame(() => resolve()));
      }),
  );

/**
 * Presses Step forward (focused once, Enter each time) until the hits readout reads `hits`. A
 * press steps and writes the readout in its own handler, so each read sees its tick.
 */
async function stepToHits(page: Page, hits: string) {
  const start = Number(await readout(page, 'tick').textContent());
  await button(page, 'Step forward a tick').focus();
  for (let press = 0; press < 400; press++) {
    if ((await readout(page, 'hits').textContent()) === hits) {
      await expect(readout(page, 'tick')).toHaveText(String(start + press));
      return;
    }
    await page.keyboard.press('Enter');
  }
  throw new Error(`the hits readout never read ${hits}`);
}

test('a mannequin route is listed, stepped to its second hit and shows its damage at its end', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await openRoutes(page);
  await run(page, 'heavy');
  const first = routesTable(page).getByRole('row').nth(1);
  await expect(first.getByRole('cell')).toHaveText([
    'heavy > special',
    '2',
    /^\d+$/,
    '0',
    /distance/,
    'replay',
  ]);
  const damage = (await first.getByRole('cell').nth(2).textContent()) ?? '';
  await routesTable(page).screenshot({ path: testInfo.outputPath('character-routes-list.png') });

  await selectRoute(page, 1);
  await expect(readout(page, 'hits')).toHaveText('0');
  await stepToHits(page, '2');
  await expect(readout(page, 'hits')).toHaveText('2');
  await expect(readout(page, 'p1-action')).toHaveText('special');
  await expect(page.getByTestId('route-moves-p1')).toHaveText(/^heavy @ \d+, special @ \d+$/);

  // The link with its boxes on: review evidence.
  await page.getByLabel('Show boxes').check();
  await twoFrames(page);
  await page
    .getByRole('region', { name: /^Route 1:/ })
    .screenshot({ path: testInfo.outputPath('character-route-link-boxes.png') });

  // Played to its end: the route's listed damage, and no tick after it.
  await button(page, 'Play').click();
  await expect(button(page, 'Play')).toBeVisible({ timeout: 30_000 });
  await expect(readout(page, 'damage')).toHaveText(damage);
  await expect(readout(page, 'hits')).toHaveText('2');
  const end = (await readout(page, 'tick').textContent()) ?? '';
  await button(page, 'Step forward a tick').click();
  await expect(readout(page, 'tick')).toHaveText(end);
  await button(page, 'Step back a tick').click();
  await expect(readout(page, 'tick')).toHaveText(String(Number(end) - 1));
  expect(errors).toEqual([]);
});

test('a cancelled search stops, and the next run lists routes', async ({ page }) => {
  await openRoutes(page);
  await run(page, 'launcher', false);
  await expect(status(page)).toHaveText(
    /^Searching: \d+% of the budget\. [1-9]\d* of 200000 steps\.$/,
    { timeout: 30_000 },
  );
  await button(page, 'Cancel').click();
  await expect(status(page)).toHaveText(/^Cancelled at \d+ of 200000 steps\.$/);
  await expect(button(page, 'Cancel')).toBeDisabled();
  await expect(button(page, 'Run')).toBeFocused();
  await expect.poll(() => searchWorkers(page).length).toBe(0);

  await page.getByLabel('Budget (steps)').fill('2000');
  await button(page, 'Run').click();
  await expect(status(page)).toHaveText(/^Done: \d+ of 2000 steps/, { timeout: 60_000 });
  await expect(button(page, 'Route 1')).toBeVisible();
});

/** Starts a search of the launcher and returns its worker, once it reports progress. */
async function startLongSearch(page: Page): Promise<Worker> {
  const started = page.waitForEvent('worker', isSearch);
  await run(page, 'launcher', false);
  const worker = await started;
  await expect(page.getByTestId('routes-steps')).toHaveText(/^[1-9]/, { timeout: 30_000 });
  return worker;
}

test('leaving the lab while a search runs closes its worker', async ({ page }) => {
  await openRoutes(page);
  const worker = await startLongSearch(page);
  const closed = worker.waitForEvent('close');
  await nav(page).getByRole('link', { name: 'Replay Lab' }).click();
  await expect(page.getByRole('heading', { name: 'Replay Lab' })).toBeVisible();
  await closed;
  expect(searchWorkers(page)).toEqual([]);
});

test('changing the starter or a situation field closes the running worker', async ({ page }) => {
  await openRoutes(page);
  let alive = 0;
  let most = 0;
  page.on('worker', (worker) => {
    if (!isSearch(worker)) return;
    most = Math.max(most, ++alive);
    worker.on('close', () => alive--);
  });

  const first = await startLongSearch(page);
  const firstClosed = first.waitForEvent('close');
  await page.getByLabel('Starter').selectOption('light');
  await firstClosed;
  await expect(status(page)).toHaveText(/^Not run\./);

  const second = await startLongSearch(page);
  const secondClosed = second.waitForEvent('close');
  await page.getByLabel('Defender stance').selectOption('crouching');
  await secondClosed;
  await expect(status(page)).toHaveText(/^Not run\./);
  await expect.poll(() => searchWorkers(page).length).toBe(0);
  expect(most).toBe(1);
});

test('a finished search leaves no worker, under the double mount of StrictMode', async ({
  page,
}) => {
  await openRoutes(page);
  // Listed only once the second mount's search is done: the first mount's was terminated.
  let seen = 0;
  page.on('worker', (worker) => {
    if (isSearch(worker)) seen++;
  });
  await run(page, 'heavy');
  await expect.poll(() => searchWorkers(page).length).toBe(0);
  expect(seen).toBe(1);
});

test('one route stage while a route is selected, and its loop ends with it', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await openRoutes(page);
  await run(page, 'heavy');
  await expect(stageCanvas(page)).toHaveCount(0);
  await selectRoute(page, 1);
  await selectRoute(page, 2);
  // Clearing the selection (another starter) removes the stage.
  await page.getByLabel('Starter').selectOption('light');
  await expect(stageCanvas(page)).toHaveCount(0);

  await run(page, 'heavy');
  await selectRoute(page, 1);
  await button(page, 'Play').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await expect(readout(page, 'tick')).not.toHaveText('0');
  // Another route while playing: loaded paused at its start; the old loop drives nothing.
  await button(page, 'Route 2').click();
  await expect(button(page, 'Play')).toBeVisible();
  await expect(readout(page, 'tick')).toHaveText('0');
  await twoFrames(page);
  await expect(readout(page, 'tick')).toHaveText('0');
  await expect(stageCanvas(page)).toHaveCount(1);

  // Playing, then away: the stage is gone and its loop with it (no error from a destroyed stage).
  await button(page, 'Play').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await nav(page).getByRole('link', { name: 'Skeleton Lab' }).click();
  await expect(page.getByRole('heading', { name: 'Skeleton Lab' })).toBeVisible();
  await expect(stageCanvas(page)).toHaveCount(0);
  await twoFrames(page);
  expect(errors).toEqual([]);
});

test('a copied route replays in the Replay Lab to its final hash', async ({ page, context }) => {
  test.setTimeout(120_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoutes(page);
  await run(page, 'heavy');
  await selectRoute(page, 1);
  await button(page, 'Copy replay').click();
  const field = page.getByLabel('Route replay JSON (opens in the Replay Lab)');
  await expect(field).toHaveValue(/^\{"replayVersion":1,/);
  await expect(field).toBeFocused();
  const copied = await field.inputValue();
  expect(
    await page.evaluate(() => (globalThis as unknown as Browser).navigator.clipboard.readText()),
  ).toBe(copied);
  const hash = (await page.getByTestId('route-hash').textContent()) ?? '';
  const replay = JSON.parse(copied) as { checksums: { frame: number; stateHash: string }[] };
  expect(replay.checksums.at(-1)?.stateHash).toBe(hash);

  await openLab(page, '/labs/replay', 'Replay Lab');
  await page.getByLabel('Replay JSON').fill(copied);
  await button(page, 'Import').click();
  const length = page.getByTestId('replay-length');
  await expect(length).toHaveText(String(replay.checksums.at(-1)?.frame));
  await button(page, 'Play').click();
  await expect(page.getByTestId('replay-frame')).toHaveText((await length.textContent()) ?? '', {
    timeout: 30_000,
  });
  await expect(page.getByTestId('replay-mode')).toHaveText('paused');
  // Every checksum matched, the final one (the route's hash) included.
  await expect(page.getByTestId('replay-desync')).toHaveText('none');
});

test('a linked URL reopens the same route at the same tick', async ({ page, context }) => {
  test.setTimeout(120_000);
  await openRoutes(page);
  await page.getByLabel('Budget (steps)').fill('3000');
  await run(page, 'heavy');
  await selectRoute(page, 2);
  for (let tick = 1; tick <= 7; tick++) {
    await button(page, 'Step forward a tick').click();
    await expect(readout(page, 'tick')).toHaveText(String(tick));
  }
  const keys = ['tick', 'p1-action', 'p1-frame', 'p2-action', 'p2-frame', 'hits', 'damage'];
  const shown = await Promise.all(keys.map((key) => readout(page, key).textContent()));
  // Selecting the selected route again changes nothing: the stage and the URL keep the tick.
  await button(page, 'Route 2').click();
  await twoFrames(page);
  await expect(readout(page, 'tick')).toHaveText('7');
  const url = page.url();
  expect(new URL(url).searchParams.get('route')).toBe('1');
  expect(new URL(url).searchParams.get('tick')).toBe('7');

  const other = await context.newPage();
  await other.goto(url);
  await expect(other.getByRole('heading', { name: 'Character Lab' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(button(other, 'Route 2')).toHaveAttribute('aria-pressed', 'true', {
    timeout: 60_000,
  });
  await expect(other.getByLabel('Starter')).toHaveValue('heavy');
  await expect(other.getByLabel('Budget (steps)')).toHaveValue('3000');
  for (const [index, key] of keys.entries()) {
    await expect(readout(other, key)).toHaveText(shown[index] ?? '', { timeout: 30_000 });
  }
});
