// Match statistics: a fold over a match's events (and the fighters' combat data) into a plain
// record of what each player did. Character-independent; events only, no per-tick sampling.
import type { FighterCombatData, Move } from '@mortal-doctrine/combat';
import type { SimulationEvent } from '@mortal-doctrine/simulation';

/** One move of a player's move list. */
export interface MoveStats {
  /** Every start: `neutral` plus the `cancel` starts plus `stun`. */
  readonly starts: number;
  /** Started from neutral (also on the tick a stun ran out). */
  readonly neutral: number;
  /** Started through a cancel entry, by the move cancelled from (each move with an entry into it). */
  readonly cancel: Readonly<Record<string, number>>;
  /** Started out of a stun through a `fromStun` entry. */
  readonly stun: number;
  /**
   * Outcomes, one per instance of a move that could connect (hitboxes, a throw or a projectile):
   * `hit` (a strike or projectile hit, or a throw that connected and was not teched), else
   * `blocked` (a block, or a teched throw), else `whiffed`; `pending` while not yet judged.
   */
  readonly hit: number;
  readonly blocked: number;
  readonly whiffed: number;
  readonly pending: number;
  /** Hit damage (its projectile's included), chip (blocked damage) and counter-hits. */
  readonly damage: number;
  readonly chip: number;
  readonly counterHits: number;
}

/** One ended combo: its `combo-end` totals and the move of its first hit. */
export interface ComboStats {
  readonly hits: number;
  readonly damage: number;
  readonly starter: string;
}

/** One resource: `start + gained - overflow - spent = final`. */
export interface ResourceStats {
  readonly start: number;
  readonly final: number;
  /** Authored gains by source (before the clamp). */
  readonly gained: {
    readonly hit: number;
    readonly block: number;
    readonly beingHit: number;
    readonly whiff: number;
  };
  /** Gain lost to `max`. */
  readonly overflow: number;
  /**
   * Spent by use: a move's own cost (`move`), a cancel entry's cost (`cancel`, by the move it
   * starts) and a `fromStun` entry's cost (`stun`), by move id.
   */
  readonly spent: {
    readonly move: Readonly<Record<string, number>>;
    readonly cancel: Readonly<Record<string, number>>;
    readonly stun: Readonly<Record<string, number>>;
  };
}

/**
 * One named state: its changes; for a mode, per value name its entries and fight ticks; for a
 * counter, its changes to a higher value (`up`) and to a lower one (`down`): `changes = up + down`.
 */
export interface StateStats {
  readonly changes: number;
  readonly values?: Readonly<Record<string, { readonly entries: number; readonly ticks: number }>>;
  readonly up?: number;
  readonly down?: number;
}

export interface PlayerStats {
  readonly moves: Readonly<Record<string, MoveStats>>;
  /** Hit damage by source (`strike`, `throw`, `projectile`) and chip from blocks. */
  readonly damage: {
    readonly strike: number;
    readonly throw: number;
    readonly projectile: number;
    readonly chip: number;
  };
  readonly combos: {
    readonly count: number;
    /** The largest by damage (the first of equals); `null` without a combo. */
    readonly largest: ComboStats | null;
    readonly list: readonly ComboStats[];
  };
  readonly throws: {
    /** Its throws that connected and were not teched. */
    readonly landed: number;
    /** Its throws the opponent teched, and the opponent's throws it teched. */
    readonly techedByOpponent: number;
    readonly teched: number;
  };
  readonly resources: Readonly<Record<string, ResourceStats>>;
  readonly states: Readonly<Record<string, StateStats>>;
}

/** One ended round (shared by the players). Arrays are by player. */
export interface RoundStats {
  readonly round: number;
  readonly end: 'ko' | 'double-ko' | 'time-up' | 'draw';
  readonly winner: 0 | 1 | null;
  /** Its `fight` ticks: the `fight` event's frame through the `round-end` event's, inclusive. */
  readonly ticks: number;
  /** Damage dealt (hit damage plus chip) and health at the end. */
  readonly damage: readonly [number, number];
  readonly health: readonly [number, number];
}

