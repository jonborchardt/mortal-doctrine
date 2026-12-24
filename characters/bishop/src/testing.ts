// Public test fixtures (`@mortal-doctrine/character-bishop/testing`): the Bishop's two scripted
// game plans (docs/characters/bishop.md, "Playstyles") and the match runner and report the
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

const { LEFT, RIGHT, DOWN, A1, A2, A3, A4, A5 } = InputBit;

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
  /** The `testament` value; `new` for a fighter without the mode. */
  readonly testament: 'new' | 'old';
  readonly meter: number;
  /** The move the player is in, if any. */
  readonly move: (Combat['action'] & { kind: 'move' }) | undefined;
  /** The opponent is before the end of an attack's active frames within `reach`. */
  threatened(reach: number): boolean;
}

/** Swaps LEFT and RIGHT: a frame written facing right, for a fighter facing left. */
const turned = (frame: InputFrame): InputFrame =>
  (frame & ~(LEFT | RIGHT)) | (frame & LEFT ? RIGHT : 0) | (frame & RIGHT ? LEFT : 0);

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
 * a throw and does nothing outside a match's `fight`. `count` counts its neutral decisions, for a plan's
 * fixed rotation (no randomness).
 */
export function planPolicy(create: () => Plan): () => Policy {
  return () => {
    const plan = create();
    let queue: InputFrame[] = [];
    let count = 0;
    let followed: { move: string; frame: number } | undefined;
    return (state, player) => {
      if (state.match && state.match.phase !== 'fight') {
        queue = [];
        followed = undefined;
        return 0;
      }
      const v = view(state, player);
      const { action } = v.combat;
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
        }
      }
      const frame = queue.shift() ?? 0;
      return v.me.facing === 1 ? frame : turned(frame);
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

/** A Testament switch a player started. */
export interface Switch {
  readonly frame: number;
  readonly move: 'turn-old' | 'turn-new';
  /** Through a cancel entry (25 `meter`), not from neutral. */
  readonly costed: boolean;
  /** The round it started in, from 1. */
  readonly round: number;
}

/** What one Bishop did in a run: his move starts and the `meter` he spent, by use. */
export interface PlanReport {
  /** Move starts by move id. */
  readonly starts: Readonly<Record<string, number>>;
  readonly spent: {
    readonly guardCancel: number;
    readonly testamentCancel: number;
    readonly finalAppeal: number;
  };
  readonly switches: readonly Switch[];
}

/**
 * `player`'s report from a run's events. `moves` is that player's move list: the prices are
 * read from it (the guard cancel's `fromStun` cost, the cancel entry's cost, the move's cost).
 */
export function planReport(
  events: readonly SimulationEvent[],
  player: 0 | 1,
  moves: readonly Move[],
): PlanReport {
  const starts: Record<string, number> = {};
  const spent = { guardCancel: 0, testamentCancel: 0, finalAppeal: 0 };
  const switches: Switch[] = [];
  let round = 1;
  events.forEach((event, index) => {
    if (event.type === 'round-start') round = event.round;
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
    if (event.move === 'turn-old' || event.move === 'turn-new') {
      spent.testamentCancel += entry?.cost?.amount ?? 0;
      switches.push({ frame: event.frame, move: event.move, costed: entry !== undefined, round });
    }
    if (move?.fromStun && earlier.some((other) => other.type === 'stun-end')) {
      spent.guardCancel += move.fromStun.blockstun?.cost?.amount ?? 0;
    }
    if (event.move === 'final-appeal') spent.finalAppeal += move?.cost?.amount ?? 0;
  });
  return { starts, spent, switches };
}

/**
 * The moves that make up `share` of a plan's starts: the most started first (ties by id), until
 * their starts together reach that share of all of them.
 */
export function coreMoves(report: PlanReport, share = 0.8): string[] {
  const ranked = Object.entries(report.starts).sort(
    ([a, countA], [b, countB]) => countB - countA || a.localeCompare(b),
  );
  const all = ranked.reduce((sum, [, count]) => sum + count, 0);
  const core: string[] = [];
  let covered = 0;
  for (const [move, count] of ranked) {
    if (covered >= share * all) break;
    core.push(move);
    covered += count;
  }
  return core;
}
