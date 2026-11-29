import { int32Schema, type SimulationEventEnvelope } from '@mortal-doctrine/sim-core';
import { z } from 'zod';

const frameCount = int32Schema.nonnegative();
const positive = int32Schema.positive();

/**
 * A rectangle relative to the fighter origin (bottom centre of the pushbox, +y up), authored
 * facing right: `x`/`y` are the offsets of its left and bottom edges.
 */
const boxSchema = z
  .strictObject({ x: int32Schema, y: int32Schema, width: positive, height: positive })
  .readonly();
const boxListSchema = z.array(boxSchema).readonly();

/** Boxes in effect on move frames `from..to` (0-based, inclusive). */
const frameRangeSchema = z
  .strictObject({ from: frameCount, to: frameCount, boxes: boxListSchema })
  .readonly();
const frameRangesSchema = z.array(frameRangeSchema).readonly();

const stanceSchema = z.enum(['standing', 'crouching', 'airborne']);

export const moveSchema = z
  .strictObject({
    id: z.string().min(1),
    /** Id of the command definition that starts the move. */
    command: z.string().min(1),
    /** The stance the fighter must be in at the start of the tick. */
    stance: stanceSchema,
    startup: frameCount,
    active: positive,
    recovery: frameCount,
    /** Ranges inside the active window, each with at least one box. */
    hitboxes: frameRangesSchema,
    /** Ranges that replace the default hurtboxes on their frames (empty `boxes` = none). */
    hurtboxes: frameRangesSchema,
  })
  .superRefine((move, ctx) => {
    const total = move.startup + move.active + move.recovery;
    if (!int32Schema.safeParse(total).success) {
      ctx.addIssue({
        code: 'custom',
        path: ['recovery'],
        message: `startup + active + recovery is ${total}, not an int32`,
      });
    }
    const firstActive = move.startup;
    const lastActive = move.startup + move.active - 1;
    for (const key of ['hitboxes', 'hurtboxes'] as const) {
      move[key].forEach((range, index) => {
        const issue = (field: 'from' | 'to' | 'boxes', message: string) =>
          ctx.addIssue({ code: 'custom', path: [key, index, field], message });
        if (range.from > range.to) issue('to', `must be at least from (${range.from})`);
        if (range.to >= total) issue('to', `must be below the move's ${total} frames`);
        const previous = move[key][index - 1];
        if (previous && range.from <= previous.to) {
          issue('from', `must be above the previous range's to (${previous.to})`);
        }
        if (key === 'hurtboxes') return;
        if (range.boxes.length === 0) issue('boxes', 'a hitbox range needs at least one box');
        if (range.from < firstActive) {
          issue('from', `must be inside the active window ${firstActive}..${lastActive}`);
        }
        if (range.to > lastActive) {
          issue('to', `must be inside the active window ${firstActive}..${lastActive}`);
        }
      });
    }
  })
  .readonly();

export const fighterCombatDataSchema = z
  .strictObject({
    /** In priority order: the first matching move starts. Ids are unique. */
    moves: z.array(moveSchema).readonly(),
    /** Default hurtboxes per stance. */
    hurtboxes: z
      .strictObject({
        standing: boxListSchema,
        crouching: boxListSchema,
        airborne: boxListSchema,
      })
      .readonly(),
  })
  .superRefine((data, ctx) => {
    data.moves.forEach((move, index) => {
      if (data.moves.findIndex((other) => other.id === move.id) !== index) {
        ctx.addIssue({
          code: 'custom',
          path: ['moves', index, 'id'],
          message: `duplicate id "${move.id}"`,
        });
      }
    });
  })
  .readonly();

const actionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('neutral') }).readonly(),
  z.strictObject({ kind: z.literal('move'), move: z.string(), frame: frameCount }).readonly(),
]);

const fighterCombatSchema = z
  .strictObject({ data: fighterCombatDataSchema, action: actionSchema })
  .superRefine(({ data, action }, ctx) => {
    if (action.kind !== 'move') return;
    const move = data.moves.find((candidate) => candidate.id === action.move);
    if (!move) {
      ctx.addIssue({
        code: 'custom',
        path: ['action', 'move'],
        message: `unknown move "${action.move}"`,
      });
    } else if (action.frame >= moveFrames(move)) {
      ctx.addIssue({
        code: 'custom',
        path: ['action', 'frame'],
        message: `must be below the move's ${moveFrames(move)} frames`,
      });
    }
  })
  .readonly();