export interface MatchStats {
  readonly players: readonly [PlayerStats, PlayerStats];
  readonly rounds: readonly RoundStats[];
}

export interface MatchStatsAccumulator {
  /** Folds in the next events, in the order `step` returned them. */
  add(events: readonly SimulationEvent[]): void;
  /** The statistics so far: a fresh plain copy. */
  result(): MatchStats;
}

type Writable<T> = { -readonly [K in keyof T]: Writable<T[K]> };
type Player = 0 | 1;

/** A started move that could connect, until it is judged. */
interface Instance {
  readonly move: string;
  hit: boolean;
  blocked: boolean;
  /** A throw: it connected, and it was teched. */
  connected: boolean;
  teched: boolean;
  ended: boolean;
  /** Its projectiles still in flight, by id. */
  readonly projectiles: Set<number>;
}

const OTHER = (player: Player): Player => (player === 0 ? 1 : 0);

/** `move`'s `fromStun` entry for a stun of `kind`, if it has one. */
const fromStunEntry = (move: Move, kind: string) =>
  kind === 'hitstun' || kind === 'blockstun' ? move.fromStun?.[kind] : undefined;

/** A move that can connect: it has hitboxes, a throw or a projectile. */
export const canConnect = (move: Move) =>
  move.hitboxes.length > 0 || move.throw !== undefined || move.projectile !== undefined;

function emptyPlayer(data: FighterCombatData): Writable<PlayerStats> {
  const moves: Record<string, Writable<MoveStats>> = {};
  for (const move of data.moves) {
    const cancel: Record<string, number> = {};
    for (const from of data.moves) {
      if (from.cancels.some(({ into }) => into === move.id)) cancel[from.id] = 0;
    }
    moves[move.id] = {
      starts: 0,
      neutral: 0,
      cancel,
      stun: 0,
      hit: 0,
      blocked: 0,
      whiffed: 0,
      pending: 0,
      damage: 0,
      chip: 0,
      counterHits: 0,
    };
  }
  const resources: Record<string, Writable<ResourceStats>> = {};
  for (const { id, start } of data.resources ?? []) {
    const spent = { move: {}, cancel: {}, stun: {} } as Writable<ResourceStats['spent']>;
    for (const move of data.moves) {
      if (move.cost?.resource === id) spent.move[move.id] = 0;
    }
    for (const move of data.moves) {
      for (const { into, cost } of move.cancels) {
        if (cost?.resource === id) spent.cancel[into] = 0;
      }
    }
    for (const move of data.moves) {
      const entries = Object.values(move.fromStun ?? {});
      if (entries.some((entry) => entry?.cost?.resource === id)) spent.stun[move.id] = 0;
    }
    resources[id] = {
      start,
      final: start,
      gained: { hit: 0, block: 0, beingHit: 0, whiff: 0 },
      overflow: 0,
      spent,
    };
  }
  const states: Record<string, Writable<StateStats>> = {};
  for (const entry of data.state ?? []) {
    states[entry.id] =
      entry.kind === 'mode'
        ? {
            changes: 0,
            values: Object.fromEntries(
              entry.values.map((name) => [name, { entries: 0, ticks: 0 }]),
            ),
          }
        : { changes: 0, up: 0, down: 0 };
  }
  return {
    moves,
    damage: { strike: 0, throw: 0, projectile: 0, chip: 0 },
    combos: { count: 0, largest: null, list: [] },
    throws: { landed: 0, techedByOpponent: 0, teched: 0 },
    resources,
    states,
  };
}

const GAIN_SOURCE = {
  hit: 'hit',
  block: 'block',
  'being-hit': 'beingHit',
  whiff: 'whiff',
} as const;
const SPEND_USE = { cost: 'move', 'cancel-cost': 'cancel', 'stun-cost': 'stun' } as const;

