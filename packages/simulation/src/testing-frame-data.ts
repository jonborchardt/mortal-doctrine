// Frame data for character tests (re-exported by `./testing`): a move's frame data measured from
// scripted runs, the README table it is written as, and the check of a README against it.
// Character-independent: each character passes its moves, start inputs and start states.
import { combatBoxes, type Move } from '@mortal-doctrine/combat';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import type { SimulationState } from './state';
import { from, hold, idle, run, scripted, type Policy, type Run } from './testing-play';

const { LEFT, UP, DOWN, A3, A4 } = InputBit;

/** The defender's part in a measuring run. */
export type Defence = 'whiff' | 'hit' | 'stand' | 'crouch';

/** What the measurer needs of the character measured. */
export interface FrameDataOptions {
  /** The character's move list: the table's rows, in this order. */
  readonly moves: readonly Move[];
  /** The inputs that start each move from neutral, facing right, the button on the last frame. */
  readonly start: Readonly<Record<string, readonly InputFrame[]>>;
  /**
   * A session in which player 0 can start `id` (the state its conditions need) with `meter`,
   * the two at point blank or, when `far`, out of each other's reach.
   */
  readonly startState: (
    id: string,
    setup: { readonly far: boolean; readonly meter: number },
  ) => SimulationState;
  /**
   * Ticks after the jump input on which each air move's button is pressed to hit a standing
   * defender.
   */
  readonly airPress: Readonly<Record<string, number>>;
  /** Player 1's move whose blockstun the guard cancels start out of. */
  readonly blockedMove: string;
  /** The Reference of a move whose startup is its projectile's spawn; absent: no text. */
  readonly projectileText?: string;
  /** The Reference of a mid that passes over a crouching defender; absent: no text. */
  readonly crouchPassText?: string;
}

/** A measured value: a number of frames, or `undefined` where the move has none. */
export interface FrameData {
  readonly move: string;
  readonly startup: number | undefined;
  /** `'landing'`: the hitbox is out until he lands. */
  readonly active: number | 'landing' | undefined;
  /** `'landing'`: the move ends when he lands. */
  readonly recovery: number | 'landing' | undefined;
  readonly total: number | undefined;
  /** `'KD'`: the hit knocks down (or launches into a knockdown). */
  readonly onHit: number | 'KD' | undefined;
  readonly onBlock: number | 'unblockable' | undefined;
  /** One entry per hit. */
  readonly damage: readonly number[];
  readonly level: 'high' | 'mid' | 'low' | 'throw' | undefined;
  readonly reference: string;
}

const isGuardCancel = (id: string) => id.startsWith('guard-cancel');
const LONG = 200;

const moveIn = (moves: readonly Move[], id: string): Move => {
  const move = moves.find((entry) => entry.id === id);
  if (!move) throw new Error(`no move "${id}"`);
  return move;
};

/**
 * One measuring run of `id` by player 0 from its start state (100 `meter`). `whiff`: the defender
 * is out of reach. Otherwise it stands at point blank and does nothing (`hit`), holds a standing
 * guard (`stand`) or a crouching one (`crouch`) from the tick the move starts. The guard cancels
 * start out of a blocked `blockedMove` of player 1, with 50 `meter`: at once (`hit`: it is still
 * recovering) or late in the blockstun (`stand`, `crouch`: it has recovered and guards).
 */
export function measuringRun(id: string, defence: Defence, options: FrameDataOptions): Run {
  const { start, startState, airPress } = options;
  const back = defence === 'crouch' ? DOWN | LEFT : LEFT;
  if (isGuardCancel(id)) {
    const low: InputFrame = id === 'guard-cancel-low' ? DOWN : 0;
    const late = defence === 'stand' || defence === 'crouch';
    const press = late ? 14 : 6;
    const blocked = start[options.blockedMove];
    if (!blocked) throw new Error(`no start inputs for "${options.blockedMove}"`);
    return run(
      startState(id, { far: false, meter: 50 }),
      scripted(hold(0, press - 1, low | LEFT), { [press]: low | A3 | A4 }),
      scripted(from(0, blocked), late ? hold(17, LONG, back) : {}),
      80,
    );
  }
  const air = moveIn(options.moves, id).stance === 'airborne';
  const whiff = defence === 'whiff';
  const frames =
    air && !whiff
      ? [UP, ...Array<InputFrame>((airPress[id] ?? 1) - 1).fill(0), start[id]?.[1] ?? 0]
      : start[id];
  if (!frames) throw new Error(`no start inputs for "${id}"`);
  const defender: Policy =
    whiff || defence === 'hit' ? idle : scripted(hold(frames.length - 1, LONG, back));
  return run(startState(id, { far: whiff, meter: 100 }), scripted(from(0, frames)), defender, LONG);
}

