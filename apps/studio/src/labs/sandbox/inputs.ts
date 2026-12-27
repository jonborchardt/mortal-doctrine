// The Combat Sandbox's input display: a player's kept input history (`state.input.history`) as
// runs of the same facing-relative direction and buttons, newest first. Headless (no React, Pixi
// or DOM), so the Node tests run the same values.
import { buttonSchema, type Button, type Direction, type Facing } from '@mortal-doctrine/commands';
import { InputBit, resolveDirection, type InputFrame } from '@mortal-doctrine/sim-core';

/** The six attack buttons, in bit order. */
export const BUTTONS: readonly Button[] = buttonSchema.options;

/** A direction as an arrow; forward is `→` whichever way the fighter faces. */
export const ARROWS: Readonly<Record<Direction, string>> = {
  neutral: '·',
  forward: '→',
  back: '←',
  up: '↑',
  down: '↓',
  'up-forward': '↗',
  'up-back': '↖',
  'down-forward': '↘',
  'down-back': '↙',
};

/** By `y + 1`, then by `forward + 1`. */
const DIRECTIONS: readonly (readonly Direction[])[] = [
  ['down-back', 'down', 'down-forward'],
  ['back', 'neutral', 'forward'],
  ['up-back', 'up', 'up-forward'],
];

/** Consecutive frames on which the simulation read the same direction and buttons. */
export interface InputRun {
  /** Relative to the facing given to `inputRuns`; opposing directions as `resolveDirection`. */
  readonly direction: Direction;
  readonly buttons: readonly Button[];
  readonly frames: number;
  /** The run reaches the oldest kept frame of a full history: it lasted `frames` or longer. */
  readonly capped: boolean;
}

/**
 * `history` (oldest first, at most `capacity` frames) as runs, newest first, the whole of it read
 * with `facing`: the fighter's current stored facing, as the recognizer reads it on the next
 * tick (the history keeps no past facing).
 */
export function inputRuns(
  history: readonly InputFrame[],
  capacity: number,
  facing: Facing,
): InputRun[] {
  const runs: { direction: Direction; buttons: readonly Button[]; frames: number }[] = [];
  for (const frame of history.toReversed()) {
    const { x, y } = resolveDirection(frame);
    const forward = facing === 'right' ? x : -x;
    const direction = DIRECTIONS[y + 1]?.[forward + 1] ?? 'neutral';
    const buttons = BUTTONS.filter((button) => frame & InputBit[button]);
    const last = runs.at(-1);
    if (last?.direction === direction && last.buttons.join() === buttons.join()) last.frames += 1;
    else runs.push({ direction, buttons, frames: 1 });
  }
  const full = history.length >= capacity;
  return runs.map((run, index) => ({ ...run, capped: full && index === runs.length - 1 }));
}

/** `→ medium 1`, `↓ 4`, `· 60+`: the arrow, the buttons by `names`, the frames held. */
export function runText(run: InputRun, names: Readonly<Record<Button, string>>): string {
  const buttons = run.buttons.map((button) => names[button]).join(' + ');
  return [ARROWS[run.direction], buttons, `${run.frames}${run.capped ? '+' : ''}`]
    .filter(Boolean)
    .join(' ');
}
