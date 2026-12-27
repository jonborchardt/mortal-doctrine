// The combo explorer (M5.05): from a starter that hits, in a start situation, a bounded best-first
// search through `step` for the routes that keep the combo going. Every start is reached with
// prelude inputs from the session's initial state (only the attacker's `meter` and named state
// are ever crafted, before tick 0), every move is started by its start inputs, and every route
// carries the input frames that reproduce it. Character-independent: the caller supplies each
// fighter's start inputs and named-state starts, and the session. The flags and the Markdown are
// in `./combos-report`.
import { moveAvailability, moveFrames, type Move } from '@mortal-doctrine/combat';
import { createReplayRecorder, hashState, type Replay } from '@mortal-doctrine/replay';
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
import { actionable, decode, encode, mirror, type FighterSetup } from './matchup';

const { LEFT, RIGHT, UP, DOWN } = InputBit;

/**
 * Steps (`step` calls) one start situation's search may take. 200,000: about six seconds, enough
 * for the M4 fighters' routes from one starter, small enough that a stopped search still says so
 * long before a person gives up on the command.
 */
export const DEFAULT_COMBO_BUDGET = 200_000;

/**
 * The most moves a route has after its starter. 16: longer than any route the designs intend, so
 * a route still going here is followed no further and flagged as a possible loop.
 */
export const COMBO_DEPTH_CAP = 16;

/**
 * The most ticks the attacker walks back from point blank to make a starter connect. 10: a few
 * thousand units at a walk, past the reach of a move that whiffs only because it is too close.
 */
export const WALK_BACK_CAP = 10;

/** Routes reported per start situation, by damage. 5: the strongest, and their alternatives. */
export const TOP_ROUTES = 5;

/**
 * *Health-bar route*: a route spending no `meter` deals more than this share of the defender's
 * health. 0.5: half a bar from one hit for free is "most of a health bar" in the documented
 * reading of `docs/universal-mechanics.md`.
 */
export const HEALTH_BAR_SHARE = 0.5;

/** *Health-bar route*: any route, `meter` spent or not, deals more than this share. 0.7. */
export const HEALTH_BAR_METER_SHARE = 0.7;

/**
 * *Meter never worth it*: no route spending `meter` beats the situation's meterless best by more
 * than this share of the defender's health. 0.1: a tenth of a bar is what a spend must buy to be
 * worth more than holding the `meter` for the guard cancel.
 */
export const METER_WORTH_SHARE = 0.1;

/**
 * *One starter*: one starter's best route is more than this many times every other starter's.
 * 2: a starter worth double every alternative leaves nothing else to start a combo with.
 */
export const ONE_STARTER_RATIO = 2;

/**
 * Steps between two calls of `ComboOptions.progress`. 1,000: about thirty milliseconds of search,
 * often enough for a progress bar, rare enough that reporting costs nothing measurable.
 */
export const COMBO_PROGRESS_STEPS = 1000;

/** The steps of the per-`meter` figures: the damage each extra 25 `meter` buys. */
export const METER_STEP = 25;

/** The attacker's start `meter` levels. */
export const METER_LEVELS: readonly number[] = [0, 50, 100];

/** The most ticks a prelude phase, a starter's run and a route's roll are followed. */
const PRELUDE_CAP = 600;
const TRY_CAP = 120;
const ROLL_CAP = 600;
/** The most ticks after a combo's end searched for each fighter's first actionable tick. */
const ENDING_CAP = 300;

export type DefenderStance = 'standing' | 'crouching' | 'airborne';
export type Position = 'midscreen' | 'cornered';
export type HitKind = 'hit' | 'counter';

/** A named-state start: a label and the attacker's crafted named state (`state`, `stateTimers`). */
export interface NamedStart {
  readonly label: string;
  readonly setup: Pick<FighterSetup, 'state' | 'stateTimers'>;
}

/** What the explorer needs of a fighter. */
export interface ComboFighter {
  readonly character: string;
  /** The inputs that start each move, facing right, the button on the last frame. */
  readonly start: Readonly<Record<string, readonly InputFrame[]>>;
  /** The attacker's named-state starts, the default (an empty setup) first. */
  readonly starts: readonly NamedStart[];
}

export interface ComboOptions {
  /** Player 0. */
  readonly attacker: ComboFighter;
  /** Player 1. */
  readonly defender: ComboFighter;
  /** The session of two characters (player 0's, player 1's), as the tournament's; free play. */
  readonly session: (characters: readonly [string, string]) => InitialStateOptions;
  /** The starters, by id. Absent: every attacker move with start inputs. */
  readonly starters?: readonly string[];
  /** The one start `meter` level. Absent: each of `METER_LEVELS`. */
  readonly meter?: number;
  /** Cornered starts only. */
  readonly corner?: boolean;
  /** `all`: a link is tried on every tick the attacker is free, not only the first. */
  readonly timing?: 'first' | 'all';
  /** Steps per start situation. Absent: `DEFAULT_COMBO_BUDGET`. */
  readonly budget?: number;
  /** Routes reported per situation. Absent: `TOP_ROUTES`. */
  readonly top?: number;
  /** The one named-state start, by label. Absent: each of `attacker.starts`. */
  readonly named?: string;
  /** The one position. Absent: both, or `cornered` with `corner`. */
  readonly position?: Position;
  /** The one defender stance. Absent: each. */
  readonly stance?: DefenderStance;
  /** The one hit kind. Absent: each. */
  readonly hit?: HitKind;
  /**
   * Called with the steps a situation's search has taken and its budget, after every
   * `COMBO_PROGRESS_STEPS` steps. It only observes: the search is the same with or without it.
   */
  readonly progress?: (steps: number, budget: number) => void;
}

