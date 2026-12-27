// Match statistics over engine fixtures (the combat move set): the classification of starts and
// outcomes on scripted exchanges, a policy match of at least three rounds checked for its
// conservation invariants, and the result's independence from batching, replay, sides and
// serialization.
import { mirrorFrame } from '@mortal-doctrine/movement/testing';
import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  type InitialStateOptions,
  type SimulationEvent,
} from '@mortal-doctrine/simulation';
import { hold, idle, play, run, scripted, type Policy } from '@mortal-doctrine/simulation/testing';
import { describe, expect, it } from 'vitest';
import { createMatchStats, matchStats, type MatchStats } from '../src/index';
import { checkMatch } from '../src/testing';
import { brawler, CLOSE, counterer, FAR, FIGHTER, MATCH, recorded, withMeter } from './fixture';

const { LEFT, RIGHT, DOWN, A1, A3, A4, A5 } = InputBit;

/** The statistics of `ticks` ticks of `options` with the two policies. */
function exchange(options: InitialStateOptions, p0: Policy, p1: Policy, ticks = 120) {
  const initial = createInitialState(options);
  const { events } = run(initial, p0, p1, ticks);
  const data = [initial.combat[0].data, initial.combat[1].data] as const;
  return { events, stats: matchStats(data, events) };
}
const typed = (events: readonly SimulationEvent[], type: SimulationEvent['type']) =>
  events.filter((event) => event.type === type);

