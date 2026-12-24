// The combat debug overlay: box placement tables through the view, and the renderable's toggle
// and release.
import type { Graphics } from 'pixi.js';
import { combatBoxes } from '@mortal-doctrine/combat';
import {
  FIXTURE_COMBAT_DATA,
  FIXTURE_COMMANDS,
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_THROW,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { pushboxOf } from '@mortal-doctrine/movement';
import { worldToScreen, type RenderFrame, type View } from '@mortal-doctrine/renderer';
import { InputBit, SUBUNITS_PER_UNIT, type FrameInputs } from '@mortal-doctrine/sim-core';
import { createInitialState, step, type SimulationState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { BOX_COLOURS, createBoxOverlay, screenBoxes, type ScreenBox } from '../src/index';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  MOVE_SET_OVERHEAD,
  MOVE_SET_THROW,
);
const COMMANDS = moveSetCommands(FIGHTER);

const { UP, DOWN, RIGHT, LEFT, A2, A3, A5 } = InputBit;

/** The one Node API this file uses; the package is typed without Node's types. */
interface NodeFs {
  readFileSync(this: void, path: URL, encoding: 'utf8'): string;
}
const { readFileSync } = (
  globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): NodeFs } }
).process.getBuiltinModule('node:fs');
// 2 px per world unit, world origin at screen (100, 500).
const VIEW: View = { scale: 2, originX: 100, originY: 500 };

/** The fixture combat match after `ticks` ticks of `script`. */
function after(ticks: number, script: (frame: number) => FrameInputs): SimulationState {
  let state = createInitialState({
    commands: FIXTURE_COMMANDS,
    combat: [FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA],
  });
  for (let i = 0; i < ticks; i++) state = step(state, script(state.frame)).state;
  return state;
}
const idle = (): FrameInputs => [0, 0];

const box = (
  kind: ScreenBox['kind'],
  player: 0 | 1,
  x: number,
  y: number,
  width: number,
  height: number,
): ScreenBox => ({ kind, player, x, y, width, height });

// Player 0 at x 24000 faces right (1), player 1 at 72000 faces left (-1).
const STANDING = after(0, idle);
const CROUCHING = after(2, () => [DOWN, DOWN]);
const AIRBORNE = after(10, (frame) => (frame === 0 ? [UP, UP] : [0, 0]));
// TWO_HIT pressed on frame 2, shown on move frame 2: its first hitbox and its hurtbox override.
const TWO_HIT = after(5, (frame) => (frame === 2 ? [A3, A3] : [0, 0]));

const CASES: readonly { name: string; state: SimulationState; boxes: ScreenBox[] }[] = [
  {
    name: 'standing',
    state: STANDING,
    boxes: [
      box('pushbox', 0, 520, 260, 120, 240),
      box('hurtbox', 0, 540, 260, 100, 240),
      box('pushbox', 1, 1480, 260, 120, 240),
      box('hurtbox', 1, 1480, 260, 100, 240),
    ],
  },
  {
    name: 'crouching',
    state: CROUCHING,
    boxes: [
      box('pushbox', 0, 520, 360, 120, 140),
      box('hurtbox', 0, 530, 360, 120, 140),
      box('pushbox', 1, 1480, 360, 120, 140),
      box('hurtbox', 1, 1470, 360, 120, 140),
    ],
  },
  {
    name: 'airborne (y 15000)',
    state: AIRBORNE,
    boxes: [
      box('pushbox', 0, 540, 40, 80, 160),
      box('hurtbox', 0, 550, 20, 80, 160),
      box('pushbox', 1, 1500, 40, 80, 160),
      box('hurtbox', 1, 1490, 20, 80, 160),
    ],
  },
  {
    name: 'two-hit, move frame 2',
    state: TWO_HIT,
    boxes: [
      box('pushbox', 0, 520, 260, 120, 240),
      box('hurtbox', 0, 550, 280, 130, 220),
      box('hitbox', 0, 640, 280, 80, 40),
      box('pushbox', 1, 1480, 260, 120, 240),
      box('hurtbox', 1, 1440, 280, 130, 220),
      box('hitbox', 1, 1400, 280, 80, 40),
    ],
  },
];

