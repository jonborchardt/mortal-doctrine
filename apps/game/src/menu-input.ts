// Menu input outside React: both players' keyboard and gamepad through `createInputCapture`,
// polled once per animation frame and handed to the screen as discrete actions only.
import { createInputCapture, DEFAULT_PLAYER_BINDINGS } from '@mortal-doctrine/input';
import { InputBit } from '@mortal-doctrine/sim-core';

export type MenuAction = 'previous' | 'next' | 'confirm';

const PREVIOUS = InputBit.LEFT | InputBit.UP;
const NEXT = InputBit.RIGHT | InputBit.DOWN;
const ATTACKS = InputBit.A1 | InputBit.A2 | InputBit.A3 | InputBit.A4 | InputBit.A5 | InputBit.A6;

/**
 * Calls `onAction` for each newly pressed direction or attack button of either player: left or
 * up is `previous`, right or down `next`, any attack button `confirm`. A key or button already
 * held when the menu opens does not act until it is pressed again. `dispose` stops polling and
 * releases both captures.
 */
export function createMenuInput(onAction: (player: 0 | 1, action: MenuAction) => void): {
  dispose(): void;
} {
  const captures = [
    createInputCapture(DEFAULT_PLAYER_BINDINGS[0]),
    createInputCapture(DEFAULT_PLAYER_BINDINGS[1]),
  ] as const;
  const last: [number, number] = [captures[0].sample(), captures[1].sample()];
  const poll = () => {
    for (const player of [0, 1] as const) {
      const now = captures[player].sample();
      const pressed = now & ~last[player];
      last[player] = now;
      if (pressed & PREVIOUS) onAction(player, 'previous');
      else if (pressed & NEXT) onAction(player, 'next');
      if (pressed & ATTACKS) onAction(player, 'confirm');
    }
    frame = requestAnimationFrame(poll);
  };
  let frame = requestAnimationFrame(poll);
  return {
    dispose() {
      cancelAnimationFrame(frame);
      for (const capture of captures) capture.dispose();
    },
  };
}