describe('starts and outcomes', () => {
  it('a whiff: out of reach, the light is judged whiffed when it ends', () => {
    const { stats } = exchange(FAR, scripted({ 0: A1 }), idle, 30);
    expect(stats.players[0].moves.light).toMatchObject({
      starts: 1,
      neutral: 1,
      stun: 0,
      hit: 0,
      blocked: 0,
      whiffed: 1,
      pending: 0,
    });
    // Nothing else was started, by either player.
    const starts = (player: 0 | 1) =>
      Object.values(stats.players[player].moves).reduce((sum, { starts }) => sum + starts, 0);
    expect([starts(0), starts(1)]).toEqual([1, 0]);
  });

  it('a blocked strike: blocked, with its chip, and the block gain', () => {
    const { events, stats } = exchange(CLOSE, scripted({ 0: A3 }), scripted(hold(0, 60, LEFT)));
    expect(typed(events, 'block')).toHaveLength(1);
    const { heavy } = stats.players[0].moves;
    expect(heavy).toMatchObject({ starts: 1, hit: 0, blocked: 1, whiffed: 0, damage: 0 });
    const chip = typed(events, 'block').reduce(
      (sum, event) => sum + (event.type === 'block' ? event.damage : 0),
      0,
    );
    expect(heavy?.chip).toBe(chip);
    expect(stats.players[0].damage).toEqual({ strike: 0, throw: 0, projectile: 0, chip });
  });

  it('a counter-hit: the light hits the heavy in its startup', () => {
    const { events, stats } = exchange(CLOSE, scripted({ 0: A1 }), scripted({ 0: A3 }));
    expect(typed(events, 'hit')[0]).toMatchObject({ attacker: 0, counter: true });
    expect(stats.players[0].moves.light).toMatchObject({ hit: 1, counterHits: 1 });
    // The heavy was interrupted before it connected: a whiff.
    expect(stats.players[1].moves.heavy).toMatchObject({ starts: 1, whiffed: 1 });
    expect(stats.players[0].combos.list).toEqual([
      expect.objectContaining({ starter: 'light', hits: 1 }),
    ]);
  });

  it('a projectile hit after its move ended: pending until the projectile is gone', () => {
    const initial = createInitialState(FAR);
    const fireball = scripted({ 0: DOWN, 1: DOWN | RIGHT, 2: RIGHT | A3 });
    const { events } = run(initial, fireball, idle, 150);
    const ended = typed(events, 'move-end').find((e) => e.type === 'move-end' && e.player === 0);
    const hit = typed(events, 'hit')[0];
    expect(hit).toMatchObject({ attacker: 0, move: 'fireball' });
    expect(hit && 'projectile' in hit && typeof hit.projectile).toBe('number');
    expect(hit!.frame).toBeGreaterThan(ended!.frame);
    const data = [FIGHTER, FIGHTER] as const;
    const before = matchStats(
      data,
      events.filter(({ frame }) => frame <= ended!.frame),
    ).players[0].moves.fireball;
    expect(before).toMatchObject({ starts: 1, hit: 0, whiffed: 0, pending: 1 });
    const after = matchStats(data, events).players[0];
    expect(after.moves.fireball).toMatchObject({ starts: 1, hit: 1, pending: 0, damage: 60 });
    expect(after.damage.projectile).toBe(60);
  });

  it('a landed and a teched throw; techedByOpponent of one is teched of the other', () => {
    const landed = exchange(CLOSE, scripted({ 0: A5 }), idle);
    expect(typed(landed.events, 'throw')).toHaveLength(1);
    expect(landed.stats.players[0].moves.throw).toMatchObject({ starts: 1, hit: 1 });
    expect(landed.stats.players[0].throws).toEqual({ landed: 1, techedByOpponent: 0, teched: 0 });
    expect(landed.stats.players[0].damage.throw).toBe(90);

    const connect = typed(landed.events, 'throw')[0]!.frame;
    const teched = exchange(CLOSE, scripted({ 0: A5 }), scripted({ [connect + 2]: A5 }));
    expect(typed(teched.events, 'throw-tech')).toHaveLength(1);
    const [thrower, breaker] = teched.stats.players;
    expect(thrower.moves.throw).toMatchObject({ starts: 1, hit: 0, blocked: 1 });
    expect(thrower.throws).toEqual({ landed: 0, techedByOpponent: 1, teched: 0 });
    expect(breaker.throws.teched).toBe(thrower.throws.techedByOpponent);
    expect(thrower.throws.teched).toBe(breaker.throws.techedByOpponent);
  });

  it('a cancel start: the heavy out of a light that hit, counted under the light', () => {
    const { events, stats } = exchange(CLOSE, scripted({ 0: A1, 4: A3 }), idle);
    expect(typed(events, 'move-end')).toContainEqual(
      expect.objectContaining({ player: 0, move: 'light', reason: 'cancelled' }),
    );
    expect(stats.players[0].moves.heavy).toMatchObject({
      starts: 1,
      neutral: 0,
      cancel: { light: 1 },
      stun: 0,
    });
  });

  it('a fromStun start: the guard cancel out of blockstun, its stun cost by use', () => {
    const options = { ...CLOSE, combat: [withMeter(50), FIGHTER] } as const;
    // Player 1's heavy is blocked; player 0 answers with the guard cancel chord in blockstun.
    const block = exchange(options, scripted(hold(0, 60, LEFT)), scripted({ 0: A3 }));
    const blocked = typed(block.events, 'block')[0]!.frame;
    const { events, stats } = exchange(
      options,
      scripted(hold(0, blocked, LEFT), { [blocked + 2]: A3 | A4 }),
      scripted({ 0: A3 }),
    );
    expect(typed(events, 'resource-change')).toContainEqual(
      expect.objectContaining({ player: 0, cause: 'stun-cost', move: 'guard-cancel', amount: -25 }),
    );
    const own = stats.players[0];
    expect(own.moves['guard-cancel']).toMatchObject({ starts: 1, neutral: 0, stun: 1 });
    expect(own.resources.meter?.spent.stun).toEqual({ 'guard-cancel': 25 });
  });

  it('a counter up and down: the lunge hits (+1), is blocked (-1), and is blocked at the minimum', () => {
    // The lunge adds 1 to `streak` on a hit and takes 1 on a block; at 0 a block changes nothing.
    const { events, stats } = exchange(
      CLOSE,
      scripted({ 0: A4, 60: A4, 120: A4 }),
      scripted(hold(40, 180, LEFT)),
      180,
    );
    expect(typed(events, 'hit')).toHaveLength(1);
    expect(typed(events, 'block')).toHaveLength(2);
    expect(stats.players[0].states.streak).toEqual({ changes: 2, up: 1, down: 1 });
    expect(stats.players[1].states.streak).toEqual({ changes: 0, up: 0, down: 0 });
  });
});

