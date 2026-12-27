// The Bishop's combat data (docs/characters/bishop.md): 27 moves, the `testament` mode, `meter`.
// Positions and sizes are in sub-units, facing right; times are frames. The numbers are a first
// pass inside the design's ranges; the measured frame data is the table in the README.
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
  /** Launch, knockdown and the like. */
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

const NEW = [{ kind: 'mode', state: 'testament', value: 'new' }] as const;
const OLD = [{ kind: 'mode', state: 'testament', value: 'old' }] as const;

interface Normal {
  readonly id: string;
  readonly command: string;
  readonly stance: Move['stance'];
  readonly frames: readonly [startup: number, active: number, recovery: number];
  readonly strike: Strike;
  readonly cancels?: readonly Cancel[];
  readonly requires?: Move['requires'];
}

/** A move with one hitbox, out on all of its active frames. */
function normal({ id, command, stance, frames, strike, cancels, requires }: Normal): Move {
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
    ...(requires && { requires }),
  };
}

const cancel = (into: string, from: number, to: number, on: Cancel['on']): Cancel => ({
  into,
  from,
  to,
  on,
});
/** A Testament switch out of a special: 25 `meter` on the cancel entry. */
const SWITCH_COST = { cost: { resource: 'meter', amount: 25 } };

// New Testament: quick unarmed strikes. Low damage, safe on block.

/** Standing A1: 4 / 2 / 7, the fastest button. Cancels into `usher` and `glad-hand`. */
const OPEN_HAND = normal({
  id: 'open-hand',
  command: 'light',
  stance: 'standing',
  frames: [4, 2, 7],
  requires: NEW,
  strike: {
    box: { x: 2000, y: 8000, width: 5000, height: 3000 },
    damage: 30,
    level: 'mid',
    hitstop: 4,
    hitstun: 12,
    blockstun: 9,
    pushback: 400,
  },
  cancels: [cancel('usher', 5, 10, 'either'), cancel('glad-hand', 5, 10, 'either')],
});

/** Crouching A1: 5 / 2 / 8. Starts the crouching chain; it does not reach up. */
const KNUCKLE_RAP = normal({
  id: 'knuckle-rap',
  command: 'light',
  stance: 'crouching',
  frames: [5, 2, 8],
  requires: NEW,
  strike: {
    box: { x: 2000, y: 4000, width: 5000, height: 2500 },
    damage: 30,
    level: 'mid',
    hitstop: 4,
    hitstun: 12,
    blockstun: 9,
    pushback: 400,
  },
  cancels: [cancel('shin-kick', 6, 11, 'either')],
});

/** Standing A2: 7 / 3 / 11, the pressure button. Cancels into `glad-hand` and `outreach`. */
const USHER = normal({
  id: 'usher',
  command: 'medium',
  stance: 'standing',
  frames: [7, 3, 11],
  requires: NEW,
  strike: {
    box: { x: 2000, y: 7000, width: 6000, height: 3500 },
    damage: 50,
    level: 'mid',
    hitstop: 4,
    hitstun: 15,
    blockstun: 12,
    pushback: 400,
  },
  cancels: [cancel('glad-hand', 8, 15, 'either'), cancel('outreach', 8, 15, 'either')],
});

/** Crouching A2: 8 / 3 / 12, the low of the high/low/throw choice. Into `leg-sweep` on hit. */
const SHIN_KICK = normal({
  id: 'shin-kick',
  command: 'medium',
  stance: 'crouching',
  frames: [8, 3, 12],
  requires: NEW,
  strike: {
    box: { x: 2000, y: 0, width: 6500, height: 2500 },
    damage: 45,
    level: 'low',
    hitstop: 4,
    hitstun: 16,
    blockstun: 12,
    pushback: 400,
  },
  cancels: [cancel('leg-sweep', 9, 16, 'hit')],
});

/**
 * Standing A3: 11 / 3 / 17, a shove, the branch point of New. On hit or block it cancels into
 * `outreach` from move frame 15 (late enough that a blocked one leaves a gap), and on block only
 * into `finger-wag`.
 */
const GLAD_HAND = normal({
  id: 'glad-hand',
  command: 'heavy',
  stance: 'standing',
  frames: [11, 3, 17],
  requires: NEW,
  strike: {
    box: { x: 2000, y: 7000, width: 6500, height: 4000 },
    damage: 75,
    level: 'mid',
    hitstop: 5,
    hitstun: 19,
    blockstun: 15,
    pushback: 400,
  },
  cancels: [cancel('outreach', 15, 22, 'either'), cancel('finger-wag', 12, 22, 'block')],
});

