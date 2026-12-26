// The fixture match of the analysis tests: the combat move set, two plans and their options.
import {
  CHAIN_LIGHT,
  HEAVY,
  KICK,
  LAUNCHER,
  LUNGE,
  MOVE_SET_BACK_THROW,
  MOVE_SET_BURST,
  MOVE_SET_FIREBALL,
  MOVE_SET_GUARD_CANCEL,
  MOVE_SET_HEAVY,
  MOVE_SET_LUNGE,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_THROW,
  moveSetCommands,
  moveSetFighter,
  PUNCH,
} from '@mortal-doctrine/combat/testing';
import type { FighterCombatData, Move } from '@mortal-doctrine/combat';
import type { MovementParameters } from '@mortal-doctrine/movement';
import { mirrorFrame } from '@mortal-doctrine/movement/testing';
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import type { InitialStateOptions, SimulationState } from '@mortal-doctrine/simulation';
import { MATCH_ARENA, SHORT_MATCH_RULES, type Policy } from '@mortal-doctrine/simulation/testing';
import type { Perception } from '../src/index';

const { LEFT, RIGHT, DOWN, A1, A2, A3, A4, A5, A6 } = InputBit;

export const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_OVERHEAD,
  MOVE_SET_LUNGE,
  MOVE_SET_BACK_THROW,
  MOVE_SET_THROW,
  MOVE_SET_GUARD_CANCEL,
  MOVE_SET_BURST,
);
/** `FIGHTER` starting with `meter` (of 100). */
export const withMeter = (meter: number) => ({
  ...FIGHTER,
  resources: [
    { id: 'meter', max: 100, start: meter },
    { id: 'focus', max: 3, start: 1 },
  ],
});
export const COMMANDS = moveSetCommands(FIGHTER);
/** The fighters 7000 apart: every strike and the throw reach. */
export const CLOSE = {
  commands: COMMANDS,
  combat: [FIGHTER, FIGHTER],
  arena: MATCH_ARENA,
} as const;
/** The default arena: 48000 apart, out of reach of everything but the fireball. */
export const FAR = { commands: COMMANDS, combat: [FIGHTER, FIGHTER] } as const;
export const MATCH = {
  ...CLOSE,
  match: { ...SHORT_MATCH_RULES, roundsToWin: 2, timerFrames: 900 },
} satisfies InitialStateOptions;

/** A policy's frame written facing right, for the fighter's facing. */
const facing = (state: SimulationState, player: 0 | 1, frame: InputFrame) =>
  state.fighters[player].facing === 1 ? frame : mirrorFrame(frame);

/**
 * A fixture plan: its rotation of attacks (the fireball, the super, the special, a throw...)
 * when it attacks, and its guard (with the guard cancel and the burst) when it does not. It
 * attacks in the rounds `attacks` returns true for. With a `perception` it techs a throw when it
 * sees the opponent in it (with none: on the first tick it is thrown) and each answer of its
 * rotation or its neutral guard may be dropped.
 */
export function plan(
  attacks: (round: number) => boolean,
  rotation: readonly (readonly InputFrame[])[],
) {
  return (perception?: Perception): Policy => {
    let queue: InputFrame[] = [];
    let count = 0;
    return (state, player) => {
      if (state.match && state.match.phase !== 'fight') {
        queue = [];
        return 0;
      }
      const { action, resources } = state.combat[player];
      const seen = perception?.opponent(state, player).combat ?? state.combat[player === 0 ? 1 : 0];
      if (queue.length === 0) {
        if (action.kind === 'stun') {
          if (action.stun === 'thrown') queue = [seen.action.kind === 'throw' ? A5 : LEFT];
          else if (action.stun === 'blockstun' && (resources?.meter ?? 0) >= 25) queue = [A3 | A4];
          else if (action.stun === 'hitstun' && (resources?.focus ?? 0) >= 1) queue = [A4 | A6];
          else queue = [LEFT];
        } else if (action.kind === 'neutral') {
          queue = attacks(state.match?.round ?? 1)
            ? [...(rotation[count++ % rotation.length] ?? [0])]
            : [LEFT, LEFT, LEFT];
          if (perception?.drops()) queue = queue.map(() => 0);
        } else {
          queue = [0];
        }
      }
      return facing(state, player, queue.shift() ?? 0);
    };
  };
}
const QCF = [DOWN, DOWN | RIGHT, RIGHT] as const;
export const brawler = plan(
  (round) => round !== 2,
  [[A1], [A1, 0, 0, 0, A3], [...QCF, RIGHT | A3], [A5], [A2], [A4], [...QCF, RIGHT | A1], [A3]],
);
export const counterer = plan(
  (round) => round !== 1,
  [[A3], [...QCF, RIGHT | A3], [A4], [A2], [A1], [A5], [A3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, A3]],
);