export const combatSliceSchema = z.tuple([fighterCombatSchema, fighterCombatSchema]).readonly();

type Box = z.infer<typeof boxSchema>;
type Stance = z.infer<typeof stanceSchema>;
export type Move = z.infer<typeof moveSchema>;
export type FighterCombatData = z.infer<typeof fighterCombatDataSchema>;
export type CombatAction = z.infer<typeof actionSchema>;
export type CombatSlice = z.infer<typeof combatSliceSchema>;
export type MovePhase = 'startup' | 'active' | 'recovery';

/** No moves and no hurtboxes: what a fighter gets when the `combat` option is omitted. */
export const DEFAULT_FIGHTER_COMBAT_DATA: FighterCombatData = {
  moves: [],
  hurtboxes: { standing: [], crouching: [], airborne: [] },
};

export interface MoveStartEvent extends SimulationEventEnvelope<'move-start'> {
  readonly player: 0 | 1;
  /** The move's `id`. */
  readonly move: string;
}
export interface MoveEndEvent extends SimulationEventEnvelope<'move-end'> {
  readonly player: 0 | 1;
  readonly move: string;
  /** `completed`: the last frame ran. `landed`: an airborne move's fighter touched the ground. */
  readonly reason: 'completed' | 'landed';
}
export type CombatEvent = MoveStartEvent | MoveEndEvent;

/** What combat reads of a fighter (a structural subset of movement's `FighterState`). */
export interface CombatFighter {
  readonly x: number;
  readonly y: number;
  readonly grounded: boolean;
  readonly crouching: boolean;
  readonly facing: 1 | -1;
}
type Fighters = readonly [CombatFighter, CombatFighter];

interface CombatUpdate {
  readonly slice: CombatSlice;
  readonly events: readonly CombatEvent[];
}

const PLAYERS = [0, 1] as const;
const NEUTRAL: CombatAction = { kind: 'neutral' };

/** Total frames of a move: `startup + active + recovery`. */
export function moveFrames(move: Move): number {
  return move.startup + move.active + move.recovery;
}

/** The phase of 0-based move frame `frame`. */
export function movePhase(move: Move, frame: number): MovePhase {
  if (frame < move.startup) return 'startup';
  return frame < move.startup + move.active ? 'active' : 'recovery';
}

function stanceOf(fighter: CombatFighter): Stance {
  if (!fighter.grounded) return 'airborne';
  return fighter.crouching ? 'crouching' : 'standing';
}

/** Both fighters neutral with their combat data. */
export function initialCombat(
  data: readonly [FighterCombatData, FighterCombatData] = [
    DEFAULT_FIGHTER_COMBAT_DATA,
    DEFAULT_FIGHTER_COMBAT_DATA,
  ],
): CombatSlice {
  return [
    { data: data[0], action: NEUTRAL },
    { data: data[1], action: NEUTRAL },
  ];
}

/** The move a fighter is in, or `undefined` when neutral. */
function currentMove(fighter: CombatSlice[number]): Move | undefined {
  const { action } = fighter;
  if (action.kind !== 'move') return undefined;
  return fighter.data.moves.find((move) => move.id === action.move);
}

function replaceActions(
  slice: CombatSlice,
  actions: readonly [CombatAction, CombatAction],
): CombatSlice {
  return [
    { data: slice[0].data, action: actions[0] },
    { data: slice[1].data, action: actions[1] },
  ];
}

/**
 * Phase "combat actions", before movement. Per player: a running move advances one frame and
 * ends (`move-end` `completed`) when it runs out; then a neutral fighter (also one whose move
 * just ended) starts the first move in move-list order whose `command` fired for that player
 * this tick and whose `stance` is the fighter's start-of-tick stance. Pure.
 */
