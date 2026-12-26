// The matchup matrix's flags and its Markdown. A flag points a person at a move to look at, with
// the scripts that reproduce what it rests on; none is a verdict. Character-independent.
import type { BlockedCell, Matchup, MatchupRow, Script } from './matchup';

export type MatchupFlagKind =
  'unpunishable-plus' | 'no-whiff-punish' | 'always-punished' | 'free-pressure';

/** A finding about one attacker move against the matchup's defender. */
export interface MatchupFlag {
  readonly kind: MatchupFlagKind;
  readonly move: string;
  /** The finding, in words. */
  readonly text: string;
  /** The runs it rests on (`replayScript`). */
  readonly scripts: readonly Script[];
}

/** A flag that holds for an attacker's move against every defender of the roster. */
export interface RosterFlag {
  readonly kind: 'unpunishable-plus' | 'always-punished';
  readonly attacker: string;
  readonly move: string;
  readonly defenders: readonly string[];
  readonly text: string;
}

const signed = (value: number | null): string =>
  value === null ? '?' : value > 0 ? `+${value}` : `${value}`;
const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** Both blocked cells of a row, when it has both. */
const bothBlocked = ({ blocked }: MatchupRow): readonly [BlockedCell, BlockedCell] | undefined =>
  blocked.pointBlank && blocked.furthest ? [blocked.pointBlank, blocked.furthest] : undefined;

/**
 * The flags of one matchup, in row order. *Unpunishable and plus*: blocked at point blank and at
 * its furthest connecting range the move has no punisher and leaves the attacker first to act.
 * *No whiff punish*: whiffed just outside its range, no defender move hits it. *Always
 * punished*: at both ranges a punisher's run deals at least the threshold share of the
 * attacker's health. *Free pressure*: the row's `freePressure`.
 */
export function matchupFlags(matchup: Matchup): MatchupFlag[] {
  const { defender, maxHealth, thresholds } = matchup;
  const heavy = thresholds.punishDamageShare * maxHealth;
  return matchup.rows.flatMap((row): MatchupFlag[] => {
    const name = `\`${row.move}\``;
    const flags: MatchupFlag[] = [];
    const cells = bothBlocked(row);
    if (
      cells?.every(({ punishers, advantage }) => punishers.length === 0 && (advantage ?? 0) > 0)
    ) {
      const [near, far] = cells;
      flags.push({
        kind: 'unpunishable-plus',
        move: row.move,
        text: `${name} blocked is ${signed(near.advantage)} at point blank (gap ${near.gap}) and ${signed(far.advantage)} at its furthest range (gap ${far.gap}), and no move of ${defender} punishes it at either.`,
        scripts: [near.script, far.script],
      });
    }
    if (row.whiff?.punishers.length === 0) {
      flags.push({
        kind: 'no-whiff-punish',
        move: row.move,
        text: `${name} whiffed at gap ${row.whiff.gap}: no move of ${defender}, started ${thresholds.reactionFrames} ticks after it starts and after any walk forward, hits it before the attacker can act.`,
        scripts: [row.whiff.script],
      });
    }
    const heaviest = (cells ?? []).flatMap((cell) =>
      cell.punishers.filter(({ move, total }) => move === cell.mostDamaging && total >= heavy),
    );
    const [near, far] = heaviest;
    if (cells && near && far) {
      flags.push({
        kind: 'always-punished',
        move: row.move,
        text: `${name} blocked is punished for at least ${percent(thresholds.punishDamageShare)} of the attacker's health at both ranges: \`${near.move}\` for ${near.total} at point blank (gap ${cells[0].gap}), \`${far.move}\` for ${far.total} at its furthest range (gap ${cells[1].gap}).`,
        scripts: [near.script, far.script],
      });
    }
    if (row.freePressure) {
      const { move, answers, script } = row.freePressure;
      flags.push({
        kind: 'free-pressure',
        move: row.move,
        text: `After ${name} is blocked at point blank, \`${move}\` started on the attacker's first actionable tick hits and is not hit against each of ${defender}'s ${answers} moves started on its first actionable tick (the guard and the guard cancel aside).`,
        scripts: [script],
      });
    }
    return flags;
  });
}

