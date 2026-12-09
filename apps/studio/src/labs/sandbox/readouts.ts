// The Combat Sandbox's frame-data readouts, folded from each tick's events and snapshot.
// Headless (no React, Pixi or DOM).
import type { SimulationEvent, SimulationState } from '@mortal-doctrine/simulation';

type Player = 0 | 1;

export interface Readouts {
  /** The move of the latest `move-start` (either player) and its data `startup`. */
  lastMove: { player: Player; move: string; startup: number } | null;
  /**
   * The latest hit or block, whether it was a counter-hit, and the frame each fighter could act
   * again after it: the first `stun-end`, or `move-end` other than `interrupted`, of that
   * fighter since.
   */
  contact: {
    type: 'hit' | 'block';
    attacker: Player;
    move: string;
    damage: number;
    counter: boolean;
    free: [number | null, number | null];
  } | null;
  /** The latest combo: its totals so far while `live`, then those of its `combo-end`. */
  combo: { attacker: Player; hits: number; damage: number; live: boolean } | null;
  /** The latest throw tech: the fighters whose `throw-tech` that tick emitted, and the tick. */
  tech: { players: Player[]; frame: number } | null;
}

export const createReadouts = (): Readouts => ({
  lastMove: null,
  contact: null,
  combo: null,
  tech: null,
});

/** Folds one tick into `readouts`: `state` is the snapshot after it, `events` what it emitted. */
export function foldReadouts(
  readouts: Readouts,
  state: SimulationState,
  events: readonly SimulationEvent[],
): void {
  for (const event of events) {
    switch (event.type) {
      case 'move-start': {
        const { moves } = state.combat[event.player].data;
        const startup = moves.find(({ id }) => id === event.move)?.startup;
        if (startup !== undefined) {
          readouts.lastMove = { player: event.player, move: event.move, startup };
        }
        break;
      }
      case 'hit':
      case 'block': {
        const { type, attacker, move, damage } = event;
        const counter = event.type === 'hit' && event.counter === true;
        readouts.contact = { type, attacker, move, damage, counter, free: [null, null] };
        break;
      }
      case 'move-end':
      case 'stun-end':
        // The fighter can act again, unless its move ended because it was hit.
        if (event.type === 'move-end' && event.reason === 'interrupted') break;
        if (readouts.contact) readouts.contact.free[event.player] ??= event.frame;
        break;
      case 'combo':
      case 'combo-end': {
        const { attacker, hits, damage } = event;
        readouts.combo = { attacker, hits, damage, live: event.type === 'combo' };
        break;
      }
      case 'throw-tech':
        // Simultaneous throws emit one per fighter on the same tick.
        if (readouts.tech?.frame === event.frame) readouts.tech.players.push(event.player);
        else readouts.tech = { players: [event.player], frame: event.frame };
        break;
    }
  }
}

/**
 * Frame advantage of the latest hit or block, from the attacker's point of view: the defender's
 * first free frame minus the attacker's. `null` until both are known.
 */
function advantageOf({ contact }: Readouts): number | null {
  if (!contact) return null;
  const attackerFree = contact.free[contact.attacker];
  const defenderFree = contact.free[contact.attacker === 0 ? 1 : 0];
  return attackerFree === null || defenderFree === null ? null : defenderFree - attackerFree;
}

/**
 * A fighter's action: `neutral`, `move <id> <frame>`, `throw <id> <sequence frame>` or
 * `stun <kind> <frames left>`. A `thrown` stun's frames left are those of the opponent's throw
 * sequence (the stun itself counts none).
 */
function actionText(state: SimulationState, player: Player): string {
  const { action } = state.combat[player];
  if (action.kind === 'neutral') return 'neutral';
  if (action.kind === 'move') return `move ${action.move} ${action.frame}`;
  if (action.kind === 'throw') return `throw ${action.move} ${action.frame}`;
  const opponent = state.combat[player === 0 ? 1 : 0];
  if (action.stun === 'thrown' && opponent.action.kind === 'throw') {
    const { move, frame } = opponent.action;
    const frames = opponent.data.moves.find(({ id }) => id === move)?.throw?.frames ?? frame;
    return `stun thrown ${frames - frame}`;
  }
  return `stun ${action.stun} ${action.frames}`;
}

const name = (player: Player) => `P${player + 1}`;

/** A fighter's resources in data order, `<id> <amount>/<max>` each; `-` without any. */
function resourcesText(state: SimulationState, player: Player): string {
  const { data, resources } = state.combat[player];
  if (!data.resources) return '-';
  return data.resources.map(({ id, max }) => `${id} ${resources?.[id] ?? 0}/${max}`).join(' ');
}

/** A fighter's projectiles in flight, `<move> <x> <y>` each (sub-units); `-` without any. */
function projectilesText(state: SimulationState, player: Player): string {
  const { projectiles = [] } = state.combat[player];
  if (!projectiles.length) return '-';
  return projectiles.map(({ move, x, y }) => `${move} ${x} ${y}`).join(', ');
}

/** `guarding` while a fighter holds back inside an attack's proximity box; `-` otherwise. */
const guardText = (state: SimulationState, player: Player) =>
  state.combat[player].guarding ? 'guarding' : '-';

/** The text of every frame-data readout, by readout key; `-` for what has not happened yet. */
export function readoutTexts(readouts: Readouts, state: SimulationState): Record<string, string> {
  const { lastMove, contact, combo, tech } = readouts;
  const advantage = advantageOf(readouts);
  return {
    'last-move': lastMove ? `${name(lastMove.player)} ${lastMove.move}` : '-',
    startup: lastMove ? String(lastMove.startup) : '-',
    contact: contact
      ? `${name(contact.attacker)} ${contact.move} ${contact.type}${contact.counter ? ' counter' : ''}`
      : '-',
    'contact-damage': contact ? String(contact.damage) : '-',
    advantage: advantage === null ? '-' : advantage > 0 ? `+${advantage}` : String(advantage),
    combo: combo
      ? `${name(combo.attacker)} ${combo.hits} hits ${combo.damage} ${combo.live ? 'live' : 'ended'}`
      : '-',
    tech: tech ? `${tech.players.map(name).join(' ')} frame ${tech.frame}` : '-',
    'p1-action': actionText(state, 0),
    'p2-action': actionText(state, 1),
    'p1-resources': resourcesText(state, 0),
    'p2-resources': resourcesText(state, 1),
    'p1-guard': guardText(state, 0),
    'p2-guard': guardText(state, 1),
    'p1-projectiles': projectilesText(state, 0),
    'p2-projectiles': projectilesText(state, 1),
  };
}
