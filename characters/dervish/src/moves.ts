// The Dervish's combat data (docs/characters/dervish.md): 26 moves, the `whirl` counter, the
// timed `trance` mode, `meter`. Positions and sizes are in sub-units, facing right; times are
// frames. The numbers are a first pass inside the design's ranges; the measured frame data is the
// table in the README.
import type { FighterCombatData, Move } from '@mortal-doctrine/combat';

type Box = NonNullable<Move['proximity']>;
type Hitbox = Move['hitboxes'][number]['boxes'][number];
type Cancel = Move['cancels'][number];
type Level = Hitbox['level'];

const meter = (amount: number) => [{ resource: 'meter', amount }];

/** The part of a hitbox that differs from one strike to the next. */
interface Strike {
  readonly box: Box;
  readonly damage: number;
  readonly level: Level;
  readonly hitstop: number;
  readonly hitstun: number;
  readonly blockstun: number;
  /** Pushback speed on hit and on block. */
  readonly pushback: number;
  readonly group?: number;
  /** Launch, knockdown, `onHit` and the like. */
  readonly extra?: Partial<Hitbox>;
}

/**
 * A strike's hitbox. The universal gains (docs/universal-mechanics.md): a tenth of the damage in
 * `meter` on hit and half of that on block; chip is a twentieth of the damage.
 */
function hitbox(strike: Strike): Hitbox {
  const gain = Math.round(strike.damage / 10);
  return {
    ...strike.box,
    group: strike.group ?? 0,
    damage: strike.damage,
    hitstop: strike.hitstop,
    hitstun: strike.hitstun,
    pushback: strike.pushback,
    launch: { vx: 300, vy: 800 },
    level: strike.level,
    blockstun: strike.blockstun,
    blockPushback: strike.pushback,
    chip: Math.floor(strike.damage / 20),
    gainOnHit: meter(gain),
    gainOnBlock: meter(Math.max(1, Math.floor(gain / 2))),
    ...strike.extra,
  };
}

/** The proximity guard box of a strike that reaches `reach` in front of him. */
const proximity = (reach: number): Box => ({ x: 0, y: 0, width: reach + 2000, height: 17_500 });

const TRANCE_OFF = { kind: 'mode', state: 'trance', value: 'off' } as const;
const TRANCE_ON = { kind: 'mode', state: 'trance', value: 'on' } as const;
/** A hit that builds whirl: `onHit` only, nothing on block. */
const BUILDS_ON_HIT = { onHit: [{ op: 'add', state: 'whirl', amount: 1 }] } as const;
/** A ground spin builds whirl when it starts, also on a whiff. */
const BUILDS_ON_START = [{ op: 'add', state: 'whirl', amount: 1 }] as const;
/** A plain follow-up needs 1 whirl and spends it. */
const FOLLOW_UP = {
  requires: [{ kind: 'counter', state: 'whirl', compare: 'gte', value: 1 }],
  onStart: [{ op: 'add', state: 'whirl', amount: -1 }],
} as const;

interface Normal {
  readonly id: string;
  readonly command: string;
  readonly stance: Move['stance'];
  readonly frames: readonly [startup: number, active: number, recovery: number];
  readonly strike: Strike;
  readonly cancels?: readonly Cancel[];
}

/** A move with one hitbox, out on all of its active frames. */
function normal({ id, command, stance, frames, strike, cancels }: Normal): Move {
  const [startup, active, recovery] = frames;
  return {
    id,
    command,
    stance,
    startup,
    active,
    recovery,
    hitboxes: [{ from: startup, to: startup + active - 1, boxes: [hitbox(strike)] }],
    hurtboxes: [],
    cancels: [...(cancels ?? [])],
    proximity: proximity(strike.box.x + strike.box.width),
  };
}

const cancel = (into: string, from: number, to: number, on: Cancel['on']): Cancel => ({
  into,
  from,
  to,
  on,
});
/**
 * The costed advancing cancel: 25 `meter` on the entry, into `reel` or `trance-reel`. Its window
 * opens late in the source move, so that a blocked one leaves the gap the design names ("a gap
 * of `reel`'s startup"): the defender is free at least 5 frames before the first hit arrives.
 */
