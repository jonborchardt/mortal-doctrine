// Public test fixtures (`@mortal-doctrine/character-dervish/testing`): the Dervish's two scripted
// game plans (docs/characters/dervish.md, "Playstyles"), which the playstyle tests play (their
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
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import type { FighterState, SimulationState } from '@mortal-doctrine/simulation';
import type { Policy } from '@mortal-doctrine/simulation/testing';
import { COMBAT } from './moves';

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3, A4, A5 } = InputBit;

/** `frame` with left and right swapped: an input written facing right, for a fighter facing left. */
const mirror = (frame: InputFrame): InputFrame =>
  (frame & ~(LEFT | RIGHT)) | (frame & LEFT ? RIGHT : 0) | (frame & RIGHT ? LEFT : 0);

type Combat = SimulationState['combat'][number];

/** What a policy reads of a snapshot, from one player's side. */
export interface View {
  readonly me: FighterState;
  readonly opponent: FighterState;
  readonly combat: Combat;
  readonly opponentCombat: Combat;
  /** Distance between the two origins. */
  readonly distance: number;
  /** The `whirl` count; 0 for a fighter without the counter. */
  readonly whirl: number;
  /** Whether the `trance` is on. */
  readonly trance: boolean;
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
    whirl: combat.state?.whirl ?? 0,
    trance: combat.state?.trance === 1,
    meter: combat.resources?.meter ?? 0,
    move: action.kind === 'move' ? action : undefined,
    threatened(reach) {
      const attack = moveOf(opponentCombat);
      const { action: theirs } = opponentCombat;
      return (
        attack !== undefined &&
        theirs.kind === 'move' &&
        attack.hitboxes.length > 0 &&
        theirs.frame < attack.startup + attack.active &&
        distance < reach
      );
    },
  };
}

/**
 * The guard for what the opponent is doing, facing right: back and crouching, standing only
 * against a `high`. Crouching is the default because a fighter in blockstun keeps its guard
 * height: a standing guard that has blocked a mid cannot go down for a low cancelled into
 * inside that blockstun, while every overhead is slower than a blockstun.
 */
export function guard(v: View): InputFrame {
  const level = moveOf(v.opponentCombat)?.hitboxes[0]?.boxes[0]?.level;
  return level === 'high' ? LEFT : DOWN | LEFT;
}

/**
 * The inputs that start each special, facing right, the button on the last frame. Each ends on
 * a frame without down, so that he stands when the button is pressed (a move starts from the
 * stance at the start of the tick).
 */
const QCF = [DOWN, DOWN | RIGHT, RIGHT] as const;
const QCB = [DOWN, DOWN | LEFT, LEFT] as const;
const HCF = [LEFT, DOWN | LEFT, DOWN, DOWN | RIGHT, RIGHT] as const;
const FDF = [RIGHT, DOWN, DOWN | RIGHT, RIGHT] as const;
const REEL = [...QCF, RIGHT | A2] as const;
const OVER_TURN = [...QCB, LEFT | A3] as const;
const UNDER_TURN = [...QCB, LEFT | A1] as const;
export const SPECIAL_INPUTS = {
  reel: REEL,
  'trance-reel': REEL,
  'over-turn': OVER_TURN,
  'trance-over-turn': OVER_TURN,
  'under-turn': UNDER_TURN,
  'trance-under-turn': UNDER_TURN,
  'enter-trance': [...QCB, LEFT | A4],
  updraft: [...FDF, RIGHT | A3],
  'grand-finale': [...HCF, RIGHT | A3],
} as const satisfies Record<string, readonly InputFrame[]>;

const crouching = (button: InputFrame) => [DOWN, DOWN | button];

/** The inputs that start each move from neutral, facing right, the button on the last frame. */
export const START: Readonly<Record<string, readonly InputFrame[]>> = {
  palm: [A1],
  'toe-tap': crouching(A1),
  'streamer-snap': [A2],
  'streamer-skim': crouching(A2),
  'streamer-lash': [A3],
  'heel-sweep': crouching(A3),
  spin: [A4],
  'trance-spin': [A4],
  'low-spin': crouching(A4),
  // A neutral jump, the button on the next tick.
  'air-knee': [UP, A1],
  'air-heel': [UP, A2],
  'air-lash': [UP, A3],
  'air-spin': [UP, A4],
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
  'air-heel': 23,
  'air-lash': 18,
  'air-spin': 22,
};

