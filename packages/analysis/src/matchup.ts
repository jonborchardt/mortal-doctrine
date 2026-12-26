// The matchup matrix (M5.04): for every move of an attacker against a defender, what the
// defender can do about it on block, with its guard cancel, on hit, on whiff and against a tick
// throw. Every cell is a short simulation through `step` with input frames only, from a crafted
// start state, and every reported punish, link and row carries the input script that reproduces
// it. Character-independent: the caller supplies each fighter's start inputs and crafted start
// states, and the session. The flags and the Markdown are in `./matchup-report`.
import { moveFrames, type CombatAction, type Move } from '@mortal-doctrine/combat';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  deserializeState,
  serializeState,
  step,
  type InitialStateOptions,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { ERROR_PRESETS } from './error';

const { LEFT, RIGHT, DOWN } = InputBit;

/**
 * Ticks after a whiffed move's start before the defender reacts to it. 12: the `strong` error
 * preset's reaction, the same stand-in for a good player the tournament uses by default.
 */
export const DEFAULT_REACTION_FRAMES = ERROR_PRESETS.strong.reactionFrames;

/**
 * "Always punished" asks for a punisher that deals at least this share of the attacker's
 * `maxHealth`. 0.2: a fifth of a round is more than any single poke gives away, so only a move
 * that hands over a heavy punish every time it is blocked is listed as too risky to use.
 */
export const PUNISH_DAMAGE_SHARE = 0.2;

/**
 * The step of the range search, in sub-units of distance between the fighters' x: the furthest
 * connecting range is known to this much. 500: a small fraction of a pushbox width and about
 * what a walk covers in a tick, so a finer step would not change which moves reach.
 */
export const RANGE_STEP = 500;

/**
 * The most ticks one cell's run is played for. 200: a blocked or whiffed move, the answer's
 * startup and its hit all fit well inside it, and a run that is still going by then (a long
 * knockdown) is cut rather than followed.
 */
export const CELL_TICK_CAP = 200;

export type GuardHeight = 'standing' | 'crouching';

/** What a crafted start state changes of one fighter of the session's initial state. */
export interface FighterSetup {
  /** Named state by id: a counter's value, a mode's index in its `values`. */
  readonly state?: Readonly<Record<string, number>>;
  /** The timers of the timed modes away from their default. */
  readonly stateTimers?: Readonly<Record<string, number>>;
  /** Resource amounts by id. */
  readonly resources?: Readonly<Record<string, number>>;
  /** The action it starts in, for a move that starts out of a stun. Absent: neutral. */
  readonly action?: CombatAction;
  /** Absent: standing. */
  readonly crouching?: boolean;
}

/** What the matrix needs of a fighter: per move, how it starts and what it starts from. */
export interface MatchupFighter {
  readonly character: string;
  /**
   * The inputs that start each move, facing right, the button on the last frame. A move without
   * an entry is left out of the matrix (as a row and as an answer).
   */
  readonly start: Readonly<Record<string, readonly InputFrame[]>>;
  /** The crafted start state `move` starts from. */
  readonly setup: (move: string) => FighterSetup;
}

export interface MatchupOptions {
  readonly attacker: MatchupFighter;
  readonly defender: MatchupFighter;
  /** The session of two characters (player 0's, player 1's), as the tournament's; free play. */
  readonly session: (characters: readonly [string, string]) => InitialStateOptions;
  /** The attacker's moves computed, by id. Absent: all with start inputs. */
  readonly moves?: readonly string[];
  /** The attacker's player: 0 (on the left) or 1. Absent: 0. */
  readonly side?: 0 | 1;
  /** `DEFAULT_REACTION_FRAMES` when absent. */
  readonly reactionFrames?: number;
}

/**
 * A run from its crafted start state: `replayScript` plays it. `setups` and `inputs` are the
 * attacker's, then the defender's; the inputs are the frames as played (not mirrored again),
 * run-length encoded: `frame` or `framexcount`, separated by spaces.
 */
export interface Script {
  readonly side: 0 | 1;
  readonly gap: number;
  readonly setups: readonly [FighterSetup, FighterSetup];
  readonly inputs: readonly [string, string];
}

/** A defender move that hit: its first `hit` event, and the run's hit damage in `total`. */
export interface Punish {
  readonly move: string;
  readonly frame: number;
  readonly damage: number;
  readonly total: number;
  readonly script: Script;
}

export interface BlockedCell {
  readonly gap: number;
  /** The guard that blocks the move (standing when both do). */
  readonly guard: GuardHeight;
  /** The defender's first actionable tick minus the attacker's: positive, the attacker is first. */
  readonly advantage: number | null;
  /** The defender moves that hit, in move-list order. */
  readonly punishers: readonly Punish[];
  /** The punisher whose hit is earliest, and the one whose run deals the most. */
  readonly fastest: string | null;
  readonly mostDamaging: string | null;
  /** The blocked move with nothing after it. */
  readonly script: Script;
}

export interface GuardCancelRow {
  /** The attacker's cancel out of the blocked move; `null`: it guards instead. */
  readonly followUp: string | null;
  /**
   * `loses` also when the follow-up hits before the guard cancel has a tick to start on. `null`:
   * the follow-up cannot start from the crafted state, so the row was not played.
   */
  readonly outcome: 'beats' | 'trades' | 'loses' | null;
  readonly script: Script | null;
}

export interface GuardCancelCell {
  /** The defender's guard cancel, and the guard it comes out of. */
  readonly move: string;
  readonly guard: GuardHeight;
  readonly rows: readonly GuardCancelRow[];
}

export interface Link {
  readonly move: string;
  readonly frame: number;
  readonly damage: number;
  readonly script: Script;
}