const advancing = (into: string, from: number, to: number, on: Cancel['on']): Cancel => ({
  ...cancel(into, from, to, on),
  cost: { resource: 'meter', amount: 25 },
});

// Normals.

/**
 * Standing A1: 4 / 2 / 7, the fastest button, short. Cancels into `streamer-snap`, `spin` and
 * `reel`, and into the trance version of the last two (the target's `requires` picks).
 */
const PALM = normal({
  id: 'palm',
  command: 'light',
  stance: 'standing',
  frames: [4, 2, 7],
  strike: {
    box: { x: 2000, y: 8000, width: 4500, height: 3000 },
    damage: 30,
    level: 'mid',
    hitstop: 4,
    hitstun: 12,
    blockstun: 9,
    pushback: 400,
  },
  cancels: [
    cancel('streamer-snap', 5, 10, 'either'),
    cancel('trance-spin', 5, 10, 'either'),
    cancel('spin', 5, 10, 'either'),
    cancel('trance-reel', 5, 10, 'either'),
    cancel('reel', 5, 10, 'either'),
  ],
});

/** Crouching A1: 5 / 2 / 8, the fast low. Starts the crouching chain. */
const TOE_TAP = normal({
  id: 'toe-tap',
  command: 'light',
  stance: 'crouching',
  frames: [5, 2, 8],
  strike: {
    box: { x: 2000, y: 0, width: 5000, height: 2500 },
    damage: 20,
    level: 'low',
    hitstop: 4,
    hitstun: 12,
    blockstun: 9,
    pushback: 400,
  },
  cancels: [cancel('streamer-skim', 6, 11, 'either'), cancel('low-spin', 6, 11, 'either')],
});

/** Standing A2: 10 / 3 / 15, the long mid poke with the streamer. */
const STREAMER_SNAP = normal({
  id: 'streamer-snap',
  command: 'medium',
  stance: 'standing',
  frames: [10, 3, 15],
  strike: {
    box: { x: 2000, y: 9000, width: 11_000, height: 2000 },
    damage: 50,
    level: 'mid',
    hitstop: 4,
    hitstun: 17,
    blockstun: 12,
    pushback: 400,
  },
  cancels: [
    cancel('trance-spin', 11, 18, 'either'),
    cancel('spin', 11, 18, 'either'),
    cancel('trance-reel', 11, 18, 'hit'),
    cancel('reel', 11, 18, 'hit'),
  ],
});

/** Crouching A2: 11 / 3 / 17, the long low poke. Into `heel-sweep` on hit. */
const STREAMER_SKIM = normal({
  id: 'streamer-skim',
  command: 'medium',
  stance: 'crouching',
  frames: [11, 3, 17],
  strike: {
    box: { x: 2000, y: 0, width: 11_000, height: 2000 },
    damage: 50,
    level: 'low',
    hitstop: 4,
    hitstun: 19,
    blockstun: 12,
    pushback: 400,
  },
  cancels: [cancel('heel-sweep', 12, 19, 'hit')],
});

/**
 * Standing A3: 15 / 4 / 24, the longest poke. On hit it cancels into `reel`, or at 3 whirl into
 * `enter-trance` (the target's own condition).
 */
const STREAMER_LASH = normal({
  id: 'streamer-lash',
  command: 'heavy',
  stance: 'standing',
  frames: [15, 4, 24],
  strike: {
    box: { x: 2000, y: 7000, width: 13_000, height: 4000 },
    damage: 90,
    level: 'mid',
    hitstop: 5,
    hitstun: 28,
    blockstun: 18,
    pushback: 600,
  },
  cancels: [cancel('reel', 16, 26, 'hit'), cancel('enter-trance', 16, 26, 'hit')],
});

