// Pixi-free: the combat HUD's view model. `hud.ts` draws it.
import type { SimulationEvent, SimulationState } from '@mortal-doctrine/simulation';

/** Frames the trailing segment holds after the last damage event's frame (`H`). */
export const HUD_TRAIL_HOLD_FRAMES = 30;
/** Frames the trailing segment needs to drain a whole bar: `1 / 60` of max health per frame. */
export const HUD_TRAIL_DRAIN_FRAMES = 60;
/** Frames a combo readout stays after its `combo-end` event's frame (`L`). */
export const HUD_COMBO_LINGER_FRAMES = 60;

export interface HudCombo {
  readonly hits: number;
  readonly damage: number;
}

/** One resource of a player: its id, its amount and its `max`. */
export interface HudResource {
  readonly id: string;
  readonly amount: number;
  readonly max: number;
}

/**
 * One named state of a player (`data.state`): a counter with its range, or a mode as its value's
 * name, with `framesLeft` only while the snapshot's `stateTimers` has the mode (a timed mode away
 * from its default).
 */
export type HudState =
  | {
      readonly id: string;
      readonly kind: 'counter';
      readonly value: number;
      readonly min: number;
      readonly max: number;
    }
  | {
      readonly id: string;
      readonly kind: 'mode';
      readonly value: string;
      readonly framesLeft?: number;
    };

/** What the HUD shows for one player. */
export interface HudPlayerView {
  /** `health / maxHealth`, 0..1. */
  readonly health: number;
  /** The trailing "recent damage" segment's end, as a fraction of max health; `>= health`. */
  readonly trail: number;
  /** This player's combo on the opponent (live, or lingering after it ended), or `null`. */
  readonly combo: HudCombo | null;
  /** This player's resources in data order, as in the snapshot; empty without any. */
  readonly resources: readonly HudResource[];
  /** This player's named state in data order, as in the snapshot; empty without any. */
  readonly state: readonly HudState[];
}
export type HudView = readonly [HudPlayerView, HudPlayerView];

/** What the HUD remembers between draws, per player. Plain data. */
export interface HudMemory {
  /** The drawn frame. */
  readonly frame: number;
  readonly players: readonly [HudPlayerMemory, HudPlayerMemory];
}
interface HudPlayerMemory {
  /** The drawn health. */
  readonly health: number;
  /** The trail's value at the last damage event on this player, and that event's frame. */
  readonly trail: { readonly held: number; readonly frame: number } | null;
  /** This player's last ended combo and its `combo-end` event's frame. */
  readonly ended: (HudCombo & { readonly frame: number }) | null;
}

/** `record[id]` as an own key only: an id such as `constructor` reads no inherited property. */
const own = (record: Readonly<Record<string, number>> | undefined, id: string) =>
  record && Object.hasOwn(record, id) ? record[id] : undefined;

/** Whether `event` lowers `player`'s health: a `hit` or `block` on that player. */
function damages(
  event: SimulationEvent,
  player: 0 | 1,
): event is Extract<SimulationEvent, { type: 'hit' | 'block' }> {
  return (event.type === 'hit' || event.type === 'block') && event.defender === player;
}

/** The trail at `frame`: held for `H` frames, then draining linearly down to `health`. */
function trailAt(trail: HudPlayerMemory['trail'], health: number, frame: number): number {
  if (!trail) return health;
  const draining = Math.max(0, frame - trail.frame - HUD_TRAIL_HOLD_FRAMES);
  return Math.max(health, trail.held - draining / HUD_TRAIL_DRAIN_FRAMES);
}

/**
 * The HUD for the drawn snapshot `state`, given the events of every tick since the previous draw
 * and the memory that draw returned. All timing comes from the events' `frame` and
 * `state.frame`, so the result does not depend on how ticks are batched into draws. A `state`
 * earlier than the remembered one starts over (`events` are then the new timeline's); the same
 * frame again changes nothing. Pure.
 */
export function hudStep(
  memory: HudMemory | undefined,
  state: SimulationState,
  events: readonly SimulationEvent[],
): { readonly memory: HudMemory; readonly view: HudView } {
  const { frame } = state;
  const redraw = memory?.frame === frame;
  const previous = memory && memory.frame <= frame ? memory : undefined;
  const players = ([0, 1] as const).map((player): HudPlayerMemory => {
    if (redraw) return memory.players[player];
    const { health, data } = state.combat[player];
    const before = previous?.players[player];
    let trail = before?.trail ?? null;
    let ended = before?.ended ?? null;
    // The health before each damage event, rebuilt forward as the simulation applies them: down
    // on damage, back to full where a combo on a `refillOnComboEnd` player ends. With no previous
    // draw it is rebuilt backward from the drawn health.
    let running =
      before?.health ??
      Math.min(
        data.maxHealth,
        events.reduce((sum, event) => (damages(event, player) ? sum + event.damage : sum), health),
      );
    for (const event of events) {
      if (damages(event, player)) {
        trail = { held: trailAt(trail, running / data.maxHealth, event.frame), frame: event.frame };
        running = Math.max(0, running - event.damage);
      } else if (event.type === 'combo-end') {
        if (event.attacker === player) {
          ended = { hits: event.hits, damage: event.damage, frame: event.frame };
        } else if (data.refillOnComboEnd) running = data.maxHealth;
      }
    }
    return { health, trail, ended };
  }) as [HudPlayerMemory, HudPlayerMemory];

  const view = ([0, 1] as const).map((player): HudPlayerView => {
    const { health, data, combo, resources, state: values, stateTimers } = state.combat[player];
    const { trail, ended } = players[player];
    const fraction = health / data.maxHealth;
    const lingering =
      ended !== null && frame > ended.frame && frame <= ended.frame + HUD_COMBO_LINGER_FRAMES;
    return {
      health: fraction,
      trail: trailAt(trail, fraction, frame),
      combo: combo
        ? { hits: combo.hits, damage: combo.damage }
        : lingering
          ? { hits: ended.hits, damage: ended.damage }
          : null,
      resources: (data.resources ?? []).map(({ id, max }) => ({
        id,
        amount: resources?.[id] ?? 0,
        max,
      })),
      state: (data.state ?? []).map((entry): HudState => {
        const { id } = entry;
        const value = own(values, id) ?? 0;
        if (entry.kind === 'counter') {
          return { id, kind: 'counter', value, min: entry.min, max: entry.max };
        }
        const framesLeft = own(stateTimers, id);
        return {
          id,
          kind: 'mode',
          value: entry.values[value] ?? String(value),
          ...(framesLeft !== undefined && { framesLeft }),
        };
      }),
    };
  }) as [HudPlayerView, HudPlayerView];
  return { memory: redraw ? memory : { frame, players }, view };
}