export interface OnHitCell {
  readonly gap: number;
  /** As `BlockedCell.advantage`; `null` when a fighter is not actionable again inside the cap. */
  readonly advantage: number | null;
  readonly knockdown: boolean;
  readonly damage: number;
  /** The attacker moves that, started on its first actionable tick, hit inside the same combo. */
  readonly links: readonly Link[];
  readonly script: Script;
}

export interface WhiffCell {
  readonly gap: number;
  /** Each defender move that hits, with the fewest ticks walked forward before it. */
  readonly punishers: readonly (Punish & { readonly walk: number })[];
  /** The whiffed move with the defender standing still. */
  readonly script: Script;
}

export interface ThrowCell {
  /** The attacker's throw. */
  readonly move: string;
  /**
   * Ticks after the attacker's first actionable tick on which the throw is started: 0, or, for a
   * tick throw, the fewest that let it connect once the defender's throw protection is over.
   */
  readonly delay: number;
  readonly reaches: boolean;
  /** The defender's throw input on the first tick it is thrown breaks it. */
  readonly techable: boolean;
  readonly script: Script;
}

export interface MatchupRow {
  readonly move: string;
  /** The largest gap on the range step at which it connects, and the next step. */
  readonly furthest: number | null;
  readonly outside: number | null;
  readonly blocked: {
    readonly pointBlank: BlockedCell | null;
    readonly furthest: BlockedCell | null;
  };
  readonly guardCancel: GuardCancelCell | null;
  readonly onHit: OnHitCell | null;
  readonly whiff: WhiffCell | null;
  /** The attacker's throw on its first actionable tick after the move is blocked at point blank. */
  readonly tickThrow: ThrowCell | null;
  /** For a throw: the move itself at point blank. */
  readonly throw: ThrowCell | null;
  /**
   * Present when, after the move is blocked at point blank, the attacker's fastest move started
   * on its first actionable tick hits and is not hit against each of the defender's `answers`.
   */
  readonly freePressure: {
    readonly move: string;
    readonly answers: number;
    readonly script: Script;
  } | null;
}

/** Plain JSON data. */
export interface Matchup {
  readonly attacker: string;
  readonly defender: string;
  readonly side: 0 | 1;
  /** The gap at which the two standing pushboxes touch. */
  readonly pointBlank: number;
  /** The attacker's `maxHealth`. */
  readonly maxHealth: number;
  readonly thresholds: {
    readonly reactionFrames: number;
    readonly punishDamageShare: number;
    readonly rangeStep: number;
    readonly tickCap: number;
  };
  readonly rows: readonly MatchupRow[];
}

/** 0: the attacker; 1: the defender. */
type Role = 0 | 1;
/** One fighter's input for the tick about to run, written facing right. */
type Play = (state: SimulationState) => InputFrame;
type Stop = (state: SimulationState, events: readonly SimulationEvent[]) => boolean;

/** A run and what it was played with, so that another run can share its first ticks. */
interface Trace {
  readonly gap: number;
  readonly setups: readonly [FighterSetup, FighterSetup];
  readonly plays: readonly [Play, Play];
  /** `states[t]`: the state before tick `t`. */
  readonly states: readonly SimulationState[];
  /** Per tick, the attacker's frame and the defender's, as played. */
  readonly inputs: readonly (readonly [InputFrame, InputFrame])[];
  readonly events: readonly SimulationEvent[];
}

interface Context {
  readonly options: MatchupOptions;
  /** The attacker's player and the defender's. */
  readonly players: readonly [0 | 1, 0 | 1];
  readonly initial: SimulationState;
  readonly reaction: number;
  /** Validated crafted states by their setups, and block runs by what they were played with. */
  readonly crafted: Map<string, SimulationState>;
  readonly blocks: Map<string, Trace>;
}

function context(options: MatchupOptions): Context {
  const side = options.side ?? 0;
  const { attacker, defender, session } = options;
  const characters = [attacker.character, defender.character] as const;
  return {
    options,
    players: side === 0 ? [0, 1] : [1, 0],
    initial: createInitialState(session(side === 0 ? characters : [characters[1], characters[0]])),
    reaction: options.reactionFrames ?? DEFAULT_REACTION_FRAMES,
    crafted: new Map(),
    blocks: new Map(),
  };
}

export const mirror = (frame: InputFrame): InputFrame =>
  (frame & ~(LEFT | RIGHT)) | (frame & LEFT ? RIGHT : 0) | (frame & RIGHT ? LEFT : 0);

/**
 * The crafted start state: the session's initial state with each fighter's setup, validated by a
 * serialization round trip, the fighters `gap` apart around the middle of where they start.
 */
function craft(
  ctx: Context,
  gap: number,
  setups: readonly [FighterSetup, FighterSetup],
): SimulationState {
  const key = JSON.stringify(setups);
  let state = ctx.crafted.get(key);
  if (!state) {
    const { initial, players } = ctx;
    const roleOf = (player: 0 | 1): Role => (players[0] === player ? 0 : 1);
    const combat = (player: 0 | 1) => {
      const fighter = initial.combat[player];
      const { resources, state: named, stateTimers, action } = setups[roleOf(player)];
      return {
        ...fighter,
        ...(action && { action }),
        ...(resources && { resources: { ...fighter.resources, ...resources } }),
        ...(named && { state: { ...fighter.state, ...named } }),
        ...(stateTimers && { stateTimers }),
      };
    };
    const fighter = (player: 0 | 1) => ({
      ...initial.fighters[player],
      crouching: setups[roleOf(player)].crouching ?? false,
    });
    state = deserializeState(
      serializeState({
        ...initial,
        fighters: [fighter(0), fighter(1)],
        combat: [combat(0), combat(1)],
      }),
    );
    ctx.crafted.set(key, state);
  }
  const [f0, f1] = state.fighters;
  const left = Math.floor((f0.x + f1.x) / 2) - Math.floor(gap / 2);
  return {
    ...state,
    fighters: [
      { ...f0, x: left },
      { ...f1, x: left + gap },
    ],
  };
}