describe('a match of at least three rounds', () => {
  const record = recorded([brawler(), counterer()]);
  const checked = checkMatch(MATCH, record.policies);
  const { result, events, violations } = checked;
  const data = [FIGHTER, FIGHTER] as const;

  it('plays at least three rounds and keeps every conservation invariant', () => {
    expect(checked.state.match?.phase).toBe('match-end');
    expect(result.rounds.length).toBeGreaterThanOrEqual(3);
    expect(violations).toEqual([]);
    // The run exercises what the invariants are about.
    const types = new Set(events.map(({ type }) => type));
    for (const type of ['resource-change', 'state-change', 'projectile-spawn', 'combo-end']) {
      expect(types).toContain(type);
    }
    // Rounds that timed out and one won by a KO; a mode entered; gain lost to the max.
    const ends = result.rounds.map(({ end }) => end);
    expect(ends).toContain('time-up');
    expect(ends).toContain('ko');
    expect(result.players[0].states.stance?.values?.fury?.ticks).toBeGreaterThan(0);
    expect(result.players[1].resources.meter?.overflow).toBeGreaterThan(0);
    // Every counter change is one up or one down, across the round resets.
    for (const { states } of result.players) {
      for (const id of ['marked', 'streak']) {
        const { changes, up, down } = states[id]!;
        expect((up ?? 0) + (down ?? 0)).toBe(changes);
      }
    }
  });

  it('is the same added tick by tick, all at once and in arbitrary batches', () => {
    expect(matchStats(data, events)).toEqual(result);
    const batched = createMatchStats(data);
    for (
      let index = 0, size = 1;
      index < events.length;
      index += size, size = ((size * 7) % 31) + 1
    ) {
      batched.add(events.slice(index, index + size));
    }
    expect(batched.result()).toEqual(result);
  });

  it('is the same for the run and its recorded inputs stepped again from the initial state', () => {
    const replayed = play(record.inputs, createInitialState(MATCH)).flatMap(({ events }) => events);
    expect(matchStats(data, replayed)).toEqual(result);
  });

  it('with inputs and sides swapped: the players, and each round winner, damage and health, swap', () => {
    const swapped = record.inputs.map(([one, two]): FrameInputs => [
      mirrorFrame(two),
      mirrorFrame(one),
    ]);
    const mirrored = matchStats(
      data,
      play(swapped, createInitialState(MATCH)).flatMap(({ events }) => events),
    );
    const swap = <T>([a, b]: readonly [T, T]): [T, T] => [b, a];
    const expected: MatchStats = {
      players: swap(result.players),
      rounds: result.rounds.map((round) => ({
        ...round,
        winner: round.winner === null ? null : round.winner === 0 ? 1 : 0,
        damage: swap(round.damage),
        health: swap(round.health),
      })),
    };
    expect(mirrored).toEqual(expected);
  });

  it('round-trips through JSON, and two results of the same match serialize alike', () => {
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
    const again = checkMatch(MATCH, [brawler(), counterer()]).result;
    expect(JSON.stringify(again)).toBe(JSON.stringify(result));
  });

  it('keys follow the data whatever the events, and result() is a fresh copy', () => {
    const empty = createMatchStats(data).result();
    expect(Object.keys(result.players[0].moves)).toEqual(FIGHTER.moves.map(({ id }) => id));
    expect(JSON.stringify(Object.keys(empty.players[1].moves))).toBe(
      JSON.stringify(Object.keys(result.players[1].moves)),
    );
    expect(Object.keys(result.players[0].resources)).toEqual(['meter', 'focus']);
    expect(Object.keys(result.players[0].states)).toEqual(['marked', 'streak', 'stance']);
    expect(empty.players[0].states.stance).toEqual({
      changes: 0,
      values: { neutral: { entries: 0, ticks: 0 }, fury: { entries: 0, ticks: 0 } },
    });
    const stats = createMatchStats(data);
    stats.add(events);
    Object.assign(stats.result().players[0].combos, { count: -1, list: [] });
    expect(stats.result()).toEqual(result);
  });

  it('never mutates the events it is fed', () => {
    const copy = JSON.stringify(events);
    matchStats(data, events);
    expect(JSON.stringify(events)).toBe(copy);
  });
});

describe('a training fighter (`refillOnComboEnd`)', () => {
  it("is back at full health at each combo-end against it, as the state's health is", () => {
    const training = { ...FIGHTER, refillOnComboEnd: true };
    const { result, violations } = checkMatch({ ...MATCH, combat: [FIGHTER, training] }, [
      brawler(),
      counterer(),
    ]);
    expect(violations).toEqual([]);
    expect(result.rounds.length).toBeGreaterThan(0);
    expect(result.players[0].combos.count).toBeGreaterThan(0);
  });
});

describe('a session without match rules', () => {
  it('has no rounds and no mode ticks, and still counts the rest', () => {
    const { stats } = exchange(CLOSE, scripted({ 0: A1 }), idle, 60);
    expect(stats.rounds).toEqual([]);
    expect(stats.players[0].states.stance?.values?.neutral?.ticks).toBe(0);
    expect(stats.players[0].moves.light?.hit).toBe(1);
  });
});
