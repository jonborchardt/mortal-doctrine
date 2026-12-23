// The Combat Sandbox's frame-data readouts, folded from each tick's events and snapshot.
// Headless (no React, Pixi or DOM).
import type { SimulationEvent, SimulationState } from '@mortal-doctrine/simulation';
import { advantageText, recordFree, startExchange, type Exchange } from '../frame-advantage';

type Player = 0 | 1;

export interface Readouts {
  /** The move of the latest `move-start` (either player) and its data `startup`. */
  lastMove: { player: Player; move: string; startup: number } | null;
  /**
   * The latest hit or block, whether it was a counter-hit, and the frame each fighter could act
   * again after it: the first `stun-end`, or `move-end` other than `interrupted`, of that
   * fighter since.
   */
  contact:
    (Exchange & { type: 'hit' | 'block'; move: string; damage: number; counter: boolean }) | null;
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
        const { type, move, damage } = event;
        const counter = event.type === 'hit' && event.counter === true;
        readouts.contact = { type, move, damage, counter, ...startExchange(event) };
        break;
      }
      case 'move-end':
      case 'stun-end':
        recordFree(readouts.contact, event);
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

/** `record[id]` as an own key only: an id such as `constructor` reads no inherited property. */
const own = (record: Readonly<Record<string, number>> | undefined, id: string) =>
  record && Object.hasOwn(record, id) ? record[id] : undefined;

/**
 * A fighter's named state in data order: `<id> <value>/<max>` for a counter, and for a mode
 * `<id> <value name>`, followed by the ticks left while a timed mode is away from its default;
 * `-` without any.
 */
function namedStateText(state: SimulationState, player: Player): string {
  const { data, state: values, stateTimers } = state.combat[player];
  if (!data.state) return '-';
  return data.state
    .map((entry) => {
      const value = own(values, entry.id) ?? 0;
      if (entry.kind === 'counter') return `${entry.id} ${value}/${entry.max}`;
      const left = own(stateTimers, entry.id);
      return `${entry.id} ${entry.values[value] ?? value}${left === undefined ? '' : ` ${left}`}`;
    })
    .join(' ');
}

/** A fighter's projectiles in flight, `<move> x <x> y <y>` each (sub-units); `-` without any. */
function projectilesText(state: SimulationState, player: Player): string {
  const { projectiles = [] } = state.combat[player];
  if (!projectiles.length) return '-';
  return projectiles.map(({ move, x, y }) => `${move} x ${x} y ${y}`).join(', ');
}

/** `guarding` while a fighter holds back inside an attack's proximity box; `-` otherwise. */
function guardText(state: SimulationState, player: Player): string {
  return state.combat[player].guarding ? 'guarding' : '-';
}

/** The text of every frame-data readout, by readout key; `-` for what has not happened yet. */
export function readoutTexts(readouts: Readouts, state: SimulationState): Record<string, string> {
  const { lastMove, contact, combo, tech } = readouts;
  return {
    'last-move': lastMove ? `${name(lastMove.player)} ${lastMove.move}` : '-',
    startup: lastMove ? String(lastMove.startup) : '-',
    contact: contact
      ? `${name(contact.attacker)} ${contact.move} ${contact.type}${contact.counter ? ' counter' : ''}`
      : '-',
    'contact-damage': contact ? String(contact.damage) : '-',
    advantage: advantageText(contact),
    combo: combo
      ? `${name(combo.attacker)} ${combo.hits} hits ${combo.damage} ${combo.live ? 'live' : 'ended'}`
      : '-',
    tech: tech ? `${tech.players.map(name).join(' ')} frame ${tech.frame}` : '-',
    'p1-action': actionText(state, 0),
    'p2-action': actionText(state, 1),
    'p1-resources': resourcesText(state, 0),
    'p2-resources': resourcesText(state, 1),
    'p1-named-state': namedStateText(state, 0),
    'p2-named-state': namedStateText(state, 1),
    'p1-guard': guardText(state, 0),
    'p2-guard': guardText(state, 1),
    'p1-projectiles': projectilesText(state, 0),
    'p2-projectiles': projectilesText(state, 1),
  };
}
