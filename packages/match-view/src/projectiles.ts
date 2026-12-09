import { Container, Graphics } from 'pixi.js';
import { projectileBoxes } from '@mortal-doctrine/combat';
import { worldToScreen, type Renderable } from '@mortal-doctrine/renderer';
import { SUBUNITS_PER_UNIT } from '@mortal-doctrine/sim-core';

/**
 * Each owner's placeholder tint: player 1 warm, player 2 cool. Colour is the only owner cue on
 * the stage until the art lands.
 */
const TINTS = [0xffa040, 0x60c0ff] as const;

/**
 * The placeholder projectiles on the `fighters` layer: one disc per projectile in the drawn
 * snapshot, centred on its hitbox and as wide as it, tinted by its owner, read from the snapshot
 * through its view (no interpolation). Discs are kept for reuse and hidden when unused. The
 * caller registers it; the renderer's destroy destroys it and every disc.
 */
export function createProjectileRenderable(): Renderable {
  const container = new Container({ label: 'projectiles' });
  const discs: Graphics[] = [];
  return {
    layer: 'fighters',
    container,
    update({ state, view }) {
      if (container.destroyed) return;
      const boxes = projectileBoxes(state.combat).flatMap((list, player) =>
        list.map((box) => ({ box, tint: TINTS[player] ?? TINTS[0] })),
      );
      boxes.forEach(({ box, tint }, index) => {
        let disc = discs[index];
        if (!disc) {
          // A unit disc, white so the tint gives its colour, with a dark rim so it reads against
          // any backdrop (the tint keeps the rim dark); scaled to the box below.
          disc = new Graphics({ label: 'projectile' })
            .circle(0, 0, 1)
            .fill(0xffffff)
            .stroke({ width: 0.15, color: 0x101018 });
          discs.push(disc);
          container.addChild(disc);
        }
        const centre = worldToScreen(view, box.x + box.width / 2, box.y + box.height / 2);
        disc.position.set(centre.x, centre.y);
        disc.scale.set(((box.width / 2) * view.scale) / SUBUNITS_PER_UNIT);
        disc.tint = tint;
        disc.visible = true;
      });
      for (const disc of discs.slice(boxes.length)) disc.visible = false;
    },
    destroy() {
      if (container.destroyed) return;
      container.destroy({ children: true });
    },
  };
}