export function updateCombatActions(
  slice: CombatSlice,
  context: {
    readonly frame: number;
    /** Start-of-tick fighters. */
    readonly fighters: Fighters;
    /** This tick's `command` events. */
    readonly commands: readonly { readonly player: 0 | 1; readonly command: string }[];
  },
): CombatUpdate {
  const { frame, fighters, commands } = context;
  const events: CombatEvent[] = [];
  const advance = (player: 0 | 1): CombatAction => {
    const { data } = slice[player];
    let action = slice[player].action;
    const running = currentMove(slice[player]);
    if (action.kind === 'move') {
      const next = action.frame + 1;
      if (running && next < moveFrames(running)) {
        action = { kind: 'move', move: action.move, frame: next };
      } else {
        events.push(
          Object.freeze({
            type: 'move-end',
            frame,
            player,
            move: action.move,
            reason: 'completed',
          }),
        );
        action = NEUTRAL;
      }
    }
    if (action.kind === 'neutral') {
      const stance = stanceOf(fighters[player]);
      const start = data.moves.find(
        (move) =>
          move.stance === stance &&
          commands.some((fired) => fired.player === player && fired.command === move.command),
      );
      if (start) {
        events.push(Object.freeze({ type: 'move-start', frame, player, move: start.id }));
        action = { kind: 'move', move: start.id, frame: 0 };
      }
    }
    return action;
  };
  return { slice: replaceActions(slice, [advance(0), advance(1)]), events };
}

/**
 * Phase "combat landing", after movement: a fighter in an `airborne` move who is grounded at the
 * end of the tick becomes neutral (`move-end` `landed`). Pure.
 */
export function updateCombatLanding(
  slice: CombatSlice,
  context: {
    readonly frame: number;
    /** End-of-tick fighters. */
    readonly fighters: Fighters;
  },
): CombatUpdate {
  const { frame, fighters } = context;
  const events: CombatEvent[] = [];
  const land = (player: 0 | 1): CombatAction => {
    const { action } = slice[player];
    const move = currentMove(slice[player]);
    if (action.kind !== 'move' || move?.stance !== 'airborne' || !fighters[player].grounded) {
      return action;
    }
    events.push(
      Object.freeze({ type: 'move-end', frame, player, move: action.move, reason: 'landed' }),
    );
    return NEUTRAL;
  };
  return { slice: replaceActions(slice, [land(0), land(1)]), events };
}

/** Per fighter: is it in a move (and so not controllable by movement input)? */
export function lockedFighters(slice: CombatSlice): readonly [boolean, boolean] {
  return [slice[0].action.kind === 'move', slice[1].action.kind === 'move'];
}

/** A world-space rectangle: `x` is the left edge, `y` the bottom edge (+y up). */
export interface WorldBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface FighterBoxes {
  readonly hurtboxes: readonly WorldBox[];
  readonly hitboxes: readonly WorldBox[];
}

/**
 * Each fighter's current hurtboxes and active hitboxes in world space, mirrored by facing.
 * In a move: the frame's hitboxes, and the override hurtboxes if a range covers the frame;
 * otherwise the default hurtboxes of the fighter's stance and no hitboxes. Exact: coordinates
 * are sums of int32 values (safe integers, possibly outside int32).
 */
export function combatBoxes(
  slice: CombatSlice,
  fighters: Fighters,
): readonly [FighterBoxes, FighterBoxes] {
  const boxesOf = (player: 0 | 1): FighterBoxes => {
    const fighter = fighters[player];
    const { data, action } = slice[player];
    const toWorld = (box: Box): WorldBox => ({
      x: fighter.facing === 1 ? fighter.x + box.x : fighter.x - box.x - box.width,
      y: fighter.y + box.y,
      width: box.width,
      height: box.height,
    });
    const move = currentMove(slice[player]);
    /** The boxes of the range covering the current move frame, if the fighter is in a move. */
    const boxesAt = (key: 'hitboxes' | 'hurtboxes') =>
      move && action.kind === 'move'
        ? move[key].find((range) => range.from <= action.frame && action.frame <= range.to)?.boxes
        : undefined;
    const hurtboxes = boxesAt('hurtboxes') ?? data.hurtboxes[stanceOf(fighter)];
    const hitboxes = boxesAt('hitboxes') ?? [];
    return { hurtboxes: hurtboxes.map(toWorld), hitboxes: hitboxes.map(toWorld) };
  };
  return [boxesOf(0), boxesOf(1)];
}

/**
 * The one move/command cross-check: every move whose `command` is not among `commandIds`, as
 * `{ player, move, command }` (move-list index and the unknown command id), in player then
 * move-list order.
 */
export function unknownMoveCommands(
  data: readonly [FighterCombatData, FighterCombatData],
  commandIds: readonly string[],
): { readonly player: 0 | 1; readonly move: number; readonly command: string }[] {
  return PLAYERS.flatMap((player) =>
    data[player].moves.flatMap((move, index) =>
      commandIds.includes(move.command) ? [] : [{ player, move: index, command: move.command }],
    ),
  );
}