/** `policies` recording the frames they return, by tick. */
export function recorded(policies: readonly [Policy, Policy]) {
  const inputs: FrameInputs[] = [];
  const wrap =
    (policy: Policy, player: 0 | 1): Policy =>
    (state, own) => {
      const frame = policy(state, own);
      const tick = (inputs[state.frame] ??= [0, 0]) as [InputFrame, InputFrame];
      tick[player] = frame;
      return frame;
    };
  return { inputs, policies: [wrap(policies[0], 0), wrap(policies[1], 1)] as const };
}

// The combo explorer's fixtures: fighters whose routes can be enumerated by hand. No hitstop, no
// pushback and no walk-in acceleration, so with a move's button on tick 0 it hits on tick
// `startup` and its fighter can act again on tick `startup + active + recovery`; a defender hit
// on tick b with `hitstun` H can act again on tick b + H + 1, and a later hit on it is in the
// combo only before that tick.

type Box = Move['hitboxes'][number]['boxes'][number];
type Cancel = Move['cancels'][number];

/** A mid hitbox from the fighter's origin to `reach`, 2000 to 8000 up; no hitstop or pushback. */
const box = (damage: number, hitstun: number, extra: Partial<Box> = {}): Box => ({
  x: 0,
  y: 2000,
  width: 9000,
  height: 6000,
  group: 0,
  damage,
  hitstop: 0,
  hitstun,
  pushback: 0,
  launch: { vx: 0, vy: 0 },
  level: 'mid',
  blockstun: 5,
  blockPushback: 0,
  chip: 0,
  ...extra,
});

/** A standing move of `startup / active / recovery` with one hit group. */
const move = (
  id: string,
  command: string,
  [startup, active, recovery]: readonly [number, number, number],
  hit: Box | null,
  rest: Partial<Move> = {},
): Move => ({
  id,
  command,
  stance: 'standing',
  startup,
  active,
  recovery,
  hitboxes: hit ? [{ from: startup, to: startup + active - 1, boxes: [hit] }] : [],
  hurtboxes: [],
  cancels: [],
  ...rest,
});

const onHit = (into: string, from: number, to: number, extra: Partial<Cancel> = {}): Cancel => ({
  into,
  from,
  to,
  on: 'hit',
  ...extra,
});
/** A hit in the air ends the combo when the defender lands. */
const DOWN_ON_LANDING = { knockdown: { on: 'landing', frames: 20 } } as const;
const METER = { resource: 'meter', amount: 25 } as const;

/**
 * `jab` (A1, 3 / 2 / 6, 40): cancels on hit into `kick` and `smash`; a counter-hit doubles its
 * hitstun to 20, so a move started on its first free tick links only then.
 */
const JAB_MOVE = move(
  'jab',
  'punch',
  [3, 2, 6],
  box(40, 10, { ...DOWN_ON_LANDING, counter: { hitstun: 20 } }),
  {
    cancels: [onHit('kick', 3, 6), onHit('smash', 3, 6)],
  },
);
/** `kick` (A2, 4 / 2 / 10, 60): cancels on hit into `smash` for 25 `meter` on the cancel. */
const KICK_MOVE = move('kick', 'kick', [4, 2, 10], box(60, 12, DOWN_ON_LANDING), {
  cancels: [onHit('smash', 4, 8, { cost: METER })],
});
/** `launcher` (A3, 4 / 2 / 20, 50): launches straight up, cancels on hit into `jab`. */
const LAUNCHER_MOVE = move(
  'launcher',
  'heavy',
  [4, 2, 20],
  box(50, 10, { ...DOWN_ON_LANDING, launchGrounded: true, launch: { vx: 0, vy: 1000 } }),
  { cancels: [onHit('jab', 4, 8)] },
);
/** `smash` (A4, 3 / 2 / 20, 150): costs 25 `meter`. */
const SMASH_MOVE = move('smash', 'lunge', [3, 2, 20], box(150, 12, DOWN_ON_LANDING), {
  cost: METER,
});
/** `wave` (A6, 2 / 1 / 10): no hitbox, so it connects with nothing. */
const WAVE_MOVE = move('wave', 'launcher', [2, 1, 10], null);

