// The combo explorer's flags and its Markdown. A flag points a person at a start situation and
// the route behind it; none is a verdict, and a search stopped on its budget reports the best it
// found, not the best there is. Character-independent.
import type { ComboReport, ComboRoute, Situation, SituationResult } from './combos';

export type ComboFlagKind = 'health-bar' | 'possible-loop' | 'meter-never-worth-it' | 'one-starter';

/** A finding about one start situation. */
export interface ComboFlag {
  readonly kind: ComboFlagKind;
  readonly situation: Situation;
  /** The finding, in words. */
  readonly text: string;
  /** The route it rests on, when it rests on one reported route. */
  readonly route: ComboRoute | null;
}

const percent = (share: number): string => `${Math.round(share * 100)}%`;
const route = ({ moves }: { readonly moves: readonly string[] }): string =>
  moves.map((move) => `\`${move}\``).join(' > ');

/** A situation in words: starter, named-state start, `meter`, position, defender, hit. */
const situationLabel = (situation: Situation): string =>
  [
    `\`${situation.starter}\``,
    situation.named,
    `${situation.meter} meter`,
    situation.position,
    situation.stance,
    situation.hit === 'counter' ? 'counter-hit' : 'hit',
  ].join(' · ');

type Searched = SituationResult & { readonly search: NonNullable<SituationResult['search']> };
const searched = (report: ComboReport): Searched[] =>
  report.situations.filter((result): result is Searched => result.search !== null);

/**
 * The flags of a report, in situation order, the one-starter flags last. *Health-bar route*: the
 * best meterless route deals more than `healthBarShare` of the defender's health, or the best
 * route more than `healthBarMeterShare`. *Possible loop*: the search's `loop`. *Meter never worth
 * it*: starting with `meter`, no route spending some beats the meterless best by more than
 * `meterWorthShare` of health (not judged when every route spends). *One starter*: among the
 * searched situations equal but for the starter, one starter's best route deals more than
 * `oneStarterRatio` times every other's (not computed for a run of one starter).
 */
