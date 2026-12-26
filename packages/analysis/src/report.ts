// The tournament report: a pure aggregate of match results, as data and as Markdown, with the
// flags that point a person at something to look at. No flag is a verdict. Character-independent.
import type { ErrorModel } from './error';
import type { RoundStats } from './stats';
import {
  MATCH_TICK_CAP,
  type EntrantId,
  type MatchResult,
  type TournamentSetup,
} from './tournament';

/**
 * A plan is flagged dominant when it wins at least this share of its matches against every other
 * entrant. 0.7: the ticket's figure; well above the 0.5 of an even pairing, so a handful of
 * seeds does not raise it by chance, and below 1 so one dropped match does not hide it.
 */
export const DOMINANT_WIN_RATE = 0.7;
/** A plan is flagged dominated when it wins at most this share against every other entrant: the mirror image of `DOMINANT_WIN_RATE`. */
export const DOMINATED_WIN_RATE = 0.3;
/**
 * An ordered pairing is flagged a stalemate when at least this share of its rounds end on the
 * timer (`time-up` or `draw`). 0.5: the ticket's figure; a round to the timer now and then is
 * ordinary play, most rounds to the timer means neither plan gets through the other.
 */
export const STALEMATE_TIMER_SHARE = 0.5;
/**
 * A move is flagged when it deals more than this share of its character's damage (chip included)
 * across its plans. 0.4: the ticket's figure; a character with a dozen damaging moves whose one
 * move deals two fifths of everything leans on it.
 */
export const ONE_MOVE_DAMAGE_SHARE = 0.4;

/** What replays a match: its entrants (player 0's, player 1's), seed and ticks. */
export interface MatchRef {
  readonly pairing: readonly [string, string];
  readonly seed: number;
  readonly ticks: number;
}

export interface WinCount {
  readonly wins: number;
  /** Matches played; a draw and a match that did not end are played and won by nobody. */
  readonly matches: number;
}

/** One ordered pairing: player 0's entrant against player 1's. Pairs are by player. */
export interface PairingReport {
  readonly pairing: readonly [string, string];
  readonly matches: number;
  readonly wins: readonly [number, number];
  readonly rounds: number;
  readonly roundWins: readonly [number, number];
  /** Rounds that ended `time-up` or `draw`. */
  readonly timerRounds: number;
}

/** One entrant over its matches from both sides. `overall` and `versus` leave the mirror out. */
export interface PlanReport {
  readonly entrant: string;
  readonly overall: WinCount;
  readonly versus: readonly ({ readonly opponent: string } & WinCount)[];
  /** The rounds of every match it played in (the mirror once), by how they ended. */
  readonly rounds: Readonly<Record<RoundStats['end'], number>>;
  /** Their mean `fight` ticks; 0 without a round. */
  readonly meanRoundTicks: number;
}

/** One character over every match of its entrants: its totals and each move's part of them. */
export interface CharacterReport {
  readonly character: string;
  readonly entrants: readonly string[];
  readonly matches: number;
  readonly starts: number;
  /** Hit damage plus chip. */
  readonly damage: number;
  readonly moves: readonly {
    readonly move: string;
    readonly starts: number;
    readonly damage: number;
  }[];
}

export type FlagKind =
  | 'dominant plan'
  | 'dominated plan'
  | 'stalemate pairing'
  | 'unused move'
  | 'one-move damage'
  | 'unbought use';

/** A finding for a person to look at. `matches` are the matches behind it, to replay. */
export interface Flag {
  readonly kind: FlagKind;
  /** The entrant, pairing or character it is about. */
  readonly subject: string;
  readonly text: string;
  readonly matches: readonly MatchRef[];
}

export interface TournamentReport {
  readonly error: ErrorModel;
  readonly seeds: number;
  readonly entrants: readonly string[];
  readonly maxTicks: number;
  readonly matches: number;
  /** Every ordered pairing, in entrant order. */
  readonly pairings: readonly PairingReport[];
  readonly plans: readonly PlanReport[];
  readonly characters: readonly CharacterReport[];
  readonly flags: readonly Flag[];
  /** The matches that reached the tick cap. */
  readonly notEnded: readonly MatchRef[];
  readonly thresholds: {
    readonly dominantWinRate: number;
    readonly dominatedWinRate: number;
    readonly stalemateTimerShare: number;
    readonly oneMoveDamageShare: number;
  };
}

const label = ({ character, plan }: EntrantId) => `${character}/${plan}`;
const percent = (share: number) => `${Math.round(share * 100)}%`;
const of = (part: number, whole: number) =>
  `${part} of ${whole} (${percent(whole === 0 ? 0 : part / whole)})`;
const sum = (numbers: readonly number[]) => numbers.reduce((total, n) => total + n, 0);