/** Crouching A3: 10 / 3 / 24, the low ender: a hard knockdown (40 frames). */
const HEEL_SWEEP = normal({
  id: 'heel-sweep',
  command: 'heavy',
  stance: 'crouching',
  frames: [10, 3, 24],
  strike: {
    box: { x: 2000, y: 0, width: 7000, height: 2000 },
    damage: 70,
    level: 'low',
    hitstop: 5,
    hitstun: 18,
    blockstun: 15,
    pushback: 600,
    extra: { knockdown: { on: 'hit', frames: 40 } },
  },
});

/** An air move's proximity box reaches down to the ground from the top of a jump. */
const AIR_PROXIMITY: Box = { x: 0, y: -21_000, width: 11_500, height: 27_000 };
const airNormal = (data: Normal): Move => ({ ...normal(data), proximity: AIR_PROXIMITY });

/** Airborne A1: 5, then active until he lands (40 frames outlast a jump). Fast air-to-air. */
const AIR_KNEE = airNormal({
  id: 'air-knee',
  command: 'light',
  stance: 'airborne',
  frames: [5, 40, 0],
  strike: {
    box: { x: 1000, y: 0, width: 4500, height: 5000 },
    damage: 30,
    level: 'high',
    hitstop: 4,
    hitstun: 14,
    blockstun: 10,
    pushback: 400,
  },
});

/** Airborne A2: 8 / 7, then recovery until he lands. The jump-in. */
const AIR_HEEL = airNormal({
  id: 'air-heel',
  command: 'medium',
  stance: 'airborne',
  frames: [8, 7, 25],
  strike: {
    box: { x: 1500, y: -1000, width: 5000, height: 6000 },
    damage: 50,
    level: 'high',
    hitstop: 4,
    hitstun: 18,
    blockstun: 12,
    pushback: 400,
  },
});

/** Airborne A3: 13 / 5, then recovery until he lands. A long downward diagonal with the streamer. */
const AIR_LASH = airNormal({
  id: 'air-lash',
  command: 'heavy',
  stance: 'airborne',
  frames: [13, 5, 25],
  strike: {
    box: { x: 1500, y: -5000, width: 8000, height: 8000 },
    damage: 80,
    level: 'high',
    hitstop: 5,
    hitstun: 22,
    blockstun: 14,
    pushback: 400,
  },
});

// A4 moves and specials (`trance` off, or either).

/**
 * Standing A4: 11 / 4 / 16, the builder: +1 whirl when it starts, also on a whiff. Its `motion`
 * carries him 3000 forward on move frames 1..10. Not in a trance (`trance-spin` replaces it).
 */
const SPIN: Move = {
  ...normal({
    id: 'spin',
    command: 'whirl',
    stance: 'standing',
    frames: [11, 4, 16],
    strike: {
      box: { x: 1000, y: 7000, width: 6000, height: 4000 },
      damage: 60,
      level: 'mid',
      hitstop: 5,
      hitstun: 20,
      blockstun: 14,
      pushback: 400,
    },
    cancels: [
      cancel('over-turn', 12, 22, 'either'),
      cancel('under-turn', 12, 22, 'either'),
      cancel('enter-trance', 12, 22, 'hit'),
      advancing('reel', 17, 24, 'either'),
    ],
  }),
  motion: [{ from: 1, to: 10, vx: 300, vy: 0 }],
  proximity: proximity(10_000),
  requires: [TRANCE_OFF],
  onStart: BUILDS_ON_START,
};

/** Crouching A4: 12 / 4 / 20, a low that builds (+1 whirl at the start). It ends a string. */
const LOW_SPIN: Move = {
  ...normal({
    id: 'low-spin',
    command: 'whirl',
    stance: 'crouching',
    frames: [12, 4, 20],
    strike: {
      box: { x: 1000, y: 0, width: 6500, height: 2500 },
      damage: 50,
      level: 'low',
      hitstop: 5,
      hitstun: 22,
      blockstun: 14,
      pushback: 400,
    },
  }),
  onStart: BUILDS_ON_START,
};

const airSpinHit = (x: number): Hitbox =>
  hitbox({
    box: { x, y: -1000, width: 4500, height: 6000 },
    damage: 50,
    level: 'high',
    hitstop: 4,
    hitstun: 18,
    blockstun: 12,
    pushback: 400,
    extra: BUILDS_ON_HIT,
  });

