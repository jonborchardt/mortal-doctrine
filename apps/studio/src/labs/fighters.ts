// The fighters of the Integration Lab and the Combat Sandbox: the mannequin character package,
// loaded once, for both players. Their session options, poses and clips come from it; the
// camera, effects, cues and seed stay the `match-view/testing` placeholder. Headless (no React,
// Pixi or DOM), so the Node tests run the same values.
import { MANNEQUIN } from '@mortal-doctrine/character-mannequin';
import { clipFor, loadCharacter, poseFor, sessionOptions } from '@mortal-doctrine/match-view';
import { SEED } from '@mortal-doctrine/match-view/testing';
import type { SimulationState } from '@mortal-doctrine/simulation';

const mannequin = loadCharacter(MANNEQUIN);

/** Player 0's and player 1's loaded characters, for `mountMatchStage`. */
export const CHARACTERS = [mannequin, mannequin] as const;
/** Their ids, for the replay recorder. */
export const CHARACTER_IDS = [MANNEQUIN.id, MANNEQUIN.id] as const;

/** The Integration Lab's `createInitialState` options. */
export const SESSION = { seed: SEED, ...sessionOptions(CHARACTERS) };

/**
 * The Combat Sandbox's options: free play, so each fighter's health refills when a combo
 * against it ends, and air blocking is on.
 */
export const PLAYGROUND_SESSION = {
  ...SESSION,
  combat: [
    { ...SESSION.combat[0], refillOnComboEnd: true, airBlock: true },
    { ...SESSION.combat[1], refillOnComboEnd: true, airBlock: true },
  ],
} as const;

/** Fighter `player`'s pose in a snapshot, from its own character's clips. */
export const characterPose = (state: SimulationState, player: 0 | 1) =>
  poseFor(CHARACTERS[player].clips, state, player);

/** Fighter `player`'s clip and clip frame in a snapshot. */
export const characterClip = (state: SimulationState, player: 0 | 1) =>
  clipFor(CHARACTERS[player].clips, state, player);
