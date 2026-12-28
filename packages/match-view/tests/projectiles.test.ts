// The projectile renderable: one disc per projectile in the snapshot, at its hitbox through the
// view, none after removal, the snapshot untouched, its release on destroy; and the owner's
// texture instead of the disc where its character has one (ticket 0581), inside a marker whose
// shape and tint say its owner (ticket 0611).
import { Sprite, Texture, TextureSource, type Graphics } from 'pixi.js';
import {
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { worldToScreen, type RenderFrame, type View } from '@mortal-doctrine/renderer';
import { InputBit } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  serializeState,
  step,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { createProjectileRenderable } from '../src/index';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(MOVE_SET_SUPER, MOVE_SET_SPECIAL, MOVE_SET_FIREBALL, MOVE_SET_HEAVY);
const COMMANDS = moveSetCommands(FIGHTER);

const { RIGHT, LEFT, DOWN, A3 } = InputBit;
const VIEW: View = { scale: 2, originX: 100, originY: 500 };

/** Both players throw the fireball on frame 0 (they spawn on 15); the states after every tick. */
function run(ticks: number): SimulationState[] {
  const motion = (forward: number) => [DOWN, DOWN | forward, forward, forward | A3];
  let state = createInitialState({
    commands: COMMANDS,
    combat: [FIGHTER, FIGHTER],
  });
  const states: SimulationState[] = [];
  for (let frame = 0; frame < ticks; frame++) {
    state = step(state, [motion(RIGHT)[frame] ?? 0, motion(LEFT)[frame] ?? 0]).state;
    states.push(state);
  }
  return states;
}
const STATES = run(80);
const frameOf = (state: SimulationState): RenderFrame => ({
  state,
  previous: undefined,
  alpha: 0,
  events: [],
  view: VIEW,
});

describe('createProjectileRenderable', () => {
  const visible = (renderable: ReturnType<typeof createProjectileRenderable>) =>
    renderable.container.children.filter((child) => child.visible) as Graphics[];

  it('draws one disc per projectile at its position, none after removal, reading only the snapshot', () => {
    const renderable = createProjectileRenderable();
    expect(renderable.layer).toBe('fighters');
    renderable.update(frameOf(STATES[10]!));
    expect(visible(renderable)).toHaveLength(0);

    const flying = STATES[20]!;
    const before = serializeState(flying);
    renderable.update(frameOf(flying));
    expect(serializeState(flying)).toBe(before);
    const discs = visible(renderable);
    const projectiles = flying.combat.flatMap(({ projectiles }) => projectiles ?? []);
    expect(projectiles).toHaveLength(2);
    expect(discs).toHaveLength(2);
    projectiles.forEach(({ x, y }, index) => {
      // The hitbox is centred on the projectile; 3000 wide: a radius of 15 units, 30 px.
      expect(discs[index]!.position).toMatchObject(worldToScreen(VIEW, x, y));
      expect(discs[index]!.scale.x).toBeCloseTo(30, 9);
    });
    expect(discs[0]!.tint).not.toBe(discs[1]!.tint);
    // Each disc has a dark rim, so it reads against a backdrop of its tint's brightness.
    for (const disc of discs) {
      expect(disc.context.instructions.map(({ action }) => action)).toEqual(['fill', 'stroke']);
    }

    // The two clash: nothing is drawn after the tick that removed them.
    const gone = STATES.findIndex(
      (state, tick) => tick > 20 && !state.combat.some((c) => c.projectiles),
    );
    expect(gone).toBeGreaterThan(20);
    renderable.update(frameOf(STATES[gone]!));
    expect(visible(renderable)).toHaveLength(0);
    // The discs are reused, not recreated.
    renderable.update(frameOf(flying));
    expect(renderable.container.children).toHaveLength(2);
    renderable.destroy();
  });

  it("draws the owner's texture for the spawning move, mirrored by the projectile's facing", () => {
    // 60 x 20 logical pixels, drawn facing right.
    const art = new Texture({
      source: new TextureSource({ width: 60, height: 20 }),
    });
    expect(art.width).toBe(60);
    const flying = STATES[20]!;
    const [right, left] = flying.combat.map(({ projectiles }) => projectiles![0]!);
    expect([right!.facing, left!.facing]).toEqual([1, -1]);

    for (const owner of [0, 1] as const) {
      const textures = [new Map([['other-move', art]]), new Map([['other-move', art]])];
      textures[owner] = new Map([['fireball', art]]);
      const renderable = createProjectileRenderable(textures);
      renderable.update(frameOf(flying));
      const drawn = visible(renderable);
      // Drawn in player order; the sprite (with its owner marker) is created after the other
      // player's disc or before it.
      expect(drawn).toHaveLength(3);
      const sprite = drawn.find((child) => child instanceof Sprite) as unknown as Sprite;
      const disc = drawn.find(
        (child) => child.label === 'projectile' && !(child instanceof Sprite),
      )!;
      const projectile = owner === 0 ? right! : left!;
      expect(sprite.texture).toBe(art);
      expect(sprite.anchor).toMatchObject({ x: 0.5, y: 0.5 });
      expect(sprite.position).toMatchObject(worldToScreen(VIEW, projectile.x, projectile.y));
      // As wide as the 3000 hitbox: 30 units, 60 px at scale 2, over a 60 px texture.
      expect(sprite.scale.x).toBeCloseTo(projectile.facing, 9);
      expect(sprite.scale.y).toBeCloseTo(1, 9);
      // The other player's character has no texture for the move: the tinted disc.
      expect(disc.scale.x).toBeCloseTo(30, 9);
      expect(disc.tint).toBe(owner === 0 ? 0x60c0ff : 0xffa040);

      // No projectile left: the sprite is hidden, kept for reuse, and destroyed with the rest.
      renderable.update(frameOf(STATES[10]!));
      expect(visible(renderable)).toHaveLength(0);
      renderable.update(frameOf(flying));
      // Sprite, its owner marker and the disc.
      expect(renderable.container.children).toHaveLength(3);
      renderable.destroy();
      expect(sprite.destroyed).toBe(true);
      // The textures are the caller's.
      expect(art.destroyed).toBe(false);
    }
  });

  it("rings player 1's textured projectile and diamonds player 2's, in the owner's tint, unmirrored", () => {
    const art = new Texture({ source: new TextureSource({ width: 60, height: 20 }) });
    const mirror = () => [new Map([['fireball', art]]), new Map([['fireball', art]])];
    const markersOf = (renderable: ReturnType<typeof createProjectileRenderable>) =>
      visible(renderable).filter((child) => child.label === 'projectile-marker');
    // Inspects the marker's stroke geometry: each draw instruction's action and primitive types.
    const shape = (marker: Graphics) =>
      marker.context.instructions.map(({ action, data }) => [
        action,
        'path' in data ? data.path.shapePath.shapePrimitives.map(({ shape }) => shape.type) : [],
      ]);
    const flying = STATES[20]!;
    const projectiles = flying.combat.map(({ projectiles }) => projectiles![0]!);
    expect(projectiles.map(({ facing }) => facing)).toEqual([1, -1]);

    const renderable = createProjectileRenderable(mirror());
    renderable.update(frameOf(flying));
    expect(visible(renderable).filter((child) => child instanceof Sprite)).toHaveLength(2);
    const markers = markersOf(renderable);
    expect(markers).toHaveLength(2);
    // The two differ in shape, not only tint: a circle against a polygon, each a dark rim under
    // a light line the tint colours.
    expect(shape(markers[0]!)).toEqual([
      ['stroke', ['circle']],
      ['stroke', ['circle']],
    ]);
    expect(shape(markers[1]!)).toEqual([
      ['stroke', ['polygon']],
      ['stroke', ['polygon']],
    ]);
    expect(markers.map(({ tint }) => tint)).toEqual([0xffa040, 0x60c0ff]);
    projectiles.forEach(({ x, y }, player) => {
      const marker = markers[player]!;
      expect(marker.position).toMatchObject(worldToScreen(VIEW, x, y));
      // Not mirrored with the sprite: player 2's faces left, its marker's scale is positive.
      expect(marker.scale.x).toBeCloseTo(30, 9);
      expect(marker.scale.y).toBeCloseTo(30, 9);
    });

    // Player 1's marker keys on the owner, not on facing or draw order: alone, it is the ring.
    const alone = createProjectileRenderable([mirror()[0]]);
    alone.update(frameOf(flying));
    const [ring] = markersOf(alone);
    expect(markersOf(alone)).toHaveLength(1);
    expect(shape(ring!)).toEqual(shape(markers[0]!));
    expect(ring!.tint).toBe(0xffa040);
    // Player 2 alone: the diamond.
    const second = createProjectileRenderable([undefined, mirror()[1]]);
    second.update(frameOf(flying));
    expect(shape(markersOf(second)[0]!)).toEqual(shape(markers[1]!));
    alone.destroy();
    second.destroy();

    // None visible without projectiles; reused, not recreated, for the same snapshot again.
    renderable.update(frameOf(STATES[10]!));
    expect(visible(renderable)).toHaveLength(0);
    const children = [...renderable.container.children];
    renderable.update(frameOf(flying));
    expect(renderable.container.children).toEqual(children);
    expect(markersOf(renderable)).toEqual(markers);
    renderable.destroy();
    expect(markers.every((marker) => marker.destroyed)).toBe(true);
    expect(art.destroyed).toBe(false);
  });

  it('destroy() destroys its container and every disc; again, and update after, are no-ops', () => {
    const renderable = createProjectileRenderable();
    renderable.update(frameOf(STATES[20]!));
    const { container } = renderable;
    const discs = [...container.children];
    expect(discs).toHaveLength(2);
    renderable.destroy();
    expect(container.destroyed).toBe(true);
    expect(discs.every((disc) => disc.destroyed)).toBe(true);
    renderable.destroy();
    renderable.update(frameOf(STATES[20]!));
    expect(container.destroyed).toBe(true);
  });
});
