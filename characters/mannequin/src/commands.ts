// The mannequin's commands, in priority order: seven generic motions, charges and chords (no
// mannequin move uses them yet; they are recognized and shown in the labs), then the commands
// its moves start on.
import { handPacedWindow, type CommandDefinition } from '@mortal-doctrine/commands';

type Motion = NonNullable<CommandDefinition['motion']>;

const QCF: Motion = ['down', 'down-forward', 'forward'];
const FDF: Motion = ['forward', 'down', 'down-forward'];
const HCF: Motion = ['back', 'down-back', 'down', 'down-forward', 'forward'];

const QUARTER_CIRCLE: CommandDefinition = {
  id: 'quarter-circle',
  motion: QCF,
  trigger: { buttons: ['A1'], edge: 'press', chordWindow: 0 },
  maxFrames: handPacedWindow(QCF),
};
const DRAGON_PUNCH: CommandDefinition = {
  id: 'dragon-punch',
  motion: FDF,
  trigger: { buttons: ['A2'], edge: 'press', chordWindow: 0 },
  maxFrames: handPacedWindow(FDF),
};
const HALF_CIRCLE: CommandDefinition = {
  id: 'half-circle',
  motion: HCF,
  trigger: { buttons: ['A3'], edge: 'press', chordWindow: 0 },
  maxFrames: handPacedWindow(HCF),
};
const SPIN: CommandDefinition = {
  id: 'spin',
  motion: ['forward', 'down', 'back', 'up'],
  trigger: { buttons: ['A4'], edge: 'press', chordWindow: 0 },
  maxFrames: 30,
};

/** Hold back 30 frames, then forward + A5 within 10 frames of the last held frame. */
const CHARGE: CommandDefinition = {
  id: 'charge',
  charge: { direction: 'back', frames: 30 },
  motion: ['forward'],
  trigger: { buttons: ['A5'], edge: 'press', chordWindow: 0 },
  maxFrames: 10,
};
const CHORD: CommandDefinition = {
  id: 'chord',
  trigger: { buttons: ['A1', 'A2'], edge: 'press', chordWindow: 3 },
  maxFrames: 1,
};
const RELEASE: CommandDefinition = {
  id: 'release',
  trigger: { buttons: ['A6'], edge: 'release', chordWindow: 0 },
  maxFrames: 1,
};

const press = (id: string, button: 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6'): CommandDefinition => ({
  id,
  trigger: { buttons: [button], edge: 'press', chordWindow: 0 },
  maxFrames: 1,
});

const PUNCH = press('punch', 'A1');
const KICK = press('kick', 'A2');
const HEAVY = press('heavy', 'A3');

/** Quarter-circle forward plus A2 (a hand-paced window, 21 frames): the `special`. */
const SPECIAL: CommandDefinition = {
  id: 'special',
  motion: QCF,
  trigger: { buttons: ['A2'], edge: 'press', chordWindow: 0 },
  maxFrames: handPacedWindow(QCF),
};

/** A4 press: the `lunge`. */
const LUNGE = press('lunge', 'A4');

/** A6 press: the `launcher`. */
const LAUNCHER = press('launcher', 'A6');

/** A5 press: the `throw`. It also fires with back held (with `BACK_THROW`). */
const THROW = press('throw', 'A5');

/**
 * Back + A5: the `back-throw`. With `maxFrames: 1` the motion reads only the press
 * frame: it fires iff the facing-relative direction on that frame is exactly `back` (down-back
 * + A5 is a forward throw).
 */
const BACK_THROW: CommandDefinition = {
  id: 'back-throw',
  motion: ['back'],
  trigger: { buttons: ['A5'], edge: 'press', chordWindow: 0 },
  maxFrames: 1,
};

/** Quarter-circle forward plus A1 (21 frames): the `super` (also fires `punch`). */
const SUPER: CommandDefinition = {
  id: 'super',
  motion: QCF,
  trigger: { buttons: ['A1'], edge: 'press', chordWindow: 0 },
  maxFrames: handPacedWindow(QCF),
};

/** Quarter-circle forward plus A3 (21 frames): the `fireball` (also fires `heavy`). */
const FIREBALL: CommandDefinition = {
  id: 'fireball',
  motion: QCF,
  trigger: { buttons: ['A3'], edge: 'press', chordWindow: 0 },
  maxFrames: handPacedWindow(QCF),
};

/**
 * A4 + A6 pressed within 3 frames of each other: the `burst`. The press that completes
 * it also fires `lunge` or `launcher` (both when they are pressed on the same frame).
 */
const BURST: CommandDefinition = {
  id: 'burst',
  trigger: { buttons: ['A4', 'A6'], edge: 'press', chordWindow: 3 },
  maxFrames: 1,
};

/**
 * A3 + A4 pressed within 3 frames of each other: the `guard-cancel`. The press that
 * completes it also fires `heavy` or `lunge` (both when they are pressed on the same frame).
 */
const GUARD_CANCEL: CommandDefinition = {
  id: 'guard-cancel',
  trigger: { buttons: ['A3', 'A4'], edge: 'press', chordWindow: 3 },
  maxFrames: 1,
};

/**
 * The mannequin's commands: the generic ones, then A1 `punch`, A2 `kick`, A3 `heavy`, the
 * `special` motion (which also fires `kick`), the `super` motion (also `punch`), the `fireball`
 * motion (also `heavy`), A4 `lunge`, A6 `launcher`, A5 `throw`, back + A5 `back-throw` (also
 * `throw`), and the chords A3 + A4 `guard-cancel` and A4 + A6 `burst` (each also fires its
 * buttons' own commands).
 */
export const COMMANDS: readonly CommandDefinition[] = [
  QUARTER_CIRCLE,
  DRAGON_PUNCH,
  HALF_CIRCLE,
  SPIN,
  CHARGE,
  CHORD,
  RELEASE,
  PUNCH,
  KICK,
  HEAVY,
  SPECIAL,
  SUPER,
  FIREBALL,
  LUNGE,
  LAUNCHER,
  THROW,
  BACK_THROW,
  GUARD_CANCEL,
  BURST,
];
