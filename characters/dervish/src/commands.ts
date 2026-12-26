// The Dervish's thirteen commands (docs/characters/dervish.md, "Move list"). `heavy`, `throw`,
// `back-throw` and `guard-cancel` are defined exactly as the mannequin's, and `light`, `medium`,
// `qcf-medium`, `qcb-heavy` and `hcf-heavy` as the Bishop's, so a session that merges command
// lists is consistent.
import { handPacedWindow, type CommandDefinition } from '@mortal-doctrine/commands';

type Button = CommandDefinition['trigger']['buttons'][number];
type Motion = NonNullable<CommandDefinition['motion']>;

const press = (id: string, button: Button): CommandDefinition => ({
  id,
  trigger: { buttons: [button], edge: 'press', chordWindow: 0 },
  maxFrames: 1,
});

/**
 * `motion` then `button`, the steps in order among the last `maxFrames` frames (press included):
 * the window runs from the last frame of the first step up to and including the press.
 */
const motion = (
  id: string,
  steps: Motion,
  button: Button,
  maxFrames: number,
): CommandDefinition => ({
  id,
  motion: steps,
  trigger: { buttons: [button], edge: 'press', chordWindow: 0 },
  maxFrames,
});

/** A multi-step motion at a hand pace: 21 frames for three steps, 33 for the half-circle. */
const special = (id: string, steps: Motion, button: Button): CommandDefinition =>
  motion(id, steps, button, handPacedWindow(steps));

const QCB: Motion = ['down', 'down-back', 'back'];

/**
 * In the design's order. A motion command also fires its button's plain command, and the chord
 * its two buttons' commands: the move list's order decides which move starts.
 */
export const COMMANDS: readonly CommandDefinition[] = [
  press('light', 'A1'),
  press('medium', 'A2'),
  press('heavy', 'A3'),
  press('whirl', 'A4'),
  press('throw', 'A5'),
  // With `maxFrames: 1` a motion reads only the press frame: exactly back.
  motion('back-throw', ['back'], 'A5', 1),
  special('qcf-medium', ['down', 'down-forward', 'forward'], 'A2'),
  special('qcb-light', QCB, 'A1'),
  special('qcb-heavy', QCB, 'A3'),
  special('qcb-whirl', QCB, 'A4'),
  special('fdf-heavy', ['forward', 'down', 'down-forward'], 'A3'),
  special('hcf-heavy', ['back', 'down-back', 'down', 'down-forward', 'forward'], 'A3'),
  {
    id: 'guard-cancel',
    trigger: { buttons: ['A3', 'A4'], edge: 'press', chordWindow: 3 },
    maxFrames: 1,
  },
];
