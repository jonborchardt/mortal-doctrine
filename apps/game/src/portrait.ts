// A fighter's portrait on the select screen: its neutral standing pose, drawn by the production
// rig evaluation and skeleton rendering from the textures served at `/content/character-<id>/`.
// Loaded lazily by the select screen (`screens.tsx`), so PixiJS stays out of its first paint.
import { loadCharacter, poseFor, sessionOptions } from '@mortal-doctrine/match-view';
import { createArenaRenderer, loadTextureManifest } from '@mortal-doctrine/renderer';
import { createInitialState } from '@mortal-doctrine/simulation';
import { createSkeletonRenderable } from '@mortal-doctrine/skeleton-renderer';
import type { Fighter } from './roster';

/** Canvas size in logical pixels. */
export const PORTRAIT_SIZE = { width: 160, height: 220 } as const;
/** The fighter's feet, in canvas pixels from the left and from the bottom. */
const FEET = { x: 80, y: 12 } as const;
/** Logical pixels per world unit: the Bishop, his raised appeal pole included, stands 226 tall. */
const SCALE = 0.9;

/**
 * Draws `fighter` in `host` (player 1's neutral pose at the start of a match, facing right).
 * `ready` resolves once drawn, or once disposed first, and rejects when loading fails. `dispose`
 * releases the renderer and the textures, at once or as soon as a pending load settles; it is
 * idempotent and holds nothing over for a match.
 */
export function mountPortrait(
  host: HTMLElement,
  fighter: Fighter,
): { readonly ready: Promise<void>; dispose(): void } {
  const character = loadCharacter(fighter);
  let disposed = false;
  let destroy = () => {};

  const build = async () => {
    const renderer = await createArenaRenderer(host, { ...PORTRAIT_SIZE, placeholders: false });
    // The renderer's destroy destroys the skeleton registered on it, which releases its textures.
    destroy = () => renderer.destroy();
    if (disposed) return destroy();
    const textures = await loadTextureManifest(character.manifestUrl);
    // On a renderer destroyed meanwhile, `register` destroys the skeleton: the textures go back.
    const skeleton = createSkeletonRenderable({ rig: character.rig, layer: 'fighters', textures });
    renderer.register(skeleton);
    if (disposed) return;
    const state = createInitialState(sessionOptions([character, character]));
    skeleton.setPose(poseFor(character.clips, state, 0), 1, { x: 0, y: 0 });
    renderer.setView({ scale: SCALE, originX: FEET.x, originY: PORTRAIT_SIZE.height - FEET.y });
    renderer.render(state);
  };

  return {
    ready: build(),
    dispose() {
      if (disposed) return;
      disposed = true;
      destroy();
    },
  };
}
