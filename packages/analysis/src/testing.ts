// Public test fixture (`@mortal-doctrine/analysis/testing`): a match played from options and two
// policies, its statistics fed tick by tick and checked against the state, sampled every tick.
import {
  createInitialState,
  step,
  type InitialStateOptions,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import type { Policy } from '@mortal-doctrine/simulation/testing';
import { createMatchStats, type MatchStats } from './stats';

export interface CheckedMatch {
  readonly state: SimulationState;
  readonly events: readonly SimulationEvent[];
  readonly result: MatchStats;
  /** The conservation invariants the result breaks, one line each; empty when they all hold. */
  readonly violations: readonly string[];
}

/**
 * Plays a session (as `playMatch`: to `match-end` or `maxTicks`, fresh policies) and feeds
 * `createMatchStats` tick by tick. The invariants: per round, each player's health at the end
 * equals the state's on the `round-end` tick and, for a fighter without `refillOnComboEnd`,
 * `max(0, maxHealth - damage dealt to it)`; a timed-out round lasts `timerFrames`; a player's
 * damage plus chip over its moves equals its round damage (with match rules); per resource
 * `start + gained - overflow - spent` equals `final` and the final state's amount; per mode the
 * ticks over its values sum to the rounds' ticks and equal, value by value, a sample of the
 * state on every `fight` tick of an ended round; per move `starts` equals its neutral, cancel and
 * stun starts and, for a move that can connect, its outcomes plus `pending`.
 */
export function checkMatch(
  options: InitialStateOptions,
  policies: readonly [Policy, Policy],
  maxTicks = 40_000,
): CheckedMatch {
  let state = createInitialState(options);
  const data = [state.combat[0].data, state.combat[1].data] as const;
  const stats = createMatchStats(data);
  const events: SimulationEvent[] = [];
  const violations: string[] = [];
  const check = (ok: boolean, line: string) => {
    if (!ok) violations.push(line);
  };
  // Per player and mode: the sampled ticks per value index, this round's and the ended rounds'.
  const sampled = [new Map<string, number[]>(), new Map<string, number[]>()] as const;
  const round = [new Map<string, number[]>(), new Map<string, number[]>()] as const;
  const healthAtEnd: [number, number][] = [];
  for (let tick = 0; tick < maxTicks && state.match?.phase !== 'match-end'; tick++) {
    const fighting = state.match?.phase === 'fight';
    const next = step(state, [policies[0](state, 0), policies[1](state, 1)]);
    state = next.state;
    events.push(...next.events);
    stats.add(next.events);
    for (const player of [0, 1] as const) {
      for (const entry of data[player].state ?? []) {
        if (entry.kind !== 'mode' || !fighting) continue;
        const counts = round[player].get(entry.id) ?? entry.values.map(() => 0);
        const value = state.combat[player].state?.[entry.id] ?? 0;
        counts[value] = (counts[value] ?? 0) + 1;
        round[player].set(entry.id, counts);
      }
    }
    if (next.events.some(({ type }) => type === 'round-end')) {
      healthAtEnd.push([state.combat[0].health, state.combat[1].health]);
      for (const player of [0, 1] as const) {
        for (const [id, counts] of round[player]) {
          const total = sampled[player].get(id) ?? counts.map(() => 0);
          sampled[player].set(
            id,
            total.map((count, index) => count + (counts[index] ?? 0)),
          );
        }
        round[player].clear();
      }
    }
  }
  const result = stats.result();
  const timer = state.match?.rules.timerFrames;
  result.rounds.forEach((ended, index) => {
    const at = `round ${ended.round}`;
    for (const player of [0, 1] as const) {
      const health = ended.health[player];
      const sample = healthAtEnd[index]?.[player];
      check(health === sample, `${at}: player ${player} health ${health}, state ${sample}`);
      const taken = ended.damage[player === 0 ? 1 : 0];
      const expected = Math.max(0, data[player].maxHealth - taken);
      check(
        data[player].refillOnComboEnd === true || health === expected,
        `${at}: player ${player} health ${health}, max(0, maxHealth - ${taken}) ${expected}`,
      );
    }
    if (ended.end === 'time-up' || ended.end === 'draw') {
      check(ended.ticks === timer, `${at}: timed out after ${ended.ticks} ticks, not ${timer}`);
    }
  });
  const roundTicks = result.rounds.reduce((sum, { ticks }) => sum + ticks, 0);
  for (const player of [0, 1] as const) {
    const own = result.players[player];
    const at = `player ${player}`;
    const moves = Object.entries(own.moves);
    if (state.match) {
      const byMoves = moves.reduce((sum, [, move]) => sum + move.damage + move.chip, 0);
      const byRounds = result.rounds.reduce((sum, { damage }) => sum + damage[player], 0);
      check(byMoves === byRounds, `${at}: move damage ${byMoves}, round damage ${byRounds}`);
    }
    for (const [id, move] of moves) {
      const cancels = Object.values(move.cancel).reduce((sum, count) => sum + count, 0);
      check(
        move.starts === move.neutral + cancels + move.stun,
        `${at} ${id}: ${move.starts} starts, ${move.neutral} + ${cancels} + ${move.stun} by kind`,
      );
      const outcomes = move.hit + move.blocked + move.whiffed + move.pending;
      const connects = data[player].moves.some(
        (entry) =>
          entry.id === id &&
          (entry.hitboxes.length > 0 ||
            entry.throw !== undefined ||
            entry.projectile !== undefined),
      );
      check(
        !connects || move.starts === outcomes,
        `${at} ${id}: ${move.starts} starts, ${outcomes} outcomes`,
      );
    }
    for (const [id, resource] of Object.entries(own.resources)) {
      const { hit, block, beingHit, whiff } = resource.gained;
      const spent = Object.values(resource.spent)
        .flatMap((use) => Object.values(use))
        .reduce((sum, amount) => sum + amount, 0);
      const balance = resource.start + hit + block + beingHit + whiff - resource.overflow - spent;
      const held = state.combat[player].resources?.[id];
      check(balance === resource.final, `${at} ${id}: balance ${balance}, final ${resource.final}`);
      check(held === resource.final, `${at} ${id}: final ${resource.final}, state ${held}`);
    }
    for (const entry of data[player].state ?? []) {
      if (entry.kind !== 'mode') continue;
      const values = own.states[entry.id]?.values ?? {};
      const ticks = entry.values.map((name) => values[name]?.ticks ?? 0);
      const sum = ticks.reduce((total, count) => total + count, 0);
      check(sum === roundTicks, `${at} ${entry.id}: ${sum} ticks, rounds ${roundTicks}`);
      const sample = sampled[player].get(entry.id) ?? entry.values.map(() => 0);
      check(
        ticks.every((count, index) => count === sample[index]),
        `${at} ${entry.id}: ticks ${JSON.stringify(ticks)}, sampled ${JSON.stringify(sample)}`,
      );
    }
  }
  return { state, events, result, violations };
}
