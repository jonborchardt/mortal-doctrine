// The Routes panel's playback model (ticket 0640): a route of the combo explorer played tick by
// tick through production `step` from the start `routeFrames` gives (what `playRoute` plays), with
// a readout per tick, and a player that steps, seeks and plays it from a frame loop. Headless (no
// React, Pixi or DOM): the panel hands it the stage renderer's `onFrame` and draws what it shows;
// the Node tests hand it a fake.
import { routeFrames, type ComboRoute } from '@mortal-doctrine/analysis';
import { TICK_MS } from '@mortal-doctrine/sim-core';
import { step, type SimulationEvent, type SimulationState } from '@mortal-doctrine/simulation';

/** One tick of a route: the state after it (index 0: the start state) and its events. */
export interface RouteTick {
  readonly state: SimulationState;
  readonly events: readonly SimulationEvent[];
}

/** What the panel shows for one tick. `actions` and `frames` are player 0's, then player 1's. */
export interface RouteReadout {
  readonly tick: number;
  /** `neutral`, a move's id, `throw <move>` or a stun kind. */
  readonly actions: readonly [string, string];
  /** The move (or throw) frame; `-` outside one. */
  readonly frames: readonly [string, string];
  /** The combo's hits and damage so far, counted as the explorer counts a route's. */
  readonly hits: number;
  readonly damage: number;
  readonly meter: readonly [number, number];
}

/** A `move-start`: who, which move, on which tick. */
export interface RouteMoveStart {
  readonly player: 0 | 1;
  readonly move: string;
  readonly tick: number;
}

export interface RouteTimeline {
  /** From the start state (index 0) to the state after the route's last input. */
  readonly ticks: readonly RouteTick[];
  readonly readouts: readonly RouteReadout[];
  readonly moves: readonly RouteMoveStart[];
}

type Combat = SimulationState['combat'][number];

function actionOf({ action }: Combat): readonly [string, string] {
  if (action.kind === 'move') return [action.move, String(action.frame)];
  if (action.kind === 'throw') return [`throw ${action.move}`, String(action.frame)];
  if (action.kind === 'stun') return [action.stun, '-'];
  return ['neutral', '-'];
}

/**
 * `route` played through `step` from its start state. Its hits and damage are counted as the
 * explorer counts them: player 0's `hit` events from tick `first` (the starter's first hit, the
 * search's `start.tick`) up to the first `combo-end` of player 0; player 1's hits never count.
 */
export function routeTimeline(
  players: Parameters<typeof routeFrames>[0],
  route: ComboRoute,
  first: number,
): RouteTimeline {
  const { start, inputs } = routeFrames(players, route);
  const ticks: RouteTick[] = [{ state: start, events: [] }];
  const moves: RouteMoveStart[] = [];
  const length = Math.max(inputs[0].length, inputs[1].length);
  let state = start;
  for (let tick = 0; tick < length; tick++) {
    const next = step(state, [inputs[0][tick] ?? 0, inputs[1][tick] ?? 0]);
    state = next.state;
    ticks.push(next);
  }
  let hits = 0;
  let damage = 0;
  let ended = false;
  const readouts = ticks.map(({ state: now, events }) => {
    for (const event of events) {
      if (event.type === 'move-start') {
        moves.push({ player: event.player, move: event.move, tick: event.frame });
      }
      if (ended || event.frame < first) continue;
      if (event.type === 'combo-end' && event.attacker === 0) ended = true;
      else if (event.type === 'hit' && event.attacker === 0) {
        hits += 1;
        damage += event.damage;
      }
    }
    const [one, two] = [actionOf(now.combat[0]), actionOf(now.combat[1])];
    return {
      tick: now.frame,
      actions: [one[0], two[0]],
      frames: [one[1], two[1]],
      hits,
      damage,
      meter: [now.combat[0].resources?.meter ?? 0, now.combat[1].resources?.meter ?? 0],
    } satisfies RouteReadout;
  });
  return { ticks, readouts, moves };
}

/** What the player uses of a renderer: its display-frame loop. */
export interface FrameSource {
  onFrame(listener: (elapsedMs: number) => void): () => void;
}

/** One tick shown: its index, its tick and readout, and the ticks played forward to reach it. */
export interface RouteShown {
  readonly index: number;
  readonly tick: RouteTick;
  readonly readout: RouteReadout;
  /** Played forward since the last shown tick, in order; empty after a step back or a seek. */
  readonly advanced: readonly RouteTick[];
}

export interface RoutePlayer {
  readonly index: number;
  readonly playing: boolean;
  /** Shows `timeline` at `index` (clamped), paused. */
  load(timeline: RouteTimeline, index?: number): void;
  /** One tick forward (`1`) or back (`-1`), paused. */
  step(delta: 1 | -1): void;
  /** Plays at 60 ticks a second from the frame loop, from the start when at the end. */
  play(): void;
  pause(): void;
  /** Pauses for good: later calls change nothing. */
  dispose(): void;
}

/**
 * A player showing each tick through `show`. While it plays it holds exactly one `onFrame`
 * subscription of `frames`; paused, loading another route or disposed, none.
 */
export function createRoutePlayer(
  frames: FrameSource,
  show: (shown: RouteShown) => void,
  onPlaying: (playing: boolean) => void = () => {},
): RoutePlayer {
  let timeline: RouteTimeline | undefined;
  let index = 0;
  let unsubscribe: (() => void) | undefined;
  let elapsed = 0;
  let disposed = false;
  const last = () => (timeline ? timeline.ticks.length - 1 : 0);
  const showAt = (next: number, forward: boolean) => {
    if (!timeline) return;
    const from = index;
    index = Math.min(Math.max(next, 0), last());
    show({
      index,
      tick: timeline.ticks[index]!,
      readout: timeline.readouts[index]!,
      advanced: forward ? timeline.ticks.slice(from + 1, index + 1) : [],
    });
  };
  const pause = () => {
    if (!unsubscribe) return;
    unsubscribe();
    unsubscribe = undefined;
    onPlaying(false);
  };
  return {
    get index() {
      return index;
    },
    get playing() {
      return unsubscribe !== undefined;
    },
    load(next, at = 0) {
      if (disposed) return;
      pause();
      timeline = next;
      index = 0;
      showAt(at, false);
    },
    step(delta) {
      if (disposed) return;
      pause();
      showAt(index + delta, delta > 0);
    },
    play() {
      if (disposed || !timeline || unsubscribe) return;
      if (index >= last()) showAt(0, false);
      elapsed = 0;
      unsubscribe = frames.onFrame((elapsedMs) => {
        elapsed += elapsedMs;
        const ticks = Math.floor(elapsed / TICK_MS);
        if (ticks === 0) return;
        elapsed -= ticks * TICK_MS;
        showAt(index + ticks, true);
        if (index >= last()) pause();
      });
      onPlaying(true);
    },
    pause,
    dispose() {
      disposed = true;
      pause();
    },
  };
}
