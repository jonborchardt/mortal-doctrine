import { Container, Graphics } from 'pixi.js';
import type { Renderable } from './renderer';
import { placeholderFighterRect } from './view';

const FLOOR_COLOR = 0x4a4458;
const FIGHTER_COLORS = [0xe0533d, 0x3d8fe0] as const;

/** Floor filling the viewport below the ground line. */
export function createPlaceholderFloor(width: number, height: number): Renderable {
  // Drawn down to the bottom edge from any ground line; the canvas clips the excess.
  const floor = new Graphics().rect(0, 0, width, height).fill(FLOOR_COLOR);
  return {
    layer: 'background',
    container: floor,
    update({ view }) {
      floor.y = view.originY;
    },
    destroy: () => floor.destroy(),
  };
}

/** Both fighters as rectangles with their feet at (x, y), sized by the current pushbox. */
export function createPlaceholderFighters(): Renderable {
  const container = new Container({ label: 'placeholder-fighters' });
  // A unit square with its origin at the bottom centre, scaled to the pushbox each frame.
  const bodies = FIGHTER_COLORS.map((color) => new Graphics().rect(-0.5, -1, 1, 1).fill(color));
  container.addChild(...bodies);
  return {
    layer: 'fighters',
    container,
    update({ state, previous, alpha, view }) {
      bodies.forEach((body, player) => {
        const rect = placeholderFighterRect(view, state, player as 0 | 1, previous, alpha);
        body.position.set(rect.x, rect.y);
        body.scale.set(rect.width, rect.height);
      });
    },
    destroy: () => container.destroy({ children: true }),
  };
}
