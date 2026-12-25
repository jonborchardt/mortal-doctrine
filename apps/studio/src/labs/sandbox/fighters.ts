// The Combat Sandbox's fighter choice: each player picks one of the loaded character packages,
// the mannequin by default. Headless (no React, Pixi or DOM), so the Node tests run the same
// values. A gameplay-only character cannot be chosen: there is no stand-in drawing (#618).
import { BISHOP } from '@mortal-doctrine/character-bishop';
import { loadCharacter, sessionOptions } from '@mortal-doctrine/match-view';
import { CHARACTERS, SESSION } from '../fighters';

/** The characters a player can pick, the default first. */
export const SANDBOX_FIGHTERS = [CHARACTERS[0], loadCharacter(BISHOP)] as const;
export type FighterId = (typeof SANDBOX_FIGHTERS)[number]['id'];
export const DEFAULT_FIGHTERS: readonly [FighterId, FighterId] = ['mannequin', 'mannequin'];

const byId = (id: FighterId) => SANDBOX_FIGHTERS.find((fighter) => fighter.id === id)!;

/**
 * The sandbox's match for a choice of fighters: the loaded characters, per player, and their
 * free-play session (health refills when a combo ends, air blocking on: the Sandbox's rules, not
 * the characters'). Two mannequins give `PLAYGROUND_SESSION` of `../fighters`.
 */
export function playground([one, two]: readonly [FighterId, FighterId]) {
  const characters = [byId(one), byId(two)] as const;
  const session = { ...SESSION, ...sessionOptions(characters) };
  return {
    characters,
    session: {
      ...session,
      combat: [
        { ...session.combat[0], refillOnComboEnd: true, airBlock: true },
        { ...session.combat[1], refillOnComboEnd: true, airBlock: true },
      ],
    } as const,
  };
}

/** What the canvas shows, for its label: `Two mannequin fighters`, `The Bishop and Mannequin`. */
export function fightersLabel([one, two]: readonly [FighterId, FighterId]): string {
  return one === two ? `Two ${one} fighters` : `${byId(one).name} and ${byId(two).name}`;
}
