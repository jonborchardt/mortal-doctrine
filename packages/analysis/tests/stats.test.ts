// Match statistics over engine fixtures (the combat move set): the classification of starts and
// outcomes on scripted exchanges, a policy match of at least three rounds checked for its
// conservation invariants, and the result's independence from batching, replay, sides and
// serialization.
import {
  CHAIN_LIGHT,
  MOVE_SET_BACK_THROW,
  MOVE_SET_BURST,
  MOVE_SET_FIREBALL,
  MOVE_SET_GUARD_CANCEL,
  MOVE_SET_HEAVY,
  MOVE_SET_LUNGE,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_THROW,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { mirrorFrame } from '@mortal-doctrine/movement/testing';
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  type InitialStateOptions,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import {
  hold,
  idle,
  MATCH_ARENA,
  play,
  run,
  scripted,
  SHORT_MATCH_RULES,
  type Policy,
} from '@mortal-doctrine/simulation/testing';
import { describe, expect, it } from 'vitest';
import { createMatchStats, matchStats, type MatchStats } from '../src/index';
import { checkMatch } from '../src/testing';

const { LEFT, RIGHT, DOWN, A1, A2, A3, A4, A5, A6 } = InputBit;

const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_OVERHEAD,
  MOVE_SET_LUNGE,
  MOVE_SET_BACK_THROW,
  MOVE_SET_THROW,
  MOVE_SET_GUARD_CANCEL,
  MOVE_SET_BURST,
);
/** `FIGHTER` starting with `meter` (of 100). */
const withMeter = (meter: number) => ({
  ...FIGHTER,
  resources: [
    { id: 'meter', max: 100, start: meter },
    { id: 'focus', max: 3, start: 1 },
  ],
});
const COMMANDS = moveSetCommands(FIGHTER);
/** The fighters 7000 apart: every strike and the throw reach. */
const CLOSE = { commands: COMMANDS, combat: [FIGHTER, FIGHTER], arena: MATCH_ARENA } as const;
/** The default arena: 48000 apart, out of reach of everything but the fireball. */
const FAR = { commands: COMMANDS, combat: [FIGHTER, FIGHTER] } as const;
const MATCH = {
  ...CLOSE,
  match: { ...SHORT_MATCH_RULES, roundsToWin: 2, timerFrames: 900 },
} satisfies InitialStateOptions;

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
});

/** A policy's frame written facing right, for the fighter's facing. */
const facing = (state: SimulationState, player: 0 | 1, frame: InputFrame) =>
  state.fighters[player].facing === 1 ? frame : mirrorFrame(frame);

/**
 * A fixture plan: its rotation of attacks (the fireball, the super, the special, a throw...)
 * when it attacks, and its guard (with the guard cancel and the burst) when it does not. It
 * attacks in the rounds `attacks` returns true for.
 */
function plan(attacks: (round: number) => boolean, rotation: readonly (readonly InputFrame[])[]) {
  return (): Policy => {
    let queue: InputFrame[] = [];
    let count = 0;
    return (state, player) => {
      if (state.match && state.match.phase !== 'fight') {
        queue = [];
        return 0;
      }
      const { action, resources } = state.combat[player];
      if (queue.length === 0) {
        if (action.kind === 'stun') {
          if (action.stun === 'thrown') queue = [A5];
          else if (action.stun === 'blockstun' && (resources?.meter ?? 0) >= 25) queue = [A3 | A4];
          else if (action.stun === 'hitstun' && (resources?.focus ?? 0) >= 1) queue = [A4 | A6];
          else queue = [LEFT];
        } else if (action.kind === 'neutral') {
          queue = attacks(state.match?.round ?? 1)
            ? [...(rotation[count++ % rotation.length] ?? [0])]
            : [LEFT, LEFT, LEFT];
        } else {
          queue = [0];
        }
      }
      return facing(state, player, queue.shift() ?? 0);
    };
  };
}
const QCF = [DOWN, DOWN | RIGHT, RIGHT] as const;
const brawler = plan(
  (round) => round !== 2,
  [[A1], [A1, 0, 0, 0, A3], [...QCF, RIGHT | A3], [A5], [A2], [A4], [...QCF, RIGHT | A1], [A3]],
);
const counterer = plan(
  (round) => round !== 1,
  [[A3], [...QCF, RIGHT | A3], [A4], [A2], [A1], [A5], [A3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, A3]],
);

/** `policies` recording the frames they return, by tick. */
function recorded(policies: readonly [Policy, Policy]) {
  const inputs: FrameInputs[] = [];
  const wrap =
    (policy: Policy, player: 0 | 1): Policy =>
    (state, own) => {
      const frame = policy(state, own);
      const tick = (inputs[state.frame] ??= [0, 0]) as [InputFrame, InputFrame];
      tick[player] = frame;
      return frame;
    };
  return { inputs, policies: [wrap(policies[0], 0), wrap(policies[1], 1)] as const };
}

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