/**
 * Airborne A4: 9 / 7, then recovery until he lands. One hit group with a box on each side of
 * him, so it also hits behind: a cross-up. +1 whirl on hit, nothing on block.
 */
const AIR_SPIN: Move = {
  id: 'air-spin',
  command: 'whirl',
  stance: 'airborne',
  startup: 9,
  active: 7,
  recovery: 25,
  hitboxes: [{ from: 9, to: 15, boxes: [airSpinHit(1000), airSpinHit(-5500)] }],
  hurtboxes: [],
  cancels: [],
  proximity: { ...AIR_PROXIMITY, x: -7500, width: 15_000 },
};

const REEL_BOX: Box = { x: 1000, y: 6000, width: 6000, height: 6000 };
const reelHit = (group: number, hitstun: number, blockstun: number, extra?: Partial<Hitbox>) =>
  hitbox({
    box: REEL_BOX,
    group,
    damage: 40,
    level: 'mid',
    hitstop: 5,
    hitstun,
    blockstun,
    pushback: 400,
    ...(extra && { extra }),
  });

/**
 * Quarter-circle forward + A2: 13 / 9 / 18, the advancing spin. Its `motion` carries him 7200
 * forward on move frames 1..12 and then stops him. Two hits (groups 0 and 1, move frames 13..16
 * and 18..21); only the first builds whirl, on hit. After the second it cancels into the
 * follow-ups (their own whirl condition) and, on hit, into `grand-finale` (its own 50 `meter`).
 * Blocked, a follow-up comes at once (a string); on hit, late enough that the defender's hitstun
 * has ended: a reset he can guard, not a combo.
 */
const REEL: Move = {
  id: 'reel',
  command: 'qcf-medium',
  stance: 'standing',
  startup: 13,
  active: 9,
  recovery: 18,
  hitboxes: [
    { from: 13, to: 16, boxes: [reelHit(0, 20, 14, BUILDS_ON_HIT)] },
    { from: 18, to: 21, boxes: [reelHit(1, 22, 14)] },
  ],
  hurtboxes: [],
  cancels: [
    cancel('over-turn', 19, 30, 'block'),
    cancel('under-turn', 19, 30, 'block'),
    cancel('over-turn', 21, 30, 'hit'),
    cancel('under-turn', 28, 34, 'hit'),
    cancel('grand-finale', 19, 30, 'hit'),
  ],
  motion: [
    { from: 1, to: 12, vx: 600, vy: 0 },
    { from: 13, to: 21, vx: 0, vy: 0 },
  ],
  // The box travels with him: it covers the 7200 of the advance too.
  proximity: proximity(14_200),
  requires: [TRANCE_OFF],
};

/**
 * Forward, down, down-forward + A3: 6 / 9 / 32, the anti-air. On its startup frames a low box
 * replaces his standing hurtbox, so jump-ins and high pokes pass through and a low still hits.
 * Its `motion` lifts him on move frames 6..10. A hit launches a grounded defender too (soft
 * knockdown on landing) and builds 1 whirl.
 */
const UPDRAFT: Move = {
  ...normal({
    id: 'updraft',
    command: 'fdf-heavy',
    stance: 'standing',
    frames: [6, 9, 32],
    strike: {
      box: { x: 1000, y: 6000, width: 5500, height: 16_000 },
      damage: 100,
      level: 'mid',
      hitstop: 6,
      hitstun: 20,
      blockstun: 16,
      pushback: 600,
      extra: {
        launch: { vx: 200, vy: 1300 },
        launchGrounded: true,
        knockdown: { on: 'landing', frames: 12 },
        ...BUILDS_ON_HIT,
      },
    },
  }),
  hurtboxes: [{ from: 0, to: 5, boxes: [{ x: -2000, y: 0, width: 4000, height: 6000 }] }],
  motion: [{ from: 6, to: 10, vx: 0, vy: 600 }],
};