/**
 * `base` up to tick `from`, then played on with `plays` until `stop` holds or the tick cap. The
 * frames are mirrored for a fighter facing left.
 */
function run(
  ctx: Context,
  base: Pick<Trace, 'gap' | 'setups'> & Partial<Trace>,
  from: number,
  plays: readonly [Play, Play],
  stop: Stop,
): Trace {
  const states = base.states?.slice(0, from + 1) ?? [craft(ctx, base.gap, base.setups)];
  const inputs = base.inputs?.slice(0, from) ?? [];
  const events = base.events?.filter((event) => event.frame < from) ?? [];
  for (let tick = states.length - 1; tick < CELL_TICK_CAP; tick++) {
    const state = states[tick]!;
    if (stop(state, events)) break;
    const frame = (role: Role): InputFrame => {
      const played = plays[role](state);
      return state.fighters[ctx.players[role]].facing === 1 ? played : mirror(played);
    };
    const played = [frame(0), frame(1)] as const;
    const next = step(state, ctx.players[0] === 0 ? played : [played[1], played[0]]);
    states.push(next.state);
    inputs.push(played);
    events.push(...next.events);
  }
  return { gap: base.gap, setups: base.setups, plays, states, inputs, events };
}

const idle: Play = () => 0;
/** `frames` from tick `tick` on, and `otherwise` on every other tick. */
const at =
  (tick: number, frames: readonly InputFrame[], otherwise: Play): Play =>
  (state) =>
    frames[state.frame - tick] ?? otherwise(state);

/**
 * `role`'s guard: back and crouching, standing only against a `high` (the level of the first
 * hitbox of the opponent's move, or of its projectile). Crouching by default: a standing guard
 * with nothing to block walks back.
 */
function guard(ctx: Context, role: Role): Play {
  return (state) => {
    const foe = state.combat[ctx.players[role === 0 ? 1 : 0]];
    const id = foe.action.kind === 'move' ? foe.action.move : foe.projectiles?.[0]?.move;
    const move = foe.data.moves.find((entry) => entry.id === id);
    const level = move?.hitboxes[0]?.boxes[0]?.level ?? move?.projectile?.hitbox.level;
    return level === 'high' ? LEFT : DOWN | LEFT;
  };
}

/** Both fighters neutral on the ground and no projectile in flight: nothing more can happen. */
const settled = (state: SimulationState): boolean =>
  state.combat.every(
    (fighter, player) =>
      fighter.action.kind === 'neutral' &&
      state.fighters[player]?.grounded === true &&
      !fighter.projectiles,
  );
/**
 * The defender's `answer` can land nothing more: `settled`, or it is past the move's active
 * frames with no projectile in flight.
 */
const spent =
  (ctx: Context, answer: Move): ((state: SimulationState) => boolean) =>
  (state) => {
    const { action, projectiles } = state.combat[ctx.players[1]];
    const over =
      action.kind === 'move' &&
      action.move === answer.id &&
      action.frame >= answer.startup + answer.active;
    return settled(state) || (over && !projectiles);
  };
/** `settled`, from tick `tick` on. */
const settledFrom =
  (tick: number): Stop =>
  (state) =>
    state.frame >= tick && settled(state);

/**
 * `player` can start a move on the tick about to run: it is neutral on the ground, or the tick
 * is the last of its ground move, of its throw or of a stun that returns control.
 */
export function actionable(state: SimulationState, player: 0 | 1): boolean {
  const { action, hitstop, data } = state.combat[player];
  if (hitstop > 0) return false;
  if (action.kind === 'neutral') return state.fighters[player].grounded;
  if (action.kind === 'stun') {
    const ends = !['air', 'falling', 'down', 'thrown'].includes(action.stun);
    return ends && action.frames === 0 && action.hold === undefined;
  }
  const move = data.moves.find(({ id }) => id === action.move);
  if (!move) return false;
  if (action.kind === 'throw') return action.frame + 1 >= (move.throw?.frames ?? 0);
  return move.stance !== 'airborne' && action.frame + 1 >= moveFrames(move);
}

/** `role`'s first actionable tick of `trace` from tick `from` on. */
function actionableFrom(ctx: Context, trace: Trace, role: Role, from: number): number | undefined {
  for (let tick = from; tick < trace.states.length; tick++) {
    if (actionable(trace.states[tick]!, ctx.players[role])) return tick;
  }
  return undefined;
}

type Connect = SimulationEvent & { type: 'hit' | 'block' | 'throw' };
/** `role`'s hits, blocked hits and throws of `trace`, from tick `from` on. */
const connects = (ctx: Context, trace: Trace, role: Role, from = 0): Connect[] =>
  trace.events.filter(
    (event): event is Connect =>
      (event.type === 'hit' || event.type === 'block' || event.type === 'throw') &&
      event.attacker === ctx.players[role] &&
      event.frame >= from,
  );
const hits = (ctx: Context, trace: Trace, role: Role, from = 0) =>
  connects(ctx, trace, role, from).filter((event) => event.type === 'hit');
/** `record` when it has an entry, as the value of `key`. */
const filled = <K extends string>(key: K, record: Readonly<Record<string, number>>) =>
  Object.keys(record).length > 0 ? ({ [key]: record } as Record<K, typeof record>) : {};