describe('screenBoxes', () => {
  it('the fixtures are in the stances and the move they are named for', () => {
    const stance = ({ fighters }: SimulationState) =>
      fighters.map(({ facing, grounded, crouching, y }) => ({ facing, grounded, crouching, y }));
    expect(stance(STANDING)).toEqual([
      { facing: 1, grounded: true, crouching: false, y: 0 },
      { facing: -1, grounded: true, crouching: false, y: 0 },
    ]);
    expect(stance(CROUCHING).map(({ crouching }) => crouching)).toEqual([true, true]);
    expect(stance(AIRBORNE).map(({ grounded, y }) => ({ grounded, y }))).toEqual([
      { grounded: false, y: 15_000 },
      { grounded: false, y: 15_000 },
    ]);
    expect(TWO_HIT.combat.map(({ action }) => action)).toMatchObject([
      { kind: 'move', move: 'two-hit', frame: 2 },
      { kind: 'move', move: 'two-hit', frame: 2 },
    ]);
  });

  it.each(CASES)('$name: every box of both players on screen', ({ state, boxes }) => {
    expect(screenBoxes(state, VIEW)).toEqual(boxes);
  });

  it('draws the proximity box of a move while it projects, under the hurtboxes', () => {
    // Both players start the move set's overhead (12 startup + 3 active) on frame 0.
    let state = createInitialState({
      commands: COMMANDS,
      combat: [FIGHTER, FIGHTER],
    });
    const kinds = () => screenBoxes(state, VIEW).map(({ kind, player }) => `${kind} ${player}`);
    expect(kinds()).toEqual(['pushbox 0', 'hurtbox 0', 'pushbox 1', 'hurtbox 1']);
    const proximity = () => screenBoxes(state, VIEW).filter(({ kind }) => kind === 'proximity');
    for (let frame = 0; frame <= 14; frame++) {
      state = step(state, frame === 0 ? [A2, A2] : [0, 0]).state;
      expect(state.combat[0].action).toMatchObject({ move: 'overhead', frame });
      // 16000 × 17500 sub-units in front of each fighter: 320 × 350 px, mirrored for player 1.
      expect(proximity(), `move frame ${frame}`).toEqual([
        box('proximity', 0, 580, 150, 320, 350),
        box('proximity', 1, 1220, 150, 320, 350),
      ]);
    }
    expect(kinds().slice(0, 4)).toEqual(['pushbox 0', 'proximity 0', 'hurtbox 0', 'hitbox 0']);
    // The first recovery frame: no box any more.
    state = step(state, [0, 0]).state;
    expect(state.combat[0].action).toMatchObject({ move: 'overhead', frame: 15 });
    expect(proximity()).toEqual([]);
    // A move without a proximity box never has one.
    state = createInitialState({
      commands: COMMANDS,
      combat: [FIGHTER, FIGHTER],
    });
    state = step(state, [A3, A3]).state;
    expect(state.combat[0].action).toMatchObject({ move: 'heavy', frame: 0 });
    expect(proximity()).toEqual([]);
  });

  it('draws the throw box of a throw on its active frames, on top, in its own colour', () => {
    // Both players start the move set's throw (3 startup + 2 active) on frame 0, far apart.
    let state = createInitialState({
      commands: COMMANDS,
      combat: [FIGHTER, FIGHTER],
    });
    const throwBoxes = () => screenBoxes(state, VIEW).filter(({ kind }) => kind === 'throw');
    for (let frame = 0; frame <= 5; frame++) {
      state = step(state, frame === 0 ? [A5, A5] : [0, 0]).state;
      expect(state.combat[0].action).toMatchObject({ move: 'throw', frame });
      // 5000 × 6000 sub-units from 1000 in front and 5000 up: 100 × 120 px, mirrored for player 1.
      expect(throwBoxes(), `move frame ${frame}`).toEqual(
        frame === 3 || frame === 4
          ? [box('throw', 0, 600, 280, 100, 120), box('throw', 1, 1420, 280, 100, 120)]
          : [],
      );
      if (frame === 3) {
        const kinds = screenBoxes(state, VIEW).map(({ kind, player }) => `${kind} ${player}`);
        expect(kinds).toEqual([
          'pushbox 0',
          'hurtbox 0',
          'throw 0',
          'pushbox 1',
          'hurtbox 1',
          'throw 1',
        ]);
      }
    }
    expect(BOX_COLOURS.throw).toBe('#ff9cf0');
    const others = Object.entries(BOX_COLOURS).filter(([kind]) => kind !== 'throw');
    expect(others.map(([, colour]) => colour)).not.toContain(BOX_COLOURS.throw);
  });

  it('draws the throw box that connected on the connect tick, and none after it', () => {
    // Player 0 at 40000 throws player 1 at 47000 (in reach); it connects on move frame 3.
    const initial = createInitialState({ commands: COMMANDS, combat: [FIGHTER, FIGHTER] });
    const [p0, p1] = initial.fighters;
    let state: SimulationState = {
      ...initial,
      fighters: [
        { ...p0, x: 40_000 },
        { ...p1, x: 47_000 },
      ],
    };
    let connected = false;
    while (!connected && state.frame < 10) {
      const result = step(state, state.frame === 0 ? [A5, 0] : [0, 0]);
      state = result.state;
      connected = result.events.some((event) => event.type === 'throw');
    }
    expect(connected).toBe(true);
    expect(state.combat[0].action).toMatchObject({ kind: 'throw', frame: 0 });
    // 41000..46000 × 5000..11000 sub-units: one box, after player 0's hurtbox.
    expect(screenBoxes(state, VIEW).filter(({ kind }) => kind === 'throw')).toEqual([
      box('throw', 0, 920, 280, 100, 120),
    ]);
    // The thrown player 1 has no hurtbox.
    expect(screenBoxes(state, VIEW).map(({ kind, player }) => `${kind} ${player}`)).toEqual([
      'pushbox 0',
      'hurtbox 0',
      'throw 0',
      'pushbox 1',
    ]);
    state = step(state, [0, 0]).state;
    expect(state.combat[0].action).toMatchObject({ kind: 'throw', frame: 1 });
    expect(screenBoxes(state, VIEW).filter(({ kind }) => kind === 'throw')).toEqual([]);
  });

  it("draws each projectile's hitbox for its owner, as a hitbox, last", () => {
    // Player 0 throws the fireball from frame 0 (it spawns on 15), player 1 from frame 5 (on 20).
    const motion = (forward: number) => [DOWN, DOWN | forward, forward, forward | A3];
    let state = createInitialState({
      commands: COMMANDS,
      combat: [FIGHTER, FIGHTER],
    });
    for (let frame = 0; frame < 24; frame++) {
      state = step(state, [motion(RIGHT)[frame] ?? 0, motion(LEFT)[frame - 5] ?? 0]).state;
    }
    const [p0, p1] = state.combat.map(({ projectiles }) => projectiles?.[0]);
    expect(p0).toMatchObject({ age: 8, facing: 1 });
    expect(p1).toMatchObject({ age: 3, facing: -1 });
    const boxes = screenBoxes(state, VIEW);
    // 3000 × 3000 around the projectile (x ± 1500, 8500..11500 up): 60 × 60 px, top at y 270.
    const at = (x: number, player: 0 | 1) =>
      box('hitbox', player, 100 + (x - 1500) / 50, 270, 60, 60);
    expect(boxes.filter(({ player }) => player === 0).at(-1)).toEqual(at(p0!.x, 0));
    expect(boxes.at(-1)).toEqual(at(p1!.x, 1));
    expect(boxes.filter(({ kind }) => kind === 'hitbox')).toHaveLength(2);
  });

  it.each([
    { scale: 1.5, originX: -300, originY: 420 },
    { scale: 0.75, originX: 250, originY: 610 },
  ])('pans and zooms with the view %o', (view) => {
    const combat = combatBoxes(TWO_HIT.combat, TWO_HIT.fighters);
    const world = ([0, 1] as const).flatMap((player) => {
      const fighter = TWO_HIT.fighters[player];
      const { width, height } = pushboxOf(fighter);
      return [
        { x: fighter.x - width / 2, y: fighter.y, width, height },
        ...combat[player].hurtboxes,
        ...combat[player].hitboxes,
      ];
    });
    const actual = screenBoxes(TWO_HIT, view);
    expect(actual).toHaveLength(6);
    actual.forEach((screen, index) => {
      const { x, y, width, height } = world[index]!;
      // Top-left: the left edge and the top edge, `y + height` (world y is up).
      const corner = worldToScreen(view, x, y + height);
      expect(screen.x).toBeCloseTo(corner.x, 9);
      expect(screen.y).toBeCloseTo(corner.y, 9);
      expect(screen.width).toBeCloseTo((width / SUBUNITS_PER_UNIT) * view.scale, 9);
      expect(screen.height).toBeCloseTo((height / SUBUNITS_PER_UNIT) * view.scale, 9);
    });
  });

  it('default combat data gives exactly the two pushboxes', () => {
    expect(screenBoxes(createInitialState(), VIEW)).toEqual([
      box('pushbox', 0, 520, 260, 120, 240),
      box('pushbox', 1, 1480, 260, 120, 240),
    ]);
  });

  it('the transform module imports nothing from pixi.js', () => {
    const source = readFileSync(new URL('../src/boxes.ts', import.meta.url), 'utf8');
    const imports = [...source.matchAll(/from '([^']+)'/g)].map(([, specifier]) => specifier);
    expect(imports).toContain('@mortal-doctrine/combat');
    expect(imports).not.toContain('pixi.js');
  });
});

