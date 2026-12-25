// The Bishop's twelve commands (docs/characters/bishop.md, "Move list"). `heavy`, `throw`,
// `back-throw` and `guard-cancel` are defined exactly as the mannequin's, so a session that
// merges the two command lists is consistent.
import type { CommandDefinition } from '@mortal-doctrine/commands';

type Button = CommandDefinition['trigger']['buttons'][number];
type Motion = NonNullable<CommandDefinition['motion']>;

const press = (id: string, button: Button): CommandDefinition => ({
  id,
  trigger: { buttons: [button], edge: 'press', chordWindow: 0 },
  maxFrames: 1,
});

/** `motion` then `button`, the whole input within `maxFrames` frames. */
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

/**
 * In the design's order. A motion command also fires its button's plain command, and the chord
 * its two buttons' commands: the move list's order decides which move starts.
 */
export const COMMANDS: readonly CommandDefinition[] = [
  press('light', 'A1'),
  press('medium', 'A2'),
  press('heavy', 'A3'),
  press('testament', 'A4'),
  press('throw', 'A5'),
  // With `maxFrames: 1` a motion reads only the press frame: exactly back, or exactly forward.
  motion('back-throw', ['back'], 'A5', 1),
  motion('overhead', ['forward'], 'A3', 1),
  motion('qcf-light', ['down', 'down-forward', 'forward'], 'A1', 12),
  motion('qcf-medium', ['down', 'down-forward', 'forward'], 'A2', 12),
  motion('qcb-heavy', ['down', 'down-back', 'back'], 'A3', 12),
  motion('hcf-heavy', ['back', 'down-back', 'down', 'down-forward', 'forward'], 'A3', 20),
  {
    id: 'guard-cancel',
    trigger: { buttons: ['A3', 'A4'], edge: 'press', chordWindow: 3 },
    maxFrames: 1,
  },
];
