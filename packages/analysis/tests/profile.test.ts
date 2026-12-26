// Usage profiles over the fixture match: normalization, merging, the distance on hand-built
// profiles, the diversity of a set, and the profiles of recorded replays from each side.
import { createReplayRecorder, type Replay } from '@mortal-doctrine/replay';
import { createInitialState, step } from '@mortal-doctrine/simulation';
import type { Policy } from '@mortal-doctrine/simulation/testing';
import { describe, expect, it } from 'vitest';
import {
  mergeProfiles,
  profileDistance,
  profileDiversity,
  replayProfiles,
  SIDE_TOLERANCE,
  usageProfile,
  type Distribution,
  type MatchStats,
  type UsageProfile,
} from '../src/index';
import { checkMatch } from '../src/testing';
import { brawler, counterer, MATCH } from './fixture';

/** Every distribution of a profile. */
const distributions = ({ moves, damage, resources, states }: UsageProfile): Distribution[] => [
  moves,
  damage.source,
  damage.move,
  ...Object.values(resources),
  ...Object.values(states),
];

/** Two statistics added up, number by number (lists appended): the two matches as one. */
function combined<T>(a: T, b: T): T {
  if (typeof a === 'number') return (a + (b as number)) as T;
  if (Array.isArray(a)) return [...a, ...(b as unknown[])] as T;
  if (a === null || typeof a !== 'object') return a ?? b;
  return Object.fromEntries(
    Object.entries(a).map(([key, value]) => [key, combined(value, (b as never)[key])]),
  ) as T;
}

/** `a` equals `b` within 1e-9, with the same keys. */
function expectClose(a: UsageProfile, b: UsageProfile) {
  expect(a.ticks).toBe(b.ticks);
  const [left, right] = [distributions(a), distributions(b)];
  expect(left).toHaveLength(right.length);
  expect(Object.keys(a.resources)).toEqual(Object.keys(b.resources));
  expect(Object.keys(a.states)).toEqual(Object.keys(b.states));
  left.forEach((one, index) => {
    const other = right[index]!;
    expect(one.total).toBeCloseTo(other.total, 9);
    expect(Object.keys(one.shares).sort()).toEqual(Object.keys(other.shares).sort());
    for (const [key, share] of Object.entries(one.shares)) {
      expect(share).toBeCloseTo(other.shares[key]!, 9);
    }
  });
}

describe('a profile of the fixture match', () => {
  const first = checkMatch(MATCH, [brawler(), counterer()]).result;
  const second = checkMatch(MATCH, [counterer(), brawler()]).result;

  it.each([0, 1] as const)('player %i: every distribution sums to 1 or is empty', (player) => {
    const profile = usageProfile(first, player);
    const sums = distributions(profile).map(({ shares }) =>
      Object.values(shares).reduce((sum, share) => sum + share, 0),
    );
    for (const sum of sums) {
      if (sum !== 0) expect(sum).toBeCloseTo(1, 9);
    }
    // The match fills every component: starts, damage, a resource spent, a mode and a counter.
    expect(sums.filter((sum) => sum !== 0).length).toBeGreaterThanOrEqual(6);
    expect(Object.values(profile.moves.shares).every((share) => share > 0)).toBe(true);
    expect(profile.ticks).toBe(first.rounds.reduce((sum, { ticks }) => sum + ticks, 0));
    expect(JSON.parse(JSON.stringify(profile))).toEqual(profile);
  });

  it.each([0, 1] as const)(
    'player %i: merging two matches is the profile of their statistics',
    (player) => {
      const both: MatchStats = {
        players: [
          combined(first.players[0], second.players[0]),
          combined(first.players[1], second.players[1]),
        ],
        rounds: [...first.rounds, ...second.rounds],
      };
      const profiles = [usageProfile(first, player), usageProfile(second, player)];
      expect(profileDistance(profiles[0]!, profiles[1]!).combined).toBeGreaterThan(0);
      expectClose(mergeProfiles(profiles), usageProfile(both, player));
      expectClose(mergeProfiles([profiles[0]!]), profiles[0]!);
    },
  );
});

/** A hand-built profile: move starts, damage by move, and one resource, mode and counter. */
const profile = (
  moves: Record<string, number>,
  rest: { damage?: Record<string, number>; meter?: Record<string, number> } = {},
): UsageProfile => {
  const of = (shares: Record<string, number>): Distribution => ({
    total: Object.keys(shares).length === 0 ? 0 : 10,
    shares,
  });
  return {
    ticks: 100,
    moves: of(moves),
    damage: { source: of(rest.damage ? { strike: 1 } : {}), move: of(rest.damage ?? {}) },
    resources: { meter: of(rest.meter ?? {}) },
    states: { stance: of({ neutral: 1 }), streak: of({}) },
  };
};

