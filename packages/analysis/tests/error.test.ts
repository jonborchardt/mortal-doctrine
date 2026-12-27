// Human error over the fixture match: `perfect` changes nothing, a seed fixes the match and its
// replay, the delay turns a throw tech into a reaction that comes too late while the policy's
// own combo stays whole, and the drops are a seeded sequence.
import { MOVE_SET_THROW_DATA } from '@mortal-doctrine/combat/testing';
import { createReplayPlayer, createReplayRecorder, hashState } from '@mortal-doctrine/replay';
import { InputBit } from '@mortal-doctrine/sim-core';
import { createInitialState, step, type SimulationEvent } from '@mortal-doctrine/simulation';
import { from, idle, run, scripted, type Policy } from '@mortal-doctrine/simulation/testing';
import { describe, expect, it } from 'vitest';
import { createPerception, ERROR_PRESETS, matchStats, type ErrorModel } from '../src/index';
import { checkMatch } from '../src/testing';
import { brawler, CLOSE, counterer, MATCH, plan } from './fixture';

const { A1, A3, A5 } = InputBit;

/** Slow and careless enough that every seed plays its own match. */
const CLUMSY: ErrorModel = { name: 'clumsy', reactionFrames: 12, dropRate: 0.3 };
const SLOW: ErrorModel = { name: 'slow', reactionFrames: 12, dropRate: 0 };

const erring = (error: ErrorModel, seed: number): [Policy, Policy] => [
  brawler(createPerception(error, 2 * seed)),
  counterer(createPerception(error, 2 * seed + 1)),
];

describe('perfect', () => {
  it('plays the match of the policies without a perception, to the same hash', () => {
    const plain = checkMatch(MATCH, [brawler(), counterer()]);
    const wrapped = checkMatch(MATCH, erring(ERROR_PRESETS.perfect, 1));
    expect(plain.state.match?.phase).toBe('match-end');
    expect(hashState(wrapped.state)).toBe(hashState(plain.state));
  });
});

describe('a seeded error', () => {
  /** The fixture match under `CLUMSY` with `seed`, recorded: its final state and its replay. */
  const record = (seed: number) => {
    const policies = erring(CLUMSY, seed);
    let state = createInitialState(MATCH);
    const recorder = createReplayRecorder({ options: MATCH, getState: () => state });
    const inputs = recorder.provider(() => [policies[0](state, 0), policies[1](state, 1)]);
    while (state.match?.phase !== 'match-end' && state.frame < 40_000) {
      state = step(state, inputs(state.frame)).state;
    }
    return { state, replay: recorder.finish() };
  };
  const first = record(7);

  it('plays the same match on every run', () => {
    expect(first.state.match?.phase).toBe('match-end');
    expect(hashState(record(7).state)).toBe(hashState(first.state));
  });

  it('replays from its recorded inputs to the same hash, without a desync', () => {
    const player = createReplayPlayer(first.replay);
    player.seek(player.length);
    expect(player.desync).toBeNull();
    expect(player.frame).toBe(first.state.frame);
    expect(hashState(player.state)).toBe(hashState(first.state));
  });

  it('plays another match with another seed', () => {
    expect(hashState(record(8).state)).not.toBe(hashState(first.state));
  });

  it("draws nothing from the match's rng", () => {
    expect(first.state.rng).toEqual(createInitialState(MATCH).rng);
    expect(first.state.rng).toEqual(checkMatch(MATCH, [brawler(), counterer()]).state.rng);
  });
});

describe('reactionFrames', () => {
  const start = createInitialState(CLOSE);
  const data = [start.combat[0].data, start.combat[1].data] as const;
  const guarding = plan(() => false, []);
  const thrower = scripted(from(2, [A5]));
  const types = (events: readonly SimulationEvent[]) => events.map(({ type }) => type);

  it('shows the opponent as it was that many ticks ago, the oldest seen before that', () => {
    const { states } = run(start, scripted(from(0, [A1])), idle, 20);
    const perception = createPerception({ name: 'three', reactionFrames: 3, dropRate: 0 }, 0);
    states.forEach((state, index) => {
      const seen = perception.opponent(state, 1);
      const then = states[Math.max(0, index - 3)]!;
      expect(seen.combat).toBe(then.combat[0]);
      expect(seen.fighter).toBe(then.fighters[0]);
      // Asked again on the same tick: the same answer.
      expect(perception.opponent(state, 1)).toBe(seen);
    });
  });

  it('a defender that techs a throw at 0 frames does not tech it at 12', () => {
    expect(MOVE_SET_THROW_DATA.tech.window).toBeLessThan(SLOW.reactionFrames);
    const sharp = run(start, thrower, guarding(createPerception(ERROR_PRESETS.perfect, 1)), 80);
    expect(types(sharp.events)).toContain('throw-tech');
    expect(matchStats(data, sharp.events).players[1].throws.teched).toBe(1);

    const slow = run(start, thrower, guarding(createPerception(SLOW, 1)), 80);
    expect(types(slow.events)).toContain('throw');
    expect(types(slow.events)).not.toContain('throw-tech');
    const stats = matchStats(data, slow.events);
    expect(stats.players[1].throws.teched).toBe(0);
    expect(stats.players[0].throws.landed).toBe(1);
  });

  it('an attacker completes its own combo at 12 as at 0', () => {
    const chain = plan(() => true, [[A1, 0, 0, 0, A3]]);
    const combos = (attacker: Policy) =>
      run(start, attacker, idle, 120).events.flatMap((event) =>
        event.type === 'combo-end' ? [event.hits] : [],
      );
    const plain = combos(chain());
    expect(plain.length).toBeGreaterThan(0);
    expect(Math.max(...plain)).toBeGreaterThan(1);
    expect(combos(chain(createPerception(SLOW, 1)))).toEqual(plain);
  });
});

describe('dropRate', () => {
  const drops = (dropRate: number, seed: number) => {
    const perception = createPerception({ name: 'drops', reactionFrames: 0, dropRate }, seed);
    return Array.from({ length: 500 }, () => perception.drops());
  };

  it('never drops at 0 and always at 1', () => {
    expect(drops(0, 3)).not.toContain(true);
    expect(drops(1, 3)).not.toContain(false);
  });

  it('gives one drop sequence per seed, at about its rate', () => {
    const sequence = drops(0.1, 3);
    expect(drops(0.1, 3)).toEqual(sequence);
    expect(drops(0.1, 4)).not.toEqual(sequence);
    const dropped = sequence.filter(Boolean).length;
    expect(dropped).toBeGreaterThan(25);
    expect(dropped).toBeLessThan(100);
  });

  it('plays a dropped answer as as many neutral frames', () => {
    const always = createPerception({ name: 'all', reactionFrames: 0, dropRate: 1 }, 1);
    const chain = plan(() => true, [[A1, 0, 0, 0, A3]]);
    const { events } = run(createInitialState(CLOSE), chain(always), idle, 60);
    expect(events.filter(({ type }) => type === 'move-start')).toEqual([]);
  });
});
