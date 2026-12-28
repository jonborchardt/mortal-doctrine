// The balance tooling's roster: the scripted plans of the roster fighters as tournament entrants,
// and the session they play in (the game's: `sessionOptions` of the two loaded characters, the
// production seed, the church's arena rules). Composed here because content packages never
// depend on each other. The plans are test fixtures, not AI opponents. And the fighters' entries
// of the matchup matrix (their start inputs and crafted start states) and their named-state starts
// of the combo explorer.
import type { Entrant, MatchupFighter, NamedStart } from '@mortal-doctrine/analysis';
import { CHURCH } from '@mortal-doctrine/arena-church';
import { BISHOP } from '@mortal-doctrine/character-bishop';
import {
  COMBO_STARTS as BISHOP_STARTS,
  MATCHUP as BISHOP_MATCHUP,
  createMission,
  createPulpit,
} from '@mortal-doctrine/character-bishop/testing';
import { DERVISH } from '@mortal-doctrine/character-dervish';
import {
  COMBO_STARTS as DERVISH_STARTS,
  MATCHUP as DERVISH_MATCHUP,
  createCaravan,
  createWhirlwind,
} from '@mortal-doctrine/character-dervish/testing';
import { MANNEQUIN } from '@mortal-doctrine/character-mannequin';
import { loadCharacter, SEED, sessionOptions } from '@mortal-doctrine/match-view';
import type { InitialStateOptions } from '@mortal-doctrine/simulation';

/**
 * The characters a session can hold: the roster's, and the mannequin, whose combo routes the
 * Character Lab explores (ticket 0640).
 */
export const LOADED = {
  bishop: loadCharacter(BISHOP),
  dervish: loadCharacter(DERVISH),
  mannequin: loadCharacter(MANNEQUIN),
} as const;

/** The roster: the characters of the balance commands. */
export const CHARACTERS = ['bishop', 'dervish'] as const;
type CharacterId = (typeof CHARACTERS)[number];

export const ROSTER: readonly (Entrant & { readonly character: CharacterId })[] = [
  { character: 'bishop', plan: 'pulpit', create: createPulpit },
  { character: 'bishop', plan: 'mission', create: createMission },
  { character: 'dervish', plan: 'caravan', create: createCaravan },
  { character: 'dervish', plan: 'whirlwind', create: createWhirlwind },
];

/** Each roster fighter in the matchup matrix. */
export const MATCHUPS: Readonly<Record<CharacterId, MatchupFighter>> = {
  bishop: BISHOP_MATCHUP,
  dervish: DERVISH_MATCHUP,
};

/** Each roster fighter's named-state starts in the combo explorer, the default first. */
export const COMBO_STARTS: Readonly<Record<CharacterId, readonly NamedStart[]>> = {
  bishop: BISHOP_STARTS,
  dervish: DERVISH_STARTS,
};

/** The session of a match of two `LOADED` characters, without match rules. */
export function session([one, two]: readonly [string, string]): InitialStateOptions {
  return {
    seed: SEED,
    ...sessionOptions([LOADED[one as keyof typeof LOADED], LOADED[two as keyof typeof LOADED]]),
    arena: CHURCH.rules,
  };
}