/** Crouching A3: 11 / 3 / 24, the low ender: a hard knockdown (40 frames). */
const LEG_SWEEP = normal({
  id: 'leg-sweep',
  command: 'heavy',
  stance: 'crouching',
  frames: [11, 3, 24],
  requires: NEW,
  strike: {
    box: { x: 2000, y: 0, width: 7500, height: 2000 },
    damage: 75,
    level: 'low',
    hitstop: 5,
    hitstun: 18,
    blockstun: 15,
    pushback: 600,
    extra: { knockdown: { on: 'hit', frames: 40 } },
  },
});

/** Forward + A3: 22 / 3 / 15, the overhead chop: a crouching guard fails. */
const FINGER_WAG = normal({
  id: 'finger-wag',
  command: 'overhead',
  stance: 'standing',
  frames: [22, 3, 15],
  requires: NEW,
  strike: {
    box: { x: 2000, y: 6000, width: 6000, height: 10_000 },
    damage: 65,
    level: 'high',
    hitstop: 5,
    hitstun: 20,
    blockstun: 12,
    pushback: 400,
  },
});

/**
 * Quarter-circle forward + A2: 13 / 5 / 18, the advancing shoulder. Its `motion` carries him
 * 7200 forward on move frames 1..12 and then stops him dead. On hit or block it cancels into
 * `turn-old` for 25 `meter` on move frames 14..26.
 */
const OUTREACH: Move = {
  ...normal({
    id: 'outreach',
    command: 'qcf-medium',
    stance: 'standing',
    frames: [13, 5, 18],
    requires: NEW,
    strike: {
      box: { x: 1000, y: 6000, width: 5000, height: 6000 },
      damage: 85,
      level: 'mid',
      hitstop: 6,
      hitstun: 24,
      blockstun: 17,
      pushback: 400,
    },
    cancels: [{ ...cancel('turn-old', 14, 26, 'either'), ...SWITCH_COST }],
  }),
  motion: [
    { from: 1, to: 12, vx: 600, vy: 0 },
    { from: 13, to: 17, vx: 0, vy: 0 },
  ],
  // The box travels with him: it covers the 7200 of the advance too.
  proximity: proximity(13_200),
};

/**
 * A Testament switch: 15 frames with no hitbox, in which he cannot block. Free from neutral;
 * out of a special it is a 25-`meter` cancel entry on that special.
 */
const turn = (id: string, from: typeof NEW | typeof OLD, to: 'new' | 'old'): Move => ({
  id,
  command: 'testament',
  stance: 'standing',
  startup: 7,
  active: 1,
  recovery: 7,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
  requires: from,
  onStart: [{ op: 'enter', state: 'testament', value: to }],
});
const TURN_OLD = turn('turn-old', NEW, 'old');
const TURN_NEW = turn('turn-new', OLD, 'new');

// Old Testament: the appeal pole and the collection box. Long, slow, punishable.

/** Standing A1: 7 / 3 / 13, the long straight poke and the fastest Old button. */
const POLE_JAB = normal({
  id: 'pole-jab',
  command: 'light',
  stance: 'standing',
  frames: [7, 3, 13],
  requires: OLD,
  strike: {
    box: { x: 2000, y: 9000, width: 11_000, height: 2000 },
    damage: 50,
    level: 'mid',
    hitstop: 4,
    hitstun: 20,
    blockstun: 11,
    pushback: 400,
  },
  cancels: [
    cancel('banner-swing', 8, 15, 'either'),
    cancel('collection', 8, 15, 'either'),
    cancel('chain-swing', 8, 15, 'hit'),
  ],
});

/** Crouching A1: 10 / 3 / 15, the long low poke. Into `box-drag` on hit. */
const POLE_SKIM = normal({
  id: 'pole-skim',
  command: 'light',
  stance: 'crouching',
  frames: [10, 3, 15],
  requires: OLD,
  strike: {
    box: { x: 2000, y: 0, width: 11_000, height: 2000 },
    damage: 45,
    level: 'low',
    hitstop: 4,
    hitstun: 18,
    blockstun: 11,
    pushback: 400,
  },
  cancels: [cancel('box-drag', 11, 18, 'hit')],
});

