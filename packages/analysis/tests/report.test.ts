// The six flags of the tournament report, each on hand-built results that raise it and on
// results that do not.
import { describe, expect, it } from 'vitest';
import {
  ERROR_PRESETS,
  reportMarkdown,
  tournamentReport,
  usageProfile,
  type EntrantId,
  type FlagKind,
  type MatchResult,
  type MoveStats,
  type PlayerStats,
  type ResourceStats,
  type RoundStats,
} from '../src/index';

const A: EntrantId = { character: 'c', plan: 'a' };
const B: EntrantId = { character: 'c', plan: 'b' };
const C: EntrantId = { character: 'd', plan: 'c' };

const move = (starts: number, damage = 0): MoveStats => ({
  starts,
  neutral: starts,
  cancel: {},
  stun: 0,
  hit: 0,
  blocked: 0,
  whiffed: 0,
  pending: 0,
  damage,
  chip: 0,
  counterHits: 0,
});
const player = (over: Partial<PlayerStats> = {}): PlayerStats => ({
  moves: {},
  damage: { strike: 0, throw: 0, projectile: 0, chip: 0 },
  combos: { count: 0, largest: null, list: [] },
  throws: { landed: 0, techedByOpponent: 0, teched: 0 },
  resources: {},
  states: {},
  ...over,
});
const meter = (spent: ResourceStats['spent']): ResourceStats => ({
  start: 0,
  final: 0,
  gained: { hit: 0, block: 0, beingHit: 0, whiff: 0 },
  overflow: 0,
  spent,
});
const round = (end: RoundStats['end'], winner: 0 | 1 | null = null): RoundStats => ({
  round: 1,
  end,
  winner,
  ticks: 600,
  damage: [0, 0],
  health: [0, 0],
});

/** One hand-built match of `one` (player 0) against `two`. */
function match(
  one: EntrantId,
  two: EntrantId,
  seed: number,
  winner: 0 | 1 | null,
  {
    rounds = [],
    players = [player(), player()],
  }: { rounds?: RoundStats[]; players?: [PlayerStats, PlayerStats] } = {},
): MatchResult {
  const stats = { players, rounds };
  return {
    pairing: [one, two],
    seed,
    ticks: 1000 + seed,
    ended: true,
    winner,
    stats,
    profiles: [usageProfile(stats, 0), usageProfile(stats, 1)],
  };
}

/** Ten matches of `x` and `y`, five from each side: `x` wins the first `xWins`, `y` the next `yWins`. */
const versus = (x: EntrantId, y: EntrantId, xWins: number, yWins: number): MatchResult[] =>
  Array.from({ length: 10 }, (_, index) => {
    const won = index < xWins ? 'x' : index < xWins + yWins ? 'y' : null;
    const seed = Math.floor(index / 2) + 1;
    return index % 2 === 0
      ? match(x, y, seed, won === 'x' ? 0 : won === 'y' ? 1 : null)
      : match(y, x, seed, won === 'x' ? 1 : won === 'y' ? 0 : null);
  });

const report = (entrants: readonly EntrantId[], results: readonly MatchResult[]) =>
  tournamentReport({ entrants, error: ERROR_PRESETS.perfect, seeds: 5 }, results);
const flagged = (kind: FlagKind, entrants: readonly EntrantId[], results: readonly MatchResult[]) =>
  report(entrants, results).flags.filter((flag) => flag.kind === kind);

