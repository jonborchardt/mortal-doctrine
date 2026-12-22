import { expect, test } from '@playwright/test';

const MANIFEST = '/content/arena-training-hall/manifest.json';

// ADR 0008: Studio serves the content packages it composes, as the game does.
test('serves the Training Hall manifest and every texture it names', async ({ request }) => {
  const response = await request.get(MANIFEST);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('application/json');
  const manifest = (await response.json()) as {
    schemaVersion: unknown;
    textures: Record<string, string>;
  };
  expect(Number.isInteger(manifest.schemaVersion)).toBe(true);
  const paths = Object.values(manifest.textures);
  expect(paths.length).toBeGreaterThan(0);

  for (const path of paths) {
    const texture = await request.get(new URL(path, response.url()).href);
    expect(texture.status(), path).toBe(200);
    expect(texture.headers()['content-type'], path).toBe('image/png');
  }
});
