import { expect, test } from '@playwright/test';

const MANIFESTS = [
  ['the Training Hall', '/content/arena-training-hall/manifest.json'],
  ['the church', '/content/arena-church/manifest.json'],
  ['the mannequin', '/content/character-mannequin/manifest.json'],
  ['the Bishop', '/content/character-bishop/manifest.json'],
  ['the Dervish', '/content/character-dervish/manifest.json'],
] as const;

// ADR 0008: Studio serves the content packages it composes, as the game does.
for (const [name, manifestUrl] of MANIFESTS) {
  test(`serves ${name} manifest and every texture it names`, async ({ request }) => {
    const response = await request.get(manifestUrl);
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
}