const comboFighter = (moves: readonly Move[], maxAirHits = 1): FighterCombatData => ({
  maxHealth: 1000,
  buffer: 0,
  moves,
  maxAirHits,
  hurtboxes: {
    standing: [{ x: -4000, y: 0, width: 8000, height: 10_000 }],
    crouching: [{ x: -4000, y: 0, width: 8000, height: 6000 }],
    airborne: [{ x: -4000, y: 0, width: 8000, height: 10_000 }],
  },
  resources: [{ id: 'meter', max: 100, start: 0 }],
});

/** The combo fixture: one air hit per combo (`maxAirHits` 1). */
export const COMBO_FIGHTER = comboFighter([
  JAB_MOVE,
  KICK_MOVE,
  LAUNCHER_MOVE,
  SMASH_MOVE,
  WAVE_MOVE,
]);
/** The same with two air hits. */
export const COMBO_FIGHTER_TWO_AIR_HITS = comboFighter(COMBO_FIGHTER.moves, 2);

/**
 * `tap` (A1, 3 / 2 / 6, 10, 30 ticks of hitstun): cancels into itself on hit, with nothing moving
 * anyone: a combo that comes back to the same state.
 */
export const LOOP_FIGHTER = comboFighter([
  move('tap', 'punch', [3, 2, 6], box(10, 30), { cancels: [onHit('tap', 3, 8)] }),
]);

/** Forward, down, down-forward + A2: a motion that ends crouched. */
export const RISE: NonNullable<InitialStateOptions['commands']>[number] = {
  id: 'rise',
  motion: ['forward', 'down', 'down-forward'],
  trigger: { buttons: ['A2'], edge: 'press', chordWindow: 0 },
  maxFrames: 12,
};
/** A low hitbox, 0 to 3000 up: it reaches an airborne defender only as it comes down. */
const LOW = box(30, 10, { y: 0, height: 3000, ...DOWN_ON_LANDING });
/**
 * `launcher` (A3) launching high, then two identical low strikes: `sweep` on A1
 * and `rise` on forward, down, down-forward + A2.
 */
export const RISE_FIGHTER = comboFighter([
  move(
    'launcher',
    'heavy',
    [4, 2, 20],
    box(50, 10, { ...DOWN_ON_LANDING, launchGrounded: true, launch: { vx: 0, vy: 1500 } }),
  ),
  move('sweep', 'punch', [2, 2, 10], LOW),
  move('rise', 'rise', [2, 2, 10], LOW),
]);

/** Standing pushboxes 7000 wide (point blank 7000), a walk of 500 a tick with no acceleration. */
const COMBO_MOVEMENT: MovementParameters = {
  walkForwardSpeed: 500,
  walkBackSpeed: 500,
  walkAcceleration: 500,
  groundFriction: 1000,
  jumpVelocity: 2000,
  jumpForwardSpeed: 500,
  jumpBackSpeed: 500,
  gravity: 100,
  pushboxes: {
    standing: { width: 7000, height: 12_000 },
    crouching: { width: 7000, height: 7000 },
    airborne: { width: 6000, height: 8000 },
  },
};

/** A 40000-wide free-play session of `data` against itself. */
export const comboSession = (data: FighterCombatData) => (): InitialStateOptions => ({
  commands: [PUNCH, KICK, HEAVY, LUNGE, LAUNCHER, RISE],
  combat: [data, data],
  movement: [COMBO_MOVEMENT, COMBO_MOVEMENT],
  arena: { width: 40_000 },
});

/** The start inputs of every fixture move. */
export const COMBO_START: Readonly<Record<string, readonly InputFrame[]>> = {
  jab: [A1],
  kick: [A2],
  launcher: [A3],
  smash: [A4],
  wave: [A6],
  tap: [A1],
  sweep: [A1],
  rise: [RIGHT, DOWN, DOWN | RIGHT, DOWN | RIGHT | A2],
};