export interface Situation {
  readonly starter: string;
  /** The named-state start's label. */
  readonly named: string;
  readonly meter: number;
  readonly position: Position;
  readonly stance: DefenderStance;
  readonly hit: HitKind;
}

/** How a situation's start was built, and what its first `hit` found. */
export interface ComboStart {
  /** The tick of the starter's first `hit`. */
  readonly tick: number;
  /** Ticks walked back from point blank before the starter. */
  readonly walkBack: number;
  /** Airborne: ticks from the defender's jump input to the starter's first input. */
  readonly delay: number;
  /** Counter-hit: the defender's move and the tick its button is pressed. */
  readonly counterMove: string | null;
  readonly counterPress: number | null;
  /** What the first `hit` found: its `counter`, and the defender crouching, airborne, at a wall. */
  readonly counter: boolean;
  readonly crouching: boolean;
  readonly airborne: boolean;
  readonly cornered: boolean;
}

/** After the combo's end. */
export interface ComboEnding {
  /** The defender is down. */
  readonly knockdown: boolean;
  /** Who reaches a first actionable tick first, and by how many ticks; `null` past the cap. */
  readonly free: 'attacker' | 'defender' | 'both' | null;
  readonly by: number;
  readonly distance: number;
  /** The defender is cornered (`atWall`). */
  readonly cornered: boolean;
}

/**
 * A route from tick 0 to the tick its combo ends. `replay`: from the session's initial state
 * (`routeReplay` gives the `Replay`); `crafted`: from the initial state with the attacker's setup
 * (`playRoute` plays either kind). `inputs` are player 0's and player 1's frames as played,
 * run-length encoded (`frame` or `framexcount`, separated by spaces).
 */
export interface ComboRoute {
  /** The starter, then each move started. */
  readonly moves: readonly string[];
  readonly hits: number;
  readonly damage: number;
  /** `damage` as a share of the defender's `maxHealth`. */
  readonly share: number;
  readonly meterSpent: number;
  readonly meterGained: number;
  /** From the first `hit` to the combo's end. */
  readonly ticks: number;
  readonly ending: ComboEnding;
  readonly kind: 'replay' | 'crafted';
  readonly setups: readonly [FighterSetup, FighterSetup];
  readonly inputs: readonly [string, string];
  /** `hashState` at the combo's end, after the last input. */
  readonly hash: string;
}

export interface ComboSearch {
  readonly start: ComboStart;
  /** The best routes by damage, one per sequence of moves, ties in the order found. */
  readonly routes: readonly ComboRoute[];
  /** The best route spending no `meter`, if any. */
  readonly meterless: ComboRoute | null;
  /** Per `meter` amount spent by some route, the best damage of the routes spending it. */
  readonly bests: readonly { readonly spent: number; readonly damage: number }[];
  /**
   * For k = 25, 50, ... up to the start `meter`: the best damage of the routes spending at most
   * k, minus the best of those spending none (`null` when no route spends none).
   */
  readonly extra: readonly { readonly meter: number; readonly damage: number | null }[];
  /** The search stopped on its step budget; some route reached the depth cap. */
  readonly stopped: { readonly budget: boolean; readonly depth: boolean };
  readonly steps: number;
  /** The nodes expanded. */
  readonly nodes: number;
  /**
   * A route that revisits a state equal apart from health and the combo counter, one still
   * going at the depth cap, or one whose combo outlasts a roll's tick cap.
   */
  readonly loop: {
    readonly moves: readonly string[];
    readonly kind: 'revisit' | 'depth' | 'cap';
  } | null;
}

export interface SituationResult {
  readonly situation: Situation;
  /** Why it was not searched; `null` when it was. */
  readonly unbuilt: string | null;
  readonly search: ComboSearch | null;
}

/** Plain JSON data. */
export interface ComboReport {
  readonly attacker: string;
  readonly defender: string;
  /** The defender's `maxHealth`. */
  readonly maxHealth: number;
  readonly thresholds: {
    readonly healthBarShare: number;
    readonly healthBarMeterShare: number;
    readonly meterWorthShare: number;
    readonly oneStarterRatio: number;
    readonly budget: number;
    readonly depthCap: number;
    readonly walkBackCap: number;
    readonly timing: 'first' | 'all';
    readonly top: number;
  };
  /** The starters run: the one-starter flag needs two. */
  readonly starters: readonly string[];
  readonly situations: readonly SituationResult[];
}

/** A run from tick 0: every state, and per tick both players' raw frames and the events. */
interface Line {
  readonly states: readonly SimulationState[];
  readonly inputs: readonly (readonly [InputFrame, InputFrame])[];
  readonly events: readonly SimulationEvent[];
}