const ROSTER_KINDS = [
  ['unpunishable-plus', 'is unpunishable and plus on block'],
  ['always-punished', 'is always punished on block'],
] as const;

/**
 * The roster forms: per attacker of `matchups`, the moves flagged *unpunishable and plus*, and
 * those flagged *always punished*, against every defender it has a matchup with here. Pass every
 * ordered pair of the roster.
 */
export function rosterFlags(matchups: readonly Matchup[]): RosterFlag[] {
  const attackers = [...new Set(matchups.map(({ attacker }) => attacker))];
  return attackers.flatMap((attacker) => {
    const own = matchups.filter((matchup) => matchup.attacker === attacker);
    const flags = own.map(matchupFlags);
    const defenders = own.map(({ defender }) => defender);
    const moves = [...new Set(own.flatMap(({ rows }) => rows.map(({ move }) => move)))];
    return ROSTER_KINDS.flatMap(([kind, words]) =>
      moves
        .filter((move) =>
          flags.every((list) => list.some((flag) => flag.kind === kind && flag.move === move)),
        )
        .map((move) => ({
          kind,
          attacker,
          move,
          defenders,
          text: `${attacker}'s \`${move}\` ${words} against every defender of the roster (${defenders.join(', ')}).`,
        })),
    );
  });
}

const list = (moves: readonly string[]): string =>
  moves.length === 0 ? 'none' : moves.map((move) => `\`${move}\``).join(', ');

const blockedText = (cell: BlockedCell | null): string =>
  cell === null
    ? '-'
    : `${signed(cell.advantage)} (${cell.guard}); punished by ${list(cell.punishers.map(({ move }) => move))}${
        cell.fastest === null
          ? ''
          : `; fastest \`${cell.fastest}\`, most damaging \`${cell.mostDamaging}\` (${cell.punishers.find(({ move }) => move === cell.mostDamaging)?.total})`
      }`;

/** One row's cells, in `HEADER` order. */
function cellsOf(row: MatchupRow): string[] {
  const { blocked, guardCancel, onHit, whiff, tickThrow } = row;
  const thrown = row.throw ?? tickThrow;
  return [
    `\`${row.move}\``,
    `${row.furthest ?? '-'} / ${row.outside ?? '-'}`,
    blockedText(blocked.pointBlank),
    blocked.furthest === blocked.pointBlank ? 'as point blank' : blockedText(blocked.furthest),
    guardCancel === null
      ? '-'
      : `\`${guardCancel.move}\`: ${guardCancel.rows
          .map(
            ({ followUp, outcome }) =>
              `${outcome ?? 'does not start'} ${followUp === null ? 'no follow-up' : `\`${followUp}\``}`,
          )
          .join('; ')}`,
    onHit === null
      ? '-'
      : `${signed(onHit.advantage)}${onHit.knockdown ? ' KD' : ''}; links ${list(onHit.links.map(({ move }) => move))}`,
    whiff === null
      ? '-'
      : whiff.punishers.length === 0
        ? 'none'
        : whiff.punishers.map(({ move, walk }) => `\`${move}\` (walk ${walk})`).join(', '),
    thrown === null
      ? '-'
      : `\`${thrown.move}\` ${thrown.reaches ? 'reaches' : 'does not reach'}${
          thrown.reaches ? (thrown.techable ? ', techable' : ', not techable') : ''
        }`,
  ];
}

const HEADER = [
  'Move',
  'Furthest / outside gap',
  'Blocked, point blank',
  'Blocked, furthest',
  'Guard cancel',
  'On hit',
  'Whiff punished by',
  'Throw',
] as const;

const pointBlankLine = ({ pointBlank }: Matchup): string =>
  `- Point blank: gap ${pointBlank} (the standing pushboxes touch)`;
const thresholdLines = ({ thresholds }: Matchup): string[] => [
  `- Reaction to a whiff: ${thresholds.reactionFrames} ticks`,
  `- Always punished: a punish of at least ${percent(thresholds.punishDamageShare)} of the attacker's health`,
  `- Range step: ${thresholds.rangeStep}`,
  `- Tick cap of a cell's run: ${thresholds.tickCap}`,
];

const flagLines = (flags: readonly { readonly kind: string; readonly text: string }[]): string[] =>
  flags.length === 0 ? ['None.'] : flags.map(({ kind, text }) => `- **${kind}**: ${text}`);