describe('dominant plan and dominated plan', () => {
  // The mirrors, each won by player 1: they count for nobody.
  const mirrors = [A, B, C].map((entrant) => match(entrant, entrant, 1, 1));
  const raising = [
    ...mirrors,
    ...versus(A, B, 7, 3),
    ...versus(A, C, 10, 0),
    // Two draws: played, won by nobody.
    ...versus(B, C, 3, 5),
  ];

  it('raises dominant for at least 70% against every other entrant, the mirror left out', () => {
    const flags = flagged('dominant plan', [A, B, C], raising);
    expect(flags.map(({ subject }) => subject)).toEqual(['c/a']);
    expect(flags[0]?.text).toBe(
      'c/a won at least 70% of its matches against every other entrant: 7 of 10 (70%) against c/b, 10 of 10 (100%) against d/c.',
    );
    // The 20 matches against the others, to replay; not the mirror.
    expect(flags[0]?.matches).toHaveLength(20);
    expect(flags[0]?.matches[0]).toEqual({ pairing: ['c/a', 'c/b'], seed: 1, ticks: 1001 });
    expect(flags[0]?.matches.some(({ pairing }) => pairing[0] === pairing[1])).toBe(false);
  });

  it('raises dominated for at most 30% against every other entrant', () => {
    const flags = flagged('dominated plan', [A, B, C], raising);
    expect(flags.map(({ subject }) => subject)).toEqual(['c/b']);
    expect(flags[0]?.text).toContain('3 of 10 (30%) against c/a, 3 of 10 (30%) against d/c');
    expect(flags[0]?.matches).toHaveLength(20);
  });

  it('raises neither at 60% and 40%', () => {
    const results = [
      ...mirrors,
      ...versus(A, B, 6, 4),
      ...versus(A, C, 10, 0),
      ...versus(B, C, 4, 4),
    ];
    expect(flagged('dominant plan', [A, B, C], results)).toEqual([]);
    // B wins 40% against each; C none against A but 40% against B: one opponent is not every one.
    expect(flagged('dominated plan', [A, B, C], results)).toEqual([]);
  });

  it('raises neither for a single entrant', () => {
    const alone = [1, 2, 3].map((seed) => match(A, A, seed, 0));
    expect(flagged('dominant plan', [A], alone)).toEqual([]);
    expect(flagged('dominated plan', [A], alone)).toEqual([]);
    expect(report([A], alone).plans[0]?.overall).toEqual({ wins: 0, matches: 0 });
  });
});

describe('stalemate pairing', () => {
  const results = [
    // A v B: a time-up and a draw of four rounds, exactly half.
    match(A, B, 1, 0, { rounds: [round('time-up', 0), round('draw')] }),
    match(A, B, 2, 0, { rounds: [round('ko', 0), round('ko', 0)] }),
    // B v A, the same entrants from the other side: one of three; a double KO is not the timer.
    match(B, A, 1, null, { rounds: [round('double-ko'), round('double-ko'), round('time-up', 1)] }),
  ];

  it('raises an ordered pairing with at least half its rounds on the timer, a draw counted', () => {
    const flags = flagged('stalemate pairing', [A, B], results);
    expect(flags.map(({ subject }) => subject)).toEqual(['c/a v c/b']);
    expect(flags[0]?.text).toBe(
      'c/a (player 0) against c/b (player 1): 2 of 4 rounds (50%) ended on the timer (time-up or draw), at least 50%.',
    );
    expect(flags[0]?.matches).toEqual([{ pairing: ['c/a', 'c/b'], seed: 1, ticks: 1001 }]);
  });

  it('does not raise below half, nor count a double KO', () => {
    const below = [
      match(A, B, 1, 0, { rounds: [round('draw'), round('ko', 0), round('ko', 0)] }),
      match(B, A, 1, null, { rounds: [round('double-ko'), round('double-ko')] }),
    ];
    expect(flagged('stalemate pairing', [A, B], below)).toEqual([]);
  });
});

