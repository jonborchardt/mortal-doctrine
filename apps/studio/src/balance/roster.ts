// The balance tooling's roster: the scripted plans of the roster fighters as tournament entrants,
// and the session they play in (the game's: `sessionOptions` of the two loaded characters, the
// production seed, the church's arena rules). Composed here because content packages never
// depend on each other. The plans are test fixtures, not AI opponents. And the fighters' entries
// of the matchup matrix: their start inputs and crafted start states.
import type { Entrant, MatchupFighter } from '@mortal-doctrine/analysis';
import { CHURCH } from '@mortal-doctrine/arena-church';
import { BISHOP } from '@mortal-doctrine/character-bishop';
import {
  MATCHUP as BISHOP_MATCHUP,
  createMission,
  createPulpit,
} from '@mortal-doctrine/character-bishop/testing';
import { DERVISH } from '@mortal-doctrine/character-dervish';
import {
  MATCHUP as DERVISH_MATCHUP,
  createCaravan,
  createWhirlwind,
} from '@mortal-doctrine/character-dervish/testing';
import { loadCharacter, SEED, sessionOptions } from '@mortal-doctrine/match-view';
import type { InitialStateOptions } from '@mortal-doctrine/simulation';

const LOADED = { bishop: loadCharacter(BISHOP), dervish: loadCharacter(DERVISH) } as const;
type CharacterId = keyof typeof LOADED;

export const CHARACTERS = Object.keys(LOADED) as readonly CharacterId[];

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

/** The session of a match of two roster characters, without match rules. */
export function session([one, two]: readonly [string, string]): InitialStateOptions {
  return {
    seed: SEED,
    ...sessionOptions([LOADED[one as CharacterId], LOADED[two as CharacterId]]),
    arena: CHURCH.rules,
  };
}
