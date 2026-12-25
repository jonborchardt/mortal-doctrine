// Owner of the optional `match` slice: rounds, KO, the round reset and the end of a match.
import {
  knockOut,
  resetCombat,
  type CombatSlice,
  type ComboEndEvent,
  type StunStartEvent,
} from '@mortal-doctrine/combat';
import { createCommandsSlice, type CommandsSlice } from '@mortal-doctrine/commands';
import { initialMovement, type ArenaRules, type MovementSlice } from '@mortal-doctrine/movement';
import { int32Schema, type SimulationEventEnvelope } from '@mortal-doctrine/sim-core';
import { z } from 'zod';
import { initialInput, type InputSlice } from './input';

/** The rules of a match. Phase lengths are in ticks and count every tick, hitstop included. */
export const matchRulesSchema = z
  .strictObject({
    /** Round wins that win the match. */
    roundsToWin: int32Schema.positive(),
    /** Ticks of `intro` before each round's `fight`. */
    introFrames: int32Schema.positive(),
    /** Ticks of `round-end` after the KO tick. */
    roundEndFrames: int32Schema.positive(),
    /** Ticks of `fight` a round lasts before it ends by time-out; absent: no time limit. */
    timerFrames: int32Schema.positive().optional(),
  })
  .readonly();

export type MatchRules = z.infer<typeof matchRulesSchema>;

/** Best of three; 1.5 s of intro, 3 s of round end and a 99 s round timer at 60 Hz. */
export const DEFAULT_MATCH_RULES: MatchRules = Object.freeze({
  roundsToWin: 2,
  introFrames: 90,
  roundEndFrames: 180,
  timerFrames: 5940,
});

const winnerSchema = z.union([z.literal(0), z.literal(1), z.null()]);
const winsSchema = int32Schema.nonnegative();

export const matchSliceSchema = z
  .strictObject({
    rules: matchRulesSchema,
    /** The current round, from 1. */
    round: int32Schema.positive(),
    phase: z.enum(['intro', 'fight', 'round-end', 'match-end']),
    /** Ticks run in `phase` so far (not counted in `match-end`). */
    elapsed: int32Schema.nonnegative(),
    /** Rounds won by player 0 and player 1. A double KO is a win for each. */
    wins: z.tuple([winsSchema, winsSchema]).readonly(),
    /**
     * Frames left in the round's `fight`, present exactly when `rules.timerFrames` is: equal to it
     * through `intro`, 1 less after each `fight` tick, unchanged through `round-end` and
     * `match-end`, and back to `timerFrames` on the round reset.
     */
    timer: int32Schema.nonnegative().optional(),
    /**
     * The winner of the round that just ended, present exactly in `round-end` and `match-end`: set
     * on the KO or time-up tick to that tick's `round-end` `winner` (`null`: a double KO or a drawn
     * time-out), dropped by the round reset. Nothing connects once the round is decided, so
     * health holds until the reset; `roundWinner` never follows health.
     */
    roundWinner: winnerSchema.optional(),
    /**
     * Present once the match is decided (from the deciding KO's tick on): the winner, or `null`
     * when both players reached `roundsToWin` on the same double KO. Declared last: it is added
     * by spreading.
     */
    result: z.strictObject({ winner: winnerSchema }).readonly().optional(),
  })
  .superRefine((match, ctx) => {
    const { rules, phase, elapsed, wins, timer, roundWinner, result } = match;
    if (
      rules.timerFrames === undefined
        ? timer !== undefined
        : timer === undefined || timer > rules.timerFrames
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['timer'],
        message: 'must be present exactly when rules.timerFrames is, and at most timerFrames',
      });
    }
    const limit =
      phase === 'intro' ? rules.introFrames : phase === 'round-end' ? rules.roundEndFrames : null;
    if ((limit !== null && elapsed >= limit) || (phase === 'match-end' && elapsed !== 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['elapsed'],
        message:
          limit === null
            ? 'must be 0 in match-end'
            : `must be below the ${phase} length (${limit})`,
      });
    }
    wins.forEach((won, player) => {
      if (won > rules.roundsToWin) {
        ctx.addIssue({
          code: 'custom',
          path: ['wins', player],
          message: `must be at most roundsToWin (${rules.roundsToWin})`,
        });
      }
    });
    const decided = matchWinner(wins, rules);
    if (decided === undefined ? result !== undefined : result?.winner !== decided) {
      ctx.addIssue({
        code: 'custom',
        path: ['result'],
        message: 'must be present, with the winner, exactly when a player has roundsToWin wins',
      });
    }
    if ((phase === 'round-end' || phase === 'match-end') !== (roundWinner !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['roundWinner'],
        message: 'must be present exactly in round-end and match-end',
      });
    }
    if (phase === 'match-end' ? !result : result && phase !== 'round-end') {
      ctx.addIssue({
        code: 'custom',
        path: ['phase'],
        message: 'a decided match is in round-end or match-end, and match-end needs a result',
      });
    }
  })
  .readonly();

