// Public test fixtures (`@mortal-doctrine/character-bishop/testing`): the Bishop's two scripted
// game plans (docs/characters/bishop.md, "Playstyles"), which the playstyle tests play (their
// report is the match statistics of `@mortal-doctrine/analysis`). Policies that read the
// snapshot, for tests only: not an AI opponent. And how each move starts: its start inputs and
// its crafted start state, which his tests and the matchup matrix share; and his named-state
// starts in the combo explorer.
import type {
  FighterSetup,
  MatchupFighter,
  NamedStart,
  Perception,
} from '@mortal-doctrine/analysis';
import type { Move } from '@mortal-doctrine/combat';
import { mirror } from '@mortal-doctrine/commands/testing';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import type { FighterState, SimulationState } from '@mortal-doctrine/simulation';
import type { Policy } from '@mortal-doctrine/simulation/testing';
import { COMBAT } from './moves';

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3, A4, A5 } = InputBit;

type Combat = SimulationState['combat'][number];

/** What a policy reads of a snapshot, from one player's side. */
export interface View {
  readonly me: FighterState;
  readonly opponent: FighterState;
  readonly combat: Combat;
  readonly opponentCombat: Combat;
  /** Distance between the two origins. */
  readonly distance: number;
  /** The `testament` value; `new` for a fighter without the mode. */
  readonly testament: 'new' | 'old';
  readonly meter: number;
  /** The move the player is in, if any. */
  readonly move: (Combat['action'] & { kind: 'move' }) | undefined;
  /** The opponent is before the end of an attack's active frames within `reach`. */
  threatened(reach: number): boolean;
}

const moveOf = (combat: Combat): Move | undefined => {
  const { action } = combat;
  return action.kind === 'move'
    ? combat.data.moves.find(({ id }) => id === action.move)
    : undefined;
};

/**
 * `player`'s view of `state`. With a `perception` (`@mortal-doctrine/analysis`: human error) the
 * opponent's fields are the opponent as the perception shows it; its own are always the state's.
 */
export function view(state: SimulationState, player: 0 | 1, perception?: Perception): View {
  const other = player === 0 ? 1 : 0;
  const seen = perception?.opponent(state, player);
  const me = state.fighters[player];
  const opponent = seen?.fighter ?? state.fighters[other];
  const combat = state.combat[player];
  const opponentCombat = seen?.combat ?? state.combat[other];
  const distance = Math.abs(opponent.x - me.x);
  const { action } = combat;
  return {
    me,
    opponent,
    combat,
    opponentCombat,
    distance,
    testament: combat.state?.testament === 1 ? 'old' : 'new',
    meter: combat.resources?.meter ?? 0,
    move: action.kind === 'move' ? action : undefined,
    threatened(reach) {
      const purse = opponentCombat.projectiles?.some(({ x }) => Math.abs(x - me.x) < 6000);
      const attack = moveOf(opponentCombat);
      const { action: theirs } = opponentCombat;
      const striking =
        attack !== undefined &&
        theirs.kind === 'move' &&
        attack.hitboxes.length > 0 &&
        theirs.frame < attack.startup + attack.active;
      return purse === true || (striking && distance < reach);
    },
  };
}

/** Back, crouching against a low: the guard for what the opponent is doing. Facing right. */
export function guard(v: View): InputFrame {
  const level = moveOf(v.opponentCombat)?.hitboxes[0]?.boxes[0]?.level;
  return level === 'low' ? DOWN | LEFT : LEFT;
}

/** The inputs that start each special, facing right, the button on the last frame. */
const QCF = [DOWN, DOWN | RIGHT, RIGHT] as const;
const QCB = [DOWN, DOWN | LEFT, LEFT] as const;
const HCF = [LEFT, DOWN | LEFT, DOWN, DOWN | RIGHT, RIGHT] as const;
export const SPECIAL_INPUTS = {
  outreach: [...QCF, RIGHT | A2],
  collection: [...QCF, RIGHT | A1],
  'chain-swing': [...QCB, LEFT | A3],
  'final-appeal': [...HCF, RIGHT | A3],
} as const satisfies Record<string, readonly InputFrame[]>;

const crouching = (button: InputFrame) => [DOWN, DOWN | button];

