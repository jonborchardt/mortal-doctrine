// Public test fixtures (`@mortal-doctrine/character-dervish/testing`): the Dervish's two scripted
// game plans (docs/characters/dervish.md, "Playstyles") and the match runner and report the
// playstyle tests share. Policies that read the snapshot, for tests only: not an AI opponent.
import type { Move } from '@mortal-doctrine/combat';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  step,
  type FighterState,
  type InitialStateOptions,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3, A4, A5 } = InputBit;

/** `frame` with left and right swapped: an input written facing right, for a fighter facing left. */
const mirror = (frame: InputFrame): InputFrame =>
  (frame & ~(LEFT | RIGHT)) | (frame & LEFT ? RIGHT : 0) | (frame & RIGHT ? LEFT : 0);

/** One player's input for the tick about to run, read from the state before it. */
export type Policy = (state: SimulationState, player: 0 | 1) => InputFrame;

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

export function view(state: SimulationState, player: 0 | 1): View {
  const other = player === 0 ? 1 : 0;
  const me = state.fighters[player];
  const opponent = state.fighters[other];
  const combat = state.combat[player];
  const opponentCombat = state.combat[other];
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
 * a throw and does nothing outside a match's `fight`. `count` counts its neutral decisions, for
 * a plan's fixed rotation (no randomness).
 */
export function planPolicy(create: () => Plan): () => Policy {
  return () => {
    const plan = create();
    let queue: InputFrame[] = [];
    let count = 0;
    let followed: { move: string; frame: number } | undefined;
    let stunned = false;
    return (state, player) => {
      if (state.match && state.match.phase !== 'fight') {
        queue = [];
        followed = undefined;
        return 0;
      }
      const v = view(state, player);
      const { action } = v.combat;
      // A new stun drops what was queued (the rest of a jump-in, say): the guard comes first.
      if (action.kind === 'stun' && !stunned) queue = [];
      stunned = action.kind === 'stun';
      if (queue.length === 0) {
        if (action.kind === 'stun') {
          // Thrown: the throw tech, on the first frame of its window.
          queue = [action.stun === 'thrown' ? A5 : guard(v)];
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
          queue = [...(frames ?? [0])];
        } else if (action.kind === 'neutral' && v.me.grounded) {
          followed = undefined;
          queue = [...plan.neutral(v, count++)];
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
const CROSS_UP: readonly InputFrame[] = [UP | RIGHT, ...Array<InputFrame>(9).fill(0), A4];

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

export interface MatchRun {
  readonly state: SimulationState;
  readonly events: readonly SimulationEvent[];
}

/**
 * Plays a session with match rules to `match-end` (or `maxTicks`), one policy per player.
 * Policies keep their own memory: pass fresh ones.
 */
export function playMatch(
  options: InitialStateOptions,
  policies: readonly [Policy, Policy],
  maxTicks = 40_000,
): MatchRun {
  let state = createInitialState(options);
  const events: SimulationEvent[] = [];
  for (let tick = 0; tick < maxTicks && state.match?.phase !== 'match-end'; tick++) {
    const result = step(state, [policies[0](state, 0), policies[1](state, 1)]);
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}

/** A trance a player entered. */
export interface Trance {
  /** The frame `enter-trance` started on, and its round, from 1. */
  readonly frame: number;
  readonly round: number;
  /** The highest whirl reached while it ran. */
  readonly peakWhirl: number;
  /** The whirl held on the frame it returned to `off` (or the round or the run ended). */
  readonly endWhirl: number;
  /** How it ended: its own timer, the round reset, or the end of the run. */
  readonly ended: 'timer' | 'round' | 'run';
}

/** What one Dervish did in a run: his move starts, the `meter` and the whirl he spent. */
export interface PlanReport {
  /** Move starts by move id. */
  readonly starts: Readonly<Record<string, number>>;
  /** `meter` spent, by use. */
  readonly spent: {
    readonly guardCancel: number;
    readonly advancingCancel: number;
    readonly grandFinale: number;
  };
  /** Whirl spent on the plain follow-ups (`over-turn`, `under-turn`: 1 each). */
  readonly whirlSpent: number;
  readonly trances: readonly Trance[];
}

/**
 * `player`'s report from a run's events. `moves` is that player's move list: the prices are
 * read from it (the guard cancel's `fromStun` cost, the cancel entry's cost, the move's cost,
 * a follow-up's whirl effect).
 */
export function planReport(
  events: readonly SimulationEvent[],
  player: 0 | 1,
  moves: readonly Move[],
): PlanReport {
  const starts: Record<string, number> = {};
  const spent = { guardCancel: 0, advancingCancel: 0, grandFinale: 0 };
  const trances: Trance[] = [];
  let whirlSpent = 0;
  let round = 1;
  let whirl = 0;
  let running: { frame: number; round: number; peakWhirl: number } | undefined;
  const end = (ended: Trance['ended']) => {
    if (running) trances.push({ ...running, endWhirl: whirl, ended });
    running = undefined;
  };
  events.forEach((event, index) => {
    if (event.type === 'round-start') {
      // The round reset returns whirl to 0 and the trance to `off`, with no `state-change`.
      if (event.round !== round) {
        end('round');
        whirl = 0;
      }
      round = event.round;
    }
    if (event.type === 'state-change' && event.player === player) {
      if (event.state === 'whirl') {
        whirl = event.value;
        if (running) running.peakWhirl = Math.max(running.peakWhirl, whirl);
      } else if (event.state === 'trance') {
        if (event.value === 1) running = { frame: event.frame, round, peakWhirl: whirl };
        else end('timer');
      }
    }
    if (event.type !== 'move-start' || event.player !== player) return;
    starts[event.move] = (starts[event.move] ?? 0) + 1;
    const move = moves.find(({ id }) => id === event.move);
    // The player's own events earlier on this tick: phase 3 puts its `move-end` or `stun-end`
    // before its `move-start`.
    const earlier: SimulationEvent[] = [];
    for (let i = index - 1; i >= 0 && events[i]?.frame === event.frame; i--) {
      const other = events[i];
      if (other && 'player' in other && other.player === player) earlier.push(other);
    }
    const cancelled = earlier.flatMap((other) =>
      other.type === 'move-end' && other.reason === 'cancelled' ? [other.move] : [],
    )[0];
    const entry = moves
      .find(({ id }) => id === cancelled)
      ?.cancels.find(({ into }) => into === event.move);
    spent.advancingCancel += entry?.cost?.amount ?? 0;
    if (move?.fromStun && earlier.some((other) => other.type === 'stun-end')) {
      spent.guardCancel += move.fromStun.blockstun?.cost?.amount ?? 0;
    }
    if (event.move === 'grand-finale') spent.grandFinale += move?.cost?.amount ?? 0;
    for (const effect of move?.onStart ?? []) {
      if (effect.op === 'add' && effect.state === 'whirl' && effect.amount < 0) {
        whirlSpent -= effect.amount;
      }
    }
  });
  end('run');
  return { starts, spent, whirlSpent, trances };
}

/**
 * The moves that make up 80% of a plan's starts: the most started first (ties by id), until
 * their starts together reach that share of all of them.
 */
export function coreMoves(report: PlanReport): string[] {
  const ranked = Object.entries(report.starts).sort(
    ([a, countA], [b, countB]) => countB - countA || a.localeCompare(b),
  );
  const all = ranked.reduce((sum, [, count]) => sum + count, 0);
  const core: string[] = [];
  let covered = 0;
  for (const [move, count] of ranked) {
    if (covered >= 0.8 * all) break;
    core.push(move);
    covered += count;
  }
  return core;
}
