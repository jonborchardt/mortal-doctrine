// M4.16 (ticket 0592): the Bishop's plans (Pulpit, Mission) against the Dervish's (Caravan,
// Whirlwind) under the game's session, each pairing from both sides: 8 matches, each checked by
// `checkMatch` of `@mortal-doctrine/analysis/testing`. It reports, per pairing, the rounds and
// matches each plan won, the move starts by id and the `meter` spent by use. A plan that wins
// every pairing, or a move with 50% or more of a plan's move starts in a pairing, is a finding:
// it must equal `FINDINGS`, each entry naming its ticket. Nothing here claims a plan is viable.
import type { PlayerStats } from '@mortal-doctrine/analysis';
import { checkMatch } from '@mortal-doctrine/analysis/testing';
import { createMission, createPulpit } from '@mortal-doctrine/character-bishop/testing';
import { createCaravan, createWhirlwind } from '@mortal-doctrine/character-dervish/testing';
import type { Policy } from '@mortal-doctrine/simulation/testing';
import { describe, expect, it } from 'vitest';
import { gameSession, meterSpent, sum, type FighterId } from './m4-session';

/**
 * What the matches show and nothing fixes here, each `finding (#ticket)`; the ticket is recorded
 * for the reader, not checked.
 */
const FINDINGS: readonly string[] = [
  'Pulpit wins every pairing (#679)',
  'Pulpit in Pulpit v Whirlwind: pole-jab 120/153 starts (#679)',
  'Whirlwind in Pulpit v Whirlwind: reel 114/223 starts (#679)',
  'Whirlwind in Whirlwind v Pulpit: reel 114/223 starts (#679)',
  'Pulpit in Whirlwind v Pulpit: pole-jab 120/153 starts (#679)',
  'Caravan in Mission v Caravan: streamer-lash 148/166 starts (#679)',
  'Caravan in Caravan v Mission: streamer-lash 148/166 starts (#679)',
  // Since Mission's chain-swing > turn-new opens on frame 28 (#695) and a hit reel's follow-up
  // is a reset (#696).
  'Whirlwind in Mission v Whirlwind: reel 33/62 starts (#679)',
  'Whirlwind in Whirlwind v Mission: reel 33/62 starts (#679)',
];

/** The share of a plan's move starts at or above which one move dominates its usage. */
const DOMINANT = 0.5;

const PLANS = {
  Pulpit: { fighter: 'bishop', create: createPulpit },
  Mission: { fighter: 'bishop', create: createMission },
  Caravan: { fighter: 'dervish', create: createCaravan },
  Whirlwind: { fighter: 'dervish', create: createWhirlwind },
} as const satisfies Record<string, { fighter: FighterId; create: () => Policy }>;
type Plan = keyof typeof PLANS;

/** Move starts by id, the moves started at least once. */
const startsOf = ({ moves }: PlayerStats): Record<string, number> =>
  Object.fromEntries(
    Object.entries(moves).flatMap(([id, { starts }]) => (starts > 0 ? [[id, starts]] : [])),
  );
/** `meter` spent by use: the guard cancel, the cancel entries (by target) and costed moves. */
const spentOf = (stats: PlayerStats) => {
  const { stun, cancel, move } = meterSpent(stats);
  return { guardCancel: sum(stun), cancels: cancel, moves: move };
};

const MATCHUPS = (['Pulpit', 'Mission'] as const).flatMap((bishop) =>
  (['Caravan', 'Whirlwind'] as const).flatMap((dervish): (readonly [Plan, Plan])[] => [
    [bishop, dervish],
    [dervish, bishop],
  ]),
);

describe('the Bishop plans against the Dervish plans', { timeout: 120_000 }, () => {
  const matches = MATCHUPS.map(([one, two]) => {
    const options = gameSession(PLANS[one].fighter, PLANS[two].fighter);
    const { state, events, result, violations } = checkMatch(options, [
      PLANS[one].create(),
      PLANS[two].create(),
    ]);
    const rounds = events.flatMap((e) => (e.type === 'round-end' ? [e.winner] : []));
    const plans = [one, two] as const;
    return {
      name: `${one} v ${two}`,
      plans,
      state,
      violations,
      ticks: state.frame,
      rounds: plans.map((_, player) => rounds.filter((winner) => winner === player).length),
      winner: state.match?.result?.winner,
      players: result.players.map((stats) => ({ starts: startsOf(stats), spent: spentOf(stats) })),
    };
  });

  it('plays 8 matches, each pairing from both sides', () => {
    expect(matches.map(({ name }) => name)).toEqual([
      'Pulpit v Caravan',
      'Caravan v Pulpit',
      'Pulpit v Whirlwind',
      'Whirlwind v Pulpit',
      'Mission v Caravan',
      'Caravan v Mission',
      'Mission v Whirlwind',
      'Whirlwind v Mission',
    ]);
  });

  it.each(matches)('$name reaches match-end with no violations, and reports', (match) => {
    expect(match.state.match?.phase).toBe('match-end');
    expect(match.violations).toEqual([]);
    const lines = match.plans.map((plan, player) => {
      const { starts, spent } = match.players[player] ?? { starts: {}, spent: {} };
      return (
        `  ${plan} (player ${player}): rounds won ${match.rounds[player]}, starts ` +
        `${JSON.stringify(starts)}, meter spent ${JSON.stringify(spent)}`
      );
    });
    console.log(
      [
        `${match.name}: ${match.ticks} ticks, match winner ${match.winner === undefined ? 'no result' : match.winner === null ? 'draw' : match.plans[match.winner]}`,
        ...lines,
      ].join('\n'),
    );
  });

  /** Per plan, the matches it won, and whether it won every pairing it played. */
  const record = (Object.keys(PLANS) as Plan[]).map((plan) => {
    const played = matches.filter(({ plans }) => plans.includes(plan));
    const won = played.filter(({ plans, winner }) => winner === plans.indexOf(plan));
    const rounds = played.reduce(
      (total, { plans, rounds: byPlayer }) => total + (byPlayer[plans.indexOf(plan)] ?? 0),
      0,
    );
    return { plan, played: played.length, won: won.length, rounds };
  });
  /** A plan that won every match it played; a move at or above the threshold in a match. */
  const found = [
    ...record
      .filter(({ played, won }) => won === played)
      .map(({ plan }) => `${plan} wins every pairing`),
    ...matches.flatMap(({ name, plans, players }) =>
      plans.flatMap((plan, player) => {
        const starts = players[player]?.starts ?? {};
        const all = sum(starts);
        return Object.entries(starts)
          .filter(([, count]) => count >= DOMINANT * all)
          .map(([move, count]) => `${plan} in ${name}: ${move} ${count}/${all} starts`);
      }),
    ),
  ];

  it("logs each plan's matches and rounds won over its four matches", () => {
    console.log(
      record
        .map(
          ({ plan, played, won, rounds }) =>
            `${plan}: ${won}/${played} matches, ${rounds} rounds won`,
        )
        .join('\n'),
    );
    expect(record.every(({ played }) => played === 4)).toBe(true);
  });

  it('what dominates is exactly the recorded findings', () => {
    console.log(found.join('\n'));
    expect(found).toEqual(FINDINGS.map((finding) => finding.replace(/ \(#\d+\)$/, '')));
  });
});
