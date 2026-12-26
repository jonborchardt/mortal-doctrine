// Menu input outside React: both players' keyboard and gamepad through `createInputCapture`,
// polled once per animation frame and handed to the screen as discrete actions only.
import { createInputCapture, DEFAULT_PLAYER_BINDINGS } from '@mortal-doctrine/input';
import { InputBit, type InputBitName } from '@mortal-doctrine/sim-core';

export type MenuAction = 'previous' | 'next' | 'confirm';

const PREVIOUS = InputBit.LEFT | InputBit.UP;
const NEXT = InputBit.RIGHT | InputBit.DOWN;
const ATTACKS = InputBit.A1 | InputBit.A2 | InputBit.A3 | InputBit.A4 | InputBit.A5 | InputBit.A6;

/** The bits of `player`'s keyboard bindings that any of `codes` drives. */
function bitsOf(player: 0 | 1, codes: ReadonlySet<string>): number {
  const keyboard = DEFAULT_PLAYER_BINDINGS[player].keyboard;
  let bits = 0;
  if (keyboard)
    for (const name of Object.keys(InputBit) as InputBitName[])
      if (keyboard[name].some((code) => codes.has(code))) bits |= InputBit[name];
  return bits;
}

/**
 * Calls `onAction` for each newly pressed direction or attack button of either player: left or
 * up is `previous`, right or down `next`, any attack button `confirm`. A key or button already
 * held when the menu opens does not act until it is released and pressed again (a held key
 * reaches the captures only as auto-repeat, which is ignored). An attack pressed on one of the
 * first `confirmGraceFrames` polls never confirms, even when still held after them: it must be
 * released and pressed again. `dispose` stops polling, removes the listeners and releases both
 * captures.
 */
export function createMenuInput(
  onAction: (player: 0 | 1, action: MenuAction) => void,
  { confirmGraceFrames = 0 }: { confirmGraceFrames?: number } = {},
): {
  dispose(): void;
} {
  const captures = [
    createInputCapture(DEFAULT_PLAYER_BINDINGS[0]),
    createInputCapture(DEFAULT_PLAYER_BINDINGS[1]),
  ] as const;
  // Keys whose first keydown since the menu opened is an auto-repeat were held before it opened.
  const seen = new Set<string>();
  const stale = new Set<string>();
  // Released stale keys are dropped after the next poll, whose sample may still latch them.
  const released = new Set<string>();
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.repeat && !seen.has(event.code)) stale.add(event.code);
    // A fresh press acts, also when the stale key's keyup was lost (to a window blur, say).
    else if (!event.repeat) stale.delete(event.code);
    seen.add(event.code);
  };
  const onKeyUp = (event: KeyboardEvent) => {
    seen.delete(event.code);
    if (stale.has(event.code)) released.add(event.code);
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  const last: [number, number] = [captures[0].sample(), captures[1].sample()];
  let frame = 0;
  let polls = 0;
  const poll = () => {
    polls++;
    for (const player of [0, 1] as const) {
      const now = captures[player].sample() & ~bitsOf(player, stale);
      const pressed = now & ~last[player];
      last[player] = now;
      if (pressed & PREVIOUS) onAction(player, 'previous');
      else if (pressed & NEXT) onAction(player, 'next');
      if (pressed & ATTACKS && polls > confirmGraceFrames) onAction(player, 'confirm');
    }
    for (const code of released) stale.delete(code);
    released.clear();
    frame = requestAnimationFrame(poll);
  };
  frame = requestAnimationFrame(poll);
  return {
    dispose() {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      for (const capture of captures) capture.dispose();
    },
  };
}
