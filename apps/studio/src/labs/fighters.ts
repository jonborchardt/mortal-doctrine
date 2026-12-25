// The fighters of the Integration Lab and the Combat Sandbox: the mannequin character package,
// loaded once, for both players. Their session options, poses and clips come from it; the
// camera, effects, cues and seed stay the `match-view/testing` placeholder. Headless (no React,
// Pixi or DOM), so the Node tests run the same values.
import { MANNEQUIN } from '@mortal-doctrine/character-mannequin';
import {
  clipFor,
  loadCharacter,
  poseFor,
  sessionOptions,
  type LoadedCharacter,
} from '@mortal-doctrine/match-view';
import { SEED } from '@mortal-doctrine/match-view/testing';
import type { SimulationState } from '@mortal-doctrine/simulation';

const mannequin = loadCharacter(MANNEQUIN);

/** Player 0's and player 1's loaded characters, for `mountMatchStage`. */
export const CHARACTERS = [mannequin, mannequin] as const;

/** The Integration Lab's `createInitialState` options. */
export const SESSION = { seed: SEED, ...sessionOptions(CHARACTERS) };

/**
 * The Combat Sandbox's options for a pair of characters: free play, so each fighter's health
 * refills when a combo against it ends. Air blocking is the mannequin's playground rule only: it
 * is turned on for a player whose character is the mannequin package (its `id` is
 * `MANNEQUIN.id`), and every other character package keeps its own data's `airBlock` (absent, so
 * off, for the Bishop).
 */
export function playgroundSession(characters: readonly [LoadedCharacter, LoadedCharacter]) {
  const { combat, ...rest } = sessionOptions(characters);
  const freePlay = (player: 0 | 1) => ({
    ...combat[player],
    refillOnComboEnd: true,
    ...(characters[player].id === MANNEQUIN.id ? { airBlock: true } : {}),
  });
  return { seed: SEED, ...rest, combat: [freePlay(0), freePlay(1)] } as const;
}

/** The Combat Sandbox's options for the two mannequins. */
export const PLAYGROUND_SESSION = playgroundSession(CHARACTERS);

/** Fighter `player`'s pose in a snapshot, from its own character's clips. */
export const characterPose = (state: SimulationState, player: 0 | 1) =>
  poseFor(CHARACTERS[player].clips, state, player);

/** Fighter `player`'s clip and clip frame in a snapshot. */
export const characterClip = (state: SimulationState, player: 0 | 1) =>
  clipFor(CHARACTERS[player].clips, state, player);