interface Context {
  readonly options: ComboOptions;
  readonly initial: SimulationState;
  readonly timing: 'first' | 'all';
  readonly budget: number;
  readonly top: number;
  readonly walks: Map<string, Line>;
  readonly hits: Map<string, Found | string>;
}

const raw = (state: SimulationState, player: 0 | 1, frame: InputFrame): InputFrame =>
  state.fighters[player].facing === 1 ? frame : mirror(frame);

/**
 * `line` played on: each tick `plays` gives the attacker's and the defender's frame, facing
 * right, until `until` holds after a tick or `cap` ticks.
 */
function play(
  line: Line,
  plays: (state: SimulationState) => readonly [InputFrame, InputFrame],
  until: (next: SimulationState, events: readonly SimulationEvent[]) => boolean,
  cap: number,
): Line {
  const states = [...line.states];
  const inputs = [...line.inputs];
  const events = [...line.events];
  for (let tick = 0; tick < cap; tick++) {
    const state = states[states.length - 1]!;
    const [attacker, defender] = plays(state);
    const frames = [raw(state, 0, attacker), raw(state, 1, defender)] as const;
    const next = step(state, frames);
    states.push(next.state);
    inputs.push(frames);
    events.push(...next.events);
    if (until(next.state, next.events)) break;
  }
  return { states, inputs, events };
}

/** The initial state with the attacker's setup, validated by a serialization round trip. */
function crafted(initial: SimulationState, setup: FighterSetup): SimulationState {
  const { resources, state, stateTimers } = setup;
  if (!resources && !state && !stateTimers) return initial;
  const fighter = initial.combat[0];
  return deserializeState(
    serializeState({
      ...initial,
      combat: [
        {
          ...fighter,
          ...(resources && { resources: { ...fighter.resources, ...resources } }),
          ...(state && { state: { ...fighter.state, ...state } }),
          ...(stateTimers && { stateTimers }),
        },
        initial.combat[1],
      ],
    }),
  );
}

/**
 * The defender is cornered: within half its widest pushbox of a wall, so that a jump or a stance
 * with a narrower pushbox at the wall still counts.
 */
function atWall(state: SimulationState): boolean {
  const { x, params } = state.fighters[1];
  const half = Math.max(...Object.values(params.pushboxes).map(({ width }) => width)) / 2;
  return x - half <= 0 || x + half >= state.arena.width;
}

const gap = (state: SimulationState) => Math.abs(state.fighters[1].x - state.fighters[0].x);

/** The attacker's setup of a situation. */
function setupOf(ctx: Context, { named, meter }: Situation): FighterSetup {
  const start = ctx.options.attacker.starts.find(({ label }) => label === named);
  return { ...start?.setup, ...(meter > 0 && { resources: { meter } }) };
}

/**
 * The prelude to point blank: cornered, the defender first holds back until its x stops
 * changing; then the attacker holds forward until the gap stops shrinking, the defender holding
 * down for a crouching start.
 */
function walkIn(ctx: Context, situation: Situation): Line {
  const setup = setupOf(ctx, situation);
  const crouch = situation.stance === 'crouching';
  const key = JSON.stringify([setup, situation.position, crouch]);
  let line = ctx.walks.get(key);
  if (!line) {
    line = { states: [crafted(ctx.initial, setup)], inputs: [], events: [] };
    if (situation.position === 'cornered') {
      let x = line.states[0]!.fighters[1].x;
      line = play(
        line,
        () => [0, LEFT],
        (next) => {
          const still = next.fighters[1].x === x;
          x = next.fighters[1].x;
          return still;
        },
        PRELUDE_CAP,
      );
    }
    let last = gap(line.states[line.states.length - 1]!);
    line = play(
      line,
      () => [RIGHT, crouch ? DOWN : 0],
      (next) => {
        const stopped = gap(next) >= last;
        last = gap(next);
        return stopped;
      },
      PRELUDE_CAP,
    );
    ctx.walks.set(key, line);
  }
  return line;
}

type Hit = SimulationEvent & { type: 'hit' };

/** One way of playing the starter, and what came of it. */
interface Attempt {
  /** Up to the tick of the first `hit` of either fighter, or the starter's end. */
  readonly line: Line;
  readonly press: number;
  /** The starter started on the press tick. */
  readonly started: boolean;
  /** The attacker's first `hit`. */
  readonly hit: Hit | undefined;
  /** The defender landed a `hit`. */
  readonly struck: boolean;
}

/**
 * From point blank: the attacker walks back `walkBack` ticks, then plays the starter's start
 * inputs from `delay` ticks later. The defender holds down for a crouching start, jumps on the
 * first tick after the walk back for an airborne one, and plays `counter`'s frames to its press.
 */