/** The tick `role` started `move` on, from tick `from` on. */
const startOf = (
  ctx: Context,
  events: readonly SimulationEvent[],
  role: Role,
  move: string,
  from = 0,
) =>
  events.find(
    (event) =>
      event.type === 'move-start' &&
      event.player === ctx.players[role] &&
      event.move === move &&
      event.frame >= from,
  )?.frame;

export function encode(frames: readonly InputFrame[]): string {
  const runs: [InputFrame, number][] = [];
  for (const frame of frames) {
    const last = runs.at(-1);
    if (last?.[0] === frame) last[1] += 1;
    else runs.push([frame, 1]);
  }
  return runs.map(([frame, count]) => (count === 1 ? `${frame}` : `${frame}x${count}`)).join(' ');
}
export const decode = (text: string): InputFrame[] =>
  text.split(' ').flatMap((token) => {
    if (token === '') return [];
    const [frame, count = '1'] = token.split('x');
    return Array<InputFrame>(Number(count)).fill(Number(frame));
  });

const script = (ctx: Context, trace: Trace): Script => ({
  side: ctx.players[0],
  gap: trace.gap,
  setups: trace.setups,
  inputs: [
    encode(trace.inputs.map((frames) => frames[0])),
    encode(trace.inputs.map((frames) => frames[1])),
  ],
});

/**
 * Plays `script` from its crafted start state through `step` and returns every event: the
 * reported `hit` of a punish or link is among them, on its `frame`, by the defender's player
 * (`1 - script.side`) or the attacker's (`script.side`).
 */
export function replayScript(
  options: Pick<MatchupOptions, 'attacker' | 'defender' | 'session'>,
  { side, gap, setups, inputs }: Script,
): SimulationEvent[] {
  const ctx = context({ ...options, side });
  const frames = [decode(inputs[0]), decode(inputs[1])] as const;
  let state = craft(ctx, gap, setups);
  const events: SimulationEvent[] = [];
  for (let tick = 0; tick < Math.max(frames[0].length, frames[1].length); tick++) {
    const played = [frames[0][tick] ?? 0, frames[1][tick] ?? 0] as const;
    const next = step(state, side === 0 ? played : [played[1], played[0]]);
    state = next.state;
    events.push(...next.events);
  }
  return events;
}

const HEIGHTS: readonly GuardHeight[] = ['standing', 'crouching'];
const BACK = { standing: LEFT, crouching: DOWN | LEFT } as const;

/** `fighter`'s start inputs of `move`. */
function startFrames(fighter: MatchupFighter, move: string): readonly InputFrame[] {
  const frames = fighter.start[move];
  if (!frames) throw new Error(`${fighter.character} has no start inputs for "${move}"`);
  return frames;
}

/** The moves of `role`'s fighter that have start inputs and start from neutral. */
function neutralMoves(ctx: Context, role: Role): Move[] {
  const fighter = role === 0 ? ctx.options.attacker : ctx.options.defender;
  return ctx.initial.combat[ctx.players[role]].data.moves.filter(
    ({ id }) => fighter.start[id] !== undefined && fighter.setup(id).action === undefined,
  );
}

/** `role`'s throw that starts from neutral. */
const throwOf = (ctx: Context, role: Role): Move | undefined =>
  neutralMoves(ctx, role).find((entry) => entry.throw !== undefined);

/** A setup in which both `first` and `second` hold: per value the larger, `second`'s timers on top. */
function merged(first: FighterSetup, second: FighterSetup): FighterSetup {
  const larger = (a: Readonly<Record<string, number>> = {}, b: typeof a = {}) =>
    Object.fromEntries(
      [...new Set([...Object.keys(a), ...Object.keys(b)])].map((key) => [
        key,
        Math.max(a[key] ?? 0, b[key] ?? 0),
      ]),
    );
  return {
    ...first,
    ...filled('state', larger(first.state, second.state)),
    ...filled('resources', larger(first.resources, second.resources)),
    ...((first.stateTimers ?? second.stateTimers) && {
      stateTimers: { ...first.stateTimers, ...second.stateTimers },
    }),
  };
}

/**
 * The attacker starts `move` at `gap` and guards afterwards; the defender, set up as `setup`,
 * holds the `height` guard from the tick the move's button is pressed.
 */
function blockRun(
  ctx: Context,
  move: Move,
  gap: number,
  height: GuardHeight,
  setup: FighterSetup,
  own = ctx.options.attacker.setup(move.id),
): Trace {
  const key = JSON.stringify([move.id, gap, height, setup, own]);
  let trace = ctx.blocks.get(key);
  if (!trace) {
    const frames = startFrames(ctx.options.attacker, move.id);
    const press = frames.length - 1;
    trace = run(
      ctx,
      { gap, setups: [own, setup] },
      0,
      [at(0, frames, guard(ctx, 0)), (state) => (state.frame < press ? 0 : BACK[height])],
      settledFrom(frames.length),
    );
    ctx.blocks.set(key, trace);
  }
  return trace;
}

/** The ticks `move` was blocked on in `trace`, if it was blocked and nothing of it hit. */
function blockTicks(ctx: Context, trace: Trace, move: Move): number[] {
  const own = connects(ctx, trace, 0).filter((event) => event.move === move.id);
  return own.every((event) => event.type === 'block') ? own.map(({ frame }) => frame) : [];
}
/** The tick `move` was first blocked on in `trace`, if it was blocked and nothing of it hit. */
const blockedOn = (ctx: Context, trace: Trace, move: Move): number | undefined =>
  blockTicks(ctx, trace, move)[0];

