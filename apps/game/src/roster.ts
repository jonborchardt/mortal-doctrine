// What the game offers, as content data only: the characters on the select screen and the
// arenas a match is played in. No `loadCharacter` and no `@mortal-doctrine/match-view` here, so
// the title and select screens paint without the lazily loaded match module (`match.ts`).
import { TRAINING_HALL } from '@mortal-doctrine/arena-training-hall';
import { MANNEQUIN } from '@mortal-doctrine/character-mannequin';

/** The character definitions as their packages export them; screens read `id` and `name`. */
export const ROSTER = [MANNEQUIN] as const;
export type Fighter = (typeof ROSTER)[number];

/** The arenas, each with the texture manifest this app's Vite config serves (ADR 0008). */
export const ARENAS = [
  { ...TRAINING_HALL, manifest: '/content/arena-training-hall/manifest.json' },
] as const;
export type ArenaEntry = (typeof ARENAS)[number];

/** Who won a match: player 0, player 1, or `null` for a draw (`match.result.winner`). */
export type Winner = 0 | 1 | null;