function attempt(
  ctx: Context,
  situation: Situation,
  walkBack: number,
  delay: number,
  counter?: { readonly frames: readonly InputFrame[]; readonly press: number },
): Attempt {
  const { stance } = situation;
  const hold = stance === 'crouching' ? DOWN : 0;
  const frames = ctx.options.attacker.start[situation.starter] ?? [];
  let line = walkIn(ctx, situation);
  if (walkBack > 0)
    line = play(
      line,
      () => [LEFT, hold],
      () => false,
      walkBack,
    );
  const jump = line.states.length - 1;
  const first = jump + delay;
  const press = first + frames.length - 1;
  const defender = (tick: number): InputFrame => {
    if (counter) {
      const own = counter.frames[tick - (counter.press - counter.frames.length + 1)];
      if (own !== undefined) return own;
    }
    if (stance === 'airborne') return tick === jump ? UP : 0;
    return hold;
  };
  line = play(
    line,
    (state) => [frames[state.frame - first] ?? 0, defender(state.frame)],
    (next, events) =>
      events.some((event) => event.type === 'hit') ||
      (next.frame > press + 1 && actionable(next, 0)) ||
      // Landed from the jump: no later hit finds the defender off the ground.
      (stance === 'airborne' && next.frame > jump + 1 && next.fighters[1].grounded),
    press - jump + 1 + TRY_CAP,
  );
  const started = line.events.some(
    (event) =>
      event.type === 'move-start' &&
      event.player === 0 &&
      event.move === situation.starter &&
      event.frame === press,
  );
  const hits = line.events.filter((event): event is Hit => event.type === 'hit');
  return {
    line,
    press,
    started,
    hit: hits.find((event) => event.attacker === 0),
    struck: hits.some((event) => event.attacker === 1),
  };
}

/** A built start: the attempt and how it was played. */
interface Found {
  readonly attempt: Attempt;
  readonly walkBack: number;
  readonly delay: number;
  readonly counterMove: string | null;
  readonly counterPress: number | null;
}

/** The situation's stance and position checks on the state after the first `hit`. */
function finds(situation: Situation, after: SimulationState): boolean {
  const defender = after.fighters[1];
  if (situation.stance === 'crouching' && !defender.crouching) return false;
  if (situation.stance === 'airborne' && defender.grounded) return false;
  return situation.position === 'midscreen' || atWall(after);
}

const lands = (situation: Situation, tried: Attempt, counter: boolean): boolean =>
  tried.started &&
  tried.hit?.move === situation.starter &&
  (tried.hit.counter === true) === counter &&
  !tried.struck &&
  finds(situation, tried.line.states[tried.line.states.length - 1]!);

/** Ticks from the defender's jump input from point blank until it is grounded again. */
function airtime(ctx: Context, situation: Situation): number {
  const base = walkIn(ctx, situation);
  const jump = base.states.length - 1;
  const line = play(
    base,
    (state) => [0, state.frame === jump ? UP : 0],
    (next) => next.frame > jump + 1 && next.fighters[1].grounded,
    PRELUDE_CAP,
  );
  return line.states.length - 1 - jump;
}

/** The normal-hit start of a situation (its `hit` ignored), or why there is none. */
function hitStart(ctx: Context, situation: Situation): Found | string {
  const key = JSON.stringify({ ...situation, hit: 'hit' });
  let found = ctx.hits.get(key);
  if (found === undefined) {
    found = searchHitStart(ctx, { ...situation, hit: 'hit' });
    ctx.hits.set(key, found);
  }
  return found;
}

function searchHitStart(ctx: Context, situation: Situation): Found | string {
  const move = ctx.initial.combat[0].data.moves.find(({ id }) => id === situation.starter);
  // Nothing to connect with: no spacing can make it hit.
  if (move && move.hitboxes.length === 0 && !move.projectile && !move.throw) {
    return 'has no hitbox, projectile or throw';
  }
  const delays = situation.stance === 'airborne' ? airtime(ctx, situation) : 1;
  for (let walkBack = 0; walkBack <= WALK_BACK_CAP; walkBack++) {
    for (let delay = 0; delay < delays; delay++) {
      const tried = attempt(ctx, situation, walkBack, delay);
      if (!tried.started && walkBack === 0 && delay === 0) {
        return 'does not start from its start inputs';
      }
      if (lands(situation, tried, false)) {
        return { attempt: tried, walkBack, delay, counterMove: null, counterPress: null };
      }
    }
  }
  return situation.stance === 'airborne'
    ? `no hit finds the defender off the ground, walked back up to ${WALK_BACK_CAP} ticks`
    : `does not connect at point blank or walked back up to ${WALK_BACK_CAP} ticks`;
}

/**
 * The defender's move of `stance` with the longest startup among those with start inputs and
 * no `cost`, `requires` or `fromStun` (ties: move-list order).
 */
function counterMove(ctx: Context, stance: DefenderStance): Move | undefined {
  const { start } = ctx.options.defender;
  return ctx.initial.combat[1].data.moves
    .filter(
      (move) =>
        move.stance === stance &&
        start[move.id] !== undefined &&
        !move.cost &&
        !move.requires &&
        !move.fromStun,
    )
    .reduce<Move | undefined>(
      (best, move) => (best === undefined || move.startup > best.startup ? move : best),
      undefined,
    );
}

