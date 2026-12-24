import { Graphics } from 'pixi.js';
import type { Renderable } from '@mortal-doctrine/renderer';
import { BOX_COLOURS, screenBoxes } from './boxes';

/** Opaque and wide enough to survive the canvas's CSS scaling. */
const STROKE_WIDTH = 3;
/**
 * The box colours are below 3:1 on some arena surfaces (all of them on the mid-block prop), so a
 * dark casing (the stage colour) is stroked under every outline and shows this many px on each
 * side of the coloured line.
 */
const CASING_SIDE = 2;
const CASING_COLOUR = '#15131c';

export interface BoxOverlay extends Renderable {
  /** Hidden by default. While hidden, `update` draws nothing. */
  visible: boolean;
}

/**
 * Debug overlay on the `overlay` layer: each fighter's pushbox, projected proximity guard box,
 * hurtboxes, active hitboxes, active throw box and projectile hitboxes as outlines, from the
 * drawn snapshot through its view (no interpolation). The caller registers it with `ArenaRenderer.register`; the
 * renderer's destroy destroys it.
 */
export function createBoxOverlay(): BoxOverlay {
  const graphics = new Graphics({ label: 'combat-boxes', visible: false });
  return {
    layer: 'overlay',
    container: graphics,
    get visible() {
      return graphics.visible;
    },
    set visible(value: boolean) {
      if (!graphics.destroyed) graphics.visible = value;
    },
    update({ state, view }) {
      if (graphics.destroyed || !graphics.visible) return;
      graphics.clear();
      const boxes = screenBoxes(state, view);
      // Every casing first: a casing drawn later would cover the coloured line of a box whose
      // edge is a few px away (a pushbox and its hurtbox share edges).
      for (const box of boxes) {
        graphics
          .rect(box.x, box.y, box.width, box.height)
          .stroke({ width: STROKE_WIDTH + 2 * CASING_SIDE, color: CASING_COLOUR });
      }
      for (const box of boxes) {
        graphics
          .rect(box.x, box.y, box.width, box.height)
          .stroke({ width: STROKE_WIDTH, color: BOX_COLOURS[box.kind] });
      }
    },
    destroy() {
      if (graphics.destroyed) return;
      graphics.destroy();
    },
  };
}