/**
 * The ways to play `frames` around a fighter's first actionable tick `free`, earliest first: the
 * button on that tick with the inputs before it played early (after tick `after`), each later
 * start up to the inputs beginning on that tick, and last one neutral tick before them: a
 * fighter keeps its stance through a stun or a move and needs a tick to change it.
 */
function schedules(free: number, frames: readonly InputFrame[], after: number) {
  const list: { readonly tick: number; readonly frames: readonly InputFrame[] }[] = [];
  for (let tick = Math.max(after + 1, free - (frames.length - 1)); tick <= free; tick++) {
    list.push({ tick, frames });
  }
  return [...list, { tick: free, frames: [0, ...frames] }];
}

/** From tick `tick` on: `over` holds, or `role` has not started `move`. */
const overOrUnstarted =
  (
    ctx: Context,
    role: Role,
    move: string,
    tick: number,
    over: (state: SimulationState) => boolean,
  ): Stop =>
  (state, events) =>
    state.frame >= tick &&
    (over(state) || startOf(ctx, events, role, move, tick - 1) === undefined);

/**
 * `base` with the defender starting `answer` from its first actionable tick after tick `after`
 * (the first of `schedules` that starts it). `attacker`: what the attacker does instead of
 * `base`'s play, from tick `from`. `undefined`: the move never starts.
 */
function respond(
  ctx: Context,
  base: Trace,
  after: number,
  answer: Move,
  attacker: { readonly play: Play; readonly from: number } = {
    play: base.plays[0],
    from: Infinity,
  },
  over: (state: SimulationState) => boolean = settled,
): Trace | undefined {
  const free = actionableFrom(ctx, base, 1, after + 1);
  if (free === undefined) return undefined;
  const inputs = startFrames(ctx.options.defender, answer.id);
  for (const { tick, frames } of schedules(free, inputs, after)) {
    const trace = run(
      ctx,
      base,
      Math.min(tick, attacker.from),
      [attacker.play, at(tick, frames, (state) => (state.frame < tick ? base.plays[1](state) : 0))],
      overOrUnstarted(ctx, 1, answer.id, tick + frames.length, over),
    );
    if (startOf(ctx, trace.events, 1, answer.id, tick) !== undefined) return trace;
  }
  return undefined;
}

/**
 * `trace` with `role`, thrown on tick `thrownOn`, pressing its own throw input on the first tick
 * it is thrown, when that breaks the throw. `undefined`: it cannot tech it.
 */
function teched(ctx: Context, trace: Trace, role: Role, thrownOn: number): Trace | undefined {
  const fighter = role === 0 ? ctx.options.attacker : ctx.options.defender;
  const own = throwOf(ctx, role);
  const input = own && startFrames(fighter, own.id).at(-1);
  if (input === undefined) return undefined;
  const press = thrownOn + 1;
  const play = at(press, [input], trace.plays[role]);
  const broken = run(
    ctx,
    trace,
    press,
    role === 0 ? [play, trace.plays[1]] : [trace.plays[0], play],
    settledFrom(press + 1),
  );
  return broken.events.some(
    (event) => event.type === 'throw-tech' && event.player === ctx.players[role],
  )
    ? broken
    : undefined;
}

/**
 * `answer`'s first hit in `trace` from tick `from` on, as a punish. A throw the attacker can
 * tech is not one: it is a punish only when the tech input does not break it.
 */
function punishOf(ctx: Context, trace: Trace, answer: Move, from: number): Punish | undefined {
  const own = hits(ctx, trace, 1, from).filter((event) => event.move === answer.id);
  const [first] = own;
  if (!first) return undefined;
  const thrown = connects(ctx, trace, 1, from).find(
    (event) => event.type === 'throw' && event.move === answer.id,
  );
  if (thrown && teched(ctx, trace, 0, thrown.frame)) return undefined;
  return {
    move: answer.id,
    frame: first.frame,
    damage: first.damage,
    total: own.reduce((sum, event) => sum + event.damage, 0),
    script: script(ctx, trace),
  };
}

/** The first of `list` with the smallest `value`. */
const least = <T>(list: readonly T[], value: (entry: T) => number): T | undefined =>
  list.reduce<T | undefined>(
    (best, entry) => (best === undefined || value(entry) < value(best) ? entry : best),
    undefined,
  );

function blockedCell(ctx: Context, move: Move, started: number, gap: number): BlockedCell | null {
  const heights = HEIGHTS.filter(
    (height) => blockedOn(ctx, blockRun(ctx, move, gap, height, {}), move) !== undefined,
  );
  const [first] = heights;
  if (!first) return null;
  const base = blockRun(ctx, move, gap, first, {});
  const own = actionableFrom(ctx, base, 0, started + 1);
  const theirs = actionableFrom(ctx, base, 1, (blockedOn(ctx, base, move) ?? 0) + 1);
  const punishers = neutralMoves(ctx, 1).flatMap((answer): Punish[] => {
    // The guard of the answer's own stance first: a fighter keeps its guard height in blockstun.
    const want: GuardHeight = answer.stance === 'crouching' ? 'crouching' : 'standing';
    const ordered = [...heights].sort((a, b) => Number(b === want) - Number(a === want));
    for (const height of ordered) {
      const blocked = blockRun(ctx, move, gap, height, ctx.options.defender.setup(answer.id));
      const on = blockedOn(ctx, blocked, move);
      const trace =
        on === undefined
          ? undefined
          : respond(ctx, blocked, on, answer, undefined, spent(ctx, answer));
      const punish = trace && punishOf(ctx, trace, answer, on ?? 0);
      if (punish) return [punish];
    }
    return [];
  });
  return {
    gap,
    guard: first,
    advantage: own === undefined || theirs === undefined ? null : theirs - own,
    punishers,
    fastest: least(punishers, ({ frame }) => frame)?.move ?? null,
    mostDamaging: least(punishers, ({ total }) => -total)?.move ?? null,
    script: script(ctx, base),
  };
}