/** The situation's start, or why it cannot be built. */
function build(ctx: Context, situation: Situation): Found | string {
  const normal = hitStart(ctx, situation);
  if (typeof normal === 'string' || situation.hit === 'hit') return normal;
  const move = counterMove(ctx, situation.stance);
  if (!move) return `the defender has no ${situation.stance} move to be counter-hit in`;
  const frames = ctx.options.defender.start[move.id] ?? [];
  const tick = normal.attempt.hit!.frame;
  const jump = walkIn(ctx, situation).states.length - 1 + normal.walkBack;
  const earliest = Math.max(jump + frames.length - 1, tick - moveFrames(move) - frames.length);
  for (let press = tick; press >= earliest; press--) {
    const tried = attempt(ctx, situation, normal.walkBack, normal.delay, { frames, press });
    if (lands(situation, tried, true)) {
      return { ...normal, attempt: tried, counterMove: move.id, counterPress: press };
    }
  }
  return `no tick of \`${move.id}\` gives a counter-hit on which the defender lands nothing`;
}

/**
 * A state as a key: the memo's leaves out the frame counter (and the fighters' data, the same in
 * every state of a run); the loop check's also health and the combo counter. The full text, not
 * its hash, so that two states never share a key.
 */
function key(state: SimulationState, loose: boolean): string {
  return JSON.stringify({
    ...state,
    frame: 0,
    combat: state.combat.map((fighter) => ({
      ...fighter,
      data: null,
      ...(loose && {
        health: 0,
        combo: fighter.combo && { ...fighter.combo, hits: 0, damage: 0 },
      }),
    })),
  });
}

/** A move started in the search: its raw frames from tick `tick` on. */
interface Press {
  readonly tick: number;
  readonly frames: readonly InputFrame[];
}

interface SearchNode {
  /** The state before tick `tick`, the one after its move's press. */
  readonly state: SimulationState;
  readonly tick: number;
  readonly depth: number;
  readonly moves: readonly string[];
  readonly presses: readonly Press[];
  readonly spent: number;
  readonly parent: SearchNode | null;
  readonly loop: string;
  readonly damage: number;
  readonly order: number;
}

/** A route found: its node's moves and presses, the tick its combo ended, its totals. */
interface Reached {
  readonly node: SearchNode;
  readonly end: number;
  readonly damage: number;
  readonly order: number;
}

/** Max-heap on damage so far, ties first in. */
class Frontier {
  private readonly items: SearchNode[] = [];
  get size() {
    return this.items.length;
  }
  private before(a: SearchNode, b: SearchNode) {
    return a.damage > b.damage || (a.damage === b.damage && a.order < b.order);
  }
  push(node: SearchNode) {
    const { items } = this;
    items.push(node);
    for (let at = items.length - 1; at > 0;) {
      const up = (at - 1) >> 1;
      if (!this.before(items[at]!, items[up]!)) break;
      [items[at], items[up]] = [items[up]!, items[at]!];
      at = up;
    }
  }
  pop(): SearchNode | undefined {
    const { items } = this;
    const top = items[0];
    const last = items.pop();
    if (items.length > 0 && last) {
      items[0] = last;
      for (let at = 0; ;) {
        let best = at;
        for (const child of [2 * at + 1, 2 * at + 2]) {
          if (child < items.length && this.before(items[child]!, items[best]!)) best = child;
        }
        if (best === at) break;
        [items[at], items[best]] = [items[best]!, items[at]!];
        at = best;
      }
    }
    return top;
  }
}

/** The `meter` the attacker spent in `events`. */
const spentIn = (events: readonly SimulationEvent[]): number =>
  events.reduce(
    (sum, event) =>
      event.type === 'resource-change' &&
      event.player === 0 &&
      event.resource === 'meter' &&
      event.amount < 0
        ? sum - event.amount
        : sum,
    0,
  );