describe('unused move', () => {
  const with_ = (kick: number) => [
    match(A, C, 1, 0, { players: [player({ moves: { jab: move(3), kick: move(0) } }), player()] }),
    match(C, B, 1, 0, {
      players: [player(), player({ moves: { jab: move(0), kick: move(kick) } })],
    }),
  ];

  it('raises a move no plan of its character started, naming its entrants and matches', () => {
    const flags = flagged('unused move', [A, B, C], with_(0));
    expect(flags).toEqual([
      {
        kind: 'unused move',
        subject: 'c',
        text: 'c: "kick" was never started in 2 matches of c/a, c/b. This cannot tell a dead move from a gap in the scripts.',
        matches: [],
      },
    ]);
  });

  it('does not raise a move one of its plans started once', () => {
    expect(flagged('unused move', [A, B, C], with_(1))).toEqual([]);
  });
});

describe('one-move damage', () => {
  const with_ = (jab: number, kick: number, sweep: number) => [
    match(A, C, 1, 0, {
      players: [
        player({ moves: { jab: move(1, jab), kick: move(1, 0), sweep: move(1, 0) } }),
        player(),
      ],
    }),
    match(B, C, 2, 0, {
      players: [
        player({ moves: { jab: move(1, 0), kick: move(1, kick), sweep: move(1, sweep) } }),
        player(),
      ],
    }),
  ];

  it("raises a move with over 40% of its character's damage, naming the matches it dealt it in", () => {
    const flags = flagged('one-move damage', [A, B, C], with_(41, 30, 29));
    expect(flags).toEqual([
      {
        kind: 'one-move damage',
        subject: 'c',
        text: 'c: "jab" dealt 41 of the character\'s 100 damage (41%, chip included) across its plans, over 40%.',
        matches: [{ pairing: ['c/a', 'd/c'], seed: 1, ticks: 1001 }],
      },
    ]);
  });

  it('does not raise a move at exactly 40%', () => {
    expect(flagged('one-move damage', [A, B, C], with_(40, 30, 30))).toEqual([]);
  });
});

describe('unbought use', () => {
  const spent = (dash: number, burst: number) => ({
    move: { finisher: 0 },
    cancel: { dash },
    stun: { burst },
  });
  const with_ = (burst: number) => [
    match(A, C, 1, 0, {
      players: [player({ resources: { meter: meter(spent(25, 0)) } }), player()],
    }),
    match(C, B, 1, 0, {
      players: [player(), player({ resources: { meter: meter(spent(0, burst)) } })],
    }),
  ];

  it('raises each cost no plan of its character paid: a move, and a start out of a stun', () => {
    const flags = flagged('unbought use', [A, B, C], with_(0));
    expect(flags.map(({ text }) => text)).toEqual([
      'c: its own cost of "finisher" in `meter` was never paid in 2 matches of c/a, c/b.',
      'c: the cost of "burst" out of a stun in `meter` was never paid in 2 matches of c/a, c/b.',
    ]);
  });

  it('does not raise a cost one of its plans paid once', () => {
    const flags = flagged('unbought use', [A, B, C], with_(50));
    expect(flags.map(({ text }) => text)).toEqual([
      'c: its own cost of "finisher" in `meter` was never paid in 2 matches of c/a, c/b.',
    ]);
  });
});

describe('the wording', () => {
  it('is never a pass or a fail', () => {
    const everything = [
      ...versus(A, B, 7, 3),
      ...versus(A, C, 10, 0),
      ...versus(B, C, 3, 5),
      match(A, B, 9, 0, {
        rounds: [round('time-up', 0), round('draw')],
        players: [
          player({
            moves: { jab: move(1, 50), kick: move(0) },
            resources: { meter: meter({ move: { finisher: 0 }, cancel: {}, stun: {} }) },
          }),
          player(),
        ],
      }),
    ];
    const built = report([A, B, C], everything);
    expect(new Set(built.flags.map(({ kind }) => kind)).size).toBe(6);
    const markdown = reportMarkdown(built);
    expect(markdown).not.toMatch(/\b(pass|passes|passed|fail|fails|failed|verdict: )\b/i);
    expect(markdown).toContain('- **dominant plan**: c/a won at least 70%');
    expect(markdown).toContain('  - c/a v c/b: seed 1 (1001 ticks)');
  });
});