export function comboFlags(report: ComboReport): ComboFlag[] {
  const { maxHealth, thresholds } = report;
  const flags: ComboFlag[] = [];
  for (const { situation, search } of searched(report)) {
    const label = situationLabel(situation);
    const [best] = search.routes;
    const { meterless } = search;
    if (meterless && meterless.damage > thresholds.healthBarShare * maxHealth) {
      flags.push({
        kind: 'health-bar',
        situation,
        text: `${label}: ${route(meterless)} deals ${meterless.damage} (${percent(meterless.share)} of the defender's health) spending no meter, over ${percent(thresholds.healthBarShare)}.`,
        route: meterless,
      });
    } else if (best && best.damage > thresholds.healthBarMeterShare * maxHealth) {
      flags.push({
        kind: 'health-bar',
        situation,
        text: `${label}: ${route(best)} deals ${best.damage} (${percent(best.share)} of the defender's health) spending ${best.meterSpent} meter, over ${percent(thresholds.healthBarMeterShare)}.`,
        route: best,
      });
    }
    if (search.loop) {
      const { moves, kind } = search.loop;
      const why = {
        revisit:
          'comes back to a state equal to an earlier one of the route apart from health and the combo counter',
        depth: `is still going after ${thresholds.depthCap} moves after the starter (the depth cap)`,
        cap: 'is still going when its roll reaches the tick cap',
      }[kind];
      flags.push({
        kind: 'possible-loop',
        situation,
        text: `${label}: ${route({ moves })} ${why}.`,
        route: null,
      });
    }
    const free = search.bests.find(({ spent }) => spent === 0)?.damage;
    const costed = search.bests.filter(({ spent }) => spent > 0).map(({ damage }) => damage);
    const gain = costed.length > 0 && free !== undefined ? Math.max(...costed) - free : null;
    if (
      situation.meter > 0 &&
      free !== undefined &&
      (gain === null || gain <= thresholds.meterWorthShare * maxHealth)
    ) {
      flags.push({
        kind: 'meter-never-worth-it',
        situation,
        text: `${label}: ${
          gain === null
            ? `no route spends meter; the meterless best deals ${free}`
            : `the best route spending meter deals ${free + gain}, ${gain < 0 ? `${-gain} less` : `${gain} more`} than the meterless best (${free})`
        }: meter buys no more than ${percent(thresholds.meterWorthShare)} of the defender's health.`,
        route: null,
      });
    }
  }
  if (report.starters.length < 2) return flags;
  const groups = new Map<string, Searched[]>();
  for (const result of searched(report)) {
    const key = JSON.stringify({ ...result.situation, starter: null });
    groups.set(key, [...(groups.get(key) ?? []), result]);
  }
  for (const group of groups.values()) {
    const damage = (result: Searched) => result.search.routes[0]?.damage ?? 0;
    const [top, ...others] = [...group].sort((a, b) => damage(b) - damage(a));
    if (!top || others.length === 0) continue;
    if (others.every((other) => damage(top) > thresholds.oneStarterRatio * damage(other))) {
      flags.push({
        kind: 'one-starter',
        situation: top.situation,
        text: `${situationLabel(top.situation)}: its best route (${damage(top)}) deals more than ${thresholds.oneStarterRatio} times every other starter's (${others
          .map((other) => `\`${other.situation.starter}\` ${damage(other)}`)
          .join(', ')}).`,
        route: top.search.routes[0] ?? null,
      });
    }
  }
  return flags;
}

/** The start rules, in the words every report prints. */
const START_RULES: readonly string[] = [
  "**Prelude.** Every start is reached with inputs from the session's initial state, the attacker as player 0; only the attacker's `meter` above 0 and a non-default named state are crafted, before tick 0. The defender inputs nothing from the tick after the first `hit`.",
  "**Spacing.** The attacker holds forward until the gap stops shrinking (point blank), then plays the starter's start inputs. If it does not connect, it first walks back the fewest ticks (up to the cap) at which it does.",
  '**Cornered.** Before that, the defender holds back until its x stops changing.',
  '**Crouching.** The defender holds down until the tick of the first `hit`.',
  '**Airborne.** The defender neutral-jumps (up for one tick); the starter starts on the earliest tick, counted from the jump input, at which its first `hit` finds the defender off the ground.',
  "**Counter-hit.** The defender starts its move of the situation's stance with the longest startup (having start inputs, no `cost`, `requires` or `fromStun`; ties by move-list order), on the latest tick for which the starter's first `hit` has `counter: true` and the defender lands nothing.",
  'A situation that cannot be built, or whose starter does not connect, is listed with the reason and not searched.',
];

/** The known limits, in the words every report prints. */
const KNOWN_LIMITS: readonly string[] = [
  'No walking, dashing or jumping between hits: routes that need a step forward are not found.',
  'The defender does nothing: no throw tech mid-route, no combo escape, no guard cancel. Resets (letting the combo end on purpose and hitting again) are outside the search.',
  'Against one defender at a time: hurtbox differences between defenders need one run per defender.',
];

const routeCells = (entry: ComboRoute, index: number): string[] => {
  const { ending } = entry;
  const free =
    ending.free === null
      ? 'not free within the cap'
      : ending.free === 'both'
        ? 'both free together'
        : `${ending.free} free first by ${ending.by}`;
  return [
    `${index + 1}`,
    route(entry),
    `${entry.hits}`,
    `${entry.damage}`,
    percent(entry.share),
    `${entry.meterSpent} / ${entry.meterGained}`,
    `${entry.ticks}`,
    `${ending.knockdown ? 'knockdown; ' : ''}${free}; distance ${ending.distance}${ending.cornered ? '; cornered' : ''}`,
    entry.kind,
  ];
};

const ROUTE_HEADER = [
  '#',
  'Route',
  'Hits',
  'Damage',
  'Share',
  'Meter spent / gained',
  'Ticks',
  'Ending',
  'Kind',
] as const;

const table = (header: readonly string[], rows: readonly (readonly string[])[]): string[] =>
  [header, header.map(() => '---'), ...rows].map((cells) => `| ${cells.join(' | ')} |`);

const yesNo = (value: boolean) => (value ? 'yes' : 'no');

function situationLines({ situation, search }: Searched): string[] {
  const { start, routes, extra, stopped } = search;
  const how = [
    `first \`hit\` on tick ${start.tick}`,
    `walked back ${start.walkBack}`,
    ...(situation.stance === 'airborne'
      ? [`started ${start.delay} ticks after the jump input`]
      : []),
    ...(start.counterMove === null
      ? []
      : [`the defender's \`${start.counterMove}\` pressed on tick ${start.counterPress}`]),
  ].join(', ');
  return [
    `### ${situationLabel(situation)}`,
    '',
    `- Start: ${how}.`,
    `- Search: ${search.steps} steps, ${search.nodes} nodes; stopped on budget: ${yesNo(stopped.budget)}; depth cap reached: ${yesNo(stopped.depth)}.`,
    ...(extra.length === 0
      ? []
      : [
          `- Damage each extra 25 meter buys over the meterless best: ${extra
            .map(({ meter, damage }) => `${meter}: ${damage === null ? '-' : `+${damage}`}`)
            .join(', ')}.`,
        ]),
    '',
    ...(routes.length === 0 ? ['No route.'] : table(ROUTE_HEADER, routes.map(routeCells))),
    '',
    ...routes.map(
      (entry, index) =>
        `- ${index + 1}: \`${JSON.stringify({ setups: entry.setups, inputs: entry.inputs })}\``,
    ),
    '',
  ];
}