/** The search of one built situation. */
function search(ctx: Context, situation: Situation, found: Found) {
  const { attacker } = ctx.options;
  const prelude = found.attempt.line;
  const first = found.attempt.hit!.frame;
  const press = found.attempt.press;
  const defender = (tick: number): InputFrame => prelude.inputs[tick]?.[1] ?? 0;
  const order = ctx.initial.combat[0].data.moves.map(({ id }) => id);
  let steps = 0;
  const stepped = () => {
    steps++;
    if (steps % COMBO_PROGRESS_STEPS === 0) ctx.options.progress?.(steps, ctx.budget);
  };
  let nodes = 0;
  let counter = 0;
  const stopped = { budget: false, depth: false };
  let loop: ComboSearch['loop'] = null;
  const memo = new Set<string>();
  const routes = new Map<string, Reached>();
  const bests = new Map<number, number>();
  let meterless: Reached | undefined;
  const rootState = prelude.states[press + 1]!;
  const root: SearchNode = {
    state: rootState,
    tick: press + 1,
    depth: 0,
    moves: [situation.starter],
    presses: [],
    spent: spentIn(prelude.events),
    parent: null,
    loop: key(rootState, true),
    damage: 0,
    order: counter++,
  };
  const frontier = new Frontier();
  frontier.push(root);
  const over = () => {
    if (steps >= ctx.budget) stopped.budget = true;
    return stopped.budget;
  };
  while (frontier.size > 0 && !over()) {
    const node = frontier.pop()!;
    nodes++;
    // The roll: the node played on with nothing pressed, noting the moves available per tick.
    const states = [node.state];
    const ticks = new Map<string, { cancel: number[]; free: number[] }>();
    let considered = 0;
    const seen: number[] = [];
    let free = false;
    let hit = false;
    let end: (SimulationEvent & { type: 'combo-end' }) | undefined;
    const own = node.moves[node.moves.length - 1];
    for (let tick = node.tick; tick < node.tick + ROLL_CAP; tick++) {
      const state = states[states.length - 1]!;
      if (tick > first && state.combat[0].hitstop === 0 && (ctx.timing === 'all' || !free)) {
        const available = moveAvailability(state.combat, state.fighters, 0);
        const note = (move: string, kind: 'cancel' | 'free') => {
          if (attacker.start[move] === undefined) return;
          let entry = ticks.get(move);
          if (!entry) ticks.set(move, (entry = { cancel: [], free: [] }));
          if (entry[kind].at(-1) !== considered) entry[kind].push(considered);
        };
        // In a move, the moves without reasons are its cancel targets: `cancels` names them.
        if (available.cancels.length > 0) {
          for (const { into, reasons } of available.cancels) {
            if (reasons.length === 0) note(into, 'cancel');
          }
        } else {
          for (const { move, reasons } of available.moves) {
            if (reasons.length === 0) {
              note(move, 'free');
              free = true;
            }
          }
        }
        seen[considered++] = tick;
      }
      const next = step(state, [0, defender(tick)]);
      stepped();
      states.push(next.state);
      // A hit after the combo's end on the same tick starts another combo.
      for (const event of next.events) {
        if (event.type === 'combo-end' && event.attacker === 0) {
          end = event;
          break;
        }
        if (event.type === 'hit' && event.attacker === 0 && event.move === own) hit = true;
      }
      if (end) break;
    }
    const last = states[states.length - 1]!;
    if (!end) loop ??= { moves: node.moves, kind: 'cap' };
    // A route ends with a move that hits in the combo; one that does not (a stance switch, a
    // whiff) is no route of its own, but the combo may go on after it.
    if (hit) {
      const damage = end?.damage ?? last.combat[0].combo?.damage ?? 0;
      const route: Reached = {
        node,
        end: node.tick + states.length - 2,
        damage,
        order: node.order,
      };
      const sequence = node.moves.join(' ');
      const known = routes.get(sequence);
      if (!known || damage > known.damage) routes.set(sequence, route);
      bests.set(node.spent, Math.max(bests.get(node.spent) ?? 0, damage));
      if (node.spent === 0 && (!meterless || damage > meterless.damage)) meterless = route;
    }
    // The choices: each move at the first and last tick of each of its cancel windows, and on
    // the first free tick (with `timing: 'all'`, every free tick).
    const choices: [string, number][] = [];
    for (const move of order) {
      const entry = ticks.get(move);
      if (!entry) continue;
      const picked = new Set<number>();
      const segments = (list: readonly number[], all: boolean) => {
        list.forEach((index, at) => {
          const starts = at === 0 || list[at - 1] !== index - 1;
          const ends = at === list.length - 1 || list[at + 1] !== index + 1;
          if (all || starts || (ends && list === entry.cancel)) picked.add(seen[index]!);
        });
      };
      segments(entry.cancel, false);
      segments(entry.free, ctx.timing === 'all');
      for (const tick of [...picked].sort((a, b) => a - b)) choices.push([move, tick]);
    }
    for (const [move, tick] of choices) {
      if (over()) break;
      const frames = attacker.start[move]!;
      const from = tick - frames.length + 1;
      if (from < node.tick) continue;
      let state = states[from - node.tick]!;
      const played: InputFrame[] = [];
      const events: SimulationEvent[] = [];
      for (let at = 0; at < frames.length; at++) {
        const frame = raw(state, 0, frames[at]!);
        played.push(frame);
        const next = step(state, [frame, defender(from + at)]);
        stepped();
        state = next.state;
        events.push(...next.events);
      }
      const started = events.some(
        (event) =>
          event.type === 'move-start' &&
          event.player === 0 &&
          event.move === move &&
          event.frame === tick,
      );
      if (!started || events.some((event) => event.type === 'combo-end')) continue;
      const child: SearchNode = {
        state,
        tick: tick + 1,
        depth: node.depth + 1,
        moves: [...node.moves, move],
        presses: [...node.presses, { tick: from, frames: played }],
        spent: node.spent + spentIn(events),
        parent: node,
        loop: key(state, true),
        damage: state.combat[0].combo?.damage ?? 0,
        order: counter++,
      };
      const memoKey = key(state, false);
      if (memo.has(memoKey)) continue;
      memo.add(memoKey);
      let ancestor: SearchNode | null = node;
      while (ancestor && ancestor.loop !== child.loop) ancestor = ancestor.parent;
      if (ancestor) {
        loop ??= { moves: child.moves, kind: 'revisit' };
        continue;
      }
      if (child.depth > COMBO_DEPTH_CAP) {
        stopped.depth = true;
        loop ??= { moves: child.moves, kind: 'depth' };
        continue;
      }
      frontier.push(child);
    }
  }
  return { prelude, first, press, steps, nodes, stopped, loop, routes, bests, meterless };
}