/** Standing A2: 12 / 4 / 18, the wide swing that controls the space in front of him. */
const BANNER_SWING = normal({
  id: 'banner-swing',
  command: 'medium',
  stance: 'standing',
  frames: [12, 4, 18],
  requires: OLD,
  strike: {
    box: { x: 2000, y: 6000, width: 12_000, height: 6000 },
    damage: 75,
    level: 'mid',
    hitstop: 5,
    hitstun: 20,
    blockstun: 14,
    pushback: 600,
  },
  cancels: [cancel('collection', 13, 22, 'either'), cancel('chain-swing', 13, 22, 'hit')],
});

/**
 * Crouching A2: 11 / 4 / 18, aimed up and forward: its box starts at the top of his own
 * crouching hurtbox (12000, the tallest crouch), so it stops hops and passes over a crouch.
 */
const POLE_PROD = normal({
  id: 'pole-prod',
  command: 'medium',
  stance: 'crouching',
  frames: [11, 4, 18],
  requires: OLD,
  strike: {
    box: { x: 4000, y: 12_000, width: 9000, height: 7000 },
    damage: 60,
    level: 'mid',
    hitstop: 5,
    hitstun: 20,
    blockstun: 14,
    pushback: 600,
  },
});

/**
 * Standing A3: 10 / 4 / 28, the anti-air and launcher: a hit launches a grounded defender too
 * (soft knockdown on landing). On hit it cancels into `chain-swing`, or into `final-appeal`
 * (which costs 50 `meter`).
 */
const HOIST = normal({
  id: 'hoist',
  command: 'heavy',
  stance: 'standing',
  frames: [10, 4, 28],
  requires: OLD,
  strike: {
    box: { x: 1000, y: 6000, width: 6000, height: 18_000 },
    damage: 85,
    level: 'mid',
    hitstop: 5,
    hitstun: 20,
    blockstun: 15,
    pushback: 600,
    extra: {
      launch: { vx: 200, vy: 1300 },
      launchGrounded: true,
      knockdown: { on: 'landing', frames: 12 },
    },
  },
  cancels: [cancel('chain-swing', 11, 20, 'hit'), cancel('final-appeal', 11, 20, 'hit')],
});

/** Crouching A3: 13 / 4 / 20, the long low: a soft knockdown (14 frames). */
const BOX_DRAG = normal({
  id: 'box-drag',
  command: 'heavy',
  stance: 'crouching',
  frames: [13, 4, 20],
  requires: OLD,
  strike: {
    box: { x: 2000, y: 0, width: 10_000, height: 2500 },
    damage: 70,
    level: 'low',
    hitstop: 5,
    hitstun: 18,
    blockstun: 15,
    pushback: 600,
    extra: { knockdown: { on: 'hit', frames: 14 } },
  },
});

/**
 * Forward + A3: 22 / 3 / 24, the slow overhead smash. A hit bounces a grounded defender off the
 * floor (a low launch) into a soft knockdown on landing, so the cancel into `final-appeal`
 * (on hit, 50 `meter`) still connects: nothing hits a fighter that is already down.
 */
const BOX_DROP = normal({
  id: 'box-drop',
  command: 'overhead',
  stance: 'standing',
  frames: [22, 3, 24],
  requires: OLD,
  strike: {
    box: { x: 2000, y: 4000, width: 6000, height: 13_000 },
    damage: 120,
    level: 'high',
    hitstop: 6,
    hitstun: 20,
    blockstun: 17,
    pushback: 600,
    extra: {
      launch: { vx: 200, vy: 1000 },
      launchGrounded: true,
      knockdown: { on: 'landing', frames: 14 },
    },
  },
  cancels: [cancel('final-appeal', 23, 32, 'hit')],
});

/** The coin purse: a 3000 x 3000 `mid`, 55 damage, 600 a tick, one on screen. Gains 5 / 2. */
const PURSE: NonNullable<Move['projectile']> = {
  frame: 16,
  offset: { x: 6000, y: 10_000 },
  velocity: { vx: 600, vy: 0 },
  hitbox: {
    x: -1500,
    y: -1500,
    width: 3000,
    height: 3000,
    group: 0,
    damage: 55,
    hitstop: 8,
    hitstun: 18,
    pushback: 800,
    launch: { vx: 400, vy: 1000 },
    level: 'mid',
    blockstun: 17,
    blockPushback: 600,
    chip: 2,
    gainOnHit: meter(5),
    gainOnBlock: meter(2),
  },
  lifetime: 160,
  hits: 1,
  limit: 1,
};