export type MatchSlice = z.infer<typeof matchSliceSchema>;

/** A round's `intro` began (its first tick): the fighters are at their start positions. */
export interface RoundStartEvent extends SimulationEventEnvelope<'round-start'> {
  readonly round: number;
}
/** A round's `fight` began (its first tick): inputs count from this tick on. */
export interface FightEvent extends SimulationEventEnvelope<'fight'> {
  readonly round: number;
}
/** `player`'s health reached 0 on this tick during `fight`. */
export interface KoEvent extends SimulationEventEnvelope<'ko'> {
  readonly player: 0 | 1;
}
/** The round's timer reached 0 on this tick during `fight` with nobody knocked out. */
export interface TimeUpEvent extends SimulationEventEnvelope<'time-up'> {
  readonly round: number;
}
/**
 * The round ended on this tick (the KO or time-up tick): its winner, or `null` for a double KO
 * or a time-out with equal health shares.
 */
export interface RoundEndEvent extends SimulationEventEnvelope<'round-end'> {
  readonly round: number;
  readonly winner: 0 | 1 | null;
}
/** The match was decided on this tick (the deciding round's): its winner, or `null` for a draw. */
export interface MatchEndEvent extends SimulationEventEnvelope<'match-end'> {
  readonly winner: 0 | 1 | null;
}
export type MatchEvent =
  RoundStartEvent | FightEvent | KoEvent | TimeUpEvent | RoundEndEvent | MatchEndEvent;
/** What `updateMatch` can emit: the KO or time-up tick's events, combat's among them. */
type MatchUpdateEvent =
  KoEvent | TimeUpEvent | StunStartEvent | ComboEndEvent | RoundEndEvent | MatchEndEvent;

const PLAYERS = [0, 1] as const;

/** The winner once a player has `roundsToWin` wins (`null`: both have); `undefined` before. */
function matchWinner(wins: readonly [number, number], rules: MatchRules): 0 | 1 | null | undefined {
  const won = PLAYERS.filter((player) => wins[player] >= rules.roundsToWin);
  return won.length === 2 ? null : won[0];
}

/** Round 1's `intro`, no wins, the timer (with `timerFrames`) full. */
export function initialMatch(rules: MatchRules): MatchSlice {
  return {
    rules,
    round: 1,
    phase: 'intro',
    elapsed: 0,
    wins: [0, 0],
    ...(rules.timerFrames !== undefined && { timer: rules.timerFrames }),
  };
}

/**
 * The time-out winner: the larger health share, compared exactly as `health × opponent's
 * maxHealth` (BigInt: the products pass 2^53 for int32 values); `null` when the shares are equal.
 */
function timeOutWinner(combat: CombatSlice): 0 | 1 | null {
  const [a, b] = combat;
  const share0 = BigInt(a.health) * BigInt(b.data.maxHealth);
  const share1 = BigInt(b.health) * BigInt(a.data.maxHealth);
  return share0 === share1 ? null : share0 > share1 ? 0 : 1;
}

/**
 * Phase 0 of `step`, the match gate: whether this tick's inputs count (`fight` only; otherwise
 * `step` runs every later phase, the input history included, on neutral frames), and the event
 * of a phase's first tick (`round-start` in `intro`, `fight` in `fight`).
 */
export function matchGate(
  match: MatchSlice,
  frame: number,
): { readonly live: boolean; readonly events: readonly (RoundStartEvent | FightEvent)[] } {
  const { phase, round, elapsed } = match;
  const first = elapsed === 0 && (phase === 'intro' || phase === 'fight');
  return {
    live: phase === 'fight',
    events: first
      ? [Object.freeze({ type: phase === 'intro' ? 'round-start' : 'fight', frame, round })]
      : [],
  };
}

/** The slices a round reset rebuilds, as they are after phase 6. */
export interface RoundSlices {
  readonly input: InputSlice;
  readonly fighters: MovementSlice;
  readonly commands: CommandsSlice;
  readonly combat: CombatSlice;
}

