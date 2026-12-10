import { describe, expect, it } from 'vitest';
import { plan } from './regression';

describe('regression plan', () => {
  it('sends Vitest tests, including .tsx, to Vitest', () => {
    expect(
      plan(['packages/combat/tests/buffer.test.ts', 'apps/studio/tests/nav.test.tsx']),
    ).toEqual({
      vitest: ['packages/combat/tests/buffer.test.ts', 'apps/studio/tests/nav.test.tsx'],
      playwright: [],
      skipped: [],
    });
  });

  it('sends e2e specs to Playwright', () => {
    expect(plan(['e2e/studio-sandbox-axe.spec.ts']).playwright).toEqual([
      'e2e/studio-sandbox-axe.spec.ts',
    ]);
  });

  it('skips helpers, fixtures and benches', () => {
    expect(
      plan(['e2e/canvas.ts', 'packages/combat/tests/fixtures/a.ts', 'packages/x/tests/a.bench.ts']),
    ).toEqual({
      vitest: [],
      playwright: [],
      skipped: [
        'e2e/canvas.ts',
        'packages/combat/tests/fixtures/a.ts',
        'packages/x/tests/a.bench.ts',
      ],
    });
  });

  it('accepts backslash paths', () => {
    expect(plan(['e2e\\game.spec.ts', 'scripts\\dev.test.ts'])).toEqual({
      vitest: ['scripts/dev.test.ts'],
      playwright: ['e2e/game.spec.ts'],
      skipped: [],
    });
  });

  it('splits a mixed list by runner', () => {
    expect(
      plan(['e2e/game.spec.ts', 'scripts/dev.test.ts', 'e2e/canvas.ts', 'e2e/studio.spec.ts']),
    ).toEqual({
      vitest: ['scripts/dev.test.ts'],
      playwright: ['e2e/game.spec.ts', 'e2e/studio.spec.ts'],
      skipped: ['e2e/canvas.ts'],
    });
  });
});