/** The inputs that start each move from neutral, facing right, the button on the last frame. */
export const START: Readonly<Record<string, readonly InputFrame[]>> = {
  'open-hand': [A1],
  'knuckle-rap': crouching(A1),
  usher: [A2],
  'shin-kick': crouching(A2),
  'glad-hand': [A3],
  'leg-sweep': crouching(A3),
  'finger-wag': [RIGHT | A3],
  'turn-old': [A4],
  'pole-jab': [A1],
  'pole-skim': crouching(A1),
  'banner-swing': [A2],
  'pole-prod': crouching(A2),
  hoist: [A3],
  'box-drag': crouching(A3),
  'box-drop': [RIGHT | A3],
  'turn-new': [A4],
  // A neutral jump, the button on the next tick.
  'air-knee': [UP, A1],
  'air-kick': [UP, A2],
  'air-stomp': [UP, A3],
  throw: [A5],
  'back-throw': [LEFT | A5],
  ...SPECIAL_INPUTS,
};

/**
 * Ticks after the jump input on which each air move's button is pressed to hit a standing
 * defender at point blank.
 */
export const AIR_PRESS: Readonly<Record<string, number>> = {
  'air-knee': 26,
  'air-kick': 23,
  'air-stomp': 20,
};

export type Mode = 'new' | 'old';

/** The Testament a move needs (`requires`), if any. */
export function modeOf(id: string): Mode | undefined {
  const condition = COMBAT.moves.find((move) => move.id === id)?.requires?.[0];
  return condition?.kind === 'mode' ? (condition.value as Mode) : undefined;
}

/**
 * The crafted start state of a move: the Testament it needs and 100 `meter`; a guard cancel
 * starts out of 12 frames of blockstun, in its stance, holding its 50.
 */
export function startSetup(id: string): FighterSetup {
  const state = { testament: modeOf(id) === 'old' ? 1 : 0 };
  const move = COMBAT.moves.find((entry) => entry.id === id);
  if (!move?.fromStun) return { state, resources: { meter: 100 } };
  return {
    state,
    resources: { meter: 50 },
    action: { kind: 'stun', stun: 'blockstun', frames: 12, velocity: null },
    crouching: move.stance === 'crouching',
  };
}

/** A neutral jump, then the button `press` ticks after the jump input. */
const jumpIn = (press: number, button: InputFrame): InputFrame[] => [
  UP,
  ...Array<InputFrame>(press - 1).fill(0),
  button,
];

/**
 * The Bishop in the matchup matrix (`matchup` of `@mortal-doctrine/analysis`): `START`, the air
 * moves pressed to hit a standing defender, and the guard cancels' buttons.
 */
export const MATCHUP: MatchupFighter = {
  character: 'bishop',
  start: {
    ...START,
    ...Object.fromEntries(
      Object.entries(AIR_PRESS).map(([id, press]) => [id, jumpIn(press, START[id]?.[1] ?? 0)]),
    ),
    'guard-cancel': [A3 | A4],
    'guard-cancel-low': [DOWN | A3 | A4],
  },
  setup: startSetup,
};

/**
 * The Bishop's named-state starts in the combo explorer (`combos` of `@mortal-doctrine/analysis`):
 * New Testament (the default), then Old, whose moves need it.
 */
export const COMBO_STARTS: readonly NamedStart[] = [
  { label: 'new', setup: {} },
  { label: 'old', setup: { state: { testament: 1 } } },
];

/**
 * What a plan decides on a tick with nothing queued: the frames to play next, written facing
 * right. `follow` is the plan's answer while it is in a move (asked until it returns frames,
 * once per move instance); `neutral` when it is grounded and free.
 */
export interface Plan {
  follow(v: View): readonly InputFrame[] | undefined;
  neutral(v: View, count: number): readonly InputFrame[];
  /** Whether it spends 50 `meter` on the guard cancel when it is in blockstun. */
  readonly guardCancels: boolean;
}

/**
 * A policy from a plan. It plays queued frames to the end, holds its guard while stunned, techs
 * a throw and does nothing outside a match's `fight`. With a `perception` it sees its opponent
 * through it and each sequence of `follow` or `neutral` may be dropped (stun responses never
 * are). `count` counts its neutral decisions, for a plan's fixed rotation (no randomness).
 */