describe('createBoxOverlay', () => {
  const frame: RenderFrame = {
    state: TWO_HIT,
    previous: undefined,
    alpha: 0,
    events: [],
    view: VIEW,
  };
  /** Bounds of what the overlay drew; empty when nothing was. */
  const bounds = (overlay: ReturnType<typeof createBoxOverlay>) =>
    (overlay.container as Graphics).bounds;

  it('is on the overlay layer, hidden by default, and toggles one container', () => {
    const overlay = createBoxOverlay();
    const { container } = overlay;
    expect(overlay.layer).toBe('overlay');
    expect(overlay.visible).toBe(false);
    overlay.update(frame);
    expect(container.visible).toBe(false);
    expect(bounds(overlay).width).toBe(0);

    overlay.visible = true;
    overlay.update(frame);
    expect(container.visible).toBe(true);
    // From the leftmost box (player 0's pushbox, x 520) to the rightmost edge (player 1's
    // pushbox, 1480 + 120), widened by half the 7 px casing on each side: every box is cased, so
    // the casing of the outermost boxes is the outermost thing drawn.
    expect(bounds(overlay).minX).toBeCloseTo(520 - 3.5, 6);
    expect(bounds(overlay).maxX).toBeCloseTo(1600 + 3.5, 6);

    overlay.visible = false;
    overlay.update(frame);
    expect(container.visible).toBe(false);
    overlay.visible = true;
    overlay.update(frame);
    expect(overlay.container).toBe(container);
    expect(container.visible).toBe(true);
  });

  it('draws a dark casing stroke for every box, then every coloured stroke on top', () => {
    // Both players on the move set's throw, move frame 3 (its first active frame).
    let state = createInitialState({
      commands: COMMANDS,
      combat: [FIGHTER, FIGHTER],
    });
    for (let tick = 0; tick <= 3; tick++) state = step(state, tick === 0 ? [A5, A5] : [0, 0]).state;
    expect(state.combat[0].action).toMatchObject({ move: 'throw', frame: 3 });

    const hex = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`;
    /** Every stroke the overlay drew, in order: its rectangle, width and colour. */
    const strokes = (drawn: SimulationState) => {
      const overlay = createBoxOverlay();
      overlay.visible = true;
      overlay.update({ ...frame, state: drawn });
      const { instructions } = (overlay.container as Graphics).context;
      overlay.destroy();
      return instructions.map((instruction) => {
        if (instruction.action !== 'stroke') throw new Error(`drew a ${instruction.action}`);
        const { path, style } = instruction.data;
        // Pixi starts every path after the first with a `moveTo`; the shape is the one rectangle.
        const shapes = path.instructions.filter(({ action }) => action !== 'moveTo');
        expect(shapes.map(({ action }) => action)).toEqual(['rect']);
        const [x, y, width, height] = shapes[0]!.data as number[];
        expect(style.alpha).toBe(1);
        return { rect: { x, y, width, height }, width: style.width, colour: hex(style.color) };
      });
    };
    const rect = ({ x, y, width, height }: ScreenBox) => ({ x, y, width, height });

    /** N casings in `screenBoxes` order, then the N coloured strokes of the same rectangles. */
    const expected = (drawn: SimulationState) => {
      const boxes = screenBoxes(drawn, VIEW);
      return [
        ...boxes.map((screen) => ({ rect: rect(screen), width: 7, colour: '#15131c' })),
        ...boxes.map((screen) => ({
          rect: rect(screen),
          width: 3,
          colour: BOX_COLOURS[screen.kind],
        })),
      ];
    };

    const drawn = strokes(state);
    expect(drawn).toEqual(expected(state));
    // Six boxes (two of them throw boxes): six casings, then six coloured strokes.
    expect(screenBoxes(state, VIEW)).toHaveLength(6);
    expect(drawn).toHaveLength(12);
    const casings = drawn.filter(({ colour }) => colour === '#15131c');
    expect(casings).toEqual(drawn.slice(0, 6));
    expect(drawn.filter(({ colour }) => colour === BOX_COLOURS.throw)).toHaveLength(2);

    // A frame without a throw box: the same two passes.
    expect(screenBoxes(TWO_HIT, VIEW).map(({ kind }) => kind)).not.toContain('throw');
    expect(strokes(TWO_HIT)).toEqual(expected(TWO_HIT));
    expect(strokes(TWO_HIT)).toHaveLength(2 * screenBoxes(TWO_HIT, VIEW).length);

    // WCAG 2.x contrast of the casing against every line colour and against the mid-block prop.
    const luminance = (colour: string) => {
      const [r, g, b] = [1, 3, 5].map((at) => {
        const channel = parseInt(colour.slice(at, at + 2), 16) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contrast = (a: string, b: string) => {
      const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
      return (high! + 0.05) / (low! + 0.05);
    };
    const casing = casings[0]!.colour;
    expect(contrast(casing, '#3c966e')).toBeGreaterThanOrEqual(3);
    const kinds = Object.keys(BOX_COLOURS) as ScreenBox['kind'][];
    expect(kinds).toEqual(['pushbox', 'proximity', 'hurtbox', 'hitbox', 'throw']);
    for (const kind of kinds) {
      expect(contrast(casing, BOX_COLOURS[kind]), kind).toBeGreaterThanOrEqual(3);
      // The defect the casing answers: each line alone on the mid-block.
      expect(contrast(BOX_COLOURS[kind], '#3c966e'), kind).toBeLessThan(3);
    }
  });

  it('destroy() destroys its container, the only Pixi object it creates; again is a no-op', () => {
    const overlay = createBoxOverlay();
    overlay.visible = true;
    overlay.update(frame);
    const { container } = overlay;
    expect(container.children).toEqual([]);
    overlay.destroy();
    expect(container.destroyed).toBe(true);
    overlay.destroy();
    overlay.visible = false;
    overlay.update(frame);
    expect(container.destroyed).toBe(true);
  });
});