/** Both players' frames of a route, from tick 0 to `end`. */
function routeInputs(
  prelude: Line,
  press: number,
  first: number,
  found: Reached,
): [InputFrame[], InputFrame[]] {
  const length = found.end + 1;
  const attacker = Array.from({ length }, (_, tick) =>
    tick <= press ? (prelude.inputs[tick]?.[0] ?? 0) : 0,
  );
  for (const { tick, frames } of found.node.presses) {
    frames.forEach((frame, at) => (attacker[tick + at] = frame));
  }
  const defender = Array.from({ length }, (_, tick) =>
    tick <= first ? (prelude.inputs[tick]?.[1] ?? 0) : 0,
  );
  return [attacker, defender];
}

/**
 * `start`, the state before tick `from`, played with both players' frames from that tick on: the
 * final state and every event.
 */
function replay(
  start: SimulationState,
  [attacker, defender]: readonly [readonly InputFrame[], readonly InputFrame[]],
  from = 0,
): { state: SimulationState; events: SimulationEvent[] } {
  let state = start;
  const events: SimulationEvent[] = [];
  for (let tick = from; tick < Math.max(attacker.length, defender.length); tick++) {
    const next = step(state, [attacker[tick] ?? 0, defender[tick] ?? 0]);
    state = next.state;
    events.push(...next.events);
  }
  return { state, events };
}

/** What follows the combo's end, both fighters doing nothing. */
function ending(state: SimulationState): ComboEnding {
  const firsts: (number | undefined)[] = [undefined, undefined];
  let now = state;
  for (let tick = 0; tick <= ENDING_CAP && firsts.includes(undefined); tick++) {
    for (const player of [0, 1] as const) {
      if (firsts[player] === undefined && actionable(now, player)) firsts[player] = tick;
    }
    now = step(now, [0, 0]).state;
  }
  const [mine, theirs] = firsts;
  const action = state.combat[1].action;
  const both = mine !== undefined && theirs !== undefined;
  return {
    knockdown: action.kind === 'stun' && action.stun === 'down',
    free: !both ? null : mine < theirs ? 'attacker' : theirs < mine ? 'defender' : 'both',
    by: both ? Math.abs(theirs - mine) : 0,
    distance: gap(state),
    cornered: atWall(state),
  };
}

/**
 * A route found, played again from the prelude's state after the starter's press (the same
 * frames from tick 0 reach it): its totals, ending and final hash.
 */
function materialize(
  ctx: Context,
  kind: ComboRoute['kind'],
  setup: FighterSetup,
  run: ReturnType<typeof search>,
  found: Reached,
): ComboRoute {
  const inputs = routeInputs(run.prelude, run.press, run.first, found);
  const from = run.press + 1;
  const played = replay(run.prelude.states[from]!, inputs, from);
  const { state } = played;
  const events = [...run.prelude.events.filter(({ frame }) => frame < from), ...played.events];
  const hits: Hit[] = [];
  for (const event of events) {
    if (event.frame < run.first) continue;
    if (event.type === 'combo-end' && event.attacker === 0) break;
    if (event.type === 'hit' && event.attacker === 0) hits.push(event);
  }
  const damage = hits.reduce((sum, event) => sum + event.damage, 0);
  const meter = events.filter(
    (event) => event.type === 'resource-change' && event.player === 0 && event.resource === 'meter',
  ) as (SimulationEvent & { type: 'resource-change' })[];
  return {
    moves: found.node.moves,
    hits: hits.length,
    damage,
    share: damage / ctx.initial.combat[1].data.maxHealth,
    meterSpent: meter.reduce((sum, { amount }) => sum + Math.max(0, -amount), 0),
    meterGained: meter.reduce((sum, { amount }) => sum + Math.max(0, amount), 0),
    ticks: found.end - run.first,
    ending: ending(state),
    kind,
    setups: [setup, {}],
    inputs: [encode(inputs[0]), encode(inputs[1])],
    hash: hashState(state),
  };
}

function situationResult(ctx: Context, situation: Situation): SituationResult {
  const found = build(ctx, situation);
  if (typeof found === 'string') return { situation, unbuilt: found, search: null };
  const setup = setupOf(ctx, situation);
  const start = found.attempt.line.states[0]!;
  const kind = serializeState(start) === serializeState(ctx.initial) ? 'replay' : 'crafted';
  const run = search(ctx, situation, found);
  const ranked = [...run.routes.values()].sort((a, b) => b.damage - a.damage || a.order - b.order);
  const bests = [...run.bests.entries()]
    .sort(([a], [b]) => a - b)
    .map(([spent, damage]) => ({ spent, damage }));
  const free = run.bests.get(0);
  const extra: { meter: number; damage: number | null }[] = [];
  for (let meter = METER_STEP; meter <= situation.meter; meter += METER_STEP) {
    const best = Math.max(
      ...bests.filter(({ spent }) => spent <= meter).map(({ damage }) => damage),
    );
    extra.push({ meter, damage: free === undefined ? null : best - free });
  }
  const after = found.attempt.line.states[found.attempt.line.states.length - 1]!;
  const routes = ranked.slice(0, ctx.top).map((entry) => materialize(ctx, kind, setup, run, entry));
  const meterless = run.meterless ? materialize(ctx, kind, setup, run, run.meterless) : null;
  return {
    situation,
    unbuilt: null,
    search: {
      start: {
        tick: run.first,
        walkBack: found.walkBack,
        delay: found.delay,
        counterMove: found.counterMove,
        counterPress: found.counterPress,
        counter: found.attempt.hit?.counter === true,
        crouching: after.fighters[1].crouching,
        airborne: !after.fighters[1].grounded,
        cornered: atWall(after),
      },
      routes,
      meterless,
      bests,
      extra,
      stopped: run.stopped,
      steps: run.steps,
      nodes: run.nodes,
      loop: run.loop,
    },
  };
}