describe('profileDistance on hand-built profiles', () => {
  const jabber = profile({ jab: 0.5, kick: 0.5 }, { damage: { jab: 1 }, meter: { 'move:x': 1 } });
  const kicker = profile({ kick: 0.75, sweep: 0.25 }, { damage: { kick: 1 } });
  const thrower = profile({ throw: 1 });

  it('is 0 in every component for a profile with itself', () => {
    for (const one of [jabber, kicker, thrower]) {
      expect(profileDistance(one, one)).toEqual({
        moves: 0,
        damage: 0,
        resources: 0,
        states: 0,
        combined: 0,
      });
    }
  });

  it('is symmetric and every number is in [0, 1]', () => {
    for (const [a, b] of [
      [jabber, kicker],
      [jabber, thrower],
      [kicker, thrower],
    ] as const) {
      expect(profileDistance(a, b)).toEqual(profileDistance(b, a));
      for (const value of Object.values(profileDistance(a, b))) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });

  it('is half the summed differences; no move in common is 1; one side empty is 1', () => {
    // Moves: |0.5 - 0| + |0.5 - 0.75| + |0 - 0.25| = 1, halved. Damage: source alike (0), move
    // disjoint (1). Resources: spent against not (1). States: alike.
    expect(profileDistance(jabber, kicker)).toEqual({
      moves: 0.5,
      damage: 0.5,
      resources: 1,
      states: 0,
      combined: 0.5,
    });
    expect(profileDistance(jabber, thrower).moves).toBe(1);
    expect(profileDistance(kicker, thrower).moves).toBe(1);
    // Damage dealt against none: both of its distributions are 1.
    expect(profileDistance(kicker, thrower).damage).toBe(1);
    // A state only one profile has is that state against nothing.
    const { stance, ...withoutStance } = thrower.states;
    expect(stance).toBeDefined();
    expect(profileDistance(thrower, { ...thrower, states: withoutStance }).states).toBe(0.5);
  });
});

describe('profileDiversity', () => {
  const a = profile({ jab: 1 });
  const b = profile({ jab: 0.5, kick: 0.5 });
  const c = profile({ kick: 1 });
  const d = profile({ jab: 0.75, kick: 0.25 });

  it('returns the mean pairwise combined distance and the most similar pair', () => {
    // Combined is a quarter of the move distance here: a-b 0.5, a-c 1, a-d 0.25, b-c 0.5,
    // b-d 0.25, c-d 0.75.
    const { mean, closest } = profileDiversity([a, b, c, d]);
    expect(mean).toBeCloseTo((0.5 + 1 + 0.25 + 0.5 + 0.25 + 0.75) / 4 / 6, 12);
    // The first of the two equal pairs.
    expect(closest).toEqual({ pair: [0, 3], distance: 0.0625 });
    expect(profileDiversity([c, b, a])).toEqual({
      mean: (0.5 + 1 + 0.5) / 4 / 3,
      closest: { pair: [0, 1], distance: 0.125 },
    });
  });

  it('has no pair with fewer than two profiles', () => {
    expect(profileDiversity([])).toEqual({ mean: 0, closest: null });
    expect(profileDiversity([a])).toEqual({ mean: 0, closest: null });
  });
});

/** `checkMatch`'s default tick cap: a match that never ends stops the loop instead of hanging. */
const MAX_TICKS = 40_000;

/**
 * The fixture match of the two policies, recorded as a replay. Its own loop, not `checkMatch`:
 * the recorder has to provide the inputs.
 */
function record(policies: readonly [Policy, Policy]): Replay {
  let state = createInitialState(MATCH);
  const recorder = createReplayRecorder({ options: MATCH, getState: () => state });
  const inputs = recorder.provider(() => [policies[0](state, 0), policies[1](state, 1)]);
  while (state.match?.phase !== 'match-end' && state.frame < MAX_TICKS) {
    state = step(state, inputs(state.frame)).state;
  }
  return recorder.finish();
}

describe('replayProfiles', () => {
  const replay = record([brawler(), counterer()]);
  const profiles = replayProfiles(replay);

  it('is the profile of the match the replay recorded', () => {
    const { result } = checkMatch(MATCH, [brawler(), counterer()]);
    expect(profiles).toEqual([usageProfile(result, 0), usageProfile(result, 1)]);
    expect(Object.keys(profiles[0].moves.shares).length).toBeGreaterThan(3);
  });

  it('two replays of the same plan on the same side are at distance 0', () => {
    const again = replayProfiles(record([brawler(), counterer()]));
    for (const player of [0, 1] as const) {
      expect(profileDistance(profiles[player], again[player])).toEqual({
        moves: 0,
        damage: 0,
        resources: 0,
        states: 0,
        combined: 0,
      });
    }
  });

  it('the same plan on opposite sides is within the side tolerance', () => {
    const swapped = replayProfiles(record([counterer(), brawler()]));
    const sides = [
      profileDistance(profiles[0], swapped[1]),
      profileDistance(profiles[1], swapped[0]),
    ];
    for (const { combined } of sides) expect(combined).toBeLessThan(SIDE_TOLERANCE);
    // The two plans themselves are further apart than that.
    expect(profileDistance(profiles[0], profiles[1]).combined).toBeGreaterThan(SIDE_TOLERANCE);
  });

  it('throws on a desync, naming its frame', () => {
    const [first, ...rest] = replay.checksums;
    const broken = { ...replay, checksums: [{ ...first!, stateHash: '00000000' }, ...rest] };
    expect(() => replayProfiles(broken)).toThrow(`Replay desynced at frame ${first!.frame}`);
  });
});
