/// <reference types="node" />
// Counterplay and dominance. Each core option of bishop.md's Counterplay table loses to (or
// pays for) the opponent answer the table names; every move and every route loses to at least
// one of nine scripted answers; each plan loses a round to the counter-policy of its "Loses to"
// line. What loses to nothing is a finding: listed in FINDINGS and in the README, logged as a
// ticket, and never hidden by changing the data.
import { matchStats, matchup, type BlockedCell, type MatchupRow } from '@mortal-doctrine/analysis';
import { mirrorFrame } from '@mortal-doctrine/movement/testing';
import type { InputFrame } from '@mortal-doctrine/sim-core';
import {
  DEFAULT_MATCH_RULES,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { playMatch, type Policy } from '@mortal-doctrine/simulation/testing';
import { describe, expect, it } from 'vitest';
import { createMission, createPulpit, guard, MATCHUP, planPolicy } from '../src/testing';
import {
  A1,
  A2,
  A3,
  A4,
  A5,
  DOWN,
  guarding,
  hold,
  LEFT,
  modeOf,
  moveById,
  MOVES,
  OPTIONS,
  RIGHT,
  route,
  run,
  scripted,
  session,
  UP,
  type Mode,
  type Run,
  type Setup,
} from './harness';

/** Options and plans found to lose to no answer. Expected: none. */
const FINDINGS: readonly string[] = [];

/** A frame written facing right, for `player` as it faces now. */
const facing = (state: SimulationState, player: 0 | 1, frame: InputFrame): InputFrame =>
  state.fighters[player].facing === 1 ? frame : mirrorFrame(frame);

const distance = (state: SimulationState) => Math.abs(state.fighters[0].x - state.fighters[1].x);
const opponentOf = (player: 0 | 1) => (player === 0 ? 1 : 0);
const actionOf = (state: SimulationState, player: 0 | 1) => state.combat[player].action;
const stunned = (state: SimulationState, player: 0 | 1, kind?: string) => {
  const action = actionOf(state, player);
  return action.kind === 'stun' && (kind === undefined || action.stun === kind);
};
/** Free to act on the tick about to run: neutral, or in the last tick of a ground stun. */
function free(state: SimulationState, player: 0 | 1): boolean {
  const { action, hitstop } = state.combat[player];
  if (action.kind === 'neutral') return state.fighters[player].grounded;
  const ground =
    action.kind === 'stun' && (action.stun === 'blockstun' || action.stun === 'hitstun');
  return ground && action.frames === 0 && hitstop === 0;
}
/** The opponent's move is past its active frames. */
function recovering(state: SimulationState, player: 0 | 1): boolean {
  const action = actionOf(state, opponentOf(player));
  if (action.kind !== 'move') return false;
  const { startup, active } = moveById(action.move);
  return action.frame >= startup + active;
}

/**
 * Guards (by level) until it has blocked, then presses `button` on its first free tick: the
 * punish. `crouch`: `button` is pressed crouching.
 */
function blockThenPunish(button: InputFrame, crouch = false): Policy {
  let blocked = false;
  return (state, player) => {
    if (stunned(state, player, 'blockstun')) blocked = true;
    if (blocked && free(state, player)) {
      blocked = false;
      return (crouch ? DOWN : 0) | button;
    }
    return guarding(state, player);
  };
}

/** What an exchange cost player 0, the Bishop whose option is tested. */
interface Exchange {
  /** Damage of the unblocked hits (and throws) he took and dealt. */
  readonly taken: number;
  readonly dealt: number;
  /** `meter` he spent. */
  readonly spent: number;
  readonly events: readonly SimulationEvent[];
}

function exchange({ events, state }: Run): Exchange {
  const damage = (attacker: 0 | 1) =>
    events.reduce(
      (sum, e) => sum + (e.type === 'hit' && e.attacker === attacker ? e.damage : 0),
      0,
    );
  // The guard cancels' `fromStun` cost, the Testament cancels' entry cost, `final-appeal`'s cost.
  const data = [state.combat[0].data, state.combat[1].data] as const;
  const { stun, cancel, move } = matchStats(data, events).players[0].resources.meter?.spent ?? {
    stun: {},
    cancel: {},
    move: {},
  };
  const guardCancel = Object.values(stun).reduce((sum, amount) => sum + amount, 0);
  const testamentCancel = (cancel['turn-old'] ?? 0) + (cancel['turn-new'] ?? 0);
  const finalAppeal = move['final-appeal'] ?? 0;
  return {
    taken: damage(1),
    dealt: damage(0),
    spent: guardCancel + testamentCancel + finalAppeal,
    events,
  };
}

/**
 * He lost the exchange: he took more than he dealt (hit, thrown or punished), or he paid `meter`
 * and landed nothing.
 */
const lost = ({ taken, dealt, spent }: Exchange) => taken > dealt || (spent > 0 && dealt === 0);

const play = (setup: Setup, bishop: Policy, opponent: Policy, ticks = 200): Exchange =>
  exchange(run(session(setup), bishop, opponent, ticks));

const has = (events: readonly SimulationEvent[], match: Partial<SimulationEvent>) =>
  events.some((event) =>
    Object.entries(match).every(([key, value]) => Reflect.get(event, key) === value),
  );

/**
 * bishop.md's Counterplay table: per core option, whether the answer it names beat it. Player 0
 * takes the option; player 1 is the opponent.
 */
const COUNTERPLAY: Readonly<Record<string, () => boolean>> = {
  // 14 to 16 frames with no guard: a long poke (or, close, a light) on sight hits it.
  'the Testament switch (raw turn-old / turn-new)': () => {
    const old = play(
      { gap: 11_000, testament: ['new', 'old'] },
      scripted({ 0: A4 }, hold(1, 60, LEFT)),
      scripted({ 3: A1 }),
    );
    const back = play(
      { testament: ['old', 'new'] },
      scripted({ 0: A4 }, hold(1, 60, LEFT)),
      scripted({ 3: A1 }),
    );
    return (
      lost(old) &&
      has(old.events, { type: 'move-end', move: 'turn-old', reason: 'interrupted' }) &&
      lost(back) &&
      has(back.events, { type: 'move-end', move: 'turn-new', reason: 'interrupted' })
    );
  },

  // After turn-old on block he is +2 but in Old, whose fastest button is 7 frames: the
  // opponent's 4-frame light takes the turn back.
  'the costed switch (25)': () => {
    const opponent: Policy = (state, player) =>
      free(state, player) && state.combat[0].state?.testament === 1 ? A1 : guarding(state, player);
    const result = play({ meter: [25, 0] }, route(['outreach', 'turn-old', 'pole-jab']), opponent);
    return (
      lost(result) &&
      result.spent === 25 &&
      has(result.events, { type: 'hit', attacker: 1, move: 'open-hand', counter: true })
    );
  },

  // Tech the throw; stand on reaction to finger-wag and punish; guard-cancel the string.
  'New pressure (lights, usher, tick throws)': () => {
    // The default guard is low (a standing one would walk back out of the throw's reach).
    const tech: Policy = (state, player) =>
      stunned(state, player, 'thrown') ? A5 : facing(state, player, DOWN | LEFT);
    const tick = play({}, scripted({ 0: A1, 20: A5 }, hold(40, 200, LEFT)), tech);
    const overhead = play({}, route(['finger-wag']), blockThenPunish(A1));
    const guardCancel: Policy = (state, player) =>
      stunned(state, player, 'blockstun') ? A3 | A4 : guarding(state, player);
    const string = play({ meter: [0, 50] }, route(['open-hand', 'usher']), guardCancel);
    return (
      has(tick.events, { type: 'throw', attacker: 0 }) &&
      has(tick.events, { type: 'throw-tech', player: 1 }) &&
      tick.dealt === 0 &&
      lost(overhead) &&
      has(overhead.events, { type: 'block', attacker: 0, move: 'finger-wag' }) &&
      lost(string) &&
      has(string.events, { type: 'hit', attacker: 1, move: 'guard-cancel' })
    );
  },

  // Blocked without 25 meter it is -5: a 4-frame light punishes it.
  outreach: () => {
    const result = play({}, route(['outreach']), blockThenPunish(A1));
    return lost(result) && has(result.events, { type: 'hit', attacker: 1, move: 'open-hand' });
  },

  // A jump over the purse on a read, into a punish of the 48 frames.
  'collection (the projectile)': () => {
    const jumpIn: Policy = (state, player) => {
      const me = state.fighters[player];
      if (!me.grounded) return me.vy < 0 && me.y < 19_000 ? A2 : 0;
      const theirs = actionOf(state, 0);
      return theirs.kind === 'move' && theirs.move === 'collection' && theirs.frame < 3
        ? facing(state, player, UP | RIGHT)
        : 0;
    };
    const result = play({ gap: 23_000, testament: ['old', 'new'] }, route(['collection']), jumpIn);
    return (
      lost(result) &&
      has(result.events, { type: 'hit', attacker: 1, move: 'air-kick' }) &&
      !has(result.events, { type: 'block', attacker: 0 })
    );
  },

  // All are negative on block; banner-swing is whiff-punished; pole-prod passes over a crouch.
  'pole pokes (pole-jab, banner-swing, pole-skim)': () => {
    const old = { testament: ['old', 'new'] } as const;
    // He presses a second jab after the blocked one: the opponent's light is first.
    const jab = play(old, scripted({ 0: A1, 24: A1 }), blockThenPunish(A1));
    const whiffPunish: Policy = (state, player) =>
      !recovering(state, player) ? 0 : distance(state) > 14_500 ? facing(state, player, RIGHT) : A1;
    const swing = play(
      { gap: 16_500, testament: ['old', 'old'] },
      route(['banner-swing']),
      whiffPunish,
    );
    const under: Policy = (state, player) => (recovering(state, player) ? DOWN | A1 : DOWN);
    const prod = play(old, route(['pole-prod']), under);
    return (
      lost(jab) &&
      has(jab.events, { type: 'hit', attacker: 1, move: 'open-hand' }) &&
      lost(swing) &&
      has(swing.events, { type: 'hit', attacker: 1, move: 'pole-jab' }) &&
      lost(prod) &&
      has(prod.events, { type: 'hit', attacker: 1, move: 'knuckle-rap' })
    );
  },

  // Blocked it is -16; baited, its 28 frames of recovery are a whiff punish.
  'hoist (the anti-air)': () => {
    const old = { testament: ['old', 'new'] } as const;
    const blocked = play(old, route(['hoist']), blockThenPunish(A2));
    // Just outside its reach: it whiffs, and the opponent steps in with usher.
    const bait: Policy = (state, player) =>
      !recovering(state, player) ? 0 : distance(state) > 9000 ? facing(state, player, RIGHT) : A2;
    const baited = play({ ...old, gap: 10_000 }, route(['hoist']), bait);
    return (
      lost(blocked) &&
      has(blocked.events, { type: 'hit', attacker: 1, move: 'usher' }) &&
      lost(baited) &&
      has(baited.events, { type: 'hit', attacker: 1 })
    );
  },

  // Guarded: 50 meter gone and the largest punish he gives away.
  'final-appeal (50)': () => {
    const result = play(
      { testament: ['old', 'new'], meter: [50, 0] },
      route(['final-appeal']),
      blockThenPunish(A3),
    );
    return (
      lost(result) &&
      result.spent === 50 &&
      has(result.events, { type: 'hit', attacker: 1, move: 'glad-hand' })
    );
  },

  // The attacker ends the string and guards: the guard cancel is blocked (-14) and punished.
  'guard-cancel (50)': () => {
    let pressed = false;
    const punish = blockThenPunish(A2);
    // One open-hand, then the guard; the Bishop guard-cancels late in the blockstun (tick 14).
    const opponent: Policy = (state, player) => {
      if (pressed) return punish(state, player);
      pressed = true;
      return A1;
    };
    const result = play(
      { meter: [50, 0] },
      scripted(hold(0, 13, LEFT), { 14: A3 | A4 }, hold(16, 200, LEFT)),
      opponent,
    );
    return (
      lost(result) &&
      result.spent === 50 &&
      has(result.events, { type: 'block', attacker: 0, move: 'guard-cancel' }) &&
      has(result.events, { type: 'hit', attacker: 1, move: 'usher' })
    );
  },
};

describe('counterplay to the nine core options', () => {
  it('covers the nine options of the Counterplay table', () => {
    expect(Object.keys(COUNTERPLAY)).toHaveLength(9);
  });

  const unanswered = Object.entries(COUNTERPLAY).flatMap(([option, answered]) =>
    answered() ? [] : [option],
  );

  it.each(Object.keys(COUNTERPLAY))('%s loses to the answer the table names', (option) => {
    if (!FINDINGS.includes(option)) expect(unanswered).not.toContain(option);
  });

  it('the options with no answer found are exactly the recorded findings', () => {
    expect(unanswered).toEqual(FINDINGS.filter((finding) => finding in COUNTERPLAY));
  });
});

/** One scripted answer of the answering Bishop (player 1). */
interface Answer {
  readonly name: string;
  readonly mode: Mode;
  readonly meter?: number;
  /** The distance it stands at, when the option does not set one. */
  readonly gap?: number;
  readonly policy: () => Policy;
}

const neutral = free;
/** A press on every other tick: each is a new press edge. */
const mash = (state: SimulationState, button: InputFrame) => (state.frame % 2 === 0 ? button : 0);

/** The answer set of the spec, each a policy for player 1. */
const ANSWERS: readonly Answer[] = [
  { name: 'block standing', mode: 'new', policy: () => scripted(hold(0, 400, LEFT)) },
  { name: 'block crouching', mode: 'new', policy: () => scripted(hold(0, 400, DOWN | LEFT)) },
  {
    // Up when he starts a move; the stomp from the top of the jump.
    name: 'neutral jump',
    mode: 'new',
    policy: () => (state, player) => {
      const me = state.fighters[player];
      if (!me.grounded) return me.vy <= 0 ? A3 : 0;
      return neutral(state, player) && actionOf(state, 0).kind === 'move' ? UP : 0;
    },
  },
  {
    name: 'throw tech',
    mode: 'new',
    policy: () => (state, player) =>
      stunned(state, player, 'thrown') ? A5 : guarding(state, player),
  },
  {
    name: 'fast poke (open-hand)',
    mode: 'new',
    policy: () => (state, player) =>
      neutral(state, player) && distance(state) < 9000 ? mash(state, A1) : 0,
  },
  {
    name: 'long poke (pole-jab)',
    mode: 'old',
    gap: 11_000,
    policy: () => (state, player) =>
      neutral(state, player) && distance(state) < 14_500 ? mash(state, A1) : 0,
  },
  {
    name: 'anti-air (hoist)',
    mode: 'old',
    policy: () => (state, player) =>
      neutral(state, player) && !state.fighters[0].grounded && distance(state) <= 10_000 ? A3 : 0,
  },
  {
    name: 'guard cancel (50 meter)',
    mode: 'new',
    meter: 50,
    policy: () => (state, player) =>
      stunned(state, player, 'blockstun')
        ? (state.fighters[player].crouching ? DOWN : 0) | A3 | A4
        : guarding(state, player),
  },
  { name: 'block, then punish (open-hand)', mode: 'new', policy: () => blockThenPunish(A1) },
];

/**
 * The matchup matrix of the mirror (`matchup` of `@mortal-doctrine/analysis`), a row at a time:
 * what the tool computes about a move, for the answers above that are a single move.
 */
const matchupRows = new Map<string, MatchupRow>();
function rowOf(move: string): MatchupRow {
  let row = matchupRows.get(move);
  if (!row) {
    const options = { attacker: MATCHUP, defender: MATCHUP, session: () => OPTIONS };
    [row] = matchup({ ...options, moves: [move] }).rows;
    if (!row) throw new Error(`no matchup row for "${move}"`);
    matchupRows.set(move, row);
  }
  return row;
}
const punishers = (cell: BlockedCell | null) => cell?.punishers.map(({ move }) => move) ?? [];

/**
 * The answers of `ANSWERS` no cell stands for: they are a guard held (what an option loses to
 * there is the `meter` it spent), a jump or an anti-air, not a move that punishes.
 */
const NOT_APPLICABLE = ['block standing', 'block crouching', 'neutral jump', 'anti-air (hoist)'];

/** Whether `row` has the cell an answer of `ANSWERS` stands for. */
function reproduced(row: MatchupRow, answer: string): boolean {
  const [, kind = answer, move = ''] = /^(.*?) \((.*)\)$/.exec(answer) ?? [];
  const { blocked, whiff, guardCancel, tickThrow } = row;
  switch (kind) {
    case 'block, then punish':
      return punishers(blocked.pointBlank).includes(move);
    case 'guard cancel':
      return guardCancel?.rows.some(({ outcome }) => outcome === 'beats') === true;
    case 'fast poke':
    case 'long poke':
      return (
        [...punishers(blocked.pointBlank), ...punishers(blocked.furthest)].includes(move) ||
        whiff?.punishers.some((punish) => punish.move === move) === true
      );
    case 'throw tech':
      return (tickThrow ?? row.throw)?.techable === true;
    default:
      throw new Error(`no cell for the answer "${answer}"`);
  }
}

/**
 * Where the matrix below and the matchup matrix disagree, per option: the answers it loses to
 * with no cell that says so (ticket 0688). Neither kind is a punish the tool misses.
 * `ON_SIGHT`: the answer's poke is pressed from tick 0, not after a block and not on a reaction:
 * it lands in the option's startup, trades with it or meets its whiff (he took damage).
 */
const ON_SIGHT: Readonly<Record<string, readonly string[]>> = {
  collection: ['long poke (pole-jab)'],
  'turn-old': ['fast poke (open-hand)', 'long poke (pole-jab)'],
  'turn-new': ['fast poke (open-hand)', 'long poke (pole-jab)'],
  'open-hand': ['long poke (pole-jab)'],
  'knuckle-rap': ['fast poke (open-hand)', 'long poke (pole-jab)'],
  'pole-jab': ['fast poke (open-hand)'],
};
/**
 * `SPENT`: the answer also guards, and he lost by the `meter` he paid for nothing: he took no
 * damage, and no throw was teched.
 */
const SPENT: Readonly<Record<string, readonly string[]>> = {
  'guard-cancel': ['throw tech'],
  'guard-cancel-low': ['throw tech'],
};

/** One assertion of `COUNTERPLAY` about a defender's move, and the matchup cell that says it. */
interface Cell {
  readonly option: string;
  /** What `COUNTERPLAY` asserts. */
  readonly asserts: string;
  /** The attacker move whose row has the cell. */
  readonly move: string;
  readonly holds: (row: MatchupRow) => boolean;
}
const blockedPunish =
  (move: string) =>
  ({ blocked }: MatchupRow) =>
    punishers(blocked.pointBlank).includes(move);
const whiffPunish =
  (move: string) =>
  ({ whiff }: MatchupRow) =>
    whiff?.punishers.some((punish) => punish.move === move) === true;
const cancelBeats =
  (followUp: string) =>
  ({ guardCancel }: MatchupRow) =>
    guardCancel?.rows.some((row) => row.followUp === followUp && row.outcome === 'beats') === true;

const NEW_PRESSURE = 'New pressure (lights, usher, tick throws)';
const POLE_POKES = 'pole pokes (pole-jab, banner-swing, pole-skim)';
const HOIST = 'hoist (the anti-air)';
/** Every defender `hit` (its move named or pressed), `throw-tech` and guard-cancel `hit` of `COUNTERPLAY`. */
const CELLS: readonly Cell[] = [
  {
    option: NEW_PRESSURE,
    asserts: 'throw-tech of the tick throw after open-hand',
    move: 'open-hand',
    holds: ({ tickThrow }) => tickThrow?.reaches === true && tickThrow.techable,
  },
  {
    option: NEW_PRESSURE,
    asserts: 'finger-wag blocked and punished with open-hand',
    move: 'finger-wag',
    holds: blockedPunish('open-hand'),
  },
  {
    option: NEW_PRESSURE,
    asserts: 'hit guard-cancel out of open-hand > usher',
    move: 'open-hand',
    holds: cancelBeats('usher'),
  },
  {
    option: 'outreach',
    asserts: 'hit open-hand',
    move: 'outreach',
    holds: blockedPunish('open-hand'),
  },
  {
    option: POLE_POKES,
    asserts: 'hit pole-jab on the whiffed banner-swing',
    move: 'banner-swing',
    holds: whiffPunish('pole-jab'),
  },
  {
    option: HOIST,
    asserts: 'hit usher on the blocked hoist',
    move: 'hoist',
    holds: blockedPunish('usher'),
  },
  {
    option: HOIST,
    asserts: 'hit (usher) on the whiffed hoist',
    move: 'hoist',
    holds: whiffPunish('usher'),
  },
  {
    option: 'final-appeal (50)',
    asserts: 'hit glad-hand',
    move: 'final-appeal',
    holds: blockedPunish('glad-hand'),
  },
  {
    option: 'guard-cancel (50)',
    asserts: 'hit usher on the blocked guard-cancel',
    move: 'guard-cancel',
    holds: blockedPunish('usher'),
  },
];

/** The assertions of `COUNTERPLAY` no cell stands for, each with why. */
const NO_CELL: readonly (readonly [option: string, asserts: string, category: string])[] = [
  ['the Testament switch (raw turn-old / turn-new)', 'turn-old interrupted', 'a startup interrupt'],
  ['the Testament switch (raw turn-old / turn-new)', 'turn-new interrupted', 'a startup interrupt'],
  ['the costed switch (25)', 'hit open-hand (counter)', 'a route, and a startup interrupt'],
  ['collection (the projectile)', 'hit air-kick', 'a read and a jump'],
  [POLE_POKES, 'hit open-hand before the second pole-jab', 'a startup interrupt'],
  [POLE_POKES, 'hit knuckle-rap under pole-prod', 'a crouch under a move'],
];

describe('the matchup matrix has a cell for each move-based answer of the Counterplay table', () => {
  it.each(CELLS)('$option: $asserts', { timeout: 60_000 }, ({ move, holds }) => {
    expect(holds(rowOf(move))).toBe(true);
  });

  it('lists the assertions that are not a punish, each under an option of the table', () => {
    for (const [option] of [...NO_CELL, ...CELLS.map((cell) => [cell.option] as const)]) {
      expect(Object.keys(COUNTERPLAY)).toContain(option);
    }
  });
});

/** An option of the Bishop (player 0): a move or a route, from its design start state. */
interface Option {
  readonly name: string;
  readonly setup: Setup;
  readonly policy: () => Policy;
}

/** After `ticks`, the guard. */
const then =
  (first: Policy, ticks: number): Policy =>
  (state, player) =>
    state.frame < ticks ? first(state, player) : guarding(state, player);

const AIR_BUTTON: Readonly<Record<string, InputFrame>> = {
  'air-knee': A1,
  'air-kick': A2,
  'air-stomp': A3,
};

/** bishop.md's "branches" list, each route as a whole. */
const ROUTES: readonly (readonly string[])[] = [
  ['glad-hand', 'outreach'],
  ['glad-hand', 'finger-wag'],
  ['outreach', 'turn-old', 'pole-jab', 'chain-swing', 'final-appeal'],
  ['hoist', 'final-appeal'],
  ['hoist', 'chain-swing', 'turn-new'],
  ['collection', 'turn-new'],
];

const OPTIONS_TESTED: readonly Option[] = [
  ...MOVES.map(({ id, stance }): Option => {
    const testament = [modeOf(id) ?? 'new', 'new'] as const;
    if (id.startsWith('guard-cancel')) {
      // Out of blockstun, holding the 50 meter.
      const low = stance === 'crouching';
      return {
        name: id,
        setup: {
          testament,
          meter: [50, 0],
          crouching: low,
          action: { kind: 'stun', stun: 'blockstun', frames: 12, velocity: null },
        },
        policy: () => then(scripted({ 0: (low ? DOWN : 0) | A3 | A4 }), 2),
      };
    }
    if (stance === 'airborne') {
      // A forward jump from jump-in range, the button on the way down.
      return {
        name: id,
        setup: { testament, gap: 16_000 },
        policy: () => then(scripted({ 0: UP | RIGHT, 22: AIR_BUTTON[id] ?? 0 }), 41),
      };
    }
    return {
      name: id,
      setup: { testament, meter: [id === 'final-appeal' ? 50 : 0, 0] },
      policy: () => route([id]),
    };
  }),
  ...ROUTES.map((steps): Option => ({
    name: steps.join(' > '),
    setup: { testament: [modeOf(steps[0] ?? '') ?? 'new', 'new'], meter: [100, 0] },
    policy: () => route(steps),
  })),
];

describe('no dominant option', () => {
  it('tests the 27 moves and the 6 routes against the 9 answers', () => {
    expect(OPTIONS_TESTED).toHaveLength(27 + 6);
    expect(ANSWERS).toHaveLength(9);
  });

  /** `option` against `answer`, each from its own start state. */
  const exchangeOf = (option: Option, answer: Answer): Exchange =>
    play(
      {
        ...option.setup,
        gap: option.setup.gap ?? answer.gap ?? 6000,
        testament: [option.setup.testament?.[0] ?? 'new', answer.mode],
        meter: [option.setup.meter?.[0] ?? 0, answer.meter ?? 0],
      },
      option.policy(),
      answer.policy(),
    );

  /** The answers each option loses to. */
  const matrix = OPTIONS_TESTED.map((option) => ({
    option: option.name,
    losesTo: ANSWERS.filter((answer) => lost(exchangeOf(option, answer))).map(({ name }) => name),
  }));
  const dominant = matrix.filter(({ losesTo }) => losesTo.length === 0).map(({ option }) => option);

  it('logs the matrix', () => {
    console.log(
      [
        'Option: the answers it loses to',
        ...matrix.map((row) => `${row.option}: ${row.losesTo.join('; ') || 'NONE'}`),
      ].join('\n'),
    );
  });

  it.each(matrix)('$option loses to at least one answer', ({ option, losesTo }) => {
    if (!FINDINGS.includes(option)) expect(losesTo.length).toBeGreaterThan(0);
  });

  it('the options that lose to no answer are exactly the recorded findings', () => {
    expect(dominant).toEqual(
      FINDINGS.filter((finding) => matrix.some((row) => row.option === finding)),
    );
  });

  describe('the matchup matrix reproduces the move-based answers', { timeout: 60_000 }, () => {
    const singles = matrix.filter(({ option }) => MOVES.some(({ id }) => id === option));
    it.each(singles)('$option', ({ option, losesTo }) => {
      const row = rowOf(option);
      const missing = losesTo.filter(
        (answer) => !NOT_APPLICABLE.includes(answer) && !reproduced(row, answer),
      );
      const onSight = ON_SIGHT[option] ?? [];
      expect([...missing].sort()).toEqual([...onSight, ...(SPENT[option] ?? [])].sort());
      // An exception is what its list says: hit on sight, or nothing taken and a cost spent.
      for (const name of missing) {
        const tested = OPTIONS_TESTED.find((entry) => entry.name === option);
        const answer = ANSWERS.find((entry) => entry.name === name);
        const { taken } = exchangeOf(tested!, answer!);
        expect(taken > 0, name).toBe(onSight.includes(name));
      }
    });
  });
});

/** Walks in, guards what comes, and presses open-hand once it is close: Pulpit's "Loses to". */
const createWalkIn = planPolicy(() => ({
  guardCancels: false,
  follow: () => undefined,
  neutral: (v) => (v.threatened(16_000) ? [guard(v)] : v.distance > 8000 ? [RIGHT] : [A1]),
}));

/**
 * Stays in Old, backs away when he is close and pokes with pole-jab when he is in its range:
 * Mission's "Loses to".
 */
const createRetreat = planPolicy(() => ({
  guardCancels: false,
  follow: () => undefined,
  neutral: (v) => {
    if (v.testament === 'new') return [A4];
    if (v.threatened(16_000)) return [guard(v)];
    return v.distance < 9000 ? [LEFT] : v.distance <= 14_500 ? [A1] : [0];
  },
}));

describe('each plan loses to the counter-policy of its "Loses to" line', () => {
  const PLANS = [
    ['Pulpit', createPulpit, 'walk in, block, then open-hand', createWalkIn],
    ['Mission', createMission, 'retreat and pole-jab', createRetreat],
  ] as const;

  const results = PLANS.map(([plan, create, counter, createCounter]) => {
    const { state, events } = playMatch({ ...OPTIONS, match: DEFAULT_MATCH_RULES }, [
      create(),
      createCounter(),
    ]);
    const rounds = events.flatMap((e) => (e.type === 'round-end' ? [e.winner] : []));
    return { plan, counter, rounds, ended: state.match?.phase === 'match-end' };
  });
  const unbeaten = results
    .filter(({ rounds }) => !rounds.some((winner) => winner === 1))
    .map(({ plan }) => `${plan} plan`);

  it.each(results)('$plan loses a round to "$counter"', ({ plan, counter, rounds, ended }) => {
    console.log(
      `${plan} against "${counter}": round winners ${JSON.stringify(rounds)} (0: the plan)`,
    );
    expect(ended).toBe(true);
    if (!FINDINGS.includes(`${plan} plan`)) expect(rounds).toContain(1);
  });

  it('the plans that lose no round are exactly the recorded findings', () => {
    expect(unbeaten).toEqual(FINDINGS.filter((finding) => finding.endsWith(' plan')));
  });
});