/**
 * The report of `results`, the matches of a tournament set up as `setup`. Pure, and independent
 * of the order of `results`: they are put in pairing and seed order first.
 */
export function tournamentReport(
  setup: TournamentSetup,
  results: readonly MatchResult[],
): TournamentReport {
  const entrants = setup.entrants.map(label);
  const index = (id: EntrantId) => entrants.indexOf(label(id));
  const matches = [...results].sort(
    (a, b) =>
      index(a.pairing[0]) - index(b.pairing[0]) ||
      index(a.pairing[1]) - index(b.pairing[1]) ||
      a.seed - b.seed,
  );
  const sides = (match: MatchResult) => [label(match.pairing[0]), label(match.pairing[1])] as const;
  const ref = (match: MatchResult): MatchRef => ({
    pairing: sides(match),
    seed: match.seed,
    ticks: match.ticks,
  });
  const onTimer = ({ end }: RoundStats) => end === 'time-up' || end === 'draw';
  const flags: Flag[] = [];

  const pairings = entrants.flatMap((one) =>
    entrants.map((two): PairingReport => {
      const played = matches.filter((match) => sides(match)[0] === one && sides(match)[1] === two);
      const rounds = played.flatMap(({ stats }) => stats.rounds);
      const wins = (player: 0 | 1) => played.filter(({ winner }) => winner === player).length;
      const roundWins = (player: 0 | 1) => rounds.filter(({ winner }) => winner === player).length;
      return {
        pairing: [one, two],
        matches: played.length,
        wins: [wins(0), wins(1)],
        rounds: rounds.length,
        roundWins: [roundWins(0), roundWins(1)],
        timerRounds: rounds.filter(onTimer).length,
      };
    }),
  );

  const plans = entrants.map((entrant): PlanReport => {
    const played = matches.filter((match) => sides(match).includes(entrant));
    const versus = entrants
      .filter((opponent) => opponent !== entrant)
      .map((opponent) => {
        const against = played.filter((match) => sides(match).includes(opponent));
        const wins = against.filter(
          ({ winner, pairing }) => winner !== null && label(pairing[winner]) === entrant,
        ).length;
        return { opponent, wins, matches: against.length };
      });
    const rounds = played.flatMap(({ stats }) => stats.rounds);
    const ended = (end: RoundStats['end']) => rounds.filter((round) => round.end === end).length;
    return {
      entrant,
      overall: {
        wins: sum(versus.map(({ wins }) => wins)),
        matches: sum(versus.map(({ matches: count }) => count)),
      },
      versus,
      rounds: {
        ko: ended('ko'),
        'double-ko': ended('double-ko'),
        'time-up': ended('time-up'),
        draw: ended('draw'),
      },
      meanRoundTicks:
        rounds.length === 0 ? 0 : sum(rounds.map(({ ticks }) => ticks)) / rounds.length,
    };
  });

  // Dominant and dominated: against every other entrant, with at least one to play.
  for (const [kind, holds, words] of [
    ['dominant plan', (rate: number) => rate >= DOMINANT_WIN_RATE, 'at least'],
    ['dominated plan', (rate: number) => rate <= DOMINATED_WIN_RATE, 'at most'],
  ] as const) {
    const bar = kind === 'dominant plan' ? DOMINANT_WIN_RATE : DOMINATED_WIN_RATE;
    for (const { entrant, versus } of plans) {
      const played = versus.filter(({ matches: count }) => count > 0);
      if (played.length === 0 || played.length < versus.length) continue;
      if (!played.every(({ wins, matches: count }) => holds(wins / count))) continue;
      const counts = versus.map((v) => `${of(v.wins, v.matches)} against ${v.opponent}`);
      flags.push({
        kind,
        subject: entrant,
        text: `${entrant} won ${words} ${percent(bar)} of its matches against every other entrant: ${counts.join(', ')}.`,
        matches: matches
          .filter((match) => sides(match).includes(entrant) && sides(match)[0] !== sides(match)[1])
          .map(ref),
      });
    }
  }

  for (const pairing of pairings) {
    const { rounds, timerRounds } = pairing;
    const [one, two] = pairing.pairing;
    if (rounds === 0 || timerRounds / rounds < STALEMATE_TIMER_SHARE) continue;
    flags.push({
      kind: 'stalemate pairing',
      subject: `${one} v ${two}`,
      text: `${one} (player 0) against ${two} (player 1): ${timerRounds} of ${rounds} rounds (${percent(timerRounds / rounds)}) ended on the timer (time-up or draw), at least ${percent(STALEMATE_TIMER_SHARE)}.`,
      matches: matches
        .filter(
          (match) =>
            sides(match)[0] === one && sides(match)[1] === two && match.stats.rounds.some(onTimer),
        )
        .map(ref),
    });
  }

  const characters = [...new Set(setup.entrants.map(({ character }) => character))].map(
    (character): CharacterReport => {
      const own = setup.entrants.filter((entrant) => entrant.character === character).map(label);
      const moves = new Map<string, { starts: number; damage: number; dealtIn: MatchResult[] }>();
      /** Per resource use (`<resource> <use> <move>`): the amount paid. */
      const paid = new Map<string, { words: string; amount: number }>();
      const USE = {
        move: (move: string) => `its own cost of "${move}"`,
        cancel: (move: string) => `the cost of a cancel into "${move}"`,
        stun: (move: string) => `the cost of "${move}" out of a stun`,
      } as const;
      let covered = 0;
      for (const match of matches) {
        const players = ([0, 1] as const).filter(
          (player) => match.pairing[player].character === character,
        );
        if (players.length > 0) covered += 1;
        for (const player of players) {
          const stats = match.stats.players[player];
          for (const [id, { starts, damage, chip }] of Object.entries(stats.moves)) {
            const move = moves.get(id) ?? { starts: 0, damage: 0, dealtIn: [] };
            move.starts += starts;
            move.damage += damage + chip;
            if (damage + chip > 0 && move.dealtIn.at(-1) !== match) move.dealtIn.push(match);
            moves.set(id, move);
          }
          for (const [resource, { spent }] of Object.entries(stats.resources)) {
            for (const use of ['move', 'cancel', 'stun'] as const) {
              for (const [move, amount] of Object.entries(spent[use])) {
                const key = `${resource} ${use} ${move}`;
                const entry = paid.get(key) ?? {
                  words: `${USE[use](move)} in \`${resource}\``,
                  amount: 0,
                };
                entry.amount += amount;
                paid.set(key, entry);
              }
            }
          }
        }
      }
      const starts = sum([...moves.values()].map((move) => move.starts));
      const damage = sum([...moves.values()].map((move) => move.damage));
      const scope = `${covered} matches of ${own.join(', ')}`;
      for (const [id, move] of moves) {
        if (move.starts > 0) continue;
        flags.push({
          kind: 'unused move',
          subject: character,
          text: `${character}: "${id}" was never started in ${scope}. This cannot tell a dead move from a gap in the scripts.`,
          matches: [],
        });
      }
      for (const [id, move] of moves) {
        if (damage === 0 || move.damage / damage <= ONE_MOVE_DAMAGE_SHARE) continue;
        flags.push({
          kind: 'one-move damage',
          subject: character,
          text: `${character}: "${id}" dealt ${move.damage} of the character's ${damage} damage (${percent(move.damage / damage)}, chip included) across its plans, over ${percent(ONE_MOVE_DAMAGE_SHARE)}.`,
          matches: move.dealtIn.map(ref),
        });
      }
      for (const { words, amount } of paid.values()) {
        if (amount > 0) continue;
        flags.push({
          kind: 'unbought use',
          subject: character,
          text: `${character}: ${words} was never paid in ${scope}.`,
          matches: [],
        });
      }
      return {
        character,
        entrants: own,
        matches: covered,
        starts,
        damage,
        moves: [...moves].map(([move, { starts: started, damage: dealt }]) => ({
          move,
          starts: started,
          damage: dealt,
        })),
      };
    },
  );

  const KINDS: readonly FlagKind[] = [
    'dominant plan',
    'dominated plan',
    'stalemate pairing',
    'unused move',
    'one-move damage',
    'unbought use',
  ];
  return {
    error: setup.error,
    seeds: setup.seeds,
    entrants,
    maxTicks: setup.maxTicks ?? MATCH_TICK_CAP,
    matches: matches.length,
    pairings,
    plans,
    characters,
    // By kind, each kind in the order found (entrant, pairing or character order).
    flags: KINDS.flatMap((kind) => flags.filter((flag) => flag.kind === kind)),
    notEnded: matches.filter(({ ended }) => !ended).map(ref),
    thresholds: {
      dominantWinRate: DOMINANT_WIN_RATE,
      dominatedWinRate: DOMINATED_WIN_RATE,
      stalemateTimerShare: STALEMATE_TIMER_SHARE,
      oneMoveDamageShare: ONE_MOVE_DAMAGE_SHARE,
    },
  };
}