/**
 * Quarter-circle forward + A1: 48 frames, no hitbox of its own; the purse spawns on move frame
 * 16. From move frame 24, hit or not, it cancels into `turn-new` for 25 `meter`. That window
 * opens late: wherever the purse hits, no New move links after the switch (`open-hand` point
 * blank and `outreach` at range, the closest cases, still link from frame 23), so the switch out
 * of Old is one-way here too (#699).
 */
const COLLECTION: Move = {
  id: 'collection',
  command: 'qcf-light',
  stance: 'standing',
  startup: 16,
  active: 2,
  recovery: 30,
  hitboxes: [],
  hurtboxes: [],
  cancels: [{ ...cancel('turn-new', 24, 30, 'always'), ...SWITCH_COST }],
  proximity: proximity(8000),
  requires: OLD,
  projectile: PURSE,
};

/** What the two juggling specials give an airborne defender: a low relaunch, so the next hit reaches. */
const JUGGLE = { vx: 200, vy: 500 };

const CHAIN_BOX: Box = { x: 2000, y: 5000, width: 12_000, height: 6000 };
const chainHit = (group: number, hitstun: number): Hitbox =>
  hitbox({
    box: CHAIN_BOX,
    group,
    damage: 55,
    level: 'mid',
    hitstop: 5,
    hitstun,
    blockstun: 16,
    pushback: 400,
    extra: { launch: JUGGLE },
  });

/**
 * Quarter-circle back + A3: 18 / 7 / 24, the collection box swung on its chain: two hits (groups
 * 0 and 1, move frames 18..20 and 22..24). After the second, on hit it cancels into
 * `final-appeal` (50 `meter`), and on hit or block into `turn-new` for 25. That window opens late
 * (move frame 28): `turn-new` leaves him +4 on hit, too little for `open-hand` to link, so the
 * switch out of Old is one-way (#695).
 */
const CHAIN_SWING: Move = {
  id: 'chain-swing',
  command: 'qcb-heavy',
  stance: 'standing',
  startup: 18,
  active: 7,
  recovery: 24,
  hitboxes: [
    { from: 18, to: 20, boxes: [chainHit(0, 20)] },
    { from: 22, to: 24, boxes: [chainHit(1, 24)] },
  ],
  hurtboxes: [],
  cancels: [
    cancel('final-appeal', 23, 34, 'hit'),
    { ...cancel('turn-new', 28, 34, 'either'), ...SWITCH_COST },
  ],
  proximity: proximity(14_000),
  requires: OLD,
};

const appealHit = (group: number, box: Box, damage: number, extra?: Partial<Hitbox>): Hitbox =>
  hitbox({
    box,
    group,
    damage,
    level: 'mid',
    hitstop: 6,
    hitstun: 24,
    blockstun: 16,
    pushback: 400,
    extra: { launch: JUGGLE, ...extra },
  });
const APPEAL_POLE: Box = { x: 2000, y: 4000, width: 11_000, height: 9000 };
const APPEAL_BOX: Box = { x: 2000, y: 2000, width: 10_000, height: 12_000 };

/**
 * Half-circle forward + A3: 10 / 14 / 38, the finishing move, 50 `meter`. Three hits (the pole
 * twice, then the box: 70, 70 and 100 damage on move frames 10, 15 and 20); the last is a hard
 * knockdown (40 frames).
 */
const FINAL_APPEAL: Move = {
  id: 'final-appeal',
  command: 'hcf-heavy',
  stance: 'standing',
  startup: 10,
  active: 14,
  recovery: 38,
  hitboxes: [
    { from: 10, to: 13, boxes: [appealHit(0, APPEAL_POLE, 70)] },
    { from: 15, to: 18, boxes: [appealHit(1, APPEAL_POLE, 70)] },
    {
      from: 20,
      to: 23,
      boxes: [appealHit(2, APPEAL_BOX, 100, { knockdown: { on: 'hit', frames: 40 } })],
    },
  ],
  hurtboxes: [],
  cancels: [],
  proximity: proximity(13_000),
  requires: OLD,
  cost: { resource: 'meter', amount: 50 },
};