const STANCES: readonly DefenderStance[] = ['standing', 'crouching', 'airborne'];
const HITS: readonly HitKind[] = ['hit', 'counter'];

/**
 * The combo explorer of `options.attacker` (player 0) against `options.defender`: every start
 * situation (starter x named-state start x `meter` x position x defender stance x hit kind, in
 * that nesting), built from the session's initial state with prelude inputs and searched, or
 * listed with why it was not. Deterministic: the same options give the same report. Throws for a
 * starter without start inputs.
 */
export function combos(options: ComboOptions): ComboReport {
  const { attacker, defender, session } = options;
  const initial = createInitialState(session([attacker.character, defender.character]));
  const ctx: Context = {
    options,
    initial,
    timing: options.timing ?? 'first',
    budget: options.budget ?? DEFAULT_COMBO_BUDGET,
    top: options.top ?? TOP_ROUTES,
    walks: new Map(),
    hits: new Map(),
  };
  for (const id of options.starters ?? []) {
    if (attacker.start[id] === undefined) {
      throw new Error(`${attacker.character} has no start inputs for "${id}"`);
    }
  }
  const starters = initial.combat[0].data.moves
    .map(({ id }) => id)
    .filter((id) => attacker.start[id] !== undefined && (options.starters?.includes(id) ?? true));
  const meters = options.meter === undefined ? METER_LEVELS : [options.meter];
  const positions: readonly Position[] = options.position
    ? [options.position]
    : options.corner
      ? ['cornered']
      : ['midscreen', 'cornered'];
  const labels = attacker.starts
    .map(({ label }) => label)
    .filter((label) => options.named === undefined || label === options.named);
  const stances = options.stance ? [options.stance] : STANCES;
  const kinds = options.hit ? [options.hit] : HITS;
  const situations: SituationResult[] = [];
  for (const starter of starters) {
    for (const label of labels) {
      for (const meter of meters) {
        for (const position of positions) {
          for (const stance of stances) {
            for (const hit of kinds) {
              const situation = { starter, named: label, meter, position, stance, hit };
              situations.push(situationResult(ctx, situation));
            }
          }
        }
      }
    }
  }
  return {
    attacker: attacker.character,
    defender: defender.character,
    maxHealth: initial.combat[1].data.maxHealth,
    thresholds: {
      healthBarShare: HEALTH_BAR_SHARE,
      healthBarMeterShare: HEALTH_BAR_METER_SHARE,
      meterWorthShare: METER_WORTH_SHARE,
      oneStarterRatio: ONE_STARTER_RATIO,
      budget: ctx.budget,
      depthCap: COMBO_DEPTH_CAP,
      walkBackCap: WALK_BACK_CAP,
      timing: ctx.timing,
      top: ctx.top,
    },
    starters,
    situations,
  };
}

type Players = Pick<ComboOptions, 'attacker' | 'defender' | 'session'>;

/**
 * What `playRoute` plays: the route's start state (the session's initial state with the
 * attacker's setup) and player 0's and player 1's input frames from tick 0, decoded.
 */
export function routeFrames(
  { attacker, defender, session }: Players,
  route: ComboRoute,
): { start: SimulationState; inputs: readonly [InputFrame[], InputFrame[]] } {
  return {
    start: crafted(
      createInitialState(session([attacker.character, defender.character])),
      route.setups[0],
    ),
    inputs: [decode(route.inputs[0]), decode(route.inputs[1])],
  };
}

/**
 * Plays `route` (either kind) through `step` from its start state: the state after its last
 * input (its `hash`) and every event (its hits and damage).
 */
export function playRoute(
  players: Players,
  route: ComboRoute,
): { state: SimulationState; events: SimulationEvent[] } {
  const { start, inputs } = routeFrames(players, route);
  return replay(start, inputs);
}

/**
 * A `replay` route as a `Replay` of `@mortal-doctrine/replay`, recorded with
 * `createReplayRecorder` from tick 0. Throws for a `crafted` route: a recording starts from the
 * session's initial state.
 */
export function routeReplay(players: Players, route: ComboRoute): Replay {
  if (route.kind !== 'replay') throw new Error('A crafted route has no Replay: use playRoute');
  const { attacker, defender, session } = players;
  const characters = [attacker.character, defender.character] as const;
  let state = createInitialState(session(characters));
  const recorder = createReplayRecorder({
    options: session(characters),
    characters,
    getState: () => state,
  });
  const frames = [decode(route.inputs[0]), decode(route.inputs[1])] as const;
  const provider = recorder.provider((tick) => [frames[0][tick] ?? 0, frames[1][tick] ?? 0]);
  for (let tick = 0; tick < Math.max(frames[0].length, frames[1].length); tick++) {
    state = step(state, provider(tick)).state;
  }
  return recorder.finish();
}
