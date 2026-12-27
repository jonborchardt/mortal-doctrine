// `startMatch` releases everything it owns when the match screen is left: the renderer (the
// stage mount), both input captures, the audio player and the frame subscription, whether the
// screen is left before the stage is ready, after it, or once the match has ended and the
// result is shown. The browser parts are replaced by fakes that record what was created and
// what was released; the simulation, the match rules, the roster (the Bishop against the Dervish)
// and the church are the real ones.
import { InputBit } from '@mortal-doctrine/sim-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startMatch } from '../src/match';
import { ARENAS, ROSTER } from '../src/roster';

const fakes = vi.hoisted(() => {
  type Frame = (elapsedMs: number) => void;
  const fresh = () => ({
    mounts: [] as { dispose: () => void; resolve: (stage: unknown) => void }[],
    frames: new Set<Frame>(),
    captures: [] as { disposed: boolean }[],
    audio: [] as { disposed: boolean }[],
    /**
     * Player 1's scripted input per sample: walk right, and the heavy (A3) every 20th tick, alone:
     * forward + A3 is the Bishop's overhead.
     */
    samples: 0,
  });
  return { state: fresh(), fresh };
});

vi.mock('@mortal-doctrine/match-view', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@mortal-doctrine/match-view')>();
  return {
    ...actual,
    mountMatchStage: () => {
      let resolve: (stage: unknown) => void = () => {};
      const ready = new Promise((done) => (resolve = done));
      const mount = { ready, dispose: vi.fn(), resolve };
      fakes.state.mounts.push(mount);
      return mount;
    },
    createBoxOverlay: () => ({ visible: false }),
    createHud: () => ({}),
    createPresenter: () => ({ present: () => {} }),
    toneAudio: () => ({}),
  };
});

vi.mock('@mortal-doctrine/input', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@mortal-doctrine/input')>();
  return {
    ...actual,
    createInputCapture: (bindings: { gamepadIndex: number | null }) => {
      const capture = {
        disposed: false,
        sample: () => {
          if (capture.disposed || bindings !== actual.DEFAULT_PLAYER_BINDINGS[0]) return 0;
          fakes.state.samples += 1;
          return fakes.state.samples % 20 === 0 ? InputBit.A3 : InputBit.RIGHT;
        },
        dispose: () => (capture.disposed = true),
      };
      fakes.state.captures.push(capture);
      return capture;
    },
  };
});

vi.mock('@mortal-doctrine/audio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mortal-doctrine/audio')>()),
  createAudioPlayer: () => {
    const player = { disposed: false, log: [], dispose: () => (player.disposed = true) };
    fakes.state.audio.push(player);
    return player;
  },
}));

/** What the stage resolves to: a renderer whose frame subscriptions the test drives. */
const stage = () => ({
  renderer: {
    fps: 60,
    frameCpuMs: 1,
    register: () => {},
    onFrame: (frame: (elapsedMs: number) => void) => {
      fakes.state.frames.add(frame);
      return () => fakes.state.frames.delete(frame);
    },
  },
  effects: { advance: () => {}, active: [] },
  draw: () => {},
});

/** A real element always has a `dataset`; the match writes its frame test hook there. */
const host = { dataset: {} } as HTMLElement;
const root = { querySelectorAll: () => [] } as unknown as HTMLElement;
const picks = [ROSTER[0], ROSTER[1]] as const;
/** Lets the stage's `ready` continuation run. */
const settle = () => new Promise((done) => setTimeout(done, 0));

function start(onResult: (winner: 0 | 1 | null) => void = () => {}) {
  const onError = vi.fn();
  const match = startMatch(host, root, picks, ARENAS[0], { onError, onResult });
  return { match, onError, mount: fakes.state.mounts.at(-1)! };
}

/** Every resource the match created has been released. */
function expectReleased(mount: { dispose: () => void }) {
  expect(mount.dispose).toHaveBeenCalledOnce();
  expect(fakes.state.frames.size, 'frame subscriptions').toBe(0);
  expect(
    fakes.state.captures.map(({ disposed }) => disposed),
    'captures',
  ).not.toContain(false);
  expect(
    fakes.state.audio.map(({ disposed }) => disposed),
    'audio players',
  ).not.toContain(false);
}

beforeEach(() => {
  fakes.state = fakes.fresh();
  vi.stubGlobal('window', {});
  vi.stubGlobal('AudioContext', class {});
});
afterEach(() => vi.unstubAllGlobals());

describe('startMatch', () => {
  it('releases the renderer, both captures, the audio player and the frame subscription after the stage is ready', async () => {
    const { match, mount } = start();
    mount.resolve(stage());
    await settle();
    expect(fakes.state.captures).toHaveLength(2);
    expect(fakes.state.audio).toHaveLength(1);
    expect(fakes.state.frames.size).toBe(1);

    match.dispose();
    expectReleased(mount);
  });

  it('creates nothing that outlives a match left before its stage is ready', async () => {
    const { match, mount } = start();
    match.dispose();
    mount.resolve(stage());
    await settle();
    expectReleased(mount);
    expect(fakes.state.captures).toHaveLength(0);
    expect(fakes.state.audio).toHaveLength(0);
  });

  it('reports the result once on match end, then releases everything when the result is shown', async () => {
    const results: (0 | 1 | null)[] = [];
    // The match screen is left for the result screen when the result is reported.
    let leave = () => {};
    const { match, mount, onError } = start((winner) => {
      results.push(winner);
      leave();
    });
    leave = () => match.dispose();
    mount.resolve(stage());
    await settle();

    // Display frames of 250 ms (15 ticks) until the match ends: two rounds of player 1's heavies.
    for (let frame = 0; frame < 2000 && fakes.state.frames.size > 0; frame++) {
      for (const run of [...fakes.state.frames]) run(250);
    }
    expect(results).toEqual([0]);
    expect(Number(host.dataset.frame)).toBeGreaterThan(0);
    expect(onError).not.toHaveBeenCalled();
    expectReleased(mount);
  });
});
