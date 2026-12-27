// Usage profiles: a player's match statistics normalized into distributions, and the total
// variation distance between two of them. Character-independent; built from statistics only.
import { createReplayPlayer, type Replay } from '@mortal-doctrine/replay';
import { createMatchStats, type MatchStats } from './stats';

/**
 * The move-start distance from which two plans count as meaningfully different playstyles.
 * 0.7: the smallest move-start distance in the README's table ("Measured distances") of the
 * roster fighters' scripted plans is 0.7657 (Pulpit and Mission, each against the mannequin; the
 * same pair in one match measures 0.8473), rounded down to one decimal, so the plans that were
 * designed as two playstyles pass and the bar is not above what they show. A heuristic for a
 * person to read, not a verdict.
 */
export const PLAYSTYLE_DISTANCE_THRESHOLD = 0.7;

/**
 * The combined distance below which two profiles of one plan played from opposite sides count as
 * the same play. 0.01: every measured pair (the fixture plans and the four roster plans, each
 * from both sides) is exactly 0, the simulation being side-symmetric, so the tolerance only has
 * to sit above floating-point noise (about 1e-15) and far below the threshold above; it is one
 * start in a hundred.
 */
export const SIDE_TOLERANCE = 0.01;

/** Shares by key that sum to 1 (zero shares omitted), or none; `total` is what was shared out. */
export interface Distribution {
  readonly total: number;
  readonly shares: Readonly<Record<string, number>>;
}

/** How one player used a character. Four components, each one or more distributions. */
export interface UsageProfile {
  /** The `fight` ticks of the ended rounds it covers. */
  readonly ticks: number;
  /** Move starts by move id. */
  readonly moves: Distribution;
  /** Damage by `source` (`strike`, `throw`, `projectile`, `chip`), and damage plus chip by `move`. */
  readonly damage: { readonly source: Distribution; readonly move: Distribution };
  /** Per resource: the amount spent, by use and move id (`move:<id>`, `cancel:<id>`, `stun:<id>`). */
  readonly resources: Readonly<Record<string, Distribution>>;
  /** Per mode: `fight` ticks by value name. Per counter: its changes `up` and `down`. */
  readonly states: Readonly<Record<string, Distribution>>;
}

export interface ProfileDistance {
  readonly moves: number;
  readonly damage: number;
  readonly resources: number;
  readonly states: number;
  /** The mean of the four. */
  readonly combined: number;
}

export interface ProfileDiversity {
  /** The mean combined distance over every pair; 0 with fewer than two profiles. */
  readonly mean: number;
  /** The pair with the smallest combined distance (the first of equals), by index; else `null`. */
  readonly closest: { readonly pair: readonly [number, number]; readonly distance: number } | null;
}

const distribution = (amounts: readonly (readonly [string, number])[]): Distribution => {
  const total = amounts.reduce((sum, [, amount]) => sum + amount, 0);
  return {
    total,
    shares: Object.fromEntries(
      amounts.flatMap(([key, amount]) => (amount > 0 ? [[key, amount / total]] : [])),
    ),
  };
};

/** `player`'s usage profile from a match's statistics. Keys are in the statistics' (data) order. */
export function usageProfile(stats: MatchStats, player: 0 | 1): UsageProfile {
  const { moves, damage, resources, states } = stats.players[player];
  const byMove = Object.entries(moves);
  return {
    ticks: stats.rounds.reduce((sum, { ticks }) => sum + ticks, 0),
    moves: distribution(byMove.map(([id, { starts }]) => [id, starts])),
    damage: {
      source: distribution(Object.entries(damage)),
      move: distribution(byMove.map(([id, move]) => [id, move.damage + move.chip])),
    },
    resources: Object.fromEntries(
      Object.entries(resources).map(([id, { spent }]) => [
        id,
        distribution(
          Object.entries(spent).flatMap(([use, by]) =>
            Object.entries(by).map(([move, amount]): [string, number] => [
              `${use}:${move}`,
              amount,
            ]),
          ),
        ),
      ]),
    ),
    states: Object.fromEntries(
      Object.entries(states).map(([id, { values, up = 0, down = 0 }]) => [
        id,
        distribution(
          values
            ? Object.entries(values).map(([name, { ticks }]): [string, number] => [name, ticks])
            : [
                ['up', up],
                ['down', down],
              ],
        ),
      ]),
    ),
  };
}

