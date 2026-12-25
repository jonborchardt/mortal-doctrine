// The Combat Sandbox's fighter choice: each player picks one of the loaded character packages,
// the mannequin by default. Headless (no React, Pixi or DOM), so the Node tests run the same
// values. A gameplay-only character cannot be chosen: there is no stand-in drawing (#618).
import { BISHOP } from '@mortal-doctrine/character-bishop';
import { loadCharacter } from '@mortal-doctrine/match-view';
import { CHARACTERS, playgroundSession } from '../fighters';

/** The characters a player can pick, the default first. */
export const SANDBOX_FIGHTERS = [CHARACTERS[0], loadCharacter(BISHOP)] as const;
export type FighterId = (typeof SANDBOX_FIGHTERS)[number]['id'];
export const DEFAULT_FIGHTERS: readonly [FighterId, FighterId] = ['mannequin', 'mannequin'];

const byId = (id: FighterId) => SANDBOX_FIGHTERS.find((fighter) => fighter.id === id)!;

/**
 * The sandbox's match for a choice of fighters: the loaded characters, per player, and their
 * free-play session. The health refill is the Sandbox's rule, for every fighter; air blocking is
 * on for the mannequin only, and any other character keeps its own data's `airBlock` (see
 * `playgroundSession` in `apps/studio/src/labs/fighters.ts`).
 */
export function playground([one, two]: readonly [FighterId, FighterId]) {
  const characters = [byId(one), byId(two)] as const;
  return { characters, session: playgroundSession(characters) };
}

/**
 * What the canvas shows, for its label: `Two mannequin fighters` for the default pair, else the
 * two display names (`The Bishop and Mannequin`, `The Bishop and The Bishop`).
 */
export function fightersLabel([one, two]: readonly [FighterId, FighterId]): string {
  if (one === 'mannequin' && two === 'mannequin') return 'Two mannequin fighters';
  return `${byId(one).name} and ${byId(two).name}`;
}
