// Pixi-free: the combat debug overlay's geometry. `overlay.ts` draws it.
import { combatBoxes } from '@mortal-doctrine/combat';
import { pushboxOf } from '@mortal-doctrine/movement';
import { worldToScreen, type View } from '@mortal-doctrine/renderer';
import { SUBUNITS_PER_UNIT } from '@mortal-doctrine/sim-core';
import type { SimulationState } from '@mortal-doctrine/simulation';

export type BoxKind = 'pushbox' | 'hurtbox' | 'hitbox';

/** A box on screen: top-left corner and size in logical pixels, y down. */
export interface ScreenBox {
  readonly kind: BoxKind;
  readonly player: 0 | 1;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The Combat Lab's hues. */
export const BOX_COLOURS: Readonly<Record<BoxKind, string>> = {
  pushbox: '#b8b0c8',
  hurtbox: '#5aa9ff',
  hitbox: '#ff7a66',
};

/**
 * Every fighter's boxes in `state` through `view`, per player: the pushbox, then the hurtboxes,
 * then the active hitboxes (the order they are drawn in, so hitboxes are on top).
 */
export function screenBoxes(state: SimulationState, view: View): ScreenBox[] {
  const combat = combatBoxes(state.combat, state.fighters);
  const toScreen = (
    kind: BoxKind,
    player: 0 | 1,
    box: { x: number; y: number; width: number; height: number },
  ): ScreenBox => {
    // World y is up: the top edge is `y + height`.
    const { x, y } = worldToScreen(view, box.x, box.y + box.height);
    const size = view.scale / SUBUNITS_PER_UNIT;
    return { kind, player, x, y, width: box.width * size, height: box.height * size };
  };
  return ([0, 1] as const).flatMap((player) => {
    const fighter = state.fighters[player];
    const { width, height } = pushboxOf(fighter);
    const { hurtboxes, hitboxes } = combat[player];
    return [
      toScreen('pushbox', player, { x: fighter.x - width / 2, y: fighter.y, width, height }),
      ...hurtboxes.map((box) => toScreen('hurtbox', player, box)),
      ...hitboxes.map((box) => toScreen('hitbox', player, box)),
    ];
  });
}