// Both Testaments: no `requires`.

/** An air move's proximity box reaches down to the ground from the top of a jump. */
const AIR_PROXIMITY: Box = { x: 0, y: -21_000, width: 8500, height: 27_000 };
const airNormal = (data: Normal): Move => ({ ...normal(data), proximity: AIR_PROXIMITY });

/** Airborne A1: 5, then active until he lands (40 frames outlast a jump). Fast air-to-air. */
const AIR_KNEE = airNormal({
  id: 'air-knee',
  command: 'light',
  stance: 'airborne',
  frames: [5, 40, 0],
  strike: {
    box: { x: 1000, y: 0, width: 4500, height: 5000 },
    damage: 35,
    level: 'high',
    hitstop: 4,
    hitstun: 14,
    blockstun: 10,
    pushback: 400,
  },
});

/** Airborne A2: 8 / 7, then recovery until he lands. The jump-in. */
const AIR_KICK = airNormal({
  id: 'air-kick',
  command: 'medium',
  stance: 'airborne',
  frames: [8, 7, 25],
  strike: {
    box: { x: 1500, y: -1000, width: 5000, height: 6000 },
    damage: 55,
    level: 'high',
    hitstop: 4,
    hitstun: 18,
    blockstun: 12,
    pushback: 400,
  },
});

/** Airborne A3: 11 / 5, then recovery until he lands. Steep, with the most hitstun. */
const AIR_STOMP = airNormal({
  id: 'air-stomp',
  command: 'heavy',
  stance: 'airborne',
  frames: [11, 5, 25],
  strike: {
    box: { x: 1500, y: -2000, width: 5000, height: 6000 },
    damage: 80,
    level: 'high',
    hitstop: 5,
    hitstun: 24,
    blockstun: 14,
    pushback: 400,
  },
});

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

/** Standing A5: 5 / 2 / 22 when it whiffs. Beats a guard; no cost and no `meter` gain. */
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
 * damage, +2 on hit and -14 on block. Last in the move list, so from neutral the chord starts a
 * Testament switch instead. One move per guard: standing and crouching.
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
 * The Bishop's combat data. The move list is in the design's priority order: the specials
 * first, so a motion wins over the button it also fires and `final-appeal` (whose input ends on
 * forward + A3) over an overhead; the Testament switches before the heavies, so A3 + A4 from
 * neutral switches; `back-throw` before `throw`; the guard cancels last, so they start only out
 * of blockstun. Buffer and throw protection are the mannequin's values. Combo damage
 * scaling and the juggle limit are below (4 air hits: `hoist` > `chain-swing` >
 * `final-appeal`), the Dervish's values too. No `airBlock`, no `gainOnWhiff`.
 *
 * The hurtboxes follow his drawn head, not the mitre (#645, `tests/hurtboxes.test.ts`).
 */
export const COMBAT: FighterCombatData = {
  maxHealth: 1000,
  buffer: 5,
  scaling: [100, 90, 80, 70, 60, 50, 40, 30],
  maxAirHits: 4,
  moves: [
    FINAL_APPEAL,
    COLLECTION,
    CHAIN_SWING,
    OUTREACH,
    FINGER_WAG,
    BOX_DROP,
    TURN_OLD,
    TURN_NEW,
    GLAD_HAND,
    LEG_SWEEP,
    HOIST,
    BOX_DRAG,
    AIR_STOMP,
    USHER,
    SHIN_KICK,
    BANNER_SWING,
    POLE_PROD,
    AIR_KICK,
    OPEN_HAND,
    KNUCKLE_RAP,
    POLE_JAB,
    POLE_SKIM,
    AIR_KNEE,
    BACK_THROW,
    THROW,
    GUARD_CANCEL,
    GUARD_CANCEL_LOW,
  ],
  throwProtection: 6,
  resources: [{ id: 'meter', max: 100, start: 0 }],
  gainOnBeingHit: meter(3),
  state: [{ kind: 'mode', id: 'testament', values: ['new', 'old'] }],
  hurtboxes: {
    standing: [{ x: -2000, y: 0, width: 4000, height: 17_500 }],
    crouching: [{ x: -2000, y: 0, width: 4000, height: 12_000 }],
    airborne: [{ x: -1200, y: 2000, width: 2400, height: 14_000 }],
  },
};
