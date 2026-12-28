// Public test fixtures (`@mortal-doctrine/character-mannequin/testing`): how each mannequin move
// starts from neutral (its start inputs) and its named-state starts in the combo explorer
// (`combos` of `@mortal-doctrine/analysis`), as the Bishop's and the Dervish's `./testing` give
// theirs.
import type { NamedStart } from '@mortal-doctrine/analysis';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3, A4, A5, A6 } = InputBit;

const QCF = [DOWN, DOWN | RIGHT, RIGHT] as const;
const crouching = (button: InputFrame) => [DOWN, DOWN | button];

/**
 * The inputs that start each move from neutral, facing right, the button on the last frame. The
 * `super` needs 50 `meter` and the `fury-jab` the `fury` stance; `guard-cancel` and `burst` start
 * only out of a stun, so they have none.
 */
export const START: Readonly<Record<string, readonly InputFrame[]>> = {
  super: [...QCF, RIGHT | A1],
  special: [...QCF, RIGHT | A2],
  fireball: [...QCF, RIGHT | A3],
  heavy: [A3],
  'fury-jab': [A1],
  light: [A1],
  lunge: [A4],
  low: crouching(A1),
  // A neutral jump, the button on the next tick.
  'jump-attack': [UP, A2],
  overhead: [A2],
  sweep: crouching(A3),
  launcher: [A6],
  'back-throw': [LEFT | A5],
  throw: [A5],
  'wall-bounce': crouching(A4),
  'ground-bounce': crouching(A6),
};

/** Ticks the `fury` stance lasts once entered (the `stance` mode's `frames`). */
const FURY_FRAMES = 90;

/**
 * The mannequin's named-state starts in the combo explorer: the `neutral` stance (the default),
 * then `fury` with its whole timer, which the `fury-jab` needs.
 */
export const COMBO_STARTS: readonly NamedStart[] = [
  { label: 'neutral', setup: {} },
  { label: 'fury', setup: { state: { stance: 1 }, stateTimers: { stance: FURY_FRAMES } } },
];