/** A neutral jump, then air move `id`'s button `press` ticks after the jump input. */
export const airStart = (id: string, press: number): InputFrame[] => [
  UP,
  ...Array<InputFrame>(press - 1).fill(0),
  START[id]?.[1] ?? 0,
];

/** The trance's length in unfrozen ticks. */
export const TRANCE_FRAMES = 420;

/** The start state a move's own conditions need: the trance, and the least whirl. */
export function needs(id: string): { trance: boolean | undefined; whirl: number } {
  let trance: boolean | undefined;
  let whirl = 0;
  for (const condition of COMBAT.moves.find((move) => move.id === id)?.requires ?? []) {
    if (condition.kind === 'mode') trance = condition.value === 'on';
    if (condition.kind === 'counter') whirl = condition.value;
  }
  return { trance, whirl };
}

/**
 * The crafted start state of a move: the trance (with its whole timer) and the whirl its
 * conditions need and 100 `meter`; a guard cancel starts out of 12 frames of blockstun, in its
 * stance, holding its 50.
 */
export function startSetup(id: string): FighterSetup {
  const { trance, whirl } = needs(id);
  const state = { whirl, trance: trance ? 1 : 0 };
  const timers = trance ? { stateTimers: { trance: TRANCE_FRAMES } } : {};
  const move = COMBAT.moves.find((entry) => entry.id === id);
  if (!move?.fromStun) return { state, ...timers, resources: { meter: 100 } };
  return {
    state,
    ...timers,
    resources: { meter: 50 },
    action: { kind: 'stun', stun: 'blockstun', frames: 12, velocity: null },
    crouching: move.stance === 'crouching',
  };
}

/**
 * The Dervish in the matchup matrix (`matchup` of `@mortal-doctrine/analysis`): `START`, the air
 * moves pressed to hit a standing defender, and the guard cancels' buttons.
 */
export const MATCHUP: MatchupFighter = {
  character: 'dervish',
  start: {
    ...START,
    ...Object.fromEntries(
      Object.entries(AIR_PRESS).map(([id, press]) => [id, airStart(id, press)]),
    ),
    'guard-cancel': [A3 | A4],
    'guard-cancel-low': [DOWN | A3 | A4],
  },
  setup: startSetup,
};

/**
 * The Dervish's named-state starts in the combo explorer (`combos` of `@mortal-doctrine/analysis`):
 * no whirl and no trance (the default), a full whirl (what `enter-trance` and the turns spend),
 * and a trance with its whole timer.
 */
export const COMBO_STARTS: readonly NamedStart[] = [
  { label: 'none', setup: {} },
  { label: 'whirl 3', setup: { state: { whirl: 3 } } },
  { label: 'trance', setup: { state: { trance: 1 }, stateTimers: { trance: TRANCE_FRAMES } } },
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
    let stunned = false;
    return (state, player) => {
      if (state.match && state.match.phase !== 'fight') {
        queue = [];
        followed = undefined;
        return 0;
      }
      const v = view(state, player, perception);
      const { action } = v.combat;
      // A new stun drops what was queued (the rest of a jump-in, say): the guard comes first.
      if (action.kind === 'stun' && !stunned) queue = [];
      stunned = action.kind === 'stun';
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
          // Out of a crouching guard he stands up first: a move starts from the stance at the
          // start of the tick.
          if (v.me.crouching && ((queue[0] ?? 0) & DOWN) === 0) queue.unshift(0);
        }
      }
      const frame = queue.shift() ?? 0;
      return v.me.facing === 1 ? frame : mirror(frame);
    };
  };
}

const hit = (move: NonNullable<View['move']>) => move.connected.length > move.blocked.length;
const connected = (move: NonNullable<View['move']>) => move.connected.length > 0;

/** A forward jump with `button` on the way down (22 ticks after the jump). */
const jumpIn = (button: InputFrame): InputFrame[] => [
  UP | RIGHT,
  ...Array<InputFrame>(21).fill(0),
  button,
];

/** From close: a forward jump over the opponent with `air-spin` early, to hit behind him. */
const CROSS_UP: readonly InputFrame[] = [UP | RIGHT, ...Array<InputFrame>(14).fill(0), A4];

/**
 * Caravan: patient spacing. Spaced `spin`s (which build whirl on a whiff) from out of reach, the
 * streamer's pokes in their range, `updraft` against a jump; whirl is never spent on a
 * follow-up. At 3 whirl: `enter-trance` from a landed `streamer-lash` or `spin`, or raw with a
 * lot of space or while the opponent is knocked down. In the trance: `trance-reel` in,
 * `trance-spin` close, the free follow-ups, and only the `meter` above 50 on the advancing
 * cancel and `grand-finale`. 50 is kept for the guard cancel.
 */
