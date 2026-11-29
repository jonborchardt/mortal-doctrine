// Public test fixtures (`@mortal-doctrine/combat/testing`). Placeholder commands and moves only,
// never a character's. For tests and labs; production code must not import this entry point.
import type { CommandDefinition } from '@mortal-doctrine/commands';
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import type { FighterBoxes, FighterCombatData, Move } from './combat';

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3 } = InputBit;

const press = (id: string, button: 'A1' | 'A2' | 'A3'): CommandDefinition => ({
  id,
  trigger: { buttons: [button], edge: 'press', chordWindow: 0 },
  maxFrames: 1,
});

export const PUNCH = press('punch', 'A1');
export const KICK = press('kick', 'A2');
export const HEAVY = press('heavy', 'A3');
/** One-button press commands: A1 `punch`, A2 `kick`, A3 `heavy`. */
export const FIXTURE_COMMANDS: readonly CommandDefinition[] = [PUNCH, KICK, HEAVY];

/** Standing `punch`: 3 startup, 2 active, 4 recovery (9 frames). */
export const JAB: Move = {
  id: 'jab',
  command: 'punch',
  stance: 'standing',
  startup: 3,
  active: 2,
  recovery: 4,
  hitboxes: [{ from: 3, to: 4, boxes: [{ x: 3000, y: 8000, width: 5000, height: 2000 }] }],
  hurtboxes: [],
};

/** Standing `kick` with no startup: 0 / 3 / 2 (5 frames). */
export const FLICK: Move = {
  id: 'flick',
  command: 'kick',
  stance: 'standing',
  startup: 0,
  active: 3,
  recovery: 2,
  hitboxes: [{ from: 0, to: 2, boxes: [{ x: 3000, y: 6000, width: 3000, height: 2000 }] }],
  hurtboxes: [],
};

/**
 * Standing `heavy`: 2 / 5 / 3 (10 frames). Two hitbox ranges with a gap on frame 4 (the second
 * has two boxes) and two hurtbox overrides (frames 1–4 one box, frame 8 none).
 */
export const TWO_HIT: Move = {
  id: 'two-hit',
  command: 'heavy',
  stance: 'standing',
  startup: 2,
  active: 5,
  recovery: 3,
  hitboxes: [
    { from: 2, to: 3, boxes: [{ x: 3000, y: 9000, width: 4000, height: 2000 }] },
    {
      from: 5,
      to: 6,
      boxes: [
        { x: 3000, y: 5000, width: 6000, height: 3000 },
        { x: -1000, y: 12_000, width: 2000, height: 1500 },
      ],
    },
  ],
  hurtboxes: [
    { from: 1, to: 4, boxes: [{ x: -1500, y: 0, width: 6500, height: 11_000 }] },
    { from: 8, to: 8, boxes: [] },
  ],
};

/** Crouching `punch` (the same command as `JAB`): 5 / 3 / 8 (16 frames). */
export const SWEEP: Move = {
  id: 'sweep',
  command: 'punch',
  stance: 'crouching',
  startup: 5,
  active: 3,
  recovery: 8,
  hitboxes: [{ from: 5, to: 7, boxes: [{ x: 3000, y: 0, width: 7000, height: 2500 }] }],
  hurtboxes: [{ from: 5, to: 7, boxes: [{ x: -3000, y: 0, width: 9000, height: 5000 }] }],
};

/** Airborne `kick`, longer than any fixture jump (60 frames), so it always ends by landing. */
export const AIR_KICK: Move = {
  id: 'air-kick',
  command: 'kick',
  stance: 'airborne',
  startup: 4,
  active: 6,
  recovery: 50,
  hitboxes: [{ from: 4, to: 9, boxes: [{ x: 1000, y: -1500, width: 4500, height: 3000 }] }],
  hurtboxes: [],
};

/** Airborne `punch`, short enough (6 frames) to complete in the air. */
export const AIR_JAB: Move = {
  id: 'air-jab',
  command: 'punch',
  stance: 'airborne',
  startup: 2,
  active: 2,
  recovery: 2,
  hitboxes: [{ from: 2, to: 3, boxes: [{ x: 2000, y: 4000, width: 4000, height: 2000 }] }],
  hurtboxes: [],
};