/** Quarter-circle back + A3: 20 / 3 / 16, the overhead follow-up. Needs 1 whirl and spends it. */
const OVER_TURN_STRIKE: Strike = {
  box: { x: 2000, y: 6000, width: 5500, height: 10_000 },
  damage: 70,
  level: 'high',
  hitstop: 5,
  hitstun: 20,
  blockstun: 13,
  pushback: 400,
};
const OVER_TURN: Move = {
  ...normal({
    id: 'over-turn',
    command: 'qcb-heavy',
    stance: 'standing',
    frames: [20, 3, 16],
    strike: OVER_TURN_STRIKE,
    cancels: [advancing('reel', 25, 32, 'either')],
  }),
  ...FOLLOW_UP,
};

/**
 * Quarter-circle back + A1: 13 / 3 / 20, the low follow-up: a soft knockdown (14 frames). Needs
 * 1 whirl and spends it. It cancels on block only: on hit it knocks down.
 */
const UNDER_TURN_STRIKE: Strike = {
  box: { x: 2000, y: 0, width: 6500, height: 2500 },
  damage: 60,
  level: 'low',
  hitstop: 5,
  hitstun: 18,
  blockstun: 13,
  pushback: 400,
  extra: { knockdown: { on: 'hit', frames: 14 } },
};
const UNDER_TURN: Move = {
  ...normal({
    id: 'under-turn',
    command: 'qcb-light',
    stance: 'standing',
    frames: [13, 3, 20],
    strike: UNDER_TURN_STRIKE,
    cancels: [advancing('reel', 18, 26, 'block')],
  }),
  ...FOLLOW_UP,
};

/**
 * Quarter-circle back + A4: 35 frames with no hitbox, in which he cannot block. Needs 3 whirl
 * outside a trance; it clears the whirl and enters the trance when it starts.
 */
const ENTER_TRANCE: Move = {
  id: 'enter-trance',
  command: 'qcb-whirl',
  stance: 'standing',
  startup: 17,
  active: 1,
  recovery: 17,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
  requires: [{ kind: 'counter', state: 'whirl', compare: 'eq', value: 3 }, TRANCE_OFF],
  onStart: [
    { op: 'clear', state: 'whirl' },
    { op: 'enter', state: 'trance', value: 'on' },
  ],
};

const FINALE_BOX: Box = { x: 1000, y: 2000, width: 7000, height: 12_000 };
const finaleHit = (group: number, damage: number, extra?: Partial<Hitbox>): Hitbox =>
  hitbox({
    box: FINALE_BOX,
    group,
    damage,
    level: 'mid',
    hitstop: 5,
    hitstun: 24,
    blockstun: 14,
    pushback: 300,
    // An airborne defender is relaunched low, so the next hit reaches.
    extra: { launch: { vx: 200, vy: 500 }, ...extra },
  });

/**
 * Half-circle forward + A3: 10 / 16 / 36, the finishing move, 50 `meter`. Five hits (four of 40
 * with the forearms on move frames 10, 13, 16 and 19, then the heel for 80 on 22); the last is a
 * hard knockdown (40 frames). In and out of a trance.
 */
const GRAND_FINALE: Move = {
  id: 'grand-finale',
  command: 'hcf-heavy',
  stance: 'standing',
  startup: 10,
  active: 16,
  recovery: 36,
  hitboxes: [
    { from: 10, to: 11, boxes: [finaleHit(0, 40)] },
    { from: 13, to: 14, boxes: [finaleHit(1, 40)] },
    { from: 16, to: 17, boxes: [finaleHit(2, 40)] },
    { from: 19, to: 20, boxes: [finaleHit(3, 40)] },
    { from: 22, to: 25, boxes: [finaleHit(4, 80, { knockdown: { on: 'hit', frames: 40 } })] },
  ],
  hurtboxes: [],
  cancels: [],
  proximity: proximity(8000),
  cost: { resource: 'meter', amount: 50 },
};

// Trance moves: each replaces the plain move of the same command while `trance` is `on`.

const TRANCE_SPIN_BOX: Box = { x: 1000, y: 7000, width: 6000, height: 4000 };
const tranceSpinHit = (group: number): Hitbox =>
  hitbox({
    box: TRANCE_SPIN_BOX,
    group,
    damage: 40,
    level: 'mid',
    hitstop: 4,
    hitstun: 18,
    blockstun: 14,
    pushback: 300,
  });

