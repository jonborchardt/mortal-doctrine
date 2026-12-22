import { DEFAULT_MOVEMENT_PARAMETERS } from '@mortal-doctrine/movement';
import { InputBit } from '@mortal-doctrine/sim-core';
import { createInitialState, step, type SimulationState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  blendFighterX,
  defaultView,
  parseTextureManifest,
  placeholderFighterRect,
  worldToScreen,
} from '../src/index';

describe('default view', () => {
  it.each([
    [960, 540, 1, 460],
    [640, 360, 2 / 3, 360 - 80 * (2 / 3)],
    [1280, 720, 4 / 3, 720 - 80 * (4 / 3)],
  ])('frames %ix%i at scale %f with the ground line at y %f', (width, height, scale, ground) => {
    const view = defaultView(width, height);
    expect(view.scale).toBeCloseTo(scale, 9);
    const origin = worldToScreen(view, 0, 0);
    expect(origin.x).toBe(0);
    expect(origin.y).toBeCloseTo(ground, 9);
    const right = worldToScreen(view, 96000, 0);
    expect(right.x).toBeCloseTo(width, 9);
  });

  it('maps sub-units y-up to logical pixels y-down', () => {
    const view = defaultView(640, 360);
    const ground = worldToScreen(view, 48000, 0);
    expect(ground.x).toBeCloseTo(320, 9);
    expect(ground.y).toBeCloseTo(306.67, 2);
    const above = worldToScreen(view, 48000, 10000);
    expect(above.x).toBeCloseTo(320, 9);
    expect(above.y).toBeCloseTo(240, 9);
    expect(worldToScreen(defaultView(960, 540), 24000, 7000)).toEqual({ x: 240, y: 390 });
  });

  it('uses a custom view as given (the camera hook)', () => {
    const view = { scale: 2, originX: -100, originY: 500 };
    expect(worldToScreen(view, 10000, 5000)).toEqual({ x: 100, y: 400 });
  });
});

describe('blendFighterX', () => {
  const at = (frame: number, x0: number): SimulationState => {
    const initial = createInitialState();
    return {
      ...initial,
      frame,
      fighters: [{ ...initial.fighters[0], x: x0 }, initial.fighters[1]],
    };
  };

  it('lerps x between a snapshot one frame behind and the current one', () => {
    expect(blendFighterX(at(4, 1000), at(5, 1400), 0, 0)).toBe(1000);
    expect(blendFighterX(at(4, 1000), at(5, 1400), 0, 0.25)).toBe(1100);
    expect(blendFighterX(at(4, 1000), at(5, 1400), 0, 0.999)).toBeCloseTo(1399.6, 6);
    const real = createInitialState();
    const next = step(real, [0, 0]).state;
    expect(blendFighterX(real, next, 1, 0.5)).toBe(next.fighters[1].x);
  });

  it('snaps to current x without a previous snapshot or when it is not exactly one frame behind', () => {
    expect(blendFighterX(undefined, at(5, 1400), 0, 0.5)).toBe(1400);
    expect(blendFighterX(at(3, 1000), at(5, 1400), 0, 0.5)).toBe(1400);
    expect(blendFighterX(at(50, 1000), at(0, 1400), 0, 0.5)).toBe(1400);
    expect(blendFighterX(at(5, 1000), at(5, 1400), 0, 0.5)).toBe(1400);
  });
});