/** Every script of a row, one line each: what it reproduces, then the script as JSON. */
function scriptLines(row: MatchupRow): string[] {
  const { blocked, guardCancel, onHit, whiff, tickThrow, freePressure } = row;
  const line = (what: string, script: Script | null) =>
    script === null ? [] : [`- \`${row.move}\` ${what}: \`${JSON.stringify(script)}\``];
  const blockedLines = (cell: BlockedCell | null) =>
    cell === null
      ? []
      : [
          ...line(`blocked at gap ${cell.gap}`, cell.script),
          ...cell.punishers.flatMap(({ move, frame, damage, script }) =>
            line(
              `blocked at gap ${cell.gap}, punished by \`${move}\` (hit on tick ${frame} for ${damage})`,
              script,
            ),
          ),
        ];
  return [
    ...blockedLines(blocked.pointBlank),
    ...(blocked.furthest === blocked.pointBlank ? [] : blockedLines(blocked.furthest)),
    ...(guardCancel?.rows ?? []).flatMap(({ followUp, outcome, script }) =>
      line(`blocked, \`${guardCancel?.move}\` ${outcome} ${followUp ?? 'no follow-up'}`, script),
    ),
    ...(onHit === null ? [] : line(`hits at gap ${onHit.gap}`, onHit.script)),
    ...(onHit?.links ?? []).flatMap(({ move, frame, damage, script }) =>
      line(`hits, links \`${move}\` (hit on tick ${frame} for ${damage})`, script),
    ),
    ...(whiff === null ? [] : line(`whiffs at gap ${whiff.gap}`, whiff.script)),
    ...(whiff?.punishers ?? []).flatMap(({ move, walk, frame, damage, script }) =>
      line(
        `whiffs, punished by \`${move}\` after ${walk} ticks of walk (hit on tick ${frame} for ${damage})`,
        script,
      ),
    ),
    ...(tickThrow === null ? [] : line(`blocked, then \`${tickThrow.move}\``, tickThrow.script)),
    ...(row.throw === null ? [] : line('at point blank', row.throw.script)),
    ...(freePressure === null
      ? []
      : line(`blocked, then \`${freePressure.move}\``, freePressure.script)),
  ];
}

/**
 * One matchup as Markdown: the thresholds, the table (one row per attacker move), the flags and
 * every script. Byte-identical for the same matchup.
 */
export function matchupMarkdown(matchup: Matchup): string {
  const table = [[...HEADER], HEADER.map(() => '---'), ...matchup.rows.map(cellsOf)].map(
    (cells) => `| ${cells.join(' | ')} |`,
  );
  return [
    `# Matchup: ${matchup.attacker} attacks ${matchup.defender}`,
    '',
    'What the defender can do about each attacker move. A flag is a finding to look at, not a verdict.',
    '',
    pointBlankLine(matchup),
    ...thresholdLines(matchup),
    '',
    ...table,
    '',
    '## Flags',
    '',
    ...flagLines(matchupFlags(matchup)),
    '',
    '## Scripts',
    '',
    'Each line is a run from its crafted start state: the gap, the setups and the run-length encoded input frames of the attacker and the defender.',
    '',
    ...matchup.rows.flatMap(scriptLines),
  ].join('\n');
}

/**
 * The flags of every matchup of a roster (pass every ordered pair), the roster forms per
 * attacker and the thresholds, as Markdown.
 */
export function rosterMarkdown(matchups: readonly Matchup[]): string {
  const [first] = matchups;
  return [
    '# Matchup flags',
    '',
    "Each flag is a finding to look at, not a verdict. `pnpm balance matchup <attacker> <defender>` prints a pair's table and the scripts that reproduce its flags.",
    '',
    ...(first ? thresholdLines(first) : []),
    ...matchups.flatMap((matchup) => [
      '',
      `## ${matchup.attacker} attacks ${matchup.defender}`,
      '',
      pointBlankLine(matchup),
      '',
      ...flagLines(matchupFlags(matchup)),
    ]),
    '',
    '## Against the whole roster',
    '',
    ...flagLines(rosterFlags(matchups)),
  ].join('\n');
}