/** The frame of the first event matching `where`, from tick `after` on. */
function frameOf(
  { events }: Run,
  after: number,
  where: (event: Run['events'][number]) => boolean,
): number | undefined {
  return events.find((event) => event.frame >= after && where(event))?.frame;
}

/** `id`'s start tick in `result`. */
function startOf(result: Run, id: string): number {
  const frame = frameOf(
    result,
    0,
    (e) => e.type === 'move-start' && e.player === 0 && e.move === id,
  );
  if (frame === undefined) throw new Error(`"${id}" did not start`);
  return frame;
}

/** Player 0's advantage: the tick player 1's last stun ends minus the tick `id` ends. */
function advantage(result: Run, id: string): number | undefined {
  const start = startOf(result, id);
  const end = frameOf(
    result,
    start,
    (e) => e.type === 'move-end' && e.player === 0 && e.move === id,
  );
  const free = result.events.findLast(
    (e) => e.frame >= start && e.type === 'stun-end' && e.player === 1,
  )?.frame;
  return end === undefined || free === undefined ? undefined : free - end;
}

const blocked = (result: Run, id: string) =>
  result.events.some((e) => e.type === 'block' && e.attacker === 0 && e.move === id);

/** `id`'s frame data, from its measuring runs. */
export function measure(id: string, options: FrameDataOptions): FrameData {
  const move = moveIn(options.moves, id);
  const air = move.stance === 'airborne';
  // The shape: the move frames on which a hitbox or the throw box is out, in a run the move
  // completes in (a guard cancel cannot start from neutral, so its hit run is used).
  const shape = measuringRun(id, isGuardCancel(id) ? 'hit' : 'whiff', options);
  const out: number[] = [];
  let last = 0;
  for (const state of shape.states) {
    const { action } = state.combat[0];
    if (action.kind !== 'move' || action.move !== id) continue;
    last = action.frame;
    const boxes = combatBoxes(state.combat, state.fighters)[0];
    if (boxes.hitboxes.length > 0 || boxes.throw) out.push(action.frame);
  }
  const landed = shape.events.some(
    (e) => e.type === 'move-end' && e.player === 0 && e.move === id && e.reason === 'landed',
  );
  const spawn = frameOf(shape, 0, (e) => e.type === 'projectile-spawn' && e.player === 0);
  const startup = spawn !== undefined ? spawn - startOf(shape, id) : out[0];
  const span = out.length > 0 ? (out.at(-1) ?? 0) - (out[0] ?? 0) + 1 : undefined;
  const total = landed ? undefined : last + 1;

  const hit = measuringRun(id, 'hit', options);
  const stand = measuringRun(id, 'stand', options);
  const crouch = measuringRun(id, 'crouch', options);
  const start = startOf(hit, id);
  const guards = [blocked(stand, id), blocked(crouch, id)] as const;
  const crouchHit = crouch.events.some(
    (e) => e.type === 'hit' && e.attacker === 0 && e.move === id,
  );
  const thrown = hit.events.some((e) => e.type === 'throw' && e.attacker === 0);
  const down = hit.events.some(
    (e) =>
      e.type === 'stun-start' &&
      e.player === 1 &&
      e.frame >= start &&
      (e.kind === 'down' || e.kind === 'falling' || e.kind === 'thrown'),
  );
  const striking = out.length > 0 || spawn !== undefined;
  const passesOver = guards[0] && !guards[1] && !crouchHit;
  return {
    move: id,
    startup,
    active: landed && out.at(-1) === last ? 'landing' : span,
    recovery: landed
      ? 'landing'
      : startup === undefined || total === undefined
        ? undefined
        : total - startup - (span ?? 0),
    total,
    onHit: air || !striking ? undefined : down ? 'KD' : advantage(hit, id),
    onBlock:
      air || !striking
        ? undefined
        : thrown
          ? 'unblockable'
          : advantage(guards[0] ? stand : crouch, id),
    damage: hit.events.flatMap((e) =>
      e.type === 'hit' && e.attacker === 0 && e.frame >= start ? [e.damage] : [],
    ),
    level: thrown
      ? 'throw'
      : guards[0]
        ? crouchHit
          ? 'high'
          : 'mid'
        : guards[1]
          ? 'low'
          : undefined,
    reference: isGuardCancel(id)
      ? `out of a blocked \`${options.blockedMove}\``
      : air
        ? `neutral jump; the hit: the button ${options.airPress[id]} ticks after the jump`
        : spawn !== undefined
          ? (options.projectileText ?? '')
          : !striking
            ? 'no hitbox'
            : passesOver
              ? (options.crouchPassText ?? '')
              : '',
  };
}