const merged = (parts: readonly (Distribution | undefined)[]): Distribution => {
  const amounts = new Map<string, number>();
  for (const part of parts) {
    for (const [key, share] of Object.entries(part?.shares ?? {})) {
      amounts.set(key, (amounts.get(key) ?? 0) + share * (part?.total ?? 0));
    }
  }
  return distribution([...amounts]);
};

const mergedByKey = (records: readonly Readonly<Record<string, Distribution>>[]) =>
  Object.fromEntries(
    [...new Set(records.flatMap((record) => Object.keys(record)))].map((key) => [
      key,
      merged(records.map((record) => record[key])),
    ]),
  );

/**
 * The profile of the matches of `profiles` together: each distribution weighted by its own total
 * (starts, damage, amount spent, mode ticks, counter changes), which is the profile of the
 * matches' summed statistics. Mode time is thereby weighted by ticks played.
 */
export function mergeProfiles(profiles: readonly UsageProfile[]): UsageProfile {
  return {
    ticks: profiles.reduce((sum, { ticks }) => sum + ticks, 0),
    moves: merged(profiles.map(({ moves }) => moves)),
    damage: {
      source: merged(profiles.map(({ damage }) => damage.source)),
      move: merged(profiles.map(({ damage }) => damage.move)),
    },
    resources: mergedByKey(profiles.map(({ resources }) => resources)),
    states: mergedByKey(profiles.map(({ states }) => states)),
  };
}

const EMPTY: Distribution = { total: 0, shares: {} };

/** Total variation distance: half the summed absolute differences; one side empty is 1. */
const variation = (a: Distribution = EMPTY, b: Distribution = EMPTY) => {
  const keys = new Set([...Object.keys(a.shares), ...Object.keys(b.shares)]);
  if (keys.size === 0) return 0;
  if (Object.keys(a.shares).length === 0 || Object.keys(b.shares).length === 0) return 1;
  let sum = 0;
  for (const key of keys) sum += Math.abs((a.shares[key] ?? 0) - (b.shares[key] ?? 0));
  return Math.min(1, sum / 2);
};

const mean = (numbers: readonly number[]) =>
  numbers.length === 0 ? 0 : numbers.reduce((sum, n) => sum + n, 0) / numbers.length;

const variationByKey = (
  a: Readonly<Record<string, Distribution>>,
  b: Readonly<Record<string, Distribution>>,
) => mean([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => variation(a[k], b[k])));

/**
 * How differently `a` and `b` used a character: per component the mean total variation distance
 * of its distributions (0 identical, 1 disjoint), and `combined`, the mean of the four.
 */
export function profileDistance(a: UsageProfile, b: UsageProfile): ProfileDistance {
  const moves = variation(a.moves, b.moves);
  const damage = mean([
    variation(a.damage.source, b.damage.source),
    variation(a.damage.move, b.damage.move),
  ]);
  const resources = variationByKey(a.resources, b.resources);
  const states = variationByKey(a.states, b.states);
  return { moves, damage, resources, states, combined: mean([moves, damage, resources, states]) };
}

/** The spread of a set of profiles of one character: see `ProfileDiversity`. */
export function profileDiversity(profiles: readonly UsageProfile[]): ProfileDiversity {
  const distances: number[] = [];
  let closest: ProfileDiversity['closest'] = null;
  profiles.forEach((a, i) => {
    for (let j = i + 1; j < profiles.length; j++) {
      const distance = profileDistance(a, profiles[j]!).combined;
      distances.push(distance);
      if (!closest || distance < closest.distance) closest = { pair: [i, j], distance };
    }
  });
  return { mean: mean(distances), closest };
}

/**
 * Plays `replay` to its end, folding every tick's events into the match statistics, and returns
 * both players' profiles. Throws on a desync, naming its frame.
 */
export function replayProfiles(replay: Replay): [UsageProfile, UsageProfile] {
  const player = createReplayPlayer(replay);
  const stats = createMatchStats([player.state.combat[0].data, player.state.combat[1].data]);
  for (let tick = player.stepOnce(); tick; tick = player.stepOnce()) stats.add(tick.events);
  if (player.desync) throw new Error(`Replay desynced at frame ${player.desync.frame}`);
  const result = stats.result();
  return [usageProfile(result, 0), usageProfile(result, 1)];
}
