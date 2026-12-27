import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { projectileBoxes } from '@mortal-doctrine/combat';
import { worldToScreen, type Renderable } from '@mortal-doctrine/renderer';
import { SUBUNITS_PER_UNIT } from '@mortal-doctrine/sim-core';

/**
 * Each owner's tint, player 1 warm and player 2 cool: it colours the disc drawn for a projectile
 * without art and the owner marker around a textured one, so retuning a tint recolours both.
 */
const TINTS = [0xffa040, 0x60c0ff] as const;

/**
 * Each owner's marker around a textured projectile, so owners differ by shape as well as tint:
 * player 1 a ring, player 2 a diamond. Unit outlines (scaled to the hitbox's half-width), a light
 * line over a dark rim so the tint gives the colour and the rim reads against any backdrop. Both are
 * symmetric and drawn apart from the sprite, so facing never changes them.
 */
const MARKERS = [
  (marker: Graphics) => marker.circle(0, 0, 1.3),
  (marker: Graphics) => marker.poly([0, -1.5, 1.5, 0, 0, 1.5, -1.5, 0]),
] as const;

/** A player's projectile art: spawning move id → texture, drawn facing right. */
export type ProjectileTextures = ReadonlyMap<string, Texture>;

/**
 * The projectiles on the `fighters` layer, read from the drawn snapshot through its view (no
 * interpolation), each centred on its hitbox and as wide as it. A projectile whose owner
 * (`textures[player]`) has a texture for its spawning move is that texture, mirrored when the
 * projectile faces left, inside its owner's marker (see `MARKERS`); any other is a disc tinted by
 * its owner. Sprites, markers and discs are kept for reuse and hidden when unused. The textures
 * stay the caller's: it registers the renderable, and the renderer's destroy destroys it with every
 * sprite, marker and disc, not the textures.
 */
export function createProjectileRenderable(
  textures: readonly (ProjectileTextures | undefined)[] = [],
): Renderable {
  const container = new Container({ label: 'projectiles' });
  const discs: Graphics[] = [];
  const sprites: Sprite[] = [];
  const markers: Graphics[][] = MARKERS.map(() => []);
  return {
    layer: 'fighters',
    container,
    update({ state, view }) {
      if (container.destroyed) return;
      let usedDiscs = 0;
      let usedSprites = 0;
      const usedMarkers = MARKERS.map(() => 0);
      projectileBoxes(state.combat).forEach((boxes, player) => {
        const projectiles = state.combat[player]?.projectiles ?? [];
        boxes.forEach((box, index) => {
          const projectile = projectiles[index];
          const texture = projectile && textures[player]?.get(projectile.move);
          const centre = worldToScreen(view, box.x + box.width / 2, box.y + box.height / 2);
          const width = (box.width * view.scale) / SUBUNITS_PER_UNIT;
          if (texture) {
            let sprite = sprites[usedSprites];
            if (!sprite) {
              sprite = new Sprite({ label: 'projectile', anchor: 0.5 });
              sprites.push(sprite);
              container.addChild(sprite);
            }
            usedSprites += 1;
            sprite.texture = texture;
            sprite.position.set(centre.x, centre.y);
            const scale = width / texture.width;
            sprite.scale.set(projectile.facing * scale, scale);
            sprite.visible = true;
            // An owner past the second falls back to player 1's marker, as the disc's tint does.
            const owner = player < MARKERS.length ? player : 0;
            const pool = markers[owner]!;
            let marker = pool[usedMarkers[owner]!];
            if (!marker) {
              const shape = MARKERS[owner]!;
              // A stroke ends its path, so the outline is drawn twice: rim, then the light line.
              marker = shape(new Graphics({ label: 'projectile-marker' })).stroke({
                width: 0.35,
                color: 0x101018,
              });
              // Light grey, not white, so the tinted line is never the disc's exact colour.
              shape(marker).stroke({ width: 0.15, color: 0xd0d0d0 });
              marker.tint = TINTS[owner]!;
              pool.push(marker);
              container.addChild(marker);
            }
            usedMarkers[owner]! += 1;
            marker.position.set(centre.x, centre.y);
            marker.scale.set(width / 2);
            marker.visible = true;
            return;
          }
          let disc = discs[usedDiscs];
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
          usedDiscs += 1;
          disc.position.set(centre.x, centre.y);
          disc.scale.set(width / 2);
          disc.tint = TINTS[player] ?? TINTS[0];
          disc.visible = true;
        });
      });
      for (const disc of discs.slice(usedDiscs)) disc.visible = false;
      for (const sprite of sprites.slice(usedSprites)) sprite.visible = false;
      markers.forEach((pool, owner) => {
        for (const marker of pool.slice(usedMarkers[owner])) marker.visible = false;
      });
    },
    destroy() {
      if (container.destroyed) return;
      container.destroy({ children: true });
    },
  };
}
