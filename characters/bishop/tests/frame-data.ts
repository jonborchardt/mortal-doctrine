// Measures a move's frame data from scripted runs: the README's frame-data table is this output.
import { combatBoxes } from '@mortal-doctrine/combat';
import type { InputFrame } from '@mortal-doctrine/sim-core';
import type { Policy } from '../src/testing';
import {
  A1,
  A3,
  A4,
  DOWN,
  from,
  hold,
  idle,
  LEFT,
  modeOf,
  moveById,
  MOVES,
  POINT_BLANK,
  run,
  scripted,
  session,
  START,
  UP,
  type Run,
} from './harness';

/** The defender's part in a measuring run. */
type Defence = 'whiff' | 'hit' | 'stand' | 'crouch';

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

/** Ticks after the jump input on which each air move's button is pressed to hit a standing defender. */
const AIR_PRESS: Readonly<Record<string, number>> = {
  'air-knee': 26,
  'air-kick': 23,
  'air-stomp': 20,
};

const guardCancel = (id: string) => id.startsWith('guard-cancel');
const LONG = 200;

/**
 * One measuring run of `id` by player 0 from its design start state. `whiff`: the defender is
 * out of reach. Otherwise it stands at point blank and does nothing (`hit`), holds a standing
 * guard (`stand`) or a crouching one (`crouch`) from the tick the move starts. The guard cancels
 * start out of a blocked `open-hand` of player 1: at once (`hit`: it is still recovering) or
 * late in the blockstun (`stand`, `crouch`: it has recovered and guards).
 */
export function measuringRun(id: string, defence: Defence): Run {
  const back = defence === 'crouch' ? DOWN | LEFT : LEFT;
  if (guardCancel(id)) {
    const low: InputFrame = id === 'guard-cancel-low' ? DOWN : 0;
    const late = defence === 'stand' || defence === 'crouch';
    const press = late ? 14 : 6;
    return run(
      session({ meter: [50, 0] }),
      scripted(hold(0, press - 1, low | LEFT), { [press]: low | A3 | A4 }),
      scripted({ 0: A1 }, late ? hold(17, LONG, back) : {}),
      80,
    );
  }
  const air = moveById(id).stance === 'airborne';
  const whiff = defence === 'whiff';
  const frames =
    air && !whiff
      ? [UP, ...Array<InputFrame>((AIR_PRESS[id] ?? 1) - 1).fill(0), START[id]?.[1] ?? 0]
      : START[id];
  if (!frames) throw new Error(`no start inputs for "${id}"`);
  const defender: Policy =
    whiff || defence === 'hit' ? idle : scripted(hold(frames.length - 1, LONG, back));
  return run(
    session({
      gap: whiff ? 40_000 : POINT_BLANK,
      testament: [modeOf(id) ?? 'new', 'new'],
      meter: [100, 0],
    }),
    scripted(from(0, frames)),
    defender,
    LONG,
  );
}

/** The frame of the first event of `type` matching `where`, from tick `after` on. */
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

/** Player 0's advantage: the tick player 1's stun ends minus the tick `id` ends. */
function advantage(result: Run, id: string): number | undefined {
  const start = startOf(result, id);
  const end = frameOf(
    result,
    start,
    (e) => e.type === 'move-end' && e.player === 0 && e.move === id,
  );
  const free = frameOf(result, start, (e) => e.type === 'stun-end' && e.player === 1);
  return end === undefined || free === undefined ? undefined : free - end;
}

const blocked = (result: Run, id: string) =>
  result.events.some((e) => e.type === 'block' && e.attacker === 0 && e.move === id);

export function measure(id: string): FrameData {
  const move = moveById(id);
  const air = move.stance === 'airborne';
  // The shape: the move frames on which a hitbox or the throw box is out, in a run the move
  // completes in (a guard cancel cannot start from neutral, so its hit run is used).
  const shape = measuringRun(id, guardCancel(id) ? 'hit' : 'whiff');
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

  const hit = measuringRun(id, 'hit');
  const stand = measuringRun(id, 'stand');
  const crouch = measuringRun(id, 'crouch');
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
    reference: guardCancel(id)
      ? 'out of a blocked `open-hand`'
      : air
        ? `neutral jump; the hit: the button ${AIR_PRESS[id]} ticks after the jump`
        : spawn !== undefined
          ? 'the purse, at point blank'
          : !striking
            ? 'no hitbox'
            : guards[0] && !guards[1] && !crouchHit
              ? 'point blank; it passes over a crouching defender'
              : '',
  };
}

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

/** The measured rows of every move, in move-list order. */
export const measureAll = (): FrameData[] => MOVES.map(({ id }) => measure(id));

/** The frame-data table as Markdown, the columns padded as Prettier pads them. */
export function frameDataTable(rows: readonly FrameData[]): string {
  const table = [[...HEADER], ...rows.map(cells)];
  const widths = HEADER.map((_, column) =>
    Math.max(3, ...table.map((row) => row[column]?.length ?? 0)),
  );
  const line = (row: readonly string[]) =>
    `| ${row.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join(' | ')} |`;
  const [head = [], ...body] = table;
  return [line(head), line(widths.map((width) => '-'.repeat(width))), ...body.map(line)].join('\n');
}