/** The measured rows of every move, in move-list order. */
export const measureAll = (options: FrameDataOptions): FrameData[] =>
  options.moves.map(({ id }) => measure(id, options));

export const HEADER = [
  'Move',
  'Startup',
  'Active',
  'Recovery',
  'Total',
  'On hit',
  'On block',
  'Damage',
  'Level',
  'Reference',
] as const;

const signed = (value: number | string | undefined): string =>
  value === undefined ? '-' : typeof value === 'number' && value > 0 ? `+${value}` : `${value}`;
const plain = (value: number | string | undefined): string =>
  value === undefined ? '-' : `${value}`;

/** One row's cells, in `HEADER` order. */
export const cells = (row: FrameData): string[] => [
  `\`${row.move}\``,
  plain(row.startup),
  plain(row.active),
  plain(row.recovery),
  plain(row.total),
  signed(row.onHit),
  signed(row.onBlock),
  row.damage.length > 0 ? row.damage.join(' + ') : '0',
  plain(row.level),
  row.reference === '' ? 'point blank' : row.reference,
];

/** The frame-data table as Markdown, unpadded: Prettier aligns the README's columns. */
export const frameDataTable = (rows: readonly FrameData[]): string =>
  [[...HEADER], HEADER.map(() => '---'), ...rows.map(cells)]
    .map((row) => `| ${row.join(' | ')} |`)
    .join('\n');

/** The cells of a Markdown table's rows, without its delimiter row. */
const tableCells = (markdown: string): string[][] =>
  markdown
    .trim()
    .split('\n')
    .filter((line) => !/^\|[\s|-]+\|$/.test(line.trim()))
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );

/** A README's frame-data table set against the measured rows. */
export interface FrameDataComparison {
  /** The cells of the table between the README's `frame-data` markers, header row first. */
  readonly readme: readonly (readonly string[])[];
  /** The measured rows' cells, header row first. */
  readonly measured: readonly (readonly string[])[];
  /** Whether the two are the same. */
  readonly matches: boolean;
  /** The measured table as Markdown, to paste between the markers. */
  readonly table: string;
}

/**
 * Compares the table between `<!-- frame-data:start -->` and `<!-- frame-data:end -->` in
 * `readme` with the measured `rows`, cell by cell (padding aside).
 */
export function compareFrameDataTable(
  readme: string,
  rows: readonly FrameData[],
): FrameDataComparison {
  const [, table] = /<!-- frame-data:start -->([\s\S]*?)<!-- frame-data:end -->/.exec(readme) ?? [];
  const found = tableCells(table ?? '');
  const measured = [[...HEADER], ...rows.map(cells)];
  return {
    readme: found,
    measured,
    matches: JSON.stringify(found) === JSON.stringify(measured),
    table: frameDataTable(rows),
  };
}
