// Public test fixtures (`@mortal-doctrine/combat/testing`). Placeholder commands and moves only,
// never a character's. For tests and labs; production code must not import this entry point.
import type { CommandDefinition } from '@mortal-doctrine/commands';
import { mirror } from '@mortal-doctrine/commands/testing';
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import type { FighterBoxes, FighterCombatData, Move, WorldBox } from './combat';

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3, A4, A5 } = InputBit;

const press = (id: string, button: 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6'): CommandDefinition => ({
  id,
  trigger: { buttons: [button], edge: 'press', chordWindow: 0 },
  maxFrames: 1,
});

/** A hitbox's reaction fields: hitstop, hitstun, pushback speed and the launch velocity. */
const reaction = (hitstop: number, hitstun: number, pushback: number, vx: number, vy: number) => ({
  hitstop,
  hitstun,
  pushback,
  launch: { vx, vy },
});

/** A hitbox's block fields: guard level, blockstun, block pushback speed and chip damage. */
const guard = (
  level: 'high' | 'mid' | 'low',
  blockstun: number,
  blockPushback: number,
  chip: number,
) => ({
  level,
  blockstun,
  blockPushback,
  chip,
});

export const PUNCH = press('punch', 'A1');
export const KICK = press('kick', 'A2');
export const HEAVY = press('heavy', 'A3');
/** One-button press commands: A1 `punch`, A2 `kick`, A3 `heavy`. */
export const FIXTURE_COMMANDS: readonly CommandDefinition[] = [PUNCH, KICK, HEAVY];

/** Standing `punch`: 3 startup, 2 active, 4 recovery (9 frames); one group, 50 damage. */
export const JAB: Move = {
  id: 'jab',
  command: 'punch',
  stance: 'standing',
  startup: 3,
  active: 2,
  recovery: 4,
  cancels: [],
  hitboxes: [
    {
      from: 3,
      to: 4,
      boxes: [
        {
          x: 3000,
          y: 8000,
          width: 5000,
          height: 2000,
          group: 0,
          damage: 50,
          ...reaction(3, 8, 1000, 300, 800),
          ...guard('mid', 4, 800, 5),
        },
      ],
    },
  ],
  hurtboxes: [],
};

/** Standing `kick` with no startup: 0 / 3 / 2 (5 frames); one group, 30 damage. */
export const FLICK: Move = {
  id: 'flick',
  command: 'kick',
  stance: 'standing',
  startup: 0,
  active: 3,
  recovery: 2,
  cancels: [],
  hitboxes: [
    {
      from: 0,
      to: 2,
      boxes: [
        {
          x: 3000,
          y: 6000,
          width: 3000,
          height: 2000,
          group: 0,
          damage: 30,
          ...reaction(2, 3, 400, 200, 500),
          ...guard('mid', 2, 300, 0),
        },
      ],
    },
  ],
  hurtboxes: [],
};

/**
 * Standing `heavy`: 2 / 5 / 3 (10 frames). Two hitbox ranges with a gap on frame 4: group 0
 * (40 damage) on frames 2–3, group 1 on frames 5–6 with two boxes (60, then a 30 sourspot above
 * a standing hurtbox), so it hits at most twice. Two hurtbox overrides (frames 1–4 one box,
 * frame 8 none).
 */
