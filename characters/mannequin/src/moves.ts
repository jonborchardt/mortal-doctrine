// The mannequin's combat data: its eighteen moves, resources, named states and hurtboxes.
// Positions and sizes are in sub-units, facing right; times are frames.
import type { FighterCombatData, Move } from '@mortal-doctrine/combat';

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

/**
 * Standing `punch`: 3 / 2 / 6 (11 frames), 30 damage. On hit it cancels into
 * `heavy` or `special` on move frames 4..7.
 */
const LIGHT: Move = {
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
 * Standing `punch` (A1) while the `stance` mode is `fury` (90 ticks after the overhead starts):
 * the light's frame data and hitbox (3 / 2 / 6), without its cancels. On move frames 4..7 it
 * cancels into the `heavy` (A3), hit or not, but only while the `marked` flag is set. Directly
 * before the light in the move list: in fury A1 starts it instead; otherwise the light.
 */
const FURY_JAB: Move = {
  id: 'fury-jab',
  command: LIGHT.command,
  stance: LIGHT.stance,
  startup: LIGHT.startup,
  active: LIGHT.active,
  recovery: LIGHT.recovery,
  hitboxes: LIGHT.hitboxes,
  hurtboxes: LIGHT.hurtboxes,
  requires: [{ kind: 'mode', state: 'stance', value: 'fury' }],
  cancels: [
    {
      into: 'heavy',
      from: 4,
      to: 7,
      on: 'always',
      requires: [{ kind: 'counter', state: 'marked', compare: 'eq', value: 1 }],
    },
  ],
};

/**
 * Standing : 4 / 3 / 12 (19 frames), 70 damage. On hit or block it cancels into `special`
 * on move frames 5..9, and out of its recovery, on move frames 10..16, for 30 `meter`.
 */
const HEAVY: Move = {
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
  cancels: [
    { into: 'special', from: 5, to: 9, on: 'either' },
    { into: 'special', from: 10, to: 16, on: 'either', cost: { resource: 'meter', amount: 30 } },
  ],
};

/**
 * Standing `special` (quarter-circle forward + A2): 6 / 3 / 20 (29 frames), 120 damage. On hit
 * or block it cancels into the `super` on move frames 7..14.
 */
const SPECIAL: Move = {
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
  cancels: [{ into: 'super', from: 7, to: 14, on: 'either' }],
};

/**
 * Crouching `punch`: 5 / 3 / 8 (16 frames), a `low` along the ground, 40 damage. Slower than the
 * light; a standing guard does not stop it. Starting it sets the `marked` flag.
 */
const LOW: Move = {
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
const JUMP_ATTACK: Move = {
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
const OVERHEAD: Move = {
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

/**
 * Standing `lunge` (A4): 4 / 3 / 12 (19 frames), a `mid` thrust, 60 damage. Its `motion` carries
 * the fighter forward 1000 sub-units a frame on move frames 1..6 (6000 in all); from frame 7
 * ground friction stops the slide (600, 200, then 0 with the default 400 friction). Its hit gains
 * the attacker 20 `meter`, a block 10; a hit also adds 1 to its `streak`, a block takes 1.
 */
const LUNGE: Move = {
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
const SWEEP: Move = {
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

/**
 * Standing `launcher` (A6): 6 / 3 / 14 (23 frames), a rising `mid`, 60 damage. A hit launches a
 * grounded defender too (`launchGrounded`, `launch: { vx: 150, vy: 1800 }`), so it can be
 * juggled, and it goes down for 12 frames when it lands (`knockdown: { on: 'landing' }`, the
 * shorter length).
 */
const LAUNCHER: Move = {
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
const WALL_BOUNCE: Move = {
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
const GROUND_BOUNCE: Move = {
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

/**
 * The throw's data: the throw box reaches 6000 in front of the fighter
 * (1000..6000, 5000..11000 up); a 40-frame sequence, 90 damage on sequence frame 20, the defender
 * released 8000 in front and down for 30 frames; the tech an 8-frame window, 12 frames of
 * recovery and 800 pushback speed.
 */
const THROW_DATA: NonNullable<Move['throw']> = {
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
const THROW: Move = {
  id: 'throw',
  command: 'throw',
  stance: 'standing',
  startup: 3,
  active: 2,
  recovery: 20,
  hitboxes: [],
  hurtboxes: [],
  cancels: [],
  throw: THROW_DATA,
};

/** `THROW` on back + A5 (`BACK_THROW`): the defender lands 8000 behind the attacker. */
const BACK_THROW: Move = {
  ...THROW,
  id: 'back-throw',
  command: 'back-throw',
  throw: { ...THROW_DATA, x: -8000 },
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
const FIREBALL: Move = {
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

/**
 * The two resources: `meter` (0 of 100 at the start; spent by the super, the heavy's
 * costed cancel and the guard cancel) and `focus` (1 of 3; spent by the burst).
 */
const RESOURCES: NonNullable<FighterCombatData['resources']> = [
  { id: 'meter', max: 100, start: 0 },
  { id: 'focus', max: 3, start: 1 },
];

/**
 * The three named states: the `marked` flag (set by the low, cleared by the sweep), the `streak`
 * counter (the lunge's hits add 1, its blocks take 1) and the `stance` mode (`fury` for 90 ticks
 * after the overhead starts).
 */
const STATE: NonNullable<FighterCombatData['state']> = [
  { kind: 'counter', id: 'marked', min: 0, max: 1, start: 0 },
  { kind: 'counter', id: 'streak', min: 0, max: 3, start: 0 },
  { kind: 'mode', id: 'stance', values: ['neutral', 'fury'], frames: 90 },
];

/**
 * Standing `super` (quarter-circle forward + A1): 8 / 4 / 24 (36 frames), a wide `mid`, 200
 * damage. It costs 50 `meter`, so it starts only with that much (else the same input starts the
 * light). The `special` cancels into it.
 */
const SUPER: Move = {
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

/**
 * Standing `burst` (A4 + A6): 3 / 3 / 24 (30 frames), a `mid` all around the fighter (6000 behind
 * to 11000 in front), 20 damage, knocking a grounded defender down for 30 frames. It starts out
 * of `hitstun` for 1 `focus` (`fromStun.hitstun`): the answer to an attacker who keeps attacking.
 * Blocked, it is 18 frames behind. Last in the move list, it never starts from neutral: the
 * lunge or the launcher, which its input also fires, comes first.
 */
const BURST: Move = {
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
 * attacking into a guard. Blocked, it is 14 frames behind. Last but one in the move list, it never
 * starts from neutral: the heavy or the lunge, which its input also fires, comes first.
 */
const GUARD_CANCEL: Move = {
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
 * The mannequin's combat data: eighteen moves, a 5-frame buffer, 6 frames of throw protection,
 * hurtboxes for its rig (175 world units tall; 105 crouching), two resources and three named
 * states. Light → heavy → special cancels, the heavy cancels into the special out of its recovery
 * for 30 `meter`, and the special into the `super` (50 `meter`). Being hit gains a fighter 5
 * `meter`. The order decides which move an input starts: `super` comes before `light`,
 * `special` before `overhead` and `fireball` (a projectile) before `heavy`, so a motion wins
 * over the button it also fires; `fury-jab` directly before `light`; `back-throw` before
 * `throw`, so back + A5 (which fires both commands) throws backwards. `wall-bounce` and
 * `ground-bounce` are the crouching moves of the `lunge` and `launcher` commands.
 * `guard-cancel` and `burst` come last: they start out of `blockstun` (25 `meter`) and
 * `hitstun` (1 `focus`), where no other move can, and never from neutral, where the standing
 * move of one of their buttons (heavy, lunge) always comes first.
 */
export const COMBAT: FighterCombatData = {
  maxHealth: 1000,
  buffer: 5,
  moves: [
    SUPER,
    SPECIAL,
    FIREBALL,
    HEAVY,
    FURY_JAB,
    LIGHT,
    LUNGE,
    LOW,
    JUMP_ATTACK,
    OVERHEAD,
    SWEEP,
    LAUNCHER,
    BACK_THROW,
    THROW,
    WALL_BOUNCE,
    GROUND_BOUNCE,
    GUARD_CANCEL,
    BURST,
  ],
  throwProtection: 6,
  resources: RESOURCES,
  gainOnBeingHit: [{ resource: 'meter', amount: 5 }],
  state: STATE,
  hurtboxes: {
    standing: [{ x: -2000, y: 0, width: 4000, height: 17_500 }],
    crouching: [{ x: -2000, y: 0, width: 4000, height: 10_500 }],
    airborne: [{ x: -1200, y: 2000, width: 2400, height: 15_500 }],
  },
};