describe('placeholderFighterRect', () => {
  const view = defaultView(960, 540);
  const withFighter = (
    state: SimulationState,
    changes: Partial<SimulationState['fighters'][0]>,
  ): SimulationState => ({
    ...state,
    fighters: [{ ...state.fighters[0], ...changes }, state.fighters[1]],
  });

  it('draws a grounded standing fighter as its standing pushbox on the ground line', () => {
    const state = createInitialState();
    expect(placeholderFighterRect(view, state, 0)).toEqual({
      x: 240,
      y: 460,
      width: 60,
      height: 120,
    });
    expect(placeholderFighterRect(view, state, 1)).toEqual({
      x: 720,
      y: 460,
      width: 60,
      height: 120,
    });
  });

  it('draws a crouching fighter at the crouching pushbox size, still on the ground line', () => {
    const crouching = withFighter(createInitialState(), { crouching: true });
    expect(placeholderFighterRect(view, crouching, 0)).toEqual({
      x: 240,
      y: 460,
      width: 60,
      height: 70,
    });
    // The same through `step` with down held.
    const stepped = step(createInitialState(), [InputBit.DOWN, 0]).state;
    expect(stepped.fighters[0].crouching).toBe(true);
    expect(placeholderFighterRect(view, stepped, 0)).toEqual({
      x: 240,
      y: 460,
      width: 60,
      height: 70,
    });
  });

  it('draws an airborne fighter at the airborne pushbox size with its feet at its y', () => {
    const airborne = withFighter(createInitialState(), { grounded: false, y: 5000 });
    expect(placeholderFighterRect(view, airborne, 0)).toEqual({
      x: 240,
      y: 410,
      width: 40,
      height: 80,
    });
    // One tick after a jump through `step`: y is the jump velocity, above the ground line.
    const jumped = step(createInitialState(), [InputBit.UP, 0]).state;
    const fighter = jumped.fighters[0];
    expect(fighter.grounded).toBe(false);
    expect(fighter.y).toBeGreaterThan(0);
    const rect = placeholderFighterRect(view, jumped, 0);
    expect(rect).toEqual({
      x: 240,
      y: worldToScreen(view, fighter.x, fighter.y).y,
      width: 40,
      height: 80,
    });
    expect(rect.y).toBeLessThan(460);
  });

  it('honours non-default pushboxes and a non-default view', () => {
    const params = {
      ...DEFAULT_MOVEMENT_PARAMETERS,
      pushboxes: {
        standing: { width: 8000, height: 15000 },
        crouching: { width: 9000, height: 6000 },
        airborne: { width: 5000, height: 10000 },
      },
    };
    const state = createInitialState({ movement: [params, DEFAULT_MOVEMENT_PARAMETERS] });
    const camera = { scale: 2, originX: -100, originY: 500 };
    expect(placeholderFighterRect(camera, state, 0)).toEqual({
      x: 380,
      y: 500,
      width: 160,
      height: 300,
    });
    expect(placeholderFighterRect(camera, withFighter(state, { crouching: true }), 0)).toEqual({
      x: 380,
      y: 500,
      width: 180,
      height: 120,
    });
    expect(
      placeholderFighterRect(camera, withFighter(state, { grounded: false, y: 3000 }), 0),
    ).toEqual({ x: 380, y: 440, width: 100, height: 200 });
    // Player two keeps the default pushbox.
    expect(placeholderFighterRect(camera, state, 1)).toMatchObject({ width: 120, height: 240 });
  });

  it('uses the blended x when given a previous snapshot and alpha', () => {
    const previous = createInitialState();
    const current = step(previous, [InputBit.RIGHT, 0]).state;
    const rect = placeholderFighterRect(view, current, 0, previous, 0.5);
    expect(rect.x).toBe(worldToScreen(view, blendFighterX(previous, current, 0, 0.5), 0).x);
    expect(rect.x).toBe(242);
  });
});

describe('parseTextureManifest', () => {
  const MANIFEST_URL = 'https://example.test/characters/monk/assets/manifest.json';
  const parse = (json: unknown) => () => parseTextureManifest(json, MANIFEST_URL);

  it('accepts the convention example and resolves paths relative to the manifest URL', () => {
    expect(
      parseTextureManifest(
        { schemaVersion: 1, textures: { 'robe-torso': 'textures/robe-torso@2x.png' } },
        MANIFEST_URL,
      ),
    ).toEqual({
      'robe-torso': 'https://example.test/characters/monk/assets/textures/robe-torso@2x.png',
    });
    expect(parse({ schemaVersion: 1, textures: {} })()).toEqual({});
  });

  it('rejects an unknown schemaVersion', () => {
    expect(parse({ schemaVersion: 2, textures: {} })).toThrow(/schemaVersion 2/);
    expect(parse({ textures: {} })).toThrow(/schemaVersion undefined/);
  });

  it.each([
    ['a .. segment', 'textures/../secret@2x.png', /textures\.hero: must not contain "\.\."/],
    ['an encoded .. segment', 'textures/%2E%2e/secret@2x.png', /textures\.hero: must not contain/],
    [
      'a half-encoded .. segment',
      'textures/.%2e/secret@2x.png',
      /textures\.hero: must not contain/,
    ],
    ['a backslash', 'textures\\hero@2x.png', /textures\.hero: must use forward slashes/],
    ['an absolute path', '/textures/hero@2x.png', /textures\.hero: must be relative/],
    ['an absolute URL', 'https://cdn.test/hero@2x.png', /textures\.hero: must be relative/],
    ['an empty path', '', /textures\.hero:/],
  ])('rejects %s, naming the texture id', (_, path, error) => {
    expect(parse({ schemaVersion: 1, textures: { hero: path } })).toThrow(error);
  });

  // The URL parser drops these characters, so the validated string must not contain them.
  it.each([
    ' /abs.png',
    ' https://evil.example/x.png',
    '\n//evil.example/x.png',
    '\u0000/abs.png',
    'ht\ttps://evil.example/x.png',
    ' ../secret.png',
    '.\t./secret.png',
    'x.png ',
    'x.png\n',
  ])('rejects a path the URL parser would alter (%j), naming the texture id', (path) => {
    expect(parse({ schemaVersion: 1, textures: { hero: path } })).toThrow(
      /^Invalid asset manifest .*textures\.hero: must not contain control characters/,
    );
  });

  it('accepts an interior space', () => {
    expect(parse({ schemaVersion: 1, textures: { hero: 'a b.png' } })()).toEqual({
      hero: 'https://example.test/characters/monk/assets/a%20b.png',
    });
  });

  it.each([
    ['textures missing', { schemaVersion: 1 }, /textures:/],
    ['textures not an object', { schemaVersion: 1, textures: [] }, /textures:/],
    ['a non-string path', { schemaVersion: 1, textures: { hero: 3 } }, /textures\.hero:/],
    ['an unknown field', { schemaVersion: 1, textures: {}, atlas: 'x' }, /atlas/],
    ['not an object', 'manifest', /schemaVersion/],
  ])('rejects malformed JSON shape (%s), naming the field', (_, json, error) => {
    expect(parse(json)).toThrow(error);
  });
});