/** Every fixture move; the default hurtboxes are deliberately not centred on the origin. */
export const FIXTURE_COMBAT_DATA: FighterCombatData = {
  moves: [JAB, FLICK, TWO_HIT, SWEEP, AIR_KICK, AIR_JAB],
  hurtboxes: {
    standing: [{ x: -2000, y: 0, width: 5000, height: 12_000 }],
    crouching: [{ x: -2500, y: 0, width: 6000, height: 7000 }],
    airborne: [{ x: -1500, y: 1000, width: 4000, height: 8000 }],
  },
};

export interface CombatScenario {
  /** The move's id. */
  readonly id: string;
  readonly name: string;
  readonly move: Move;
  /** The frame the move's command fires on (the `move-start` frame). */
  readonly start: number;
  readonly inputs: (frame: number) => FrameInputs;
}

const solo =
  (frameFor: (frame: number) => InputFrame) =>
  (frame: number): FrameInputs => [frameFor(frame), 0];

const scenario = (
  move: Move,
  name: string,
  start: number,
  frameFor: (frame: number) => InputFrame,
): CombatScenario => ({ id: move.id, name, move, start, inputs: solo(frameFor) });

/** A narrow arena for the Combat Lab, so both fighters and their boxes fill the view. */
export const COMBAT_LAB_ARENA = { width: 40_000 } as const;

/**
 * One scripted start per fixture move for player 1 (`FIXTURE_COMMANDS`, `FIXTURE_COMBAT_DATA`):
 * the command fires on frame `start`, so the state after `start + k + 1` ticks shows move frame
 * `k`. Player 2 stands still.
 */
export const COMBAT_SCENARIOS: readonly CombatScenario[] = [
  scenario(JAB, 'Jab (standing, 3 / 2 / 4)', 2, (f) => (f === 2 ? A1 : 0)),
  scenario(FLICK, 'Flick (standing, 0 / 3 / 2)', 2, (f) => (f === 2 ? A2 : 0)),
  scenario(TWO_HIT, 'Two-hit (standing, 2 / 5 / 3)', 2, (f) => (f === 2 ? A3 : 0)),
  scenario(SWEEP, 'Sweep (crouching, 5 / 3 / 8)', 2, (f) =>
    f === 2 ? DOWN | A1 : f < 18 ? DOWN : 0,
  ),
  scenario(AIR_KICK, 'Air kick (airborne, 4 / 6 / 50, ends on landing)', 10, (f) =>
    f === 0 ? UP : f === 10 ? A2 : 0,
  ),
  scenario(AIR_JAB, 'Air jab (airborne, 2 / 2 / 2)', 10, (f) => (f === 0 ? UP : f === 10 ? A1 : 0)),
];

/** One player's 240-frame loop: walks, every fixture move in every stance, and two jumps. */
function cycleFrame(frame: number): InputFrame {
  const c = frame % 240;
  if (c < 20) return RIGHT;
  if (c === 25) return A1; // jab
  if (c >= 40 && c < 75) return c === 50 ? DOWN | A1 : DOWN; // sweep
  if (c === 80 || c === 130) return UP;
  if (c === 90) return A2; // air kick, ends on landing
  if (c === 135) return A1; // air jab, completes in the air
  if (c === 180) return A3; // two-hit
  if (c === 200) return A2; // flick
  if (c >= 210 && c < 230) return LEFT;
  return 0;
}

/**
 * Repeating script for long runs: player 0 plays the loop, player 1 the same loop 97 frames
 * ahead with left and right swapped.
 */
export function combatCycleScript(frame: number): FrameInputs {
  const other = cycleFrame(frame + 97);
  const swapped = (other & LEFT ? RIGHT : 0) | (other & RIGHT ? LEFT : 0);
  return [cycleFrame(frame), (other & ~(LEFT | RIGHT)) | swapped];
}

/** `combatBoxes` output mirrored in an arena of `width`: `x → width − x − box width`. */
export function mirrorBoxes(
  boxes: readonly [FighterBoxes, FighterBoxes],
  width: number,
): [FighterBoxes, FighterBoxes] {
  const mirror = (list: FighterBoxes['hurtboxes']) =>
    list.map((box) => ({ ...box, x: width - box.x - box.width }));
  const flip = (own: FighterBoxes): FighterBoxes => ({
    hurtboxes: mirror(own.hurtboxes),
    hitboxes: mirror(own.hitboxes),
  });
  return [flip(boxes[0]), flip(boxes[1])];
}
