import { Graphics } from 'pixi.js';
import type { Renderable } from '@mortal-doctrine/renderer';
import { BOX_COLOURS, screenBoxes } from './boxes';

/** Opaque and wide enough to survive the canvas's CSS scaling. */
const STROKE_WIDTH = 3;

export interface BoxOverlay extends Renderable {
  /** Hidden by default. While hidden, `update` draws nothing. */
  visible: boolean;
}

/**
 * Debug overlay on the `overlay` layer: each fighter's pushbox, hurtboxes and active hitboxes as
 * outlines, from the drawn snapshot through its view (no interpolation). The caller registers it
 * with `ArenaRenderer.register`; the renderer's destroy destroys it.
 */
export function createBoxOverlay(): BoxOverlay {
  const graphics = new Graphics({ label: 'combat-boxes', visible: false });
  let visible = false;
  let destroyed = false;
  return {
    layer: 'overlay',
    container: graphics,
    get visible() {
      return visible;
    },
    set visible(value: boolean) {
      visible = value;
      if (!destroyed) graphics.visible = value;
    },
    update({ state, view }) {
      if (destroyed || !visible) return;
      graphics.clear();
      for (const box of screenBoxes(state, view)) {
        graphics
          .rect(box.x, box.y, box.width, box.height)
          .stroke({ width: STROKE_WIDTH, color: BOX_COLOURS[box.kind] });
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      graphics.destroy();
    },
  };
}
