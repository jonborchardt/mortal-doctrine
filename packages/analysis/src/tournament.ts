// The tournament: every entrant against every entrant, from both sides, once per seed of error.
// A generator of plain match results; the report (`./report`) is a pure function of them.
// Character-independent: the caller supplies the entrants and their session options.
import {
  createInitialState,
  DEFAULT_MATCH_RULES,
  step,
  type InitialStateOptions,
} from '@mortal-doctrine/simulation';
import { createPerception, type ErrorModel, type Perception, type Policy } from './error';
import { usageProfile, type UsageProfile } from './profile';
import { createMatchStats, type MatchStats } from './stats';

/**
 * The most ticks one tournament match is played for. 40,000: the cap the scripted-match helpers
 * already use; a three-round match under the default rules, intros and round ends included, is
 * about 18,630 ticks, so only a match that cannot end reaches it.
 */
export const MATCH_TICK_CAP = 40_000;

/** A plan of a character, by name. */
export interface EntrantId {
  readonly character: string;
  readonly plan: string;
}

/** An entrant: `create` returns a fresh policy of the plan that reads through `perception`. */
export interface Entrant extends EntrantId {
  create(perception: Perception): Policy;
}

/** What a report needs to know of the tournament its results came from. */
export interface TournamentSetup {
  readonly entrants: readonly EntrantId[];
  readonly error: ErrorModel;
  /** The number of seeds: the matches of a pairing are played with seeds `1..seeds`. */
  readonly seeds: number;
  /** `MATCH_TICK_CAP` when absent. */
  readonly maxTicks?: number;
}

export interface TournamentOptions extends TournamentSetup {
  readonly entrants: readonly Entrant[];
  /**
   * The session of a match of two characters (player 0's, player 1's): fighters, commands, arena
   * and the match's own seed. The tournament adds the default match rules.
   */
  readonly session: (characters: readonly [string, string]) => InitialStateOptions;
}

/** One match. Plain JSON data. */
export interface MatchResult {
  /** Player 0's entrant and player 1's. */
  readonly pairing: readonly [EntrantId, EntrantId];
  readonly seed: number;
  /** The ticks played. */
  readonly ticks: number;
  /** Whether it reached `match-end` within the tick cap; `winner` is `null` when it did not. */
  readonly ended: boolean;
  readonly winner: 0 | 1 | null;
  /** Both players' statistics; `stats.rounds` has each ended round's `end`, `winner` and `ticks`. */
  readonly stats: MatchStats;
  readonly profiles: readonly [UsageProfile, UsageProfile];
}

/**
 * The seed of `player`'s error generator in a match of tournament seed `seed`: `2 * seed +
 * player`, so the two players of a match, and every seed, draw from distinct states.
 */
export const errorSeed = (seed: number, player: 0 | 1) => 2 * seed + player;

/**
 * Plays every ordered pair of entrants (mirrors included) once per seed `1..seeds`, pairings in
 * entrant order and seeds ascending, and yields each match's result as it ends. A seed sets only
 * the two players' error generators (`errorSeed`); the match's own seed is the session's. So
 * with an error model that draws nothing (`perfect`) every seed plays the same match.
 */
export function* tournament(options: TournamentOptions): Generator<MatchResult, void, void> {
  const { entrants, session, error, seeds, maxTicks = MATCH_TICK_CAP } = options;
  for (const one of entrants) {
    for (const two of entrants) {
      for (let seed = 1; seed <= seeds; seed++) {
        let state = createInitialState({
          ...session([one.character, two.character]),
          match: DEFAULT_MATCH_RULES,
        });
        const stats = createMatchStats([state.combat[0].data, state.combat[1].data]);
        const policies = [
          one.create(createPerception(error, errorSeed(seed, 0))),
          two.create(createPerception(error, errorSeed(seed, 1))),
        ] as const;
        let winner: 0 | 1 | null = null;
        let ticks = 0;
        for (; ticks < maxTicks && state.match?.phase !== 'match-end'; ticks++) {
          const next = step(state, [policies[0](state, 0), policies[1](state, 1)]);
          state = next.state;
          stats.add(next.events);
          for (const event of next.events) if (event.type === 'match-end') winner = event.winner;
        }
        const result = stats.result();
        yield {
          pairing: [
            { character: one.character, plan: one.plan },
            { character: two.character, plan: two.plan },
          ],
          seed,
          ticks,
          ended: state.match?.phase === 'match-end',
          winner,
          stats: result,
          profiles: [usageProfile(result, 0), usageProfile(result, 1)],
        };
      }
    }
  }
}