/**
 * Phase 7 of `step`, on the slices after phase 6. `fight`: the timer (with `timerFrames`) counts
 * down by 1, hitstop ticks included. Each fighter at 0 health is knocked out, in player order
 * (`ko`, then combat's `knockOut` events: its `stun-start` if its stun changed and the
 * opponent's `combo-end` if a combo was live); the other player wins the round (a double KO is a
 * win for each). Otherwise, when the timer reached 0, the round ends by time-out (`time-up`, no
 * `ko`): the larger health share wins, equal shares are a win for each. Then `round-end` follows,
 * then `match-end` if a player reached `roundsToWin`, and the phase becomes `round-end` with
 * `roundWinner` set to the round's winner. `intro` and `round-end` count ticks: after
 * `introFrames` the phase is `fight`; after `roundEndFrames` it is `match-end` if the match is
 * decided, else the next round's `intro` with the round reset (`roundWinner` dropped): fighters
 * at their start positions (`initialMovement`), combat reset with resources carried
 * (`resetCombat`), the input history emptied and every charge counter back at its initial value.
 * `match-end` changes nothing. Pure.
 */
export function updateMatch(
  match: MatchSlice,
  slices: RoundSlices,
  context: { readonly frame: number; readonly arena: ArenaRules },
): {
  readonly match: MatchSlice;
  readonly slices: RoundSlices;
  readonly events: readonly MatchUpdateEvent[];
} {
  const { frame, arena } = context;
  const { rules, phase, round, wins } = match;
  const elapsed = match.elapsed + 1;
  if (phase === 'match-end') return { match, slices, events: [] };
  if (phase === 'intro') {
    const next: MatchSlice =
      elapsed < rules.introFrames
        ? { ...match, elapsed }
        : { ...match, phase: 'fight', elapsed: 0 };
    return { match: next, slices, events: [] };
  }
  if (phase === 'round-end') {
    if (elapsed < rules.roundEndFrames) return { match: { ...match, elapsed }, slices, events: [] };
    if (match.result)
      return { match: { ...match, phase: 'match-end', elapsed: 0 }, slices, events: [] };
    const [p0, p1] = slices.fighters;
    const { capacity } = slices.input;
    return {
      // Listed field by field, so the reset drops `roundWinner` (and `result`, absent here).
      match: {
        rules,
        round: round + 1,
        phase: 'intro',
        elapsed: 0,
        wins,
        ...(match.timer !== undefined && { timer: rules.timerFrames }),
      },
      slices: {
        input: initialInput(capacity),
        fighters: initialMovement([p0.params, p1.params], arena),
        commands: createCommandsSlice(slices.commands.definitions, capacity),
        combat: resetCombat(slices.combat),
      },
      events: [],
    };
  }
  const timer = match.timer === undefined ? undefined : match.timer - 1;
  const ticked = timer === undefined ? match : { ...match, timer };
  const out = PLAYERS.filter((player) => slices.combat[player].health === 0);
  const events: MatchUpdateEvent[] = [];
  let { combat } = slices;
  let winner: 0 | 1 | null;
  if (out.length > 0) {
    for (const player of out) {
      events.push(Object.freeze({ type: 'ko', frame, player }));
      const { grounded } = slices.fighters[player];
      const knocked = knockOut(combat, { frame, player, grounded });
      combat = knocked.slice;
      events.push(...knocked.events);
    }
    winner = out.length === 2 ? null : out[0] === 0 ? 1 : 0;
  } else if (timer === 0) {
    events.push(Object.freeze({ type: 'time-up', frame, round }));
    winner = timeOutWinner(combat);
  } else {
    return { match: { ...ticked, elapsed }, slices, events: [] };
  }
  const won: [number, number] = [
    wins[0] + (winner === 1 ? 0 : 1),
    wins[1] + (winner === 0 ? 0 : 1),
  ];
  events.push(Object.freeze({ type: 'round-end', frame, round, winner }));
  const decided = matchWinner(won, rules);
  if (decided !== undefined) {
    events.push(Object.freeze({ type: 'match-end', frame, winner: decided }));
  }
  return {
    match: {
      ...ticked,
      phase: 'round-end',
      elapsed: 0,
      wins: won,
      roundWinner: winner,
      ...(decided !== undefined && { result: { winner: decided } }),
    },
    slices: { ...slices, combat },
    events,
  };
}