/**
 * The statistics of a match whose fighters have `data` (player 0's, player 1's), fed with its
 * events (`add`) and read at any point (`result`). Keys are pre-seeded from `data`, in data
 * order, whatever the events. Pure: it never reads or keeps the events beyond the fold.
 */
export function createMatchStats(
  data: readonly [FighterCombatData, FighterCombatData],
): MatchStatsAccumulator {
  const players = [emptyPlayer(data[0]), emptyPlayer(data[1])] as const;
  const rounds: RoundStats[] = [];
  const moveOf = (player: Player, id: string) => data[player].moves.find((move) => move.id === id);
  const modes = (player: Player) =>
    (data[player].state ?? []).flatMap((entry) => (entry.kind === 'mode' ? [entry] : []));

  // Per player: the move instances not yet judged, the current one, its projectiles by id.
  const open: [Instance[], Instance[]] = [[], []];
  const current: [Instance | undefined, Instance | undefined] = [undefined, undefined];
  const shots = [new Map<number, Instance>(), new Map<number, Instance>()] as const;
  // Per player: what happened earlier on a tick, for the kind of a start.
  type Mark<T> = ({ readonly frame: number } & T) | null;
  const cancelled: [Mark<{ move: string }>, Mark<{ move: string }>] = [null, null];
  const stunEnded: [Mark<{ kind: string }>, Mark<{ kind: string }>] = [null, null];
  const stunKind: [string, string] = ['', ''];
  const starter: [string | null, string | null] = [null, null];
  // Per player and mode: the value index held; the round's fight ticks not yet committed.
  const modeValue: [Record<string, number>, Record<string, number>] = [{}, {}];
  const pendingTicks: [Record<string, number[]>, Record<string, number[]>] = [{}, {}];
  /** Per player and mode: the first tick of this fight not yet counted. */
  const since: [Record<string, number>, Record<string, number>] = [{}, {}];
  // The round under way.
  let fight: number | null = null;
  let health: [number, number] = [data[0].maxHealth, data[1].maxHealth];
  let dealt: [number, number] = [0, 0];
  let ko: [boolean, boolean] = [false, false];

  // Per player and counter: the value held (the round reset returns its `start`, with no event).
  const counterValue: [Record<string, number>, Record<string, number>] = [{}, {}];

  const resetModes = () => {
    for (const player of [0, 1] as const) {
      for (const entry of data[player].state ?? []) {
        if (entry.kind === 'counter') counterValue[player][entry.id] = entry.start;
      }
      for (const mode of modes(player)) {
        modeValue[player][mode.id] = 0;
        pendingTicks[player][mode.id] = mode.values.map(() => 0);
      }
    }
  };
  resetModes();

  const judge = (player: Player, instance: Instance) => {
    if (!instance.ended || instance.projectiles.size > 0) return;
    const index = open[player].indexOf(instance);
    if (index < 0) return;
    open[player].splice(index, 1);
    const stats = players[player].moves[instance.move];
    if (!stats) return;
    if (instance.hit || (instance.connected && !instance.teched)) stats.hit += 1;
    else if (instance.blocked || instance.teched) stats.blocked += 1;
    else stats.whiffed += 1;
  };
  const end = (player: Player) => {
    const instance = current[player];
    current[player] = undefined;
    if (!instance) return;
    instance.ended = true;
    judge(player, instance);
  };
  /** Counts the ticks of `player`'s modes (or of mode `only`) in this fight before `frame`. */
  const holdModes = (player: Player, frame: number, only?: string) => {
    for (const mode of modes(player)) {
      if (only !== undefined && mode.id !== only) continue;
      const ticks = pendingTicks[player][mode.id];
      const value = modeValue[player][mode.id] ?? 0;
      if (ticks) ticks[value] = (ticks[value] ?? 0) + frame - (since[player][mode.id] ?? frame);
      since[player][mode.id] = frame;
    }
  };

  const fold = (event: SimulationEvent) => {
    switch (event.type) {
      case 'round-start': {
        // The round reset before it: what was under way is judged, named state is back at its
        // defaults and health full; combos and projectiles are gone.
        for (const player of [0, 1] as const) {
          end(player);
          for (const instance of [...open[player]]) {
            instance.ended = true;
            instance.projectiles.clear();
            judge(player, instance);
          }
          shots[player].clear();
          starter[player] = null;
        }
        resetModes();
        fight = null;
        health = [data[0].maxHealth, data[1].maxHealth];
        dealt = [0, 0];
        ko = [false, false];
        return;
      }
      case 'fight':
        fight = event.frame;
        for (const player of [0, 1] as const) {
          for (const mode of modes(player)) since[player][mode.id] = event.frame;
        }
        return;
      case 'round-end': {
        const ticks = fight === null ? 0 : event.frame - fight + 1;
        for (const player of [0, 1] as const) {
          if (fight !== null) holdModes(player, event.frame + 1);
          for (const mode of modes(player)) {
            const values = players[player].states[mode.id]?.values;
            mode.values.forEach((name, index) => {
              const value = values?.[name];
              if (value) value.ticks += pendingTicks[player][mode.id]?.[index] ?? 0;
            });
            pendingTicks[player][mode.id] = mode.values.map(() => 0);
          }
        }
        fight = null;
        const kos = ko.filter(Boolean).length;
        rounds.push({
          round: event.round,
          end:
            kos === 2 ? 'double-ko' : kos === 1 ? 'ko' : event.winner === null ? 'draw' : 'time-up',
          winner: event.winner,
          ticks,
          damage: [...dealt],
          health: [...health],
        });
        return;
      }
      case 'ko':
        ko[event.player] = true;
        return;
      case 'move-start': {
        const { player, frame } = event;
        const move = moveOf(player, event.move);
        const stats = players[player].moves[event.move];
        if (!move || !stats) return;
        end(player);
        stats.starts += 1;
        const from = cancelled[player];
        const out = stunEnded[player];
        const entry = out?.frame === frame ? fromStunEntry(move, out.kind) : undefined;
        if (from?.frame === frame) {
          stats.cancel[from.move] = (stats.cancel[from.move] ?? 0) + 1;
        } else if (entry && entry.cost === undefined) {
          // A cost-free entry cannot be told from a neutral start on the tick the stun ran out.
          stats.stun += 1;
        } else {
          // A costed `fromStun` start moves to `stun` on its `stun-cost` event.
          stats.neutral += 1;
        }
        cancelled[player] = null;
        if (canConnect(move)) {
          const instance: Instance = {
            move: move.id,
            hit: false,
            blocked: false,
            connected: false,
            teched: false,
            ended: false,
            projectiles: new Set(),
          };
          open[player].push(instance);
          current[player] = instance;
        }
        return;
      }
      case 'move-end':
        if (event.reason === 'cancelled') {
          cancelled[event.player] = { frame: event.frame, move: event.move };
        }
        end(event.player);
        return;
      case 'stun-start':
        stunKind[event.player] = event.kind;
        return;
      case 'stun-end':
        stunEnded[event.player] = { frame: event.frame, kind: stunKind[event.player] };
        return;
      case 'projectile-spawn': {
        const instance = current[event.player];
        if (instance) {
          instance.projectiles.add(event.id);
          shots[event.player].set(event.id, instance);
        }
        return;
      }
      case 'projectile-remove': {
        const instance = shots[event.player].get(event.id);
        shots[event.player].delete(event.id);
        if (instance) {
          instance.projectiles.delete(event.id);
          judge(event.player, instance);
        }
        return;
      }
      case 'hit':
      case 'block': {
        const { attacker, defender, damage } = event;
        const own = players[attacker];
        const stats = own.moves[event.move];
        const instance =
          event.projectile === undefined
            ? current[attacker]
            : shots[attacker].get(event.projectile);
        if (event.type === 'hit') {
          if (instance) instance.hit = true;
          if (stats) {
            stats.damage += damage;
            if (event.counter) stats.counterHits += 1;
          }
          if (event.projectile !== undefined) own.damage.projectile += damage;
          else if (moveOf(attacker, event.move)?.throw) own.damage.throw += damage;
          else own.damage.strike += damage;
          starter[attacker] ??= event.move;
        } else {
          if (instance) instance.blocked = true;
          if (stats) stats.chip += damage;
          own.damage.chip += damage;
        }
        dealt[attacker] += damage;
        health[defender] = Math.max(0, health[defender] - damage);
        return;
      }
      case 'combo-end': {
        const { attacker, defender, hits, damage } = event;
        const combo = { hits, damage, starter: starter[attacker] ?? '' };
        const { combos } = players[attacker];
        combos.list.push(combo);
        combos.count += 1;
        if (!combos.largest || damage > combos.largest.damage) combos.largest = combo;
        starter[attacker] = null;
        if (data[defender].refillOnComboEnd && !ko[defender]) {
          health[defender] = data[defender].maxHealth;
        }
        return;
      }
      case 'throw': {
        const instance = current[event.attacker];
        if (instance) instance.connected = true;
        players[event.attacker].throws.landed += 1;
        return;
      }
      case 'throw-tech': {
        const thrower = OTHER(event.player);
        const instance = current[thrower];
        if (instance && moveOf(thrower, instance.move)?.throw) {
          if (instance.connected) players[thrower].throws.landed -= 1;
          instance.teched = true;
        }
        players[event.player].throws.teched += 1;
        players[thrower].throws.techedByOpponent += 1;
        return;
      }
      case 'state-change': {
        const { player, frame, value } = event;
        const stats = players[player].states[event.state];
        if (!stats) return;
        stats.changes += 1;
        const mode = modes(player).find(({ id }) => id === event.state);
        if (!mode) {
          // A `state-change` is always a change of value: up or down from the value held.
          const before = counterValue[player][event.state] ?? value;
          if (value > before) stats.up = (stats.up ?? 0) + 1;
          else if (value < before) stats.down = (stats.down ?? 0) + 1;
          counterValue[player][event.state] = value;
          return;
        }
        if (fight !== null) {
          // The ticks before this one count for the old value; this tick for the new one.
          holdModes(player, frame, mode.id);
        }
        modeValue[player][mode.id] = value;
        const name = mode.values[value];
        const entry = name === undefined ? undefined : stats.values?.[name];
        if (entry) entry.entries += 1;
        return;
      }
      case 'resource-change': {
        const { player, value, amount, cause } = event;
        const stats = players[player].resources[event.resource];
        if (!stats) return;
        const before = stats.final;
        stats.final = value;
        if (cause === 'cost' || cause === 'cancel-cost' || cause === 'stun-cost') {
          const use = stats.spent[SPEND_USE[cause]];
          const move = event.move ?? '';
          use[move] = (use[move] ?? 0) - amount;
          if (cause === 'stun-cost') {
            const started = players[player].moves[move];
            if (started) {
              started.neutral -= 1;
              started.stun += 1;
            }
          }
        } else {
          stats.gained[GAIN_SOURCE[cause]] += amount;
          stats.overflow += amount - (value - before);
        }
        return;
      }
      default:
        return;
    }
  };

  return {
    add(events) {
      for (const event of events) fold(event);
    },
    result() {
      const copy = JSON.parse(JSON.stringify({ players, rounds })) as {
        players: [Writable<PlayerStats>, Writable<PlayerStats>];
        rounds: RoundStats[];
      };
      for (const player of [0, 1] as const) {
        for (const instance of open[player]) {
          const stats = copy.players[player].moves[instance.move];
          if (stats) stats.pending += 1;
        }
      }
      return copy;
    },
  };
}

/** `createMatchStats(data)` fed with `events` in one call: its `result()`. */
export function matchStats(
  data: readonly [FighterCombatData, FighterCombatData],
  events: readonly SimulationEvent[],
): MatchStats {
  const stats = createMatchStats(data);
  stats.add(events);
  return stats.result();
}