/**
 * The earliest tick from `first` to `last` on which `role`, pressing `move`'s button, starts it
 * in a run forked from `base`.
 */
function earliestStart(
  ctx: Context,
  base: Trace,
  role: Role,
  move: string,
  first: number,
  last: number,
): number | undefined {
  const fighter = role === 0 ? ctx.options.attacker : ctx.options.defender;
  const frames = startFrames(fighter, move);
  for (let press = first; press <= last; press++) {
    const tick = Math.max(0, press - (frames.length - 1));
    const play = at(tick, frames, base.plays[role]);
    const trace = run(
      ctx,
      base,
      tick,
      role === 0 ? [play, base.plays[1]] : [base.plays[0], play],
      (state) => state.frame > press + 1,
    );
    if (startOf(ctx, trace.events, role, move, press) !== undefined) return press;
  }
  return undefined;
}

function guardCancelCell(ctx: Context, move: Move, started: number, gap: number) {
  const { attacker, defender } = ctx.options;
  const data = ctx.initial.combat[ctx.players[1]].data;
  for (const height of HEIGHTS) {
    const cancel = data.moves.find(
      (entry) =>
        entry.fromStun?.blockstun !== undefined &&
        entry.stance === height &&
        defender.start[entry.id] !== undefined,
    );
    const cost = cancel?.fromStun?.blockstun?.cost;
    const setup: FighterSetup = cost ? { resources: { [cost.resource]: cost.amount } } : {};
    const base = blockRun(ctx, move, gap, height, setup);
    const on = blockedOn(ctx, base, move);
    if (!cancel || on === undefined) continue;
    const frames = startFrames(defender, cancel.id);
    /**
     * `line` (the attacker's part, against the guard) with the guard cancel pressed on the
     * earliest tick after the move's last blocked hit on which it starts: between two hits the
     * second would beat it. `undefined`: it cannot start.
     */
    const row = (line: Trace, followUp: string | null): GuardCancelRow | undefined => {
      const last = blockTicks(ctx, line, move).at(-1) ?? on;
      const stunEnd = actionableFrom(ctx, line, 1, last + 1) ?? last;
      const press = earliestStart(ctx, line, 1, cancel.id, last + 1, stunEnd);
      if (press === undefined) return undefined;
      const from = press - (frames.length - 1);
      const trace = run(
        ctx,
        line,
        from,
        [line.plays[0], at(from, frames, line.plays[1])],
        settledFrom(press + 1),
      );
      const lands = hits(ctx, trace, 1, press).some((event) => event.move === cancel.id);
      const struck = hits(ctx, trace, 0, on + 1).length > 0;
      return {
        followUp,
        outcome: !lands ? 'loses' : struck ? 'trades' : 'beats',
        script: script(ctx, trace),
      };
    };
    const alone = row(base, null);
    if (!alone) continue;
    const targets = [
      ...new Set(move.cancels.filter(({ on: when }) => when !== 'hit').map(({ into }) => into)),
    ].filter((into) => attacker.start[into] !== undefined);
    const rows = targets.map((into): GuardCancelRow => {
      const own = merged(attacker.setup(move.id), attacker.setup(into));
      const blocked = blockRun(ctx, move, gap, height, setup, own);
      const end = actionableFrom(ctx, blocked, 0, started + 1) ?? blocked.states.length - 1;
      const press =
        blockedOn(ctx, blocked, move) === on
          ? earliestStart(ctx, blocked, 0, into, on + 1, end)
          : undefined;
      if (press === undefined) return { followUp: into, outcome: null, script: null };
      const inputs = startFrames(attacker, into);
      const from = press - (inputs.length - 1);
      const line = run(
        ctx,
        blocked,
        from,
        [at(from, inputs, blocked.plays[0]), blocked.plays[1]],
        settledFrom(press + 1),
      );
      // A guard cancel that cannot start (the follow-up hit first) lands nothing.
      return row(line, into) ?? { followUp: into, outcome: 'loses', script: script(ctx, line) };
    });
    return { move: cancel.id, guard: height, rows: [...rows, alone] };
  }
  return null;
}

/**
 * Whether the attacker's `thrown` (in `trace`, from tick `from` on) connected, and whether the
 * defender's throw input on the first tick it is thrown breaks it.
 */
function throwCell(ctx: Context, trace: Trace, thrown: string, from: number, delay = 0): ThrowCell {
  const connect = connects(ctx, trace, 0, from).find(
    (event) => event.type === 'throw' && event.move === thrown,
  );
  const broken = connect && teched(ctx, trace, 1, connect.frame);
  return {
    move: thrown,
    delay,
    reaches: connect !== undefined,
    techable: broken !== undefined,
    script: script(ctx, broken ?? trace),
  };
}

/**
 * `base` with the attacker starting `next` from its first actionable tick `free` (the first of
 * `schedules` that starts it): the play, the tick it forks from and the run. `undefined`: the
 * move does not start.
 */
function follow(ctx: Context, base: Trace, next: Move, free: number, started: number) {
  const inputs = startFrames(ctx.options.attacker, next.id);
  for (const { tick, frames } of schedules(free, inputs, started)) {
    const play = at(tick, frames, base.plays[0]);
    const trace = run(
      ctx,
      base,
      tick,
      [play, base.plays[1]],
      overOrUnstarted(ctx, 0, next.id, tick + frames.length, settled),
    );
    if (startOf(ctx, trace.events, 0, next.id, tick) !== undefined)
      return { play, from: tick, trace };
  }
  return undefined;
}