/**
 * A4 in a trance: 8 / 6 / 12, faster, two hits (move frames 8..10 and 11..13) and even on
 * block. No whirl effect. Cancels into the trance follow-ups, and for 25 `meter` into
 * `trance-reel`.
 */
const TRANCE_SPIN: Move = {
  id: 'trance-spin',
  command: 'whirl',
  stance: 'standing',
  startup: 8,
  active: 6,
  recovery: 12,
  hitboxes: [
    { from: 8, to: 10, boxes: [tranceSpinHit(0)] },
    { from: 11, to: 13, boxes: [tranceSpinHit(1)] },
  ],
  hurtboxes: [],
  cancels: [
    cancel('trance-over-turn', 12, 20, 'either'),
    cancel('trance-under-turn', 12, 20, 'either'),
    advancing('trance-reel', 19, 24, 'either'),
  ],
  motion: [{ from: 1, to: 7, vx: 400, vy: 0 }],
  proximity: proximity(9800),
  requires: [TRANCE_ON],
};

const tranceReelHit = (group: number): Hitbox =>
  hitbox({
    box: REEL_BOX,
    group,
    damage: 40,
    level: 'mid',
    hitstop: 4,
    hitstun: 22,
    blockstun: 15,
    pushback: 300,
  });

/**
 * Quarter-circle forward + A2 in a trance: 11 / 11 / 16, three hits (move frames 11, 15 and 19)
 * and 8000 of travel on move frames 1..10. Its follow-ups are timed as `reel`'s: a string on
 * block, a reset on hit.
 */
const TRANCE_REEL: Move = {
  id: 'trance-reel',
  command: 'qcf-medium',
  stance: 'standing',
  startup: 11,
  active: 11,
  recovery: 16,
  hitboxes: [
    { from: 11, to: 13, boxes: [tranceReelHit(0)] },
    { from: 15, to: 17, boxes: [tranceReelHit(1)] },
    { from: 19, to: 21, boxes: [tranceReelHit(2)] },
  ],
  hurtboxes: [],
  cancels: [
    cancel('trance-over-turn', 20, 30, 'block'),
    cancel('trance-under-turn', 20, 30, 'block'),
    cancel('trance-over-turn', 24, 30, 'hit'),
    cancel('trance-under-turn', 30, 36, 'hit'),
    cancel('grand-finale', 20, 30, 'hit'),
  ],
  motion: [
    { from: 1, to: 10, vx: 800, vy: 0 },
    { from: 11, to: 21, vx: 0, vy: 0 },
  ],
  proximity: proximity(15_000),
  requires: [TRANCE_ON],
};

/** Quarter-circle back + A3 in a trance: 18 / 3 / 16, the overhead with no whirl needed. */
const TRANCE_OVER_TURN: Move = {
  ...normal({
    id: 'trance-over-turn',
    command: 'qcb-heavy',
    stance: 'standing',
    frames: [18, 3, 16],
    strike: { ...OVER_TURN_STRIKE, blockstun: 15 },
    cancels: [advancing('trance-reel', 27, 34, 'either')],
  }),
  requires: [TRANCE_ON],
};

/** Quarter-circle back + A1 in a trance: 12 / 3 / 20, the low with no whirl needed. */
const TRANCE_UNDER_TURN: Move = {
  ...normal({
    id: 'trance-under-turn',
    command: 'qcb-light',
    stance: 'standing',
    frames: [12, 3, 20],
    strike: { ...UNDER_TURN_STRIKE, blockstun: 15 },
    cancels: [advancing('trance-reel', 21, 28, 'block')],
  }),
  requires: [TRANCE_ON],
};

// Throws and the guard cancel.

/**
 * The throw: its box reaches 6000 in front of him; a 40-frame sequence, 110 damage on sequence
 * frame 20, the defender released 8000 in front and down for 30 frames; the tech an 8-frame
 * window, 12 frames of recovery and 800 pushback speed.
 */
