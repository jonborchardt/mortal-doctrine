import type { Page } from '@playwright/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COLOUR_POLL_TIMEOUT_MS, expectColours, type Rgb } from '../e2e/canvas';

// Ticket 0232: the colour poll must outlast one slow sample. The stub page stands in for a
// starved browser: its screenshot resolves after `delayMs`, and the in-page sampler returns
// `colour` for every point. Fake timers (including `performance`, which Playwright's poll
// deadline reads) keep both cases instant.
function stubPage(colour: Rgb, delayMs: number): Page {
  const canvas = {
    getAttribute: () => Promise.resolve('100'),
    screenshot: () =>
      new Promise<Buffer>((resolve) => setTimeout(() => resolve(Buffer.from('png')), delayMs)),
  };
  return {
    getByTestId: () => ({ locator: () => canvas }),
    evaluate: (_fn: unknown, { points }: { points: readonly unknown[] }) =>
      Promise.resolve({ colours: points.map(() => colour), count: 0 }),
  } as unknown as Page;
}

const RED: Rgb = [255, 0, 0];
const check = { point: { x: 1, y: 1 }, colour: RED };

describe('expectColours', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits for a first sample slower than the default 5 s expect budget', async () => {
    const result = expectColours(stubPage(RED, 5_500), [check]);
    await vi.advanceTimersByTimeAsync(6_000);
    await expect(result).resolves.toBeUndefined();
  });

  it('still rejects a colour that never matches', async () => {
    const result = expect(expectColours(stubPage([0, 0, 255], 0), [check])).rejects.toThrow(
      `Timeout ${COLOUR_POLL_TIMEOUT_MS}ms exceeded`,
    );
    await vi.advanceTimersByTimeAsync(COLOUR_POLL_TIMEOUT_MS + 1_000);
    await result;
  });
});