export function planPolicy(create: () => Plan): (perception?: Perception) => Policy {
  return (perception) => {
    const plan = create();
    let queue: InputFrame[] = [];
    let count = 0;
    let followed: { move: string; frame: number } | undefined;
    /** A sequence the plan answered with, or as many neutral frames when the perception drops it. */
    const played = (frames: readonly InputFrame[]): InputFrame[] =>
      perception?.drops() ? frames.map(() => 0) : [...frames];
    return (state, player) => {
      if (state.match && state.match.phase !== 'fight') {
        queue = [];
        followed = undefined;
        return 0;
      }
      const v = view(state, player, perception);
      const { action } = v.combat;
      if (queue.length === 0) {
        if (action.kind === 'stun') {
          // Thrown: the throw tech, as soon as it sees the opponent in its throw (with no
          // perception: on the first frame of its window).
          const thrown = action.stun === 'thrown' && v.opponentCombat.action.kind === 'throw';
          queue = [thrown ? A5 : guard(v)];
          if (plan.guardCancels && action.stun === 'blockstun' && v.meter >= 50) {
            queue = [(v.me.crouching ? DOWN : 0) | A3 | A4, 0];
          }
        } else if (action.kind === 'move') {
          // A new move instance: another move, or the same one started again.
          if (followed && (followed.move !== action.move || action.frame < followed.frame)) {
            followed = undefined;
          }
          const frames = followed ? undefined : plan.follow(v);
          if (frames) followed = { move: action.move, frame: action.frame };
          queue = frames ? played(frames) : [0];
        } else if (action.kind === 'neutral' && v.me.grounded) {
          followed = undefined;
          queue = played(plan.neutral(v, count++));
        }
      }
      const frame = queue.shift() ?? 0;
      return v.me.facing === 1 ? frame : mirror(frame);
    };
  };
}

const hit = (move: NonNullable<View['move']>) => move.connected.length > move.blocked.length;
const connected = (move: NonNullable<View['move']>) => move.connected.length > 0;

/**
 * Pulpit: stay in Old and own the space in front of him. One raw `turn-old` a round (the round
 * reset returns the Testament to New), purses from range, the pole against an advance, `hoist`
 * against a jump, 50 `meter` kept for the guard cancel, and `final-appeal` only from a landed
 * `hoist` at 100.
 */
export const createPulpit = planPolicy(() => ({
  guardCancels: true,
  follow(v) {
    const { move } = v;
    if (!move || !hit(move)) return undefined;
    if (move.move === 'hoist' && v.meter === 100) return SPECIAL_INPUTS['final-appeal'];
    if (move.move === 'pole-jab') return SPECIAL_INPUTS['chain-swing'];
    return undefined;
  },
  neutral(v, count) {
    if (v.testament === 'new') return [A4];
    if (v.threatened(16_000)) return [guard(v)];
    if (!v.opponent.grounded) return v.distance < 9000 ? [A3] : [0];
    if (v.distance > 15_000) {
      return v.combat.projectiles?.length ? [0] : SPECIAL_INPUTS.collection;
    }
    // In pole range: the jab, and every third time the wider swing.
    return v.distance > 9000 && count % 3 === 2 ? [A2] : [A1];
  },
}));

/**
 * Mission: stay close in New. Walk in (or `outreach` in), press with the light string, the low,
 * the overhead and the throw in rotation, and turn a connected `outreach` into Old with the
 * 25-`meter` switch: the linked `pole-jab` and, while he holds the `meter` for what follows,
 * `chain-swing`, then `final-appeal` for 50 or back to New for 25; otherwise a raw `turn-new`.
 * It spends `meter` as it comes and keeps none for the guard cancel.
 */
export const createMission = planPolicy(() => ({
  guardCancels: false,
  follow(v) {
    const { move } = v;
    if (!move) return undefined;
    switch (move.move) {
      case 'open-hand':
        return connected(move) ? [A2] : undefined;
      case 'usher':
        return connected(move) ? SPECIAL_INPUTS.outreach : undefined;
      case 'outreach':
        return connected(move) && v.meter >= 25 ? [A4] : undefined;
      case 'shin-kick':
        return hit(move) ? [DOWN | A3] : undefined;
      // The link: the jab is buffered at the end of the switch.
      case 'turn-old':
        return move.frame >= 10 ? [A1] : undefined;
      // Only with the meter for what follows it: left alone the swing is minus on hit.
      case 'pole-jab':
        return hit(move) && v.meter >= 25 ? SPECIAL_INPUTS['chain-swing'] : undefined;
      case 'chain-swing':
        if (move.connected.length < 2) return undefined;
        if (hit(move) && v.meter >= 50) return SPECIAL_INPUTS['final-appeal'];
        return v.meter >= 25 ? [A4] : undefined;
      default:
        return undefined;
    }
  },
  neutral(v, count) {
    if (v.threatened(16_000)) return [guard(v)];
    // Left in Old by a conversion that did not go on: back to New.
    if (v.testament === 'old') return [A4];
    if (v.distance > 12_500) return [RIGHT];
    if (v.distance > 8000) return count % 2 === 0 ? SPECIAL_INPUTS.outreach : [RIGHT];
    switch (count % 4) {
      case 0:
        return [A1];
      case 1:
        return [DOWN, DOWN | A2];
      case 2:
        return [A5];
      default:
        return [RIGHT | A3];
    }
  },
}));
