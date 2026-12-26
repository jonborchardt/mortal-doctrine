import { createArenaRenderable, type Arena } from '@mortal-doctrine/arena';
import {
  createEffectsRenderable,
  type EffectsRenderable,
  type EffectsRenderableOptions,
} from '@mortal-doctrine/effects';
import {
  createArenaRenderer,
  loadTextureManifest,
  type ArenaRenderer,
  type LoadedTextures,
} from '@mortal-doctrine/renderer';
import {
  createSkeletonRenderable,
  type SkeletonRenderable,
} from '@mortal-doctrine/skeleton-renderer';
import { checkCharacterTextures, type LoadedCharacter } from './character';
import { matchEffects } from './presentation';
import type { DrawFrame } from './presenter';
import { createProjectileRenderable, type ProjectileTextures } from './projectiles';

export interface MatchStageOptions {
  /** Canvas size in logical pixels. */
  readonly viewport: { readonly width: number; readonly height: number };
  readonly arena: Arena;
  /** URL of the texture manifest for `arena`. */
  readonly arenaManifest: string;
  /**
   * Player 0's and player 1's loaded characters (`loadCharacter`): fighter `i` is drawn with
   * `characters[i].rig` and the textures of `characters[i].manifestUrl`, its projectiles with
   * its projectile textures, and its events spawn its own effects where it maps them. In a mirror
   * match (both have the same `id`) the second fighter's skeleton is tinted with its
   * `presentation.alternate`.
   */
  readonly characters: readonly [LoadedCharacter, LoadedCharacter];
  /** The core effects and mapping: what an event spawns when its fighter maps nothing for it. */
  readonly effects: EffectsRenderableOptions;
}

export interface MatchStage {
  /**
   * For `onFrame`, frame diagnostics and registering extra renderables (`createBoxOverlay`). The
   * mount owns it: do not destroy it.
   */
  readonly renderer: ArenaRenderer;
  readonly effects: EffectsRenderable;
  /** Sets the view and both fighters' poses, then renders the snapshot with its events. */
  readonly draw: (frame: DrawFrame) => void;
}

export interface MatchStageMount {
  /** The stage once built; `undefined` when disposed first. Rejects when loading fails. */
  readonly ready: Promise<MatchStage | undefined>;
  /** Destroys the renderer and everything registered on it. Idempotent. */
  dispose(): void;
}

// Tail of the mounts so far. A stage starts only after the previous one was built or abandoned
// and the texture releases it started have finished, which keeps a mount, unmount and remount
// (React StrictMode mounts twice) in order.
let mounts: Promise<unknown> = Promise.resolve();

/**
 * Builds the match canvas in `host`: a renderer without placeholders, the arena, two skeletons,
 * the projectiles and the effects (`matchEffects`). Mounts are queued; one disposed while waiting
 * or loading builds nothing more.
 */
export function mountMatchStage(host: HTMLElement, options: MatchStageOptions): MatchStageMount {
  const { viewport, arena, characters } = options;
  let disposed = false;
  let renderer: ArenaRenderer | undefined;
  // Releases started so far: the renderables start them on destroy and do not wait.
  const releases: Promise<void>[] = [];
  const load = async (manifestUrl: string): Promise<LoadedTextures> => {
    const textures = await loadTextureManifest(manifestUrl);
    return {
      ...textures,
      release() {
        const done = textures.release();
        releases.push(done.catch(() => undefined));
        return done;
      },
    };
  };

  const build = async (): Promise<MatchStage | undefined> => {
    if (disposed) return undefined;
    const created = await createArenaRenderer(host, { ...viewport, placeholders: false });
    if (disposed) {
      created.destroy();
      return undefined;
    }
    renderer = created;

    // On a renderer destroyed meanwhile, `register` destroys the renderable, which releases the
    // textures it owns.
    created.register(
      createArenaRenderable({
        arena,
        textures: await load(options.arenaManifest),
        viewportWidth: viewport.width,
      }),
    );
    if (disposed) return undefined;
    // Each skeleton owns its own handle on its manifest; a texture shared by both (the same
    // character twice) is unloaded with the last handle.
    const skeletons: SkeletonRenderable[] = [];
    // Borrowed from the skeletons' handles, which outlive every drawn frame.
    const projectileTextures: ProjectileTextures[] = [];
    const mirror = characters[0].id === characters[1].id;
    for (const [player, character] of characters.entries()) {
      if (disposed) break;
      const textures = await load(character.manifestUrl);
      try {
        checkCharacterTextures(character, textures.urls);
      } catch (cause) {
        // The release is tracked by `load`; the stage fails with the texture problem.
        textures.release().catch(() => undefined);
        throw cause;
      }
      const skeleton = createSkeletonRenderable({
        rig: character.rig,
        layer: 'fighters',
        textures,
        // A mirror match: player 2 (index 1) wears the character's alternate colours.
        ...(mirror && player === 1 && { tints: character.presentation.alternate }),
      });
      created.register(skeleton);
      skeletons.push(skeleton);
      projectileTextures.push(
        new Map(
          Object.entries(character.presentation.projectiles).flatMap(([move, id]) => {
            const texture = textures.textures[id];
            return texture ? [[move, texture] as const] : [];
          }),
        ),
      );
    }
    if (disposed) return undefined;
    // After the skeletons: the projectiles are drawn over the fighters.
    created.register(createProjectileRenderable(projectileTextures));
    const effects = createEffectsRenderable(matchEffects(options.effects, characters));
    created.register(effects);

    return {
      renderer: created,
      effects,
      draw({ state, events, view, poses }) {
        created.setView(view);
        state.fighters.forEach((fighter, index) =>
          skeletons[index]?.setPose(poses[index] ?? {}, fighter.facing, fighter),
        );
        created.render(state, { events });
      },
    };
  };

  const ready = mounts.then(build);
  const settled = () => Promise.all(releases);
  mounts = ready.catch(() => undefined).then(settled);
  return {
    ready,
    dispose() {
      if (disposed) return;
      disposed = true;
      renderer?.destroy();
      mounts = mounts.then(settled);
    },
  };
}