function tickThrow(ctx: Context, move: Move, started: number, gap: number): ThrowCell | null {
  const thrown = throwOf(ctx, 0);
  // The crouching guard when it blocks: a standing one walks back once its stun ends.
  const base = [...HEIGHTS]
    .reverse()
    .map((height) => blockRun(ctx, move, gap, height, {}))
    .find((trace) => blockedOn(ctx, trace, move) !== undefined);
  const free = base && actionableFrom(ctx, base, 0, started + 1);
  if (!thrown || !base || free === undefined) return null;
  // The defender cannot be thrown for `throwProtection` ticks after its stun: the throw waits
  // for it, tick by tick, and the first that connects is the cell.
  const on = blockTicks(ctx, base, move).at(-1) ?? 0;
  const { throwProtection = 0 } = ctx.initial.combat[ctx.players[1]].data;
  const last = Math.max(free, (actionableFrom(ctx, base, 1, on + 1) ?? free) + throwProtection);
  const inputs = startFrames(ctx.options.attacker, thrown.id);
  let first: ThrowCell | null = null;
  for (let delay = 0; free + delay <= last; delay++) {
    // Waiting, he stands still: `delay` neutral ticks, then the throw.
    const play = at(free, [...Array<InputFrame>(delay).fill(0), ...inputs], base.plays[0]);
    const trace =
      delay === 0
        ? follow(ctx, base, thrown, free, started)?.trace
        : run(ctx, base, free, [play, base.plays[1]], settledFrom(free + delay + inputs.length));
    if (!trace) continue;
    const cell = throwCell(ctx, trace, thrown.id, free, delay);
    if (cell.reaches) return cell;
    first ??= cell;
  }
  return first;
}

function onHitCell(ctx: Context, move: Move, started: number, gap: number): OnHitCell | null {
  const { attacker } = ctx.options;
  const defender = ctx.players[1];
  const frames = startFrames(attacker, move.id);
  // The defender does nothing until it is hit, and guards from then on.
  const hurt = (state: SimulationState) =>
    state.combat[defender].health < state.combat[defender].data.maxHealth;
  const guarding = guard(ctx, 1);
  const base = run(
    ctx,
    { gap, setups: [attacker.setup(move.id), {}] },
    0,
    [at(0, frames, guard(ctx, 0)), (state) => (hurt(state) ? guarding(state) : 0)],
    settledFrom(frames.length),
  );
  const own = hits(ctx, base, 0).filter((event) => event.move === move.id);
  const [first] = own;
  if (!first) return null;
  const free = actionableFrom(ctx, base, 0, started + 1);
  const theirs = actionableFrom(ctx, base, 1, first.frame + 1);
  const links = neutralMoves(ctx, 0).flatMap((next): Link[] => {
    const pressed = free === undefined ? undefined : follow(ctx, base, next, free, started);
    if (!pressed) return [];
    const { trace } = pressed;
    // Inside the same combo: the hit is its second or later.
    const hit = hits(ctx, trace, 0, pressed.from).find(
      (event) =>
        event.move === next.id &&
        trace.events.some(
          (combo) =>
            combo.type === 'combo' &&
            combo.frame === event.frame &&
            combo.attacker === event.attacker &&
            combo.hits > 1,
        ),
    );
    return hit
      ? [{ move: next.id, frame: hit.frame, damage: hit.damage, script: script(ctx, trace) }]
      : [];
  });
  return {
    gap,
    advantage: free === undefined || theirs === undefined ? null : theirs - free,
    knockdown: base.events.some(
      (event) =>
        event.type === 'stun-start' &&
        event.player === defender &&
        (event.kind === 'down' || event.kind === 'falling'),
    ),
    damage: own.reduce((sum, event) => sum + event.damage, 0),
    links,
    script: script(ctx, base),
  };
}

function whiffCell(ctx: Context, move: Move, started: number, gap: number): WhiffCell {
  const { attacker, defender } = ctx.options;
  const frames = startFrames(attacker, move.id);
  const react = started + ctx.reaction;
  // It does not walk into the active frames: the walk begins once they are over.
  const walkFrom = Math.max(react, started + move.startup + move.active);
  const bases = new Map<string, Trace>();
  /** The whiff with the defender walking forward from its reaction on, to the attacker's free tick. */
  const walked = (setup: FighterSetup): Trace => {
    const key = JSON.stringify(setup);
    let trace = bases.get(key);
    if (!trace) {
      trace = run(
        ctx,
        { gap, setups: [attacker.setup(move.id), setup] },
        0,
        [at(0, frames, guard(ctx, 0)), (state) => (state.frame < walkFrom ? 0 : RIGHT)],
        (state) => state.frame > started && actionable(state, ctx.players[0]),
      );
      bases.set(key, trace);
    }
    return trace;
  };
  const punishers = neutralMoves(ctx, 1).flatMap((answer) => {
    const base = walked(defender.setup(answer.id));
    const inputs = startFrames(defender, answer.id);
    const over = spent(ctx, answer);
    for (let tick = react; tick < base.states.length - 1; tick++) {
      const trace = run(
        ctx,
        base,
        tick,
        [
          base.plays[0],
          at(tick, inputs, (state) => (state.frame < tick ? base.plays[1](state) : 0)),
        ],
        (state) => state.frame >= tick + inputs.length && over(state),
      );
      const punish = punishOf(ctx, trace, answer, tick);
      if (punish) return [{ ...punish, walk: Math.max(0, tick - walkFrom) }];
    }
    return [];
  });
  const alone = run(
    ctx,
    { gap, setups: [attacker.setup(move.id), {}] },
    0,
    [at(0, frames, guard(ctx, 0)), idle],
    settledFrom(frames.length),
  );
  return { gap, punishers, script: script(ctx, alone) };
}