const THROW_DATA: NonNullable<Move['throw']> = {
  box: { x: 1000, y: 5000, width: 5000, height: 6000 },
  frames: 40,
  damageFrame: 20,
  damage: 110,
  x: 8000,
  knockdown: 30,
  tech: { window: 8, recovery: 12, pushback: 800 },
};

/** Standing A5: 5 / 2 / 22 when it whiffs. Beats a guard; no cost, no `meter` and no whirl. */
const THROW: Move = {
  id: 'throw',
  command: 'throw',
  stance: 'standing',
  startup: 5,
  active: 2,
  recovery: 22,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
  throw: THROW_DATA,
};

/** Back + A5: the same, releasing behind him. */
const BACK_THROW: Move = {
  ...THROW,
  id: 'back-throw',
  command: 'back-throw',
  throw: { ...THROW_DATA, x: -8000 },
};

/**
 * A3 + A4 out of blockstun for 50 `meter` (docs/universal-mechanics.md): 4 / 3 / 20, a shove, 40
 * damage, +2 on hit and -14 on block. Last in the move list, so from neutral the chord starts
 * `spin` instead. One move per guard: standing and crouching.
 */
const guardCancel = (id: string, stance: 'standing' | 'crouching'): Move => ({
  ...normal({
    id,
    command: 'guard-cancel',
    stance,
    frames: [4, 3, 20],
    strike: {
      box: { x: 2000, y: 4000, width: 9000, height: 6000 },
      damage: 40,
      level: 'mid',
      hitstop: 5,
      hitstun: 24,
      blockstun: 8,
      pushback: 1200,
    },
  }),
  fromStun: { blockstun: { cost: { resource: 'meter', amount: 50 } } },
});
const GUARD_CANCEL = guardCancel('guard-cancel', 'standing');
const GUARD_CANCEL_LOW = guardCancel('guard-cancel-low', 'crouching');

/**
 * The Dervish's combat data. The move list is in the design's priority order: the specials
 * first, so a motion wins over the button it also fires; each trance move directly before its
 * plain one; a follow-up whose whirl condition fails falls through to the plain button;
 * `back-throw` before `throw`; the guard cancels last, so they start only out of blockstun
 * (A3 + A4 from neutral starts `spin`). Buffer, throw protection and hurtboxes are the
 * mannequin's values. Combo damage scaling and the juggle limit are below (the Bishop's
 * values). No `airBlock`, no `gainOnWhiff`.
 */
export const COMBAT: FighterCombatData = {
  maxHealth: 1000,
  buffer: 5,
  scaling: [100, 90, 80, 70, 60, 50, 40, 30],
  maxAirHits: 4,
  moves: [
    GRAND_FINALE,
    UPDRAFT,
    ENTER_TRANCE,
    TRANCE_REEL,
    REEL,
    TRANCE_OVER_TURN,
    OVER_TURN,
    TRANCE_UNDER_TURN,
    UNDER_TURN,
    TRANCE_SPIN,
    SPIN,
    LOW_SPIN,
    AIR_SPIN,
    STREAMER_LASH,
    HEEL_SWEEP,
    AIR_LASH,
    STREAMER_SNAP,
    STREAMER_SKIM,
    AIR_HEEL,
    PALM,
    TOE_TAP,
    AIR_KNEE,
    BACK_THROW,
    THROW,
    GUARD_CANCEL,
    GUARD_CANCEL_LOW,
  ],
  throwProtection: 6,
  resources: [{ id: 'meter', max: 100, start: 0 }],
  gainOnBeingHit: meter(3),
  state: [
    { kind: 'counter', id: 'whirl', min: 0, max: 3, start: 0 },
    { kind: 'mode', id: 'trance', values: ['off', 'on'], frames: 420 },
  ],
  hurtboxes: {
    standing: [{ x: -2000, y: 0, width: 4000, height: 17_500 }],
    crouching: [{ x: -2000, y: 0, width: 4000, height: 10_500 }],
    airborne: [{ x: -1200, y: 2000, width: 2400, height: 15_500 }],
  },
};
