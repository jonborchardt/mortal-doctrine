import { expect, type Page } from '@playwright/test';

/** Loads a Studio lab by URL and waits for it to mount. */
export async function openLab(page: Page, path: string, heading: string) {
  await page.goto(path);
  // The lab is a lazy chunk: `goto` resolves before it is fetched and evaluated, which can take
  // longer than the default 5 s `expect` budget under full-suite load (ticket 0335).
  await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 30_000 });
}