export const createCaravan = planPolicy(() => ({
  guardCancels: true,
  follow(v) {
    const { move } = v;
    if (!move) return undefined;
    switch (move.move) {
      case 'streamer-lash':
      case 'spin':
        return hit(move) && v.whirl === 3 ? SPECIAL_INPUTS['enter-trance'] : undefined;
      case 'trance-spin':
        if (move.connected.length < 2) return undefined;
        return v.meter >= 75 ? SPECIAL_INPUTS['trance-reel'] : SPECIAL_INPUTS['trance-under-turn'];
      case 'trance-reel':
        if (move.connected.length < 3) return undefined;
        return hit(move) && v.meter === 100
          ? SPECIAL_INPUTS['grand-finale']
          : SPECIAL_INPUTS['trance-over-turn'];
      default:
        return undefined;
    }
  },
  neutral(v, count) {
    if (v.threatened(16_000)) return [guard(v)];
    const theirs = v.opponentCombat.action;
    const down = theirs.kind === 'stun' && ['air', 'falling', 'down'].includes(theirs.stun);
    // A knockdown is the time `enter-trance` needs.
    if (down) return v.whirl === 3 && !v.trance ? SPECIAL_INPUTS['enter-trance'] : [0];
    if (!v.opponent.grounded) return v.distance < 9000 ? SPECIAL_INPUTS.updraft : [0];
    if (v.trance) {
      if (v.distance > 15_000) return [RIGHT];
      return v.distance > 8000 ? SPECIAL_INPUTS['trance-reel'] : [A4];
    }
    if (v.whirl === 3) {
      // With a lot of space, raw; otherwise the confirm from the longest poke.
      if (v.distance > 20_000) return SPECIAL_INPUTS['enter-trance'];
      return v.distance > 14_500 ? [RIGHT] : [A3];
    }
    // Out of reach: the spaced spin, the builder.
    if (v.distance > 12_500) return [A4];
    // Too close for the streamer: step back.
    if (v.distance < 8000) return count % 2 === 0 ? [A2] : [LEFT, LEFT, LEFT, LEFT];
    return count % 3 === 2 ? [DOWN, DOWN | A2] : [A2];
  },
}));

/**
 * Whirlwind: mobile rushdown. In with `reel`, a jump-in (`air-heel`) or an `air-spin`
 * cross-up; close, `palm` into `reel` and the throw; every point of whirl goes at once on
 * `over-turn` or `under-turn`; 25 `meter` on the advancing cancel as it comes and 50 on
 * `grand-finale` after a hit `reel`. It never enters a trance and keeps nothing for the guard
 * cancel.
 */
export const createWhirlwind = planPolicy(() => ({
  guardCancels: false,
  follow(v) {
    const { move } = v;
    if (!move) return undefined;
    switch (move.move) {
      case 'palm':
        return connected(move) ? SPECIAL_INPUTS.reel : undefined;
      case 'reel':
        if (move.connected.length < 2) return undefined;
        if (hit(move) && v.meter >= 50) return SPECIAL_INPUTS['grand-finale'];
        if (v.whirl === 0) return undefined;
        // The high and the low in turn, by what he holds (no randomness).
        return v.meter % 2 === 0 ? SPECIAL_INPUTS['over-turn'] : SPECIAL_INPUTS['under-turn'];
      case 'over-turn':
        return connected(move) && v.meter >= 25 ? SPECIAL_INPUTS.reel : undefined;
      case 'under-turn':
        return move.blocked.length > 0 && v.meter >= 25 ? SPECIAL_INPUTS.reel : undefined;
      default:
        return undefined;
    }
  },
  neutral(v, count) {
    if (v.threatened(16_000)) return [guard(v)];
    if (v.distance > 17_000) return [RIGHT];
    if (v.distance > 12_000) {
      if (count % 3 === 1) return SPECIAL_INPUTS.reel;
      return jumpIn(count % 3 === 0 ? A4 : A2);
    }
    if (v.distance > 8000) return SPECIAL_INPUTS.reel;
    // Close: whirl goes at once; otherwise the palm string, the cross-up and the throw in turn.
    if (v.whirl > 0) {
      return count % 2 === 0 ? SPECIAL_INPUTS['over-turn'] : SPECIAL_INPUTS['under-turn'];
    }
    switch (count % 4) {
      case 1:
        return CROSS_UP;
      case 3:
        return [A5];
      default:
        return [A1];
    }
  },
}));
