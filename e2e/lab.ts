import { expect, type Page } from '@playwright/test';

/** Loads a Studio lab by URL and waits for it to mount. */
export async function openLab(page: Page, path: string, heading: string) {
  await page.goto(path);
  // The lab is a lazy chunk: `goto` resolves before it is fetched and evaluated, which can take
  // longer than the default 5 s `expect` budget under full-suite load (ticket 0335).
  await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 30_000 });
}

/** The mannequin package's moves and clips (both its own data since ticket 0558), as served. */
export const MANNEQUIN_SOURCE = /\/characters\/mannequin\/src\/moves\.ts(\?|$)/;
export const CLIP_FIXTURES_SOURCE = /\/characters\/mannequin\/src\/clips\.ts(\?|$)/;
/** The first cancel into the heavy (the light's), into a move that does not exist. */
export const UNKNOWN_CANCEL = [/into:\s*["']heavy["']/, 'into: "no-such-move"'] as const;
/** The `light` clip one frame shorter than its last key: `loadCharacter` lists it at its definition path. */
export const SHORT_LIGHT_CLIP = [
  /defineClip\(\s*["']light["'],\s*11\b/,
  'defineClip("light", 10',
] as const;

/**
 * Serves the dev server's source module `file` with `pattern` replaced, as an edit of that file
 * would be served, without writing into the checkout. Call before the page loads. The returned
 * check fails when nothing was rewritten (the module or the text it looks for has moved).
 */
export async function rewriteModule(
  page: Page,
  file: RegExp,
  [pattern, replacement]: readonly [RegExp, string],
) {
  let rewritten = 0;
  await page.route(file, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const edited = body.replace(pattern, replacement);
    if (edited !== body) rewritten++;
    await route.fulfill({ response, body: edited });
  });
  return () =>
    expect(rewritten, `${String(file)} was served with ${String(pattern)}`).toBeGreaterThan(0);
}
