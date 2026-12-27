// The Combat Sandbox's move list: a fighter's moves as rows built from its loaded character
// (commands and combat data), each player's keys from the default bindings, and each move's live
// status from `moveAvailability`. Headless (no React, Pixi or DOM), so the Node tests run the
// same values.
import { moveAvailability } from '@mortal-doctrine/combat';
import type { Button } from '@mortal-doctrine/commands';
import { DEFAULT_GAMEPAD_BINDINGS, DEFAULT_PLAYER_BINDINGS } from '@mortal-doctrine/input';
import type { LoadedCharacter } from '@mortal-doctrine/match-view';
import type { SimulationState } from '@mortal-doctrine/simulation';
import { conditionText, reasonText } from '../character/review';
import { ARROWS, BUTTONS } from './inputs';

export type Player = 0 | 1;

const perButton = (text: (button: Button) => string) =>
  Object.fromEntries(BUTTONS.map((button) => [button, text(button)])) as Record<Button, string>;

/**
 * Each button's name for `character`: the id of its first command that is a plain press of that
 * button alone (no motion, no charge); the button's own id (`A6`) without one.
 */
export function buttonNames(character: LoadedCharacter): Record<Button, string> {
  const plain = character.gameplay.commands.filter(
    ({ motion, charge, trigger }) =>
      !motion && !charge && trigger.edge === 'press' && trigger.buttons.length === 1,
  );
  return perButton(
    (button) => plain.find(({ trigger }) => trigger.buttons[0] === button)?.id ?? button,
  );
}

/** Each button's keyboard key for `player` in the default bindings: `U`, `1`. */
export function buttonKeys(player: Player): Record<Button, string> {
  const { keyboard } = DEFAULT_PLAYER_BINDINGS[player];
  return perButton(
    (button) =>
      keyboard?.[button].map((code) => code.replace(/^(Key|Digit)/, '')).join(' / ') ?? '-',
  );
}

/** Button names of a W3C standard-mapping pad, by button index. */
const PAD = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT'];

/** Each button's pad button in the default bindings: `X`, `RB`. */
export const PAD_BUTTONS: Readonly<Record<Button, string>> = perButton((button) =>
  DEFAULT_GAMEPAD_BINDINGS.buttons[button].map((index) => PAD[index] ?? `B${index}`).join(' / '),
);

/** One move of a fighter, as text. */
export interface MoveListRow {
  readonly id: string;
  /** The command's charge and motion as arrows (`↓ ↘ →`); empty for a plain press. */
  readonly motion: string;
  /** The command's buttons by `buttonNames`, a chord joined by ` + `. */
  readonly buttons: string;
  /** The player's keys for those buttons. */
  readonly keys: string;
  readonly stance: string;
  /** The move's `requires`: `testament = new`, `whirl >= 1`. */
  readonly requires: string;
  /** The move's `cost`: `50 meter`. */
  readonly cost: string;
  /** The move's `fromStun` entries: `from blockstun for 50 meter`. */
  readonly fromStun: string;
}

/** `character`'s moves in data order (the priority order), with `player`'s keys. */
export function moveListRows(character: LoadedCharacter, player: Player): MoveListRow[] {
  const { commands, combat } = character.gameplay;
  const names = buttonNames(character);
  const keys = buttonKeys(player);
  return combat.moves.map((move) => {
    const command = commands.find(({ id }) => id === move.command);
    const pressed = command?.trigger.buttons ?? [];
    const release = command?.trigger.edge === 'release' ? 'release ' : '';
    const charge = command?.charge;
    return {
      id: move.id,
      motion: [
        charge && `hold ${ARROWS[charge.direction]} ${charge.frames}`,
        ...(command?.motion ?? []).map((direction) => ARROWS[direction]),
      ]
        .filter(Boolean)
        .join(' '),
      buttons: release + pressed.map((button) => names[button]).join(' + '),
      keys: pressed.map((button) => keys[button]).join(' + '),
      stance: move.stance,
      requires: (move.requires ?? []).map(conditionText).join(' and '),
      cost: move.cost ? `${move.cost.amount} ${move.cost.resource}` : '',
      fromStun: Object.entries(move.fromStun ?? {})
        .flatMap(([stun, entry]) =>
          entry
            ? [
                [
                  `from ${stun}`,
                  entry.cost && `for ${entry.cost.amount} ${entry.cost.resource}`,
                  entry.after && `after ${entry.after}`,
                  entry.limit && `limit ${entry.limit}`,
                ]
                  .filter(Boolean)
                  .join(' '),
              ]
            : [],
        )
        .join(', '),
    };
  });
}

/**
 * Each move's status for `player` on its next unfrozen tick, in move-list order:
 * `moveAvailability`'s answer for the fighter's current action, unfiltered. `ok`, or `no: ` and
 * every reason as text (`reasonText`).
 */
export function moveStatuses(
  state: SimulationState,
  player: Player,
): { readonly id: string; readonly text: string }[] {
  const available = moveAvailability(state.combat, state.fighters, player).moves;
  return state.combat[player].data.moves.map((move, index) => {
    const reasons = available[index]?.reasons ?? [];
    return {
      id: move.id,
      text: reasons.length
        ? `no: ${reasons.map((reason) => reasonText(reason, move)).join('; ')}`
        : 'ok',
    };
  });
}