const table = (header: readonly string[], rows: readonly (readonly (string | number)[])[]) => [
  `| ${header.join(' | ')} |`,
  `| ${header.map(() => '---').join(' | ')} |`,
  ...rows.map((row) => `| ${row.join(' | ')} |`),
];

/** `matches` as list items, one per pairing: its seeds with their ticks. */
const refLines = (matches: readonly MatchRef[], indent = '') =>
  [...new Set(matches.map(({ pairing }) => pairing.join(' v ')))].map(
    (pairing) =>
      `${indent}- ${pairing}: ${matches
        .filter((match) => match.pairing.join(' v ') === pairing)
        .map(({ seed, ticks }) => `seed ${seed} (${ticks} ticks)`)
        .join(', ')}`,
  );

/** `report` as Markdown: the header, the tables, the flags and the thresholds used. */
export function reportMarkdown(report: TournamentReport): string {
  const { error, entrants, pairings, thresholds } = report;
  const cell = (one: string, two: string) => {
    const pairing = pairings.find((p) => p.pairing[0] === one && p.pairing[1] === two);
    if (!pairing) return '';
    const { wins, matches, roundWins, rounds } = pairing;
    return `matches ${wins[0]}-${wins[1]} of ${matches}, rounds ${roundWins[0]}-${roundWins[1]} of ${rounds}`;
  };
  return [
    '# Tournament report',
    '',
    `- Error: \`${error.name}\` (reactionFrames ${error.reactionFrames}, dropRate ${error.dropRate})`,
    `- Seeds: ${report.seeds} (1 to ${report.seeds})`,
    `- Entrants (${entrants.length}): ${entrants.join(', ')}`,
    `- Tick cap: ${report.maxTicks} per match`,
    `- Matches: ${report.matches}`,
    '',
    'Every figure is a finding for a person to read, with the matches to replay it. None is a verdict on balance.',
    '',
    '## Win matrix',
    '',
    'Row: player 0. Column: player 1. `matches 3-1 of 5`: the row won 3, the column 1, of 5 played (the rest were won by nobody); rounds the same.',
    '',
    ...table(
      ['player 0 \\ player 1', ...entrants],
      entrants.map((one) => [one, ...entrants.map((two) => cell(one, two))]),
    ),
    '',
    '## Plans',
    '',
    'Wins over matches from both sides, the mirror left out. Rounds: every round of its matches, the mirror included.',
    '',
    ...table(
      [
        'plan',
        'overall',
        ...entrants.map((entrant) => `v ${entrant}`),
        'KO',
        'double KO',
        'time-up',
        'draw',
        'mean round ticks',
      ],
      report.plans.map(({ entrant, overall, versus, rounds, meanRoundTicks }) => [
        entrant,
        of(overall.wins, overall.matches),
        ...entrants.map((opponent) => {
          const against = versus.find((v) => v.opponent === opponent);
          return against ? of(against.wins, against.matches) : '-';
        }),
        rounds.ko,
        rounds['double-ko'],
        rounds['time-up'],
        rounds.draw,
        Math.round(meanRoundTicks),
      ]),
    ),
    '',
    '## Moves',
    ...report.characters.flatMap(({ character, entrants: own, matches, starts, damage, moves }) => [
      '',
      `### ${character}`,
      '',
      `Over ${matches} matches of ${own.join(', ')}: ${starts} starts, ${damage} damage (chip included).`,
      '',
      ...table(
        ['move', 'starts', 'share of starts', 'damage', 'share of damage'],
        moves.map((move) => [
          move.move,
          move.starts,
          percent(starts === 0 ? 0 : move.starts / starts),
          move.damage,
          percent(damage === 0 ? 0 : move.damage / damage),
        ]),
      ),
    ]),
    '',
    '## Flags',
    '',
    ...(report.flags.length === 0 ? ['None raised.'] : []),
    ...report.flags.flatMap(({ kind, text, matches }) => [
      `- **${kind}**: ${text}`,
      ...refLines(matches, '  '),
    ]),
    '',
    '## Matches that did not end',
    '',
    ...(report.notEnded.length === 0
      ? ['None: every match reached `match-end` inside the tick cap.']
      : [
          `These reached the tick cap of ${report.maxTicks}; they count as played and won by nobody.`,
          '',
          ...refLines(report.notEnded),
        ]),
    '',
    '## Thresholds used',
    '',
    `- dominant plan: wins at least ${percent(thresholds.dominantWinRate)} of its matches against every other entrant (both sides, the mirror left out).`,
    `- dominated plan: wins at most ${percent(thresholds.dominatedWinRate)} against every other entrant.`,
    `- stalemate pairing: at least ${percent(thresholds.stalemateTimerShare)} of an ordered pairing's rounds end on the timer (time-up or draw; a double KO is not).`,
    `- one-move damage: one move deals over ${percent(thresholds.oneMoveDamageShare)} of a character's damage (chip included) across its plans.`,
    '- unused move: a move no plan of its character started, in any match. It cannot tell a dead move from a gap in the scripts.',
    '- unbought use: a cost (a move, a cancel or a start out of a stun) no plan of its character paid, in any match.',
    '',
  ].join('\n');
}