export const TWO_HIT: Move = {
  id: 'two-hit',
  command: 'heavy',
  stance: 'standing',
  startup: 2,
  active: 5,
  recovery: 3,
  cancels: [],
  hitboxes: [
    {
      from: 2,
      to: 3,
      boxes: [
        {
          x: 3000,
          y: 9000,
          width: 4000,
          height: 2000,
          group: 0,
          damage: 40,
          ...reaction(2, 5, 800, 200, 600),
          ...guard('mid', 4, 600, 4),
        },
      ],
    },
    {
      from: 5,
      to: 6,
      boxes: [
        {
          x: 3000,
          y: 5000,
          width: 6000,
          height: 3000,
          group: 1,
          damage: 60,
          ...reaction(4, 12, 1600, 500, 1000),
          ...guard('mid', 6, 1200, 6),
        },
        {
          x: -1000,
          y: 12_000,
          width: 2000,
          height: 1500,
          group: 1,
          damage: 30,
          ...reaction(4, 9, 1000, 300, 700),
          ...guard('high', 5, 800, 3),
        },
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
  cancels: [],
  hitboxes: [
    {
      from: 5,
      to: 7,
      boxes: [
        {
          x: 3000,
          y: 0,
          width: 7000,
          height: 2500,
          group: 0,
          damage: 70,
          ...reaction(4, 14, 1200, 400, 1200),
          ...guard('low', 6, 1000, 7),
        },
      ],
    },
  ],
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
  cancels: [],
  hitboxes: [
    {
      from: 4,
      to: 9,
      boxes: [
        {
          x: 1000,
          y: -1500,
          width: 4500,
          height: 3000,
          group: 0,
          damage: 80,
          ...reaction(3, 10, 800, 400, 600),
          ...guard('high', 8, 600, 8),
        },
      ],
    },
  ],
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
  cancels: [],
  hitboxes: [
    {
      from: 2,
      to: 3,
      boxes: [
        {
          x: 2000,
          y: 4000,
          width: 4000,
          height: 2000,
          group: 0,
          damage: 40,
          ...reaction(2, 7, 600, 300, 900),
          ...guard('high', 5, 400, 4),
        },
      ],
    },
  ],
  hurtboxes: [],
};

/** Every fixture move; the default hurtboxes are deliberately not centred on the origin. */
export const FIXTURE_COMBAT_DATA: FighterCombatData = {
  maxHealth: 1000,
  buffer: 0,
  moves: [JAB, FLICK, TWO_HIT, SWEEP, AIR_KICK, AIR_JAB],
  hurtboxes: {
    standing: [{ x: -2000, y: 0, width: 5000, height: 12_000 }],
    crouching: [{ x: -2500, y: 0, width: 6000, height: 7000 }],
    airborne: [{ x: -1500, y: 1000, width: 4000, height: 8000 }],
  },
};

export interface CombatScenario {
  /** Unique; the move's id for the scenarios that start from the initial positions. */
  readonly id: string;
  readonly name: string;
  readonly move: Move;
  /** The frame the move's command fires on (the `move-start` frame). */
  readonly start: number;
  readonly inputs: (frame: number) => FrameInputs;
  /** Both fighters' commands and data, when not `FIXTURE_COMMANDS` / `FIXTURE_COMBAT_DATA`. */
  readonly commands?: readonly CommandDefinition[];
  readonly data?: FighterCombatData;
}

const solo =
  (frameFor: (frame: number) => InputFrame) =>
  (frame: number): FrameInputs => [frameFor(frame), 0];

const scenario = (
  move: Move,
  name: string,
  start: number,
  frameFor: (frame: number) => InputFrame,
  id = move.id,
): CombatScenario => ({ id, name, move, start, inputs: solo(frameFor) });

/** Walks right on frames 0..27 (11200 sub-units: 8800 from player 2 in the lab), `button` on 30. */
const walkIn = (button: InputFrame) => (f: number) => (f < 28 ? RIGHT : f === 30 ? button : 0);

/** A narrow arena for the Combat Lab, so both fighters and their boxes fill the view. */
export const COMBAT_LAB_ARENA = { width: 40_000 } as const;

/**
 * One scripted start per fixture move for player 1 (`FIXTURE_COMMANDS`, `FIXTURE_COMBAT_DATA`):
 * the command fires on frame `start`, so the state after `start + k + 1` ticks shows move frame
 * `k`. Player 2 stands still. The first six start 20000 sub-units apart and whiff; the three
 * `-close` ones walk in first and connect: the jab once (50), the two-hit twice (40, then 60)
 * and the sweep, a low, once (70; it crouches on frames 28 and 29 first).
 * `jab-corner` walks on for 75 frames, which pushes player 2 against the right wall, and then
 * jabs: the pushback moves player 1 instead.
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
  scenario(JAB, 'Jab, after walking in (hits once)', 30, walkIn(A1), 'jab-close'),
  scenario(TWO_HIT, 'Two-hit, after walking in (hits twice)', 30, walkIn(A3), 'two-hit-close'),
  scenario(
    SWEEP,
    'Sweep, after walking in (hits low once)',
    30,
    (f) => (f < 28 ? RIGHT : f === 30 ? DOWN | A1 : f < 47 ? DOWN : 0),
    'sweep-close',
  ),
  scenario(
    JAB,
    'Jab, after pushing player 2 into the corner (pushback moves player 1)',
    80,
    (f) => (f < 75 ? RIGHT : f === 80 ? A1 : 0),
    'jab-corner',
  ),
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
  return [cycleFrame(frame), mirror(cycleFrame(frame + 97))];
}

/** `combatBoxes` output mirrored in an arena of `width`: `x → width − x − box width`. */
export function mirrorBoxes(
  boxes: readonly [FighterBoxes, FighterBoxes],
  width: number,
): [FighterBoxes, FighterBoxes] {
  const mirrorList = <B extends WorldBox>(list: readonly B[]) =>
    list.map((box) => ({ ...box, x: width - box.x - box.width }));
  const flip = (own: FighterBoxes): FighterBoxes => ({
    hurtboxes: mirrorList(own.hurtboxes),
    hitboxes: mirrorList(own.hitboxes),
  });
  return [flip(boxes[0]), flip(boxes[1])];
}

/**
 * One player's 120-frame brawl loop: walks toward the opponent (right) whenever no button is
 * pressed, jabs on frame 90 and starts its two-hit on frame `heavy`.
 */
function brawlFrame(frame: number, heavy: number, flick: number): InputFrame {
  const c = frame % 120;
  if (c === heavy) return A3; // two-hit
  if (c === 90) return A1; // jab
  if (c === flick) return A2; // flick
  return RIGHT;
}

/**
 * Repeating script in which the fighters meet and hit each other: player 0's flick (frame 20 of
 * each 120-frame loop, from the second loop on) and two-hit (frame 62, both hits), a trade of
 * jabs (both press on frame 90), then player 1's two-hit (frame 108, both hits). Hitstop,
 * hitstun, pushback and re-hits during stun all occur; neither fighter leaves the ground.
 */
export function combatBrawlScript(frame: number): FrameInputs {
  return [brawlFrame(frame, 62, 20), mirror(brawlFrame(frame, 108, -1))];
}

/**
 * `combatBrawlScript` with player 1 guarding (back is `RIGHT`: it starts on the right). In each
 * 360-frame loop it holds down-back, a crouching guard, on frames 0..119, back, a standing guard,
 * on frames 120..239, and plays its brawl part on frames 240..359. Blocks, blockstun, block
 * pushback, chip and hits all occur.
 */
export function combatBlockScript(frame: number): FrameInputs {
  const [p0, p1] = combatBrawlScript(frame);
  const c = frame % 360;
  return [p0, c < 120 ? RIGHT | DOWN : c < 240 ? RIGHT : p1];
}

/** Quarter-circle forward plus A2 within 12 frames: the chain fixture's motion command. */
export const SPECIAL: CommandDefinition = {
  id: 'special',
  motion: ['down', 'down-forward', 'forward'],
  trigger: { buttons: ['A2'], edge: 'press', chordWindow: 0 },
  maxFrames: 12,
};
/** The chain fixture's commands: A1 `punch`, A3 `heavy` and the `special` motion. */
export const CHAIN_COMMANDS: readonly CommandDefinition[] = [PUNCH, HEAVY, SPECIAL];

/**
 * Standing `punch`: 3 / 2 / 6 (11 frames), the jab's box, 30 damage. On hit it cancels into
 * `heavy` or `special` on move frames 4..7.
 */
export const CHAIN_LIGHT: Move = {
  id: 'light',
  command: 'punch',
  stance: 'standing',
  startup: 3,
  active: 2,
  recovery: 6,
  hitboxes: [
    {
      from: 3,
      to: 4,
      boxes: [
        {
          x: 3000,
          y: 8000,
          width: 5000,
          height: 2000,
          group: 0,
          damage: 30,
          ...reaction(3, 12, 400, 300, 800),
          ...guard('mid', 8, 400, 2),
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels: [
    { into: 'heavy', from: 4, to: 7, on: 'hit' },
    { into: 'special', from: 4, to: 7, on: 'hit' },
  ],
};

/**
 * Standing `heavy`: 4 / 3 / 12 (19 frames), 70 damage. On hit or block it cancels into `special`
 * on move frames 5..9.
 */
export const CHAIN_HEAVY: Move = {
  id: 'heavy',
  command: 'heavy',
  stance: 'standing',
  startup: 4,
  active: 3,
  recovery: 12,
  hitboxes: [
    {
      from: 4,
      to: 6,
      boxes: [
        {
          x: 3000,
          y: 6000,
          width: 7000,
          height: 3000,
          group: 0,
          damage: 70,
          ...reaction(5, 16, 600, 400, 900),
          ...guard('mid', 10, 600, 5),
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels: [{ into: 'special', from: 5, to: 9, on: 'either' }],
};

/** Standing `special` (quarter-circle forward + A2): 6 / 3 / 20 (29 frames), 120 damage. */
export const CHAIN_SPECIAL: Move = {
  id: 'special',
  command: 'special',
  stance: 'standing',
  startup: 6,
  active: 3,
  recovery: 20,
  hitboxes: [
    {
      from: 6,
      to: 8,
      boxes: [
        {
          x: 3000,
          y: 5000,
          width: 9000,
          height: 4000,
          group: 0,
          damage: 120,
          ...reaction(6, 20, 1500, 600, 1200),
          ...guard('mid', 12, 1000, 15),
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels: [],
};

/**
 * The chain data set (with `CHAIN_COMMANDS`): light → heavy → special, a 5-frame input buffer
 * and the fixture hurtboxes. Separate from `FIXTURE_COMBAT_DATA`, which has no buffer and no
 * cancels.
 */
export const CHAIN_COMBAT_DATA: FighterCombatData = {
  maxHealth: 1000,
  buffer: 5,
  moves: [CHAIN_SPECIAL, CHAIN_HEAVY, CHAIN_LIGHT],
  hurtboxes: FIXTURE_COMBAT_DATA.hurtboxes,
};

/**
 * Player 0's chain against a standing player 1, as a 120-frame loop (`CHAIN_COMMANDS`,
 * `CHAIN_COMBAT_DATA`): walks in on frames 0..27, light on 30 (hits on 33), heavy on 34, the
 * first frozen tick of the light's hitstop, so it is buffered and cancels the light on 37 (hits
 * on 41), then the special's motion on 46..48, which cancels the heavy on 48 (hits on 54).
 */
export function combatChainScript(frame: number): FrameInputs {
  const c = frame % 120;
  if (c < 28) return [RIGHT, 0];
  const p0 = { 30: A1, 34: A3, 46: DOWN, 47: DOWN | RIGHT, 48: RIGHT | A2 }[c] ?? 0;
  return [p0, 0];
}

/**
 * A Combat Lab scenario in which player 0 buffers a command while stunned (`CHAIN_COMMANDS`,
 * `CHAIN_COMBAT_DATA`, `COMBAT_LAB_ARENA`): player 1 walks in and hits with its light on frame
 * 33; player 0 is in hitstun on frames 37..48 and presses A1 on frame 46, so its own light waits
 * in the buffer and starts on frame 49, the tick the stun ends.
 */
export const CHAIN_STUN_SCENARIO: CombatScenario = {
  id: 'chain-stun',
  name: 'Buffer in hitstun: light pressed on frame 46, starts on 49',
  move: CHAIN_LIGHT,
  start: 49,
  inputs: (frame) => [frame === 46 ? A1 : 0, frame < 28 ? LEFT : frame === 30 ? A1 : 0],
  commands: CHAIN_COMMANDS,
  data: CHAIN_COMBAT_DATA,
};

/** The Combat Lab's chain scenario: the first loop of `combatChainScript`, then nothing. */
export const CHAIN_SCENARIO: CombatScenario = {
  id: 'chain',
  name: 'Chain: light, heavy, special (buffered input, two cancels)',
  move: CHAIN_LIGHT,
  start: 30,
  inputs: (frame) => (frame < 120 ? combatChainScript(frame) : [0, 0]),
  commands: CHAIN_COMMANDS,
  data: CHAIN_COMBAT_DATA,
};

/**
 * Crouching `punch`: 5 / 3 / 8 (16 frames), a `low` along the ground, 40 damage. Slower than the
 * light; a standing guard does not stop it. Starting it sets the `marked` flag.
 */
export const MOVE_SET_LOW: Move = {
  id: 'low',
  command: 'punch',
  stance: 'crouching',
  startup: 5,
  active: 3,
  recovery: 8,
  hitboxes: [
    {
      from: 5,
      to: 7,
      boxes: [
        {
          x: 3000,
          y: 500,
          width: 6000,
          height: 2500,
          group: 0,
          damage: 40,
          ...reaction(4, 14, 600, 300, 800),
          ...guard('low', 8, 600, 3),
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels: [],
  onStart: [{ op: 'set', state: 'marked', value: 1 }],
};

/**
 * Airborne `kick`: 5 / 10 / 10 (25 frames, so an early one completes in the air), a `high` below
 * and in front of the fighter, 60 damage. A crouching guard does not stop it.
 */
export const MOVE_SET_JUMP_ATTACK: Move = {
  id: 'jump-attack',
  command: 'kick',
  stance: 'airborne',
  startup: 5,
  active: 10,
  recovery: 10,
  hitboxes: [
    {
      from: 5,
      to: 14,
      boxes: [
        {
          x: 3000,
          y: 3500,
          width: 3500,
          height: 6500,
          group: 0,
          damage: 60,
          ...reaction(4, 16, 500, 300, 600),
          ...guard('high', 10, 500, 4),
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels: [],
};

/**
 * Standing `kick`: 12 / 3 / 15 (30 frames), a `high` chop, 80 damage. The slowest startup of the
 * set; a crouching guard does not stop it. Its `proximity` box reaches 16000 in front of the
 * fighter on move frames 0..14, so an opponent holding back inside it guards instead of walking
 * away, and it is `airUnblockable`: a fighter with `airBlock` on cannot block it in the air. A
 * whiff gains the fighter 1 `focus`. Starting it enters the `fury` `stance` (90 ticks).
 */
export const MOVE_SET_OVERHEAD: Move = {
  id: 'overhead',
  command: 'kick',
  stance: 'standing',
  startup: 12,
  active: 3,
  recovery: 15,
  hitboxes: [
    {
      from: 12,
      to: 14,
      boxes: [
        {
          x: 5500,
          y: 7500,
          width: 5000,
          height: 5000,
          group: 0,
          damage: 80,
          ...reaction(5, 18, 800, 400, 900),
          ...guard('high', 10, 800, 6),
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels: [],
  proximity: { x: 0, y: 0, width: 16_000, height: 17_500 },
  airUnblockable: true,
  gainOnWhiff: [{ resource: 'focus', amount: 1 }],
  onStart: [{ op: 'enter', state: 'stance', value: 'fury' }],
};

/** A4 press: the move set's `lunge`. */
export const LUNGE = press('lunge', 'A4');

/**
 * Standing `lunge` (A4): 4 / 3 / 12 (19 frames), a `mid` thrust, 60 damage. Its `motion` carries
 * the fighter forward 1000 sub-units a frame on move frames 1..6 (6000 in all); from frame 7
 * ground friction stops the slide (600, 200, then 0 with the default 400 friction). Its hit gains
 * the attacker 20 `meter`, a block 10; a hit also adds 1 to its `streak`, a block takes 1.
 */
export const MOVE_SET_LUNGE: Move = {
  id: 'lunge',
  command: 'lunge',
  stance: 'standing',
  startup: 4,
  active: 3,
  recovery: 12,
  hitboxes: [
    {
      from: 4,
      to: 6,
      boxes: [
        {
          x: 3000,
          y: 7000,
          width: 6000,
          height: 3000,
          group: 0,
          damage: 60,
          ...reaction(4, 14, 800, 300, 800),
          ...guard('mid', 8, 800, 5),
          gainOnHit: [{ resource: 'meter', amount: 20 }],
          gainOnBlock: [{ resource: 'meter', amount: 10 }],
          onHit: [{ op: 'add', state: 'streak', amount: 1 }],
          onBlock: [{ op: 'add', state: 'streak', amount: -1 }],
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels: [],
  motion: [{ from: 1, to: 6, vx: 1000, vy: 0 }],
};

/**
 * Crouching `heavy` (A3): 6 / 3 / 18 (27 frames), a `low` along the ground, 70 damage. A hit
 * knocks a grounded defender down on the spot for 30 frames (`knockdown: { on: 'hit' }`, the
 * longer of the set's two lengths); an airborne one falls and goes down when it lands. Starting
 * it clears the `marked` flag.
 */
export const MOVE_SET_SWEEP: Move = {
  id: 'sweep',
  command: 'heavy',
  stance: 'crouching',
  startup: 6,
  active: 3,
  recovery: 18,
  hitboxes: [
    {
      from: 6,
      to: 8,
      boxes: [
        {
          x: 3000,
          y: 0,
          width: 7000,
          height: 2000,
          group: 0,
          damage: 70,
          ...reaction(4, 16, 600, 300, 800),
          ...guard('low', 10, 600, 5),
          knockdown: { on: 'hit', frames: 30 },
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels: [],
  onStart: [{ op: 'clear', state: 'marked' }],
};

/** A6 press: the move set's `launcher`. */
export const LAUNCHER = press('launcher', 'A6');

/**
 * Standing `launcher` (A6): 6 / 3 / 14 (23 frames), a rising `mid`, 60 damage. A hit launches a
 * grounded defender too (`launchGrounded`, `launch: { vx: 150, vy: 1800 }`), so it can be
 * juggled, and it goes down for 12 frames when it lands (`knockdown: { on: 'landing' }`, the
 * shorter length).
 */
export const MOVE_SET_LAUNCHER: Move = {
  id: 'launcher',
  command: 'launcher',
  stance: 'standing',
  startup: 6,
  active: 3,
  recovery: 14,
  hitboxes: [
    {
      from: 6,
      to: 8,
      boxes: [
        {
          x: 2500,
          y: 5000,
          width: 5000,
          height: 6000,
          group: 0,
          damage: 60,
          ...reaction(5, 16, 600, 150, 1800),
          ...guard('mid', 10, 800, 5),
          launchGrounded: true,
          knockdown: { on: 'landing', frames: 12 },
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels: [],
};

/**
 * Crouching `lunge` (down + A4): 7 / 3 / 20 (30 frames), a `mid` from the crouch, 50 damage. A hit
 * launches a grounded defender low and fast toward the wall behind it (`launch: { vx: 1000,
 * vy: 700 }`); one that touches a wall in that stun rebounds once per combo (`bounce` `wall`, 700
 * away from the wall and 1300 up) and goes down for 20 frames when it lands. On a counter-hit it
 * deals 80 with 10 frames of hitstop (`counter`).
 */
export const MOVE_SET_WALL_BOUNCE: Move = {
  id: 'wall-bounce',
  command: 'lunge',
  stance: 'crouching',
  startup: 7,
  active: 3,
  recovery: 20,
  hitboxes: [
    {
      from: 7,
      to: 9,
      boxes: [
        {
          x: 3000,
          y: 2000,
          width: 6500,
          height: 5000,
          group: 0,
          damage: 50,
          ...reaction(6, 18, 800, 1000, 700),
          ...guard('mid', 10, 800, 4),
          launchGrounded: true,
          knockdown: { on: 'landing', frames: 20 },
          bounce: { surface: 'wall', vx: 700, vy: 1300, max: 1 },
          counter: { damage: 80, hitstop: 10 },
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels: [],
};

/**
 * Crouching `launcher` (down + A6): 8 / 3 / 16 (27 frames), a rising `mid` from the crouch, 55
 * damage. A hit launches a grounded defender (`launch: { vx: 150, vy: 1000 }`); when it comes
 * down it rebounds off the ground once per combo (`bounce` `ground`, 100 away from the attacker
 * and 1200 up), still juggleable, and goes down for 16 frames when it lands again.
 */
export const MOVE_SET_GROUND_BOUNCE: Move = {
  id: 'ground-bounce',
  command: 'launcher',
  stance: 'crouching',
  startup: 8,
  active: 3,
  recovery: 16,
  hitboxes: [
    {
      from: 8,
      to: 10,
      boxes: [
        {
          x: 2500,
          y: 3000,
          width: 5000,
          height: 6000,
          group: 0,
          damage: 55,
          ...reaction(5, 16, 600, 150, 1000),
          ...guard('mid', 10, 800, 4),
          launchGrounded: true,
          knockdown: { on: 'landing', frames: 16 },
          bounce: { surface: 'ground', vx: 100, vy: 1200, max: 1 },
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels: [],
};

/** A5 press: the move set's `throw`. It also fires with back held (with `BACK_THROW`). */
export const THROW = press('throw', 'A5');

/**
 * Back + A5: the move set's `back-throw`. With `maxFrames: 1` the motion reads only the press
 * frame: it fires iff the facing-relative direction on that frame is exactly `back` (down-back
 * + A5 is a forward throw).
 */
export const BACK_THROW: CommandDefinition = {
  id: 'back-throw',
  motion: ['back'],
  trigger: { buttons: ['A5'], edge: 'press', chordWindow: 0 },
  maxFrames: 1,
};

/**
 * `MOVE_SET_THROW`'s throw data: the throw box reaches 6000 in front of the fighter
 * (1000..6000, 5000..11000 up); a 40-frame sequence, 90 damage on sequence frame 20, the defender
 * released 8000 in front and down for 30 frames; the tech an 8-frame window, 12 frames of
 * recovery and 800 pushback speed.
 */
export const MOVE_SET_THROW_DATA: NonNullable<Move['throw']> = {
  box: { x: 1000, y: 5000, width: 5000, height: 6000 },
  frames: 40,
  damageFrame: 20,
  damage: 90,
  x: 8000,
  knockdown: 30,
  tech: { window: 8, recovery: 12, pushback: 800 },
};

/**
 * Standing `throw` (A5): 3 / 2 / 20 (25 frames when it whiffs). Its throw box reaches 6000 in
 * front of the fighter (1000..6000, 5000..11000 up), so it connects on a standing defender less
 * than 8000 away. A connected throw lasts 40 frames: 90 damage on sequence frame 20, then the
 * defender lands 8000 in front of the attacker and is down for 30 frames.
 */
export const MOVE_SET_THROW: Move = {
  id: 'throw',
  command: 'throw',
  stance: 'standing',
  startup: 3,
  active: 2,
  recovery: 20,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
  throw: MOVE_SET_THROW_DATA,
};

/** `MOVE_SET_THROW` on back + A5 (`BACK_THROW`): the defender lands 8000 behind the attacker. */
export const MOVE_SET_BACK_THROW: Move = {
  ...MOVE_SET_THROW,
  id: 'back-throw',
  command: 'back-throw',
  throw: { ...MOVE_SET_THROW_DATA, x: -8000 },
};

/** Quarter-circle forward plus A1 within 12 frames: the move set's `super` (also fires `punch`). */
export const SUPER: CommandDefinition = {
  id: 'super',
  motion: ['down', 'down-forward', 'forward'],
  trigger: { buttons: ['A1'], edge: 'press', chordWindow: 0 },
  maxFrames: 12,
};

/**
 * Quarter-circle forward plus A3 within 12 frames: the move set's `fireball` (also fires
 * `heavy`).
 */
export const FIREBALL: CommandDefinition = {
  id: 'fireball',
  motion: ['down', 'down-forward', 'forward'],
  trigger: { buttons: ['A3'], edge: 'press', chordWindow: 0 },
  maxFrames: 12,
};

const FIREBALL_PROJECTILE: NonNullable<Move['projectile']> = {
  frame: 12,
  offset: { x: 6000, y: 10_000 },
  velocity: { vx: 600, vy: 0 },
  hitbox: {
    x: -1500,
    y: -1500,
    width: 3000,
    height: 3000,
    group: 0,
    damage: 60,
    ...reaction(10, 18, 900, 400, 1000),
    ...guard('mid', 14, 700, 6),
  },
  lifetime: 160,
  hits: 1,
  limit: 1,
};

/**
 * Standing `fireball` (quarter-circle forward + A3): 12 / 2 / 28 (42 frames), no hitbox of its
 * own. On move frame 12 it throws a projectile from 6000 in front of the fighter and 10000 up,
 * flying forward at 600 a tick for at most 160 ticks: a 3000 × 3000 `mid` around its position, 60
 * damage, 10 hitstop on its defender, 18 hitstun; blocked, 14 blockstun and 6 chip. One hit, one
 * on screen. 600 a tick is below the box's width plus a hurtbox's (4000), so it cannot skip one.
 */
export const MOVE_SET_FIREBALL: Move = {
  id: 'fireball',
  command: 'fireball',
  stance: 'standing',
  startup: 12,
  active: 2,
  recovery: 28,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
  projectile: FIREBALL_PROJECTILE,
};

/** For tests: `MOVE_SET_FIREBALL` whose projectile has 2 hits. */
export const TWO_HIT_FIREBALL: Move = {
  ...MOVE_SET_FIREBALL,
  projectile: { ...FIREBALL_PROJECTILE, hits: 2 },
};

/**
 * The move set's two resources: `meter` (0 of 100 at the start; spent by the super, the heavy's
 * costed cancel and the guard cancel) and `focus` (1 of 3; spent by the burst).
 */
export const MOVE_SET_RESOURCES: NonNullable<FighterCombatData['resources']> = [
  { id: 'meter', max: 100, start: 0 },
  { id: 'focus', max: 3, start: 1 },
];

/**
 * The move set's three named states (#542; `CONDITION_COMBAT_DATA`'s moves read them, #543):
 * described in the package README, "Named state fixtures".
 */
export const MOVE_SET_STATE: NonNullable<FighterCombatData['state']> = [
  { kind: 'counter', id: 'marked', min: 0, max: 1, start: 0 },
  { kind: 'counter', id: 'streak', min: 0, max: 3, start: 0 },
  { kind: 'mode', id: 'stance', values: ['neutral', 'fury'], frames: 90 },
];

/**
 * Standing `super` (quarter-circle forward + A1): 8 / 4 / 24 (36 frames), a wide `mid`, 200
 * damage. It costs 50 `meter`, so it starts only with that much (else the same input starts the
 * light). The move set's `special` cancels into it.
 */
export const MOVE_SET_SUPER: Move = {
  id: 'super',
  command: 'super',
  stance: 'standing',
  startup: 8,
  active: 4,
  recovery: 24,
  hitboxes: [
    {
      from: 8,
      to: 11,
      boxes: [
        {
          x: 2000,
          y: 4000,
          width: 11_000,
          height: 7000,
          group: 0,
          damage: 200,
          ...reaction(10, 30, 1800, 600, 1400),
          ...guard('mid', 16, 1200, 20),
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels: [],
  cost: { resource: 'meter', amount: 50 },
};

/** `CHAIN_SPECIAL` that, on hit or block, cancels into the `super` on move frames 7..14. */
export const MOVE_SET_SPECIAL: Move = {
  ...CHAIN_SPECIAL,
  cancels: [{ into: 'super', from: 7, to: 14, on: 'either' }],
};

/**
 * `CHAIN_HEAVY` with a costed cancel: on hit or block it also cancels into the `special` out of
 * its recovery, on move frames 10..16 (after the free window, 5..9), for 30 `meter`.
 */
export const MOVE_SET_HEAVY: Move = {
  ...CHAIN_HEAVY,
  cancels: [
    ...CHAIN_HEAVY.cancels,
    { into: 'special', from: 10, to: 16, on: 'either', cost: { resource: 'meter', amount: 30 } },
  ],
};

/**
 * A4 + A6 pressed within 3 frames of each other: the move set's `burst`. The press that completes
 * it also fires `lunge` or `launcher` (both when they are pressed on the same frame).
 */
export const BURST: CommandDefinition = {
  id: 'burst',
  trigger: { buttons: ['A4', 'A6'], edge: 'press', chordWindow: 3 },
  maxFrames: 1,
};

/**
 * A3 + A4 pressed within 3 frames of each other: the move set's `guard-cancel`. The press that
 * completes it also fires `heavy` or `lunge` (both when they are pressed on the same frame).
 */
export const GUARD_CANCEL: CommandDefinition = {
  id: 'guard-cancel',
  trigger: { buttons: ['A3', 'A4'], edge: 'press', chordWindow: 3 },
  maxFrames: 1,
};

/**
 * Standing `burst` (A4 + A6): 3 / 3 / 24 (30 frames), a `mid` all around the fighter (6000 behind
 * to 11000 in front), 20 damage, knocking a grounded defender down for 30 frames. It starts out
 * of `hitstun` for 1 `focus` (`fromStun.hitstun`): the answer to an attacker who keeps attacking.
 * Blocked, it is 18 frames behind. Last in the move set, it never starts from neutral there: the
 * lunge or the launcher, which its input also fires, comes first.
 */
export const MOVE_SET_BURST: Move = {
  id: 'burst',
  command: 'burst',
  stance: 'standing',
  startup: 3,
  active: 3,
  recovery: 24,
  hitboxes: [
    {
      from: 3,
      to: 5,
      boxes: [
        {
          x: -6000,
          y: 2000,
          width: 17_000,
          height: 12_000,
          group: 0,
          damage: 20,
          ...reaction(6, 20, 1200, 500, 900),
          ...guard('mid', 8, 300, 0),
          knockdown: { on: 'hit', frames: 30 },
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels: [],
  fromStun: { hitstun: { cost: { resource: 'focus', amount: 1 } } },
};

/**
 * Standing `guard-cancel` (A3 + A4): 4 / 3 / 20 (27 frames), a `mid` shove, 40 damage. It starts
 * out of `blockstun` for 25 `meter` (`fromStun.blockstun`): the answer to an attacker who keeps
 * attacking into a guard. Blocked, it is 14 frames behind. Last but one in the move set, it never
 * starts from neutral there: the heavy or the lunge, which its input also fires, comes first.
 */
export const MOVE_SET_GUARD_CANCEL: Move = {
  id: 'guard-cancel',
  command: 'guard-cancel',
  stance: 'standing',
  startup: 4,
  active: 3,
  recovery: 20,
  hitboxes: [
    {
      from: 4,
      to: 6,
      boxes: [
        {
          x: 2000,
          y: 5000,
          width: 9000,
          height: 6000,
          group: 0,
          damage: 40,
          ...reaction(5, 24, 1200, 400, 900),
          ...guard('mid', 8, 400, 2),
        },
      ],
    },
  ],
  hurtboxes: [],
  cancels: [],
  fromStun: { blockstun: { cost: { resource: 'meter', amount: 25 } } },
};

/**
 * A fixture fighter with `moves` only, in that order (the first move that can start wins): 1000
 * health, a 5-frame buffer, 6 frames of throw protection, hurtboxes for `MANNEQUIN_RIG` (175
 * world units tall; 105 crouching), the two `MOVE_SET_RESOURCES` and the three `MOVE_SET_STATE`;
 * being hit gains it 5 `meter`. A test passes the `MOVE_SET_*` (and `CHAIN_LIGHT`) moves it
 * exercises, with the moves their cancels name (the schema rejects a cancel into an unknown
 * move) and every move that competes for the same input: a motion's move before the move
 * of the button it also fires (`MOVE_SET_SUPER` before `CHAIN_LIGHT`, `MOVE_SET_SPECIAL` before
 * `MOVE_SET_OVERHEAD`, `MOVE_SET_FIREBALL` before `MOVE_SET_HEAVY`), `MOVE_SET_BACK_THROW` before
 * `MOVE_SET_THROW`, and `MOVE_SET_GUARD_CANCEL` and `MOVE_SET_BURST` after the standing moves of
 * their buttons. The session's commands are `moveSetCommands` of it.
 */
export function moveSetFighter(...moves: readonly Move[]): FighterCombatData {
  return {
    maxHealth: 1000,
    buffer: 5,
    moves,
    throwProtection: 6,
    resources: MOVE_SET_RESOURCES,
    gainOnBeingHit: [{ resource: 'meter', amount: 5 }],
    state: MOVE_SET_STATE,
    hurtboxes: {
      standing: [{ x: -2000, y: 0, width: 4000, height: 17_500 }],
      crouching: [{ x: -2000, y: 0, width: 4000, height: 10_500 }],
      airborne: [{ x: -1200, y: 2000, width: 2400, height: 15_500 }],
    },
  };
}

/**
 * The commands the moves of `fighters` name, of the move-set pieces' commands in their priority
 * order: A1 `punch`, A2 `kick`, A3 `heavy`, the motions `special`, `super` and `fireball`
 * (quarter-circle forward + A2, A1, A3; each also fires its button's command), A4 `lunge`, A6
 * `launcher`, A5 `throw`, back + A5 `back-throw` (also fires `throw`), the chords A3 + A4
 * `guard-cancel` and A4 + A6 `burst` (each also fires its buttons' own commands), then `hop`.
 */
export function moveSetCommands(...fighters: readonly FighterCombatData[]): CommandDefinition[] {
  const named = new Set(fighters.flatMap(({ moves }) => moves.map((move) => move.command)));
  return [
    ...FIXTURE_COMMANDS,
    SPECIAL,
    SUPER,
    FIREBALL,
    LUNGE,
    LAUNCHER,
    THROW,
    BACK_THROW,
    GUARD_CANCEL,
    BURST,
    HOP,
  ].filter(({ id }) => named.has(id));
}

/** A5 press: the motion fixture's `hop`. */
export const HOP = press('hop', 'A5');

/**
 * Standing `hop` (A5), not in the move set: 0 / 1 / 39 (40 frames), no hitbox. Move frame 0's
 * `motion` (300 forward, 1500 up) lifts the grounded fighter off the ground; it then falls under
 * gravity and, with the default 100 gravity, lands 30 ticks later, inside the move.
 */
export const MOTION_HOP: Move = {
  id: 'hop',
  command: 'hop',
  stance: 'standing',
  startup: 0,
  active: 1,
  recovery: 39,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
  motion: [{ from: 0, to: 0, vx: 300, vy: 1500 }],
};

/** The motion fixture's commands: every command a move of `MOTION_COMBAT_DATA` names. */
export const MOTION_COMMANDS: readonly CommandDefinition[] = [
  ...FIXTURE_COMMANDS,
  SPECIAL,
  SUPER,
  LUNGE,
  THROW,
  HOP,
];

/**
 * The motion fixture (with `MOTION_COMMANDS`), for tests of vertical and horizontal move motion:
 * `MOTION_HOP`, the light (with its cancel targets: the heavy, the special and the super), the
 * lunge, the jump attack and the throw. The hop comes first, so A5 hops here (it also fires
 * `throw`).
 */
export const MOTION_COMBAT_DATA: FighterCombatData = moveSetFighter(
  MOTION_HOP,
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_LUNGE,
  MOVE_SET_JUMP_ATTACK,
  MOVE_SET_THROW,
);

/**
 * The fireball scenario's fighter: the fireball, the heavy, which the fireball's input also fires
 * and which it comes before, and the heavy's cancel targets (the special and the super).
 */
const FIREBALL_FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
);

/**
 * The Combat Lab's fireball scenario (`COMBAT_LAB_ARENA`, `FIREBALL_FIGHTER`): player 1 rolls quarter-circle forward on frames 0..3 and throws the
 * fireball (it starts on 3 and spawns its projectile on 15); the projectile crosses the arena and
 * reaches player 2, who stands still (or guards, with the lab's guard).
 */
export const FIREBALL_SCENARIO: CombatScenario = {
  id: 'fireball',
  name: 'Fireball (standing, 12 / 2 / 28; a projectile from move frame 12)',
  move: MOVE_SET_FIREBALL,
  start: 3,
  inputs: (frame) => [[DOWN, DOWN | RIGHT, RIGHT, RIGHT | A3][frame] ?? 0, 0],
  commands: moveSetCommands(FIREBALL_FIGHTER),
  data: FIREBALL_FIGHTER,
};

/** The throw scenario's fighter: the back throw, which comes first, and the throw. */
const THROW_FIGHTER = moveSetFighter(MOVE_SET_BACK_THROW, MOVE_SET_THROW);

/**
 * The Combat Lab's throw scenario (`COMBAT_LAB_ARENA`, `THROW_FIGHTER`): player 1 presses A5 alone on frame 2 from the starting positions, 20000
 * apart, so `MOVE_SET_THROW` whiffs and its throw box shows on move frames 3 and 4. Player 2
 * stands still.
 */
export const THROW_SCENARIO: CombatScenario = {
  id: 'throw',
  name: 'Throw (standing, 3 / 2 / 20; whiffs)',
  move: MOVE_SET_THROW,
  start: 2,
  inputs: (frame) => [frame === 2 ? A5 : 0, 0],
  commands: moveSetCommands(THROW_FIGHTER),
  data: THROW_FIGHTER,
};

/** A fixture move with no hitbox: 3 / 2 / 7 (12 frames). */
const conditional = (id: string, command: string, stance: Move['stance']): Move => ({
  id,
  command,
  stance,
  startup: 3,
  active: 2,
  recovery: 7,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
});

/** Crouching `kick` (down + A2) while the `stance` mode is `fury`: fixture (a), with the calm. */
export const CONDITION_FURY_KICK: Move = {
  ...conditional('fury-kick', 'kick', 'crouching'),
  requires: [{ kind: 'mode', state: 'stance', value: 'fury' }],
};

/**
 * Crouching `kick` (down + A2) while the `stance` mode is `neutral`: fixture (a). Starting it adds
 * 1 to `streak`. On move frames 2..6 it cancels into the `sweep` (down + A3), but only while the
 * `marked` flag is set: fixture (b). The sweep clears the flag as it starts.
 */
export const CONDITION_CALM_KICK: Move = {
  ...conditional('calm-kick', 'kick', 'crouching'),
  requires: [{ kind: 'mode', state: 'stance', value: 'neutral' }],
  cancels: [
    {
      into: 'sweep',
      from: 2,
      to: 6,
      on: 'always',
      requires: [{ kind: 'counter', state: 'marked', compare: 'eq', value: 1 }],
    },
  ],
  onStart: [{ op: 'add', state: 'streak', amount: 1 }],
};

/**
 * Crouching `throw` command (down + A5; no throw): it starts only with a `streak` of at least 2,
 * and clears the streak as it starts. Fixture (c).
 */
export const CONDITION_RELEASE: Move = {
  ...conditional('release', 'throw', 'crouching'),
  requires: [{ kind: 'counter', state: 'streak', compare: 'gte', value: 2 }],
  onStart: [{ op: 'clear', state: 'streak' }],
};

/**
 * Standing `punch` (A1) with at least 2 `focus`, of which it spends 1: fixture (d). With less,
 * the same input starts the light, the next `punch` move in the list.
 */
export const CONDITION_FOCUS_JAB: Move = {
  ...conditional('focus-jab', 'punch', 'standing'),
  requires: [{ kind: 'resource', resource: 'focus', compare: 'gte', value: 2 }],
  cost: { resource: 'focus', amount: 1 },
};

/**
 * The condition fixture's commands: every command a move of `CONDITION_COMBAT_DATA` names.
 */
export const CONDITION_COMMANDS: readonly CommandDefinition[] = [
  ...FIXTURE_COMMANDS,
  SPECIAL,
  SUPER,
  LUNGE,
  LAUNCHER,
  THROW,
  GUARD_CANCEL,
  BURST,
];

/**
 * The condition fixture (with `CONDITION_COMMANDS`), for tests: the four conditional moves (#543)
 * and the moves the condition tests' inputs reach, with their cancel targets. The two crouching kicks and the `release` come
 * first, the `focus-jab` directly before the `light`, and the `super` before both, so its motion
 * still wins over its button.
 */
export const CONDITION_COMBAT_DATA: FighterCombatData = moveSetFighter(
  CONDITION_FURY_KICK,
  CONDITION_CALM_KICK,
  CONDITION_RELEASE,
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_HEAVY,
  CONDITION_FOCUS_JAB,
  CHAIN_LIGHT,
  MOVE_SET_LUNGE,
  MOVE_SET_LOW,
  MOVE_SET_JUMP_ATTACK,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SWEEP,
  MOVE_SET_LAUNCHER,
  MOVE_SET_THROW,
  MOVE_SET_WALL_BOUNCE,
  MOVE_SET_GROUND_BOUNCE,
  MOVE_SET_GUARD_CANCEL,
  MOVE_SET_BURST,
);

/**
 * A session for `CONDITION_COMBAT_DATA` from the default start positions (player 1 on the left):
 * each player in turn (player 2 seven frames later) whiffs the overhead (fury, 1 `focus`) with a
 * punch buffered that starts the `focus-jab` as it completes, starts the `fury-kick`, then after
 * the fury two `calm-kick`s (the second with a heavy inside its cancel window that is refused: the
 * flag is unset), the `release`, the `low` (the flag) and a `calm-kick` cancelled into the `sweep`.
 * From frame 200 they walk in; player 1's lunge hits on 274 and is blocked on 304, and its
 * overhead counter-hits player 2's lunge on 342.
 */
export function conditionScript(frame: number): FrameInputs {
  const crouch = (button: number, at: number, f: number) =>
    f === at ? DOWN | button : f === at - 1 ? DOWN : 0;
  const solo = (f: number) =>
    (f === 0 ? A2 : 0) |
    (f === 28 ? A1 : 0) |
    crouch(A2, 50, f) |
    crouch(A2, 95, f) |
    crouch(A2, 110, f) |
    (f >= 111 && f <= 113 ? DOWN : 0) |
    (f === 113 ? A3 : 0) |
    crouch(A5, 125, f) |
    crouch(A1, 140, f) |
    crouch(A2, 160, f) |
    (f >= 161 && f <= 163 ? DOWN : 0) |
    (f === 163 ? A3 : 0);
  const p0 =
    frame < 200 ? solo(frame) : frame < 262 ? RIGHT : frame === 270 || frame === 300 ? A4 : 0;
  const p1 =
    frame < 207
      ? solo(frame - 7)
      : frame < 262
        ? LEFT
        : frame >= 295 && frame <= 312
          ? RIGHT
          : frame === 340
            ? A4
            : 0;
  return [p0 | (frame === 330 ? A2 : 0), p1];
}