/**
 * After `move` is blocked at `gap`: the attacker's fastest move that starts on its first
 * actionable tick, when it hits and the attacker is not hit against every defender move started
 * on the defender's first actionable tick.
 */
function freePressure(ctx: Context, move: Move, started: number, gap: number) {
  const height = HEIGHTS.find(
    (entry) => blockedOn(ctx, blockRun(ctx, move, gap, entry, {}), move) !== undefined,
  );
  if (!height) return null;
  const base = blockRun(ctx, move, gap, height, {});
  const free = actionableFrom(ctx, base, 0, started + 1);
  if (free === undefined) return null;
  const strikes = neutralMoves(ctx, 0)
    .filter((entry) => entry.stance !== 'airborne' && !entry.throw)
    .filter((entry) => entry.hitboxes.length > 0 || entry.projectile)
    .sort((a, b) => a.startup - b.startup);
  for (const fastest of strikes) {
    const pressed = follow(ctx, base, fastest, free, started);
    if (!pressed) continue;
    const { play, from, trace } = pressed;
    const answers = neutralMoves(ctx, 1);
    const wins = answers.every((answer) => {
      const blocked = blockRun(ctx, move, gap, height, ctx.options.defender.setup(answer.id));
      const on = blockedOn(ctx, blocked, move);
      if (on === undefined) return false;
      const answered =
        respond(ctx, blocked, on, answer, { play, from }) ??
        run(ctx, blocked, from, [play, blocked.plays[1]], settledFrom(from + 1));
      return (
        hits(ctx, answered, 0, from).some((event) => event.move === fastest.id) &&
        hits(ctx, answered, 1, on).length === 0
      );
    });
    return wins && answers.length > 0
      ? { move: fastest.id, answers: answers.length, script: script(ctx, trace) }
      : null;
  }
  return null;
}

function row(ctx: Context, move: Move, pointBlank: number, gaps: readonly number[]): MatchupRow {
  const { attacker } = ctx.options;
  const frames = startFrames(attacker, move.id);
  const setups = [attacker.setup(move.id), {}] as const;
  /** The move against a defender that stands still, until it connects or is over. */
  const reach = (gap: number): Trace =>
    run(
      ctx,
      { gap, setups },
      0,
      [at(0, frames, guard(ctx, 0)), idle],
      (state, events) =>
        state.frame >= frames.length &&
        (settled(state) || events.some((event) => event.type === 'hit' || event.type === 'throw')),
    );
  const close = reach(pointBlank);
  const started = startOf(ctx, close.events, 0, move.id);
  if (started === undefined) {
    throw new Error(`${attacker.character}'s "${move.id}" does not start from its crafted state`);
  }
  const connecting = gaps.filter(
    (gap) => connects(ctx, gap === pointBlank ? close : reach(gap), 0).length > 0,
  );
  const furthest = connecting.at(-1) ?? null;
  const outside =
    furthest === null ? pointBlank : furthest === gaps.at(-1) ? null : furthest + RANGE_STEP;
  const near = connecting.includes(pointBlank) ? blockedCell(ctx, move, started, pointBlank) : null;
  const far =
    furthest === null || furthest === pointBlank ? near : blockedCell(ctx, move, started, furthest);
  const hitAt = connecting.includes(pointBlank) ? pointBlank : furthest;
  return {
    move: move.id,
    furthest,
    outside,
    blocked: { pointBlank: near, furthest: far },
    guardCancel: near && guardCancelCell(ctx, move, started, pointBlank),
    onHit: hitAt === null ? null : onHitCell(ctx, move, started, hitAt),
    whiff: outside === null ? null : whiffCell(ctx, move, started, outside),
    tickThrow: near && tickThrow(ctx, move, started, pointBlank),
    throw: move.throw ? throwCell(ctx, close, move.id, started) : null,
    freePressure: near && freePressure(ctx, move, started, pointBlank),
  };
}

/**
 * The matchup matrix of `options.attacker` against `options.defender`: one row per attacker
 * move, in move-list order. Deterministic: the same options give the same matrix. Throws for a
 * move that does not start from its crafted start state with its start inputs.
 */
export function matchup(options: MatchupOptions): Matchup {
  const ctx = context(options);
  const [attacker, defender] = ctx.players;
  const { fighters, combat } = ctx.initial;
  const standing = (player: 0 | 1) => fighters[player].params.pushboxes.standing.width;
  const pointBlank = (standing(attacker) + standing(defender)) / 2;
  // From point blank to the distance the fighters start a round at.
  const widest = Math.abs(fighters[0].x - fighters[1].x);
  const gaps: number[] = [];
  for (let gap = pointBlank; gap <= widest; gap += RANGE_STEP) gaps.push(gap);
  const moves = combat[attacker].data.moves.filter(
    ({ id }) => options.attacker.start[id] !== undefined && (options.moves?.includes(id) ?? true),
  );
  return {
    attacker: options.attacker.character,
    defender: options.defender.character,
    side: attacker,
    pointBlank,
    maxHealth: combat[attacker].data.maxHealth,
    thresholds: {
      reactionFrames: ctx.reaction,
      punishDamageShare: PUNISH_DAMAGE_SHARE,
      rangeStep: RANGE_STEP,
      tickCap: CELL_TICK_CAP,
    },
    rows: moves.map((move) => row(ctx, move, pointBlank, gaps)),
  };
}