/** The best route of each `meter` level, one row per group of situations equal but for it. */
function meterTable(report: ComboReport): string[] {
  const levels = [...new Set(report.situations.map(({ situation }) => situation.meter))];
  const rows = new Map<string, string[]>();
  for (const { situation, search } of report.situations) {
    const key = JSON.stringify({ ...situation, meter: null });
    let row = rows.get(key);
    if (!row) {
      row = [
        `\`${situation.starter}\``,
        situation.named,
        situation.position,
        situation.stance,
        situation.hit,
        ...levels.map(() => '-'),
      ];
      rows.set(key, row);
    }
    const best = search?.routes[0];
    if (best) row[5 + levels.indexOf(situation.meter)] = `${route(best)} (${best.damage})`;
  }
  const filled = [...rows.values()].filter((row) => row.slice(5).some((cell) => cell !== '-'));
  return filled.length === 0
    ? ['None.']
    : table(
        [
          'Starter',
          'Start',
          'Position',
          'Defender',
          'Hit',
          ...levels.map((level) => `${level} meter`),
        ],
        filled,
      );
}

/**
 * The report as Markdown: the search bounds, the thresholds, the start rules, the known limits,
 * the flags, the best route at each `meter` level, every searched situation with its routes and
 * their input scripts, and the situations not searched with why. Byte-identical for the same
 * report.
 */
export function comboMarkdown(report: ComboReport): string {
  const { thresholds } = report;
  const flags = comboFlags(report);
  const unbuilt = report.situations.filter(({ unbuilt: why }) => why !== null);
  return [
    `# Combo explorer: ${report.attacker} attacks ${report.defender}`,
    '',
    'Routes found by a bounded search through the simulation with real inputs. A flag is a finding to look at, not a verdict; a search stopped on its budget reports the best it found, not the best there is.',
    '',
    '## Search',
    '',
    `- Budget: ${thresholds.budget} steps per situation; depth cap: ${thresholds.depthCap} moves after the starter; walk back cap: ${thresholds.walkBackCap} ticks`,
    `- Timing: a cancel at the first and last tick of its window; a link on ${thresholds.timing === 'all' ? 'every tick the attacker is free' : 'the first tick the attacker is free'}`,
    `- Routes reported per situation: ${thresholds.top}, one per sequence of moves`,
    `- Defender health: ${report.maxHealth}`,
    '',
    '## Thresholds',
    '',
    `- Health-bar route: over ${percent(thresholds.healthBarShare)} of the defender's health spending no meter, or over ${percent(thresholds.healthBarMeterShare)} spending any`,
    '- Possible loop: a route comes back to a state equal apart from health and the combo counter, or is still going at the depth cap',
    `- Meter never worth it: starting with meter, no route spending it beats the meterless best by more than ${percent(thresholds.meterWorthShare)} of the defender's health`,
    `- One starter: among situations equal but for the starter, one starter's best route deals more than ${thresholds.oneStarterRatio} times every other's`,
    '',
    '## Start rules',
    '',
    ...START_RULES.map((rule) => `- ${rule}`),
    '',
    '## Known limits',
    '',
    ...KNOWN_LIMITS.map((limit) => `- ${limit}`),
    '',
    '## Flags',
    '',
    ...(flags.length === 0 ? ['None.'] : flags.map(({ kind, text }) => `- **${kind}**: ${text}`)),
    '',
    '## Best route at each meter level',
    '',
    ...meterTable(report),
    '',
    '## Situations',
    '',
    "Each route's line is its script: the attacker's setup and both players' run-length encoded frames from tick 0 (`playRoute`; a `replay` route also as a `Replay`, `routeReplay`).",
    '',
    ...searched(report).flatMap(situationLines),
    '## Not searched',
    '',
    ...(unbuilt.length === 0
      ? ['None.']
      : unbuilt.map(({ situation, unbuilt: why }) => `- ${situationLabel(situation)}: ${why}.`)),
  ].join('\n');
}
