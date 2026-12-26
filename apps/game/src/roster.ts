// What the game offers, as content data only: the characters on the select screen and the
// arenas a match is played in. No `loadCharacter` and no `@mortal-doctrine/match-view` here, so
// the title and select screens paint without the lazily loaded modules (`match.ts`,
// `portrait.ts`).
import { CHURCH } from '@mortal-doctrine/arena-church';
import { BISHOP } from '@mortal-doctrine/character-bishop';
import { DERVISH } from '@mortal-doctrine/character-dervish';

/** The character definitions as their packages export them; screens read `id` and `name`. */
export const ROSTER = [BISHOP, DERVISH] as const;
export type Fighter = (typeof ROSTER)[number];

/**
 * The arenas, each with the texture manifest this app's Vite config serves (ADR 0008) and the id
 * of the fighter it is the home of (data only: nothing selects an arena by it).
 */
export const ARENAS = [
  { ...CHURCH, manifest: '/content/arena-church/manifest.json', home: BISHOP.id },
] as const;
export type ArenaEntry = (typeof ARENAS)[number];

/** Who won a match: player 0, player 1, or `null` for a draw (`match.result.winner`). */
export type Winner = 0 | 1 | null;
