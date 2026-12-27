// The Character Lab's Routes panel, composed (ticket 0640): each selectable character as a fighter
// of the combo explorer (`combos` of `@mortal-doctrine/analysis`), the session the balance
// commands use (`../../balance/roster`), and one search request as the explorer's options. The
// Bishop and the Dervish are the `pnpm balance combos` entries, so the panel's routes are the
// command's. Headless (no React, Pixi or DOM): the worker, the panel and the Node tests share it.
import {
  type ComboFighter,
  type ComboOptions,
  type ComboReport,
  type DefenderStance,
  type HitKind,
  type Position,
} from '@mortal-doctrine/analysis';
import {
  COMBO_STARTS as MANNEQUIN_STARTS,
  START as MANNEQUIN_START,
} from '@mortal-doctrine/character-mannequin/testing';
import { COMBO_STARTS, LOADED, MATCHUPS, session } from '../../balance/roster';

export type RouteCharacter = keyof typeof LOADED;

/** Each character the panel offers, as the explorer's fighter. */
export const ROUTE_FIGHTERS: Readonly<Record<RouteCharacter, ComboFighter>> = {
  mannequin: { character: 'mannequin', start: MANNEQUIN_START, starts: MANNEQUIN_STARTS },
  bishop: { ...MATCHUPS.bishop, starts: COMBO_STARTS.bishop },
  dervish: { ...MATCHUPS.dervish, starts: COMBO_STARTS.dervish },
};

export const isRouteCharacter = (id: string | null): id is RouteCharacter =>
  id !== null && Object.hasOwn(ROUTE_FIGHTERS, id);

/** The loaded character of `id`, for the stage. */
export const routeCharacter = (id: RouteCharacter) => LOADED[id];

/** One start situation of one starter: what the panel searches. */
export interface RouteSelection {
  /** Player 0. */
  readonly attacker: RouteCharacter;
  /** Player 1. */
  readonly defender: RouteCharacter;
  readonly starter: string;
  /** The named-state start's label. */
  readonly named: string;
  readonly meter: number;
  readonly position: Position;
  readonly stance: DefenderStance;
  readonly hit: HitKind;
}

/** A search: the selection and its step budget. */
export interface RouteRequest extends RouteSelection {
  readonly budget: number;
}

export const STANCES: readonly DefenderStance[] = ['standing', 'crouching', 'airborne'];
export const POSITIONS: readonly Position[] = ['midscreen', 'cornered'];
export const HIT_KINDS: readonly HitKind[] = ['hit', 'counter'];

/** The attacker's starters: its moves with start inputs, in move-list order. */
export function startersOf(attacker: RouteCharacter): string[] {
  const { start } = ROUTE_FIGHTERS[attacker];
  return LOADED[attacker].gameplay.combat.moves
    .map(({ id }) => id)
    .filter((id) => start[id] !== undefined);
}

/** The players of a selection, for `playRoute`, `routeFrames` and `routeReplay`. */
export const routePlayers = ({
  attacker,
  defender,
}: Pick<RouteSelection, 'attacker' | 'defender'>) => ({
  attacker: ROUTE_FIGHTERS[attacker],
  defender: ROUTE_FIGHTERS[defender],
  session,
});

/** The explorer's options for exactly the request's one situation. */
export function comboOptions(request: RouteRequest): ComboOptions {
  const { starter, named, meter, position, stance, hit, budget } = request;
  return {
    ...routePlayers(request),
    starters: [starter],
    named,
    meter,
    position,
    stance,
    hit,
    budget,
  };
}

/** What the search worker posts: progress, then the report (plain JSON). */
export type RouteWorkerMessage =
  | { readonly type: 'progress'; readonly steps: number; readonly budget: number }
  | { readonly type: 'result'; readonly report: ComboReport };
