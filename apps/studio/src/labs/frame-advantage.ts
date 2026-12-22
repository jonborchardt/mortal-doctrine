// The frame-advantage measurement of the Combat Lab and the Combat Sandbox readouts.
// Headless (no React, Pixi or DOM).
import type { SimulationEvent } from '@mortal-doctrine/simulation';

/**
 * The latest hit's or block's attacker and the frame each fighter could act again after it
 * (`null`: not yet).
 */
export interface Exchange {
  attacker: 0 | 1;
  free: [number | null, number | null];
}

/** The exchange a `hit` or `block` starts: nobody is free yet. */
export const startExchange = ({ attacker }: { attacker: 0 | 1 }): Exchange => ({
  attacker,
  free: [null, null],
});

/**
 * Records the frame a fighter can act again: its first `stun-end`, or `move-end` other than
 * `interrupted` (the move ended because it was hit), since the exchange started.
 */
export function recordFree(exchange: Exchange | null, event: SimulationEvent): void {
  if (!exchange) return;
  if (event.type === 'stun-end' || (event.type === 'move-end' && event.reason !== 'interrupted')) {
    exchange.free[event.player] ??= event.frame;
  }
}

/**
 * Frame advantage from the attacker's point of view: the defender's first free frame minus the
 * attacker's, signed; `-` until both are known.
 */
export function advantageText(exchange: Exchange | null): string {
  if (!exchange) return '-';
  const attackerFree = exchange.free[exchange.attacker];
  const defenderFree = exchange.free[exchange.attacker === 0 ? 1 : 0];
  if (attackerFree === null || defenderFree === null) return '-';
  const advantage = defenderFree - attackerFree;
  return advantage > 0 ? `+${advantage}` : String(advantage);
}
