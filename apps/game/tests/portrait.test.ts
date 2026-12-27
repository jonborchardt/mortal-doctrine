// `mountPortrait` releases everything it owns when disposed: the renderer (its canvas and WebGL
// context) and the character's textures, whether disposed once drawn, before the renderer
// exists or while the textures load. The release is the plain one: the textures go back on
// dispose, not held over for a match. The renderer, the texture loader and the skeleton are
// fakes that record what was created and released; the roster's definitions are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountPortrait } from '../src/portrait';
import { ROSTER } from '../src/roster';

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}
function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

interface FakeRenderable {
  destroy(): void;
}

const fakes = vi.hoisted(() => {
  const fresh = () => ({
    renderers: [] as {
      destroyed: boolean;
      mounted: Set<FakeRenderable>;
      subscriptions: number;
      rendered: number;
    }[],
    textures: [] as { url: string; released: number }[],
    pendingRenderer: null as Deferred<unknown> | null,
    pendingTextures: null as Deferred<unknown> | null,
  });
  return { state: fresh(), fresh };
});

vi.mock('@mortal-doctrine/renderer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mortal-doctrine/renderer')>()),
  // The renderer's contract as `createArenaRenderer` documents it: `destroy` destroys what is
  // registered, and a registration on a destroyed renderer destroys the renderable at once.
  createArenaRenderer: () => {
    const renderer = {
      destroyed: false,
      mounted: new Set<FakeRenderable>(),
      subscriptions: 0,
      rendered: 0,
      register(renderable: FakeRenderable) {
        if (renderer.destroyed) renderable.destroy();
        else renderer.mounted.add(renderable);
        return () => {};
      },
      onFrame() {
        renderer.subscriptions += 1;
        return () => (renderer.subscriptions -= 1);
      },
      setView() {},
      render() {
        renderer.rendered += 1;
      },
      destroy() {
        renderer.destroyed = true;
        for (const renderable of renderer.mounted) renderable.destroy();
        renderer.mounted.clear();
      },
    };
    fakes.state.renderers.push(renderer);
    fakes.state.pendingRenderer = deferred<unknown>();
    return fakes.state.pendingRenderer.promise.then(() => renderer);
  },
  loadTextureManifest: (url: string) => {
    const handle = {
      url,
      released: 0,
      textures: {},
      urls: {},
      release: () => {
        handle.released += 1;
        return Promise.resolve();
      },
    };
    fakes.state.textures.push(handle);
    fakes.state.pendingTextures = deferred<unknown>();
    return fakes.state.pendingTextures.promise.then(() => handle);
  },
}));

vi.mock('@mortal-doctrine/skeleton-renderer', () => ({
  // Owns its textures, as the real one: destroying it releases them.
  createSkeletonRenderable: ({ textures }: { textures: { release: () => Promise<void> } }) => {
    let destroyed = false;
    return {
      setPose: () => {},
      destroy: () => {
        if (destroyed) return;
        destroyed = true;
        void textures.release();
      },
    };
  },
}));

const host = {} as HTMLElement;
/** Lets pending continuations run. */
const settle = () => new Promise((done) => setTimeout(done, 0));

/** Nothing the portrait created is still held. */
function expectReleased() {
  for (const renderer of fakes.state.renderers) {
    expect(renderer.destroyed, 'renderer destroyed').toBe(true);
    expect(renderer.subscriptions, 'frame subscriptions').toBe(0);
  }
  for (const handle of fakes.state.textures) expect(handle.released, handle.url).toBe(1);
}

beforeEach(() => {
  fakes.state = fakes.fresh();
});
afterEach(() => vi.restoreAllMocks());

describe('mountPortrait', () => {
  it.each(ROSTER.map((fighter) => [fighter.id, fighter] as const))(
    'draws %s from its own served textures, then releases the renderer and the textures on dispose',
    async (id, fighter) => {
      const portrait = mountPortrait(host, fighter);
      fakes.state.pendingRenderer?.resolve(undefined);
      await settle();
      fakes.state.pendingTextures?.resolve(undefined);
      await portrait.ready;
      expect(fakes.state.textures.map(({ url }) => url)).toEqual([
        `/content/character-${id}/manifest.json`,
      ]);
      expect(fakes.state.renderers[0]?.rendered).toBe(1);
      expect(fakes.state.textures[0]?.released).toBe(0);

      portrait.dispose();
      // At once: nothing is kept for the match.
      expectReleased();
      portrait.dispose();
      expectReleased();
    },
  );

  it('creates nothing that outlives a portrait disposed before its renderer exists', async () => {
    const portrait = mountPortrait(host, ROSTER[0]);
    portrait.dispose();
    fakes.state.pendingRenderer?.resolve(undefined);
    await portrait.ready;
    expect(fakes.state.renderers).toHaveLength(1);
    expect(fakes.state.textures).toHaveLength(0);
    expectReleased();
  });

  it('releases textures that arrive after the portrait was disposed, and draws nothing', async () => {
    const portrait = mountPortrait(host, ROSTER[1]);
    fakes.state.pendingRenderer?.resolve(undefined);
    await settle();
    expect(fakes.state.textures).toHaveLength(1);
    portrait.dispose();
    expect(fakes.state.renderers[0]?.destroyed).toBe(true);

    fakes.state.pendingTextures?.resolve(undefined);
    await portrait.ready;
    expect(fakes.state.renderers[0]?.rendered).toBe(0);
    expectReleased();
  });
});
