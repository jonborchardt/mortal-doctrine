// Counterplay and dominance. Each core option of dervish.md's Counterplay table loses to (or
// pays for) an opponent answer the table names; every move and every branching route loses to
// at least one of a fixed set of scripted answers; each plan loses a round to the counter-policy
// of its "Loses to" line. What loses to nothing is a finding: listed in FINDINGS and in the
// README, logged as a ticket, and never hidden by changing the data.
import { matchStats, matchup, type BlockedCell, type MatchupRow } from '@mortal-doctrine/analysis';
import { mirrorFrame } from '@mortal-doctrine/movement/testing';
import type { InputFrame } from '@mortal-doctrine/sim-core';
import type { SimulationEvent, SimulationState } from '@mortal-doctrine/simulation';
import { playMatch, type Policy } from '@mortal-doctrine/simulation/testing';
import { describe, expect, it } from 'vitest';
import {
  createCaravan,
  createWhirlwind,
  guard,
  MATCHUP,
  planPolicy,
  SPECIAL_INPUTS,
} from '../src/testing';
import {
  A1,
  A2,
  A3,
  A4,
  A5,
  DOWN,
  from,
  guarding,
  hold,
  inTrance,
  LEFT,
  MATCH,
  moveById,
  OPTIONS,
  MOVES,
  needs,
  RIGHT,
  route,
  run,
  scripted,
  session,
  START,
  TRANCE_FRAMES,
  UP,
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
 * punish, or the fast button in the gap of a string. A standing button out of a crouching guard
 * takes one tick to stand up first.
 */
function blockThenPunish(button: InputFrame): Policy {
  let blocked = false;
  let standing = false;
  return (state, player) => {
    if (stunned(state, player, 'blockstun')) blocked = true;
    if (standing) {
      standing = false;
      return button;
    }
    if (blocked && free(state, player)) {
      blocked = false;
      if (!state.fighters[player].crouching) return button;
      standing = true;
      return 0;
    }
    return guarding(state, player);
  };
}

/** Guards; once the opponent's move is past its active frames and it is free, presses `button`. */
function guardThenPunish(button: InputFrame): Policy {
  const punish = blockThenPunish(button);
  return (state, player) =>
    recovering(state, player) ? punish(state, player) : guarding(state, player);
}

/** A policy that plays the frames `decide` returns to their end before asking again. */
function queued(decide: (state: SimulationState, player: 0 | 1) => readonly InputFrame[]): Policy {
  let queue: InputFrame[] = [];
  return (state, player) => {
    if (queue.length === 0) queue = [...decide(state, player)];
    return facing(state, player, queue.shift() ?? 0);
  };
}

/**
 * The guard cancel: guards, and out of blockstun presses A3 + A4 once the opponent's move has no
 * hit left to come (between the two hits of a spin the second one would beat it).
 */
function guardCancel(): Policy {
  return (state, player) => {
    const theirs = actionOf(state, opponentOf(player));
    const groups =
      theirs.kind === 'move'
        ? new Set(moveById(theirs.move).hitboxes.flatMap(({ boxes }) => boxes.map((b) => b.group)))
        : new Set<number>();
    const last = theirs.kind !== 'move' || theirs.connected.length >= groups.size;
    return stunned(state, player, 'blockstun') && last
      ? (state.fighters[player].crouching ? DOWN : 0) | A3 | A4
      : guarding(state, player);
  };
}

/** The anti-air: `updraft` when the opponent is in the air within `reach`; otherwise it waits. */
const antiAir = (reach: number): Policy =>
  queued((state, player) =>
    free(state, player) && !state.fighters[opponentOf(player)].grounded && distance(state) <= reach
      ? SPECIAL_INPUTS.updraft
      : [0],
  );

/** What an exchange cost player 0, the Dervish whose option is tested. */
interface Exchange {
  /** Damage of the unblocked hits (and throws) he took and dealt. */
  readonly taken: number;
  readonly dealt: number;
  /** `meter` he spent, and whirl he spent on plain follow-ups. */
  readonly spent: number;
  readonly whirlSpent: number;
  readonly events: readonly SimulationEvent[];
  readonly state: SimulationState;
}

function exchange({ events, state }: Run): Exchange {
  const damage = (attacker: 0 | 1) =>
    events.reduce(
      (sum, e) => sum + (e.type === 'hit' && e.attacker === attacker ? e.damage : 0),
      0,
    );
  const { moves, resources } = matchStats([state.combat[0].data, state.combat[1].data], events)
    .players[0];
  // The guard cancels' `fromStun` cost, the advancing cancel's entry cost, `grand-finale`'s cost.
  const { stun, cancel, move } = resources.meter?.spent ?? { stun: {}, cancel: {}, move: {} };
  const total = (record: Readonly<Record<string, number>>) =>
    Object.values(record).reduce((sum, amount) => sum + amount, 0);
  // Whirl on the plain follow-ups: each start times its move's negative `onStart` whirl.
  const whirlSpent = MOVES.reduce(
    (sum, { id, onStart = [] }) =>
      onStart.reduce(
        (paid, effect) =>
          effect.op === 'add' && effect.state === 'whirl' && effect.amount < 0
            ? paid - effect.amount * (moves[id]?.starts ?? 0)
            : paid,
        sum,
      ),
    0,
  );
  return {
    taken: damage(1),
    dealt: damage(0),
    spent: total(stun) + total(cancel) + (move['grand-finale'] ?? 0),
    whirlSpent,
    events,
    state,
  };
}

/**
 * He lost the exchange: he took more than he dealt (hit, thrown or punished), or he paid `meter`
 * or whirl and landed nothing. (The whirl `enter-trance` clears is not counted as paid: a
 * trance is what it bought.)
 */
const lost = ({ taken, dealt, spent, whirlSpent }: Exchange) =>
  taken > dealt || (spent + whirlSpent > 0 && dealt === 0);

const play = (setup: Setup, dervish: Policy, opponent: Policy, ticks = 200): Exchange =>
  exchange(run(session(setup), dervish, opponent, ticks));

const has = (events: readonly SimulationEvent[], match: Partial<SimulationEvent>) =>
  events.some((event) =>
    Object.entries(match).every(([key, value]) => Reflect.get(event, key) === value),
  );

const TRANCE = { trance: [true, false] } as const;

/**
 * dervish.md's Counterplay table: per core option, whether an answer it names beat it. Player 0
 * takes the option; player 1 is the opponent (a second Dervish, so a row that names a
 * projectile is answered with its other answer).
 */
const COUNTERPLAY: Readonly<Record<string, () => boolean>> = {
  // Each spaced spin moves him 3000 forward on frames 1..10 of its 31-frame move: a long poke
  // on sight meets it.
  'building whirl with spaced spins': () => {
    const result = play(
      { gap: 13_000 },
      scripted({ 0: A4 }, hold(1, 100, LEFT)),
      scripted({ 3: A2 }),
    );
    return (
      lost(result) &&
      result.dealt === 0 &&
      has(result.events, { type: 'hit', attacker: 1, move: 'streamer-snap' }) &&
      has(result.events, { type: 'move-end', move: 'spin', reason: 'interrupted' })
    );
  },

  // Raw it is 35 frames with no guard: hit it. And the confirm is denied by guarding
  // streamer-lash, which is then punished.
  'enter-trance': () => {
    const raw = play(
      { whirl: [3, 0] },
      scripted(from(0, START['enter-trance'] ?? []), hold(4, 100, LEFT)),
      scripted({ 6: A2 }),
    );
    const denied = play(
      { whirl: [3, 0] },
      route(['streamer-lash', 'enter-trance']),
      blockThenPunish(A1),
    );
    return (
      lost(raw) &&
      has(raw.events, { type: 'move-end', move: 'enter-trance', reason: 'interrupted' }) &&
      lost(denied) &&
      has(denied.events, { type: 'block', attacker: 0, move: 'streamer-lash' }) &&
      !has(denied.events, { type: 'move-start', player: 0, move: 'enter-trance' }) &&
      has(denied.events, { type: 'hit', attacker: 1, move: 'palm' })
    );
  },

  // Guard low and stand on reaction to trance-over-turn: the string lands nothing. When a
  // string continues (after the second hit of trance-spin), the guard cancel (50) ends it. And
  // it runs out by itself.
  'the trance': () => {
    const guarded = play(TRANCE, route(['trance-spin', 'trance-over-turn']), guarding);
    const cancelled = play(
      { ...TRANCE, meter: [0, 50] },
      route(['trance-spin', 'trance-under-turn']),
      guardCancel(),
    );
    // Hitstop does not count: the few frozen ticks of the blocked string come on top.
    const waited = play(
      TRANCE,
      route(['trance-spin', 'trance-over-turn']),
      guarding,
      TRANCE_FRAMES + 30,
    );
    return (
      guarded.dealt === 0 &&
      has(guarded.events, { type: 'block', attacker: 0, move: 'trance-spin' }) &&
      has(guarded.events, { type: 'block', attacker: 0, move: 'trance-over-turn' }) &&
      lost(cancelled) &&
      /^guard-cancel/.test(
        cancelled.events.flatMap((e) =>
          e.type === 'hit' && e.attacker === 1 ? [e.move] : [],
        )[0] ?? '',
      ) &&
      !inTrance(waited.state)
    );
  },

  // A fast button in the gap after reel beats the overhead; the low is guarded crouching and
  // punished. Each cost him 1 whirl.
  'follow-ups (over-turn, under-turn)': () => {
    const banked = { whirl: [1, 0] } as const;
    const over = play(banked, route(['reel', 'over-turn']), blockThenPunish(A1));
    const under = play(banked, route(['reel', 'under-turn']), guardThenPunish(A1));
    return (
      lost(over) &&
      over.whirlSpent === 1 &&
      has(over.events, { type: 'hit', attacker: 1, move: 'palm', counter: true }) &&
      has(over.events, { type: 'move-end', move: 'over-turn', reason: 'interrupted' }) &&
      lost(under) &&
      under.whirlSpent === 1 &&
      has(under.events, { type: 'block', attacker: 0, move: 'under-turn' }) &&
      has(under.events, { type: 'hit', attacker: 1, move: 'palm' })
    );
  },

  // Blocked with no whirl and no meter it is -7: a 4-frame light punishes it.
  'reel (the advancing spin)': () => {
    const result = play({ gap: 12_000 }, route(['reel']), blockThenPunish(A1));
    return (
      lost(result) &&
      has(result.events, { type: 'block', attacker: 0, move: 'reel' }) &&
      has(result.events, { type: 'hit', attacker: 1, move: 'palm' })
    );
  },

  // The cancel into reel has a gap of reel's startup: a fast button beats it, and the 25 is gone.
  'the 25-meter advancing cancel': () => {
    const result = play({ meter: [25, 0] }, route(['spin', 'reel']), blockThenPunish(A1));
    return (
      lost(result) &&
      result.spent === 25 &&
      has(result.events, { type: 'hit', attacker: 1, move: 'palm', counter: true }) &&
      has(result.events, { type: 'move-end', move: 'reel', reason: 'interrupted' })
    );
  },

  // All are negative on block; streamer-lash is whiff-punished.
  'streamer pokes (streamer-snap, streamer-skim, streamer-lash)': () => {
    // He presses a second snap after the blocked one: the opponent's light is first.
    const snap = play({}, scripted({ 0: A2, 29: A2 }), blockThenPunish(A1));
    const skim = play({}, scripted(from(0, START['streamer-skim'] ?? [])), blockThenPunish(A1));
    // Just outside its reach: it whiffs, and the opponent steps in with its own lash.
    const whiffPunish: Policy = (state, player) =>
      !recovering(state, player) ? 0 : distance(state) > 16_500 ? facing(state, player, RIGHT) : A3;
    const lash = play({ gap: 17_500 }, route(['streamer-lash']), whiffPunish);
    return (
      lost(snap) &&
      has(snap.events, { type: 'block', attacker: 0, move: 'streamer-snap' }) &&
      has(snap.events, { type: 'hit', attacker: 1, move: 'palm' }) &&
      lost(skim) &&
      has(skim.events, { type: 'block', attacker: 0, move: 'streamer-skim' }) &&
      has(skim.events, { type: 'hit', attacker: 1, move: 'palm' }) &&
      lost(lash) &&
      !has(lash.events, { type: 'block', attacker: 0 }) &&
      has(lash.events, { type: 'hit', attacker: 1, move: 'streamer-lash' })
    );
  },

  // He cannot block in the air: the anti-air beats the jump-in, and, early, the cross-up.
  'jump-ins and air-spin': () => {
    const jumpIn = play({ gap: 16_000 }, scripted({ 0: UP | RIGHT, 22: A2 }), antiAir(9000));
    const crossUp = play({ gap: 7000 }, scripted({ 0: UP | RIGHT, 10: A4 }), antiAir(9000));
    return [jumpIn, crossUp].every(
      (result) =>
        lost(result) &&
        result.dealt === 0 &&
        has(result.events, { type: 'hit', attacker: 1, move: 'updraft' }),
    );
  },

  // Blocked it is -24: a full punish. A low attack beats its startup.
  'updraft (the anti-air)': () => {
    const blocked = play({}, route(['updraft']), blockThenPunish(A3));
    const low = play({}, route(['updraft']), scripted(from(0, [DOWN, DOWN | A1])));
    return (
      lost(blocked) &&
      has(blocked.events, { type: 'block', attacker: 0, move: 'updraft' }) &&
      has(blocked.events, { type: 'hit', attacker: 1, move: 'streamer-lash' }) &&
      lost(low) &&
      has(low.events, { type: 'hit', attacker: 1, move: 'toe-tap' }) &&
      has(low.events, { type: 'move-end', move: 'updraft', reason: 'interrupted' })
    );
  },

  // Guarded: 50 meter gone and the largest punish he gives away.
  'grand-finale (50)': () => {
    const result = play({ meter: [50, 0] }, route(['grand-finale']), blockThenPunish(A3));
    return (
      lost(result) &&
      result.spent === 50 &&
      result.dealt === 0 &&
      has(result.events, { type: 'hit', attacker: 1, move: 'streamer-lash' })
    );
  },

  // The attacker ends the string and guards: the guard cancel is blocked (-14) and punished.
  'guard-cancel (50)': () => {
    let pressed = false;
    const punish = blockThenPunish(A2);
    // One palm, then the guard; the Dervish guard-cancels late in the blockstun (tick 14).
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
      has(result.events, { type: 'hit', attacker: 1, move: 'streamer-snap' })
    );
  },
};

describe('counterplay to the eleven core options', () => {
  it('covers the eleven options of the Counterplay table', () => {
    expect(Object.keys(COUNTERPLAY)).toHaveLength(11);
  });

  const unanswered = Object.entries(COUNTERPLAY).flatMap(([option, answered]) =>
    answered() ? [] : [option],
  );

  it.each(Object.keys(COUNTERPLAY))('%s loses to an answer the table names', (option) => {
    if (!FINDINGS.includes(option)) expect(unanswered).not.toContain(option);
  });

  it('the options with no answer found are exactly the recorded findings', () => {
    expect(unanswered).toEqual(FINDINGS.filter((finding) => finding in COUNTERPLAY));
  });
});

/** One scripted answer of the answering Dervish (player 1). */
interface Answer {
  readonly name: string;
  readonly meter?: number;
  readonly policy: () => Policy;
}

/** A press on every other tick: each is a new press edge. */
const mash = (state: SimulationState, button: InputFrame) => (state.frame % 2 === 0 ? button : 0);

/** The fixed answer set, each a policy for player 1. */
const ANSWERS: readonly Answer[] = [
  { name: 'block standing', policy: () => scripted(hold(0, 400, LEFT)) },
  { name: 'block crouching', policy: () => scripted(hold(0, 400, DOWN | LEFT)) },
  {
    // Up when he starts a move; the heavy from the top of the jump.
    name: 'neutral jump',
    policy: () => (state, player) => {
      const me = state.fighters[player];
      if (!me.grounded) return me.vy <= 0 ? A3 : 0;
      return free(state, player) && actionOf(state, 0).kind === 'move' ? UP : 0;
    },
  },
  {
    name: 'throw tech',
    policy: () => (state, player) =>
      stunned(state, player, 'thrown') ? A5 : guarding(state, player),
  },
  {
    name: 'fast poke (palm)',
    policy: () => (state, player) =>
      free(state, player) && distance(state) < 8500 ? mash(state, A1) : 0,
  },
  {
    name: 'long poke (streamer-snap)',
    policy: () => (state, player) =>
      free(state, player) && distance(state) < 14_500 ? mash(state, A2) : 0,
  },
  { name: 'anti-air (updraft)', policy: () => antiAir(10_000) },
  {
    name: 'guard cancel (50 meter)',
    meter: 50,
    policy: guardCancel,
  },
  { name: 'block, then punish (palm)', policy: () => blockThenPunish(A1) },
  { name: 'block, then punish (streamer-lash)', policy: () => blockThenPunish(A3) },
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
const NOT_APPLICABLE = ['block standing', 'block crouching', 'neutral jump', 'anti-air (updraft)'];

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
 * it lands in the option's startup or trades with it (he took damage).
 */
const ON_SIGHT: Readonly<Record<string, readonly string[]>> = {
  'toe-tap': ['fast poke (palm)'],
};
/**
 * `SPENT`: the answer also guards, and he lost by the `meter` or whirl he paid for nothing: he
 * took no damage (`streamer-lash` is too slow to punish these), and no throw was teched.
 */
const SPENT: Readonly<Record<string, readonly string[]>> = {
  'over-turn': ['throw tech', 'block, then punish (streamer-lash)'],
  'under-turn': ['block, then punish (streamer-lash)'],
  'guard-cancel': ['throw tech', 'block, then punish (streamer-lash)'],
  'guard-cancel-low': ['throw tech', 'block, then punish (streamer-lash)'],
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

const FOLLOW_UPS = 'follow-ups (over-turn, under-turn)';
const STREAMERS = 'streamer pokes (streamer-snap, streamer-skim, streamer-lash)';
const UPDRAFT = 'updraft (the anti-air)';
/** Every defender `hit` (its move named) and guard-cancel `hit` of `COUNTERPLAY`. */
const CELLS: readonly Cell[] = [
  {
    option: 'enter-trance',
    asserts: 'hit palm on the blocked streamer-lash',
    move: 'streamer-lash',
    holds: blockedPunish('palm'),
  },
  {
    option: 'the trance',
    asserts: 'hit guard-cancel out of trance-spin > trance-under-turn',
    move: 'trance-spin',
    holds: cancelBeats('trance-under-turn'),
  },
  {
    option: FOLLOW_UPS,
    asserts: 'hit palm on the blocked under-turn',
    move: 'under-turn',
    holds: blockedPunish('palm'),
  },
  {
    option: 'reel (the advancing spin)',
    asserts: 'hit palm on the blocked reel',
    move: 'reel',
    holds: blockedPunish('palm'),
  },
  {
    option: STREAMERS,
    asserts: 'hit palm on the blocked streamer-skim',
    move: 'streamer-skim',
    holds: blockedPunish('palm'),
  },
  {
    option: STREAMERS,
    asserts: 'hit streamer-lash on the whiffed streamer-lash',
    move: 'streamer-lash',
    holds: whiffPunish('streamer-lash'),
  },
  {
    option: UPDRAFT,
    asserts: 'hit streamer-lash on the blocked updraft',
    move: 'updraft',
    holds: blockedPunish('streamer-lash'),
  },
  {
    option: 'grand-finale (50)',
    asserts: 'hit streamer-lash',
    move: 'grand-finale',
    holds: blockedPunish('streamer-lash'),
  },
  {
    option: 'guard-cancel (50)',
    asserts: 'hit streamer-snap on the blocked guard-cancel',
    move: 'guard-cancel',
    holds: blockedPunish('streamer-snap'),
  },
];

/** The assertions of `COUNTERPLAY` no cell stands for, each with why. */
const NO_CELL: readonly (readonly [option: string, asserts: string, category: string])[] = [
  [
    'building whirl with spaced spins',
    'hit streamer-snap, spin interrupted',
    'a startup interrupt',
  ],
  ['enter-trance', 'enter-trance interrupted', 'a startup interrupt'],
  ['the trance', 'the string guarded, and the trance running out', 'a guard and a timer: no hit'],
  [FOLLOW_UPS, 'hit palm (counter), over-turn interrupted', 'a route, and a startup interrupt'],
  [
    'the 25-meter advancing cancel',
    'hit palm (counter), reel interrupted',
    'a route, and a startup interrupt',
  ],
  [STREAMERS, 'hit palm before the second streamer-snap', 'a startup interrupt'],
  ['jump-ins and air-spin', 'hit updraft, twice', 'an anti-air answer'],
  [UPDRAFT, 'hit toe-tap, updraft interrupted', 'a startup interrupt'],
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

/** An option of the Dervish (player 0): a move or a route, from its design start state. */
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
  'air-heel': A2,
  'air-lash': A3,
  'air-spin': A4,
};

/**
 * dervish.md's "branches" list (reel, spin, the follow-ups, streamer-lash) and the trance
 * strings.
 */
const ROUTES: readonly (readonly string[])[] = [
  ['reel', 'over-turn'],
  ['reel', 'under-turn'],
  ['reel', 'grand-finale'],
  ['spin', 'over-turn'],
  ['spin', 'under-turn'],
  ['spin', 'enter-trance'],
  ['spin', 'reel'],
  ['over-turn', 'reel'],
  ['under-turn', 'reel'],
  ['streamer-lash', 'enter-trance'],
  ['streamer-lash', 'reel'],
  ['trance-spin', 'trance-over-turn'],
  ['trance-spin', 'trance-under-turn'],
  ['trance-spin', 'trance-reel'],
  ['trance-reel', 'trance-over-turn'],
  ['trance-reel', 'trance-under-turn'],
  ['trance-reel', 'grand-finale'],
  ['trance-over-turn', 'trance-reel'],
  ['trance-under-turn', 'trance-reel'],
];

const OPTIONS_TESTED: readonly Option[] = [
  ...MOVES.map(({ id, stance }): Option => {
    const { trance, whirl } = needs(id);
    const state = { trance: [trance ?? false, false], whirl: [whirl, 0] } as const;
    if (id.startsWith('guard-cancel')) {
      // Out of blockstun, holding the 50 meter.
      const low = stance === 'crouching';
      return {
        name: id,
        setup: {
          ...state,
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
        setup: { ...state, gap: 16_000 },
        policy: () => then(scripted({ 0: UP | RIGHT, 22: AIR_BUTTON[id] ?? 0 }), 41),
      };
    }
    return {
      name: id,
      setup: { ...state, meter: [id === 'grand-finale' ? 50 : 0, 0] },
      policy: () => route([id]),
    };
  }),
  ...ROUTES.map((steps): Option => ({
    name: steps.join(' > '),
    setup: {
      trance: [needs(steps[0] ?? '').trance ?? false, false],
      // What the route's whirl conditions need at its start.
      whirl: [steps.includes('enter-trance') ? 3 : 1, 0],
      meter: [100, 0],
    },
    policy: () => route(steps),
  })),
];

describe('no dominant option', () => {
  it('tests the 26 moves and the 19 routes against the 10 answers', () => {
    expect(OPTIONS_TESTED).toHaveLength(26 + 19);
    expect(ANSWERS).toHaveLength(10);
  });

  /** `option` against `answer`, each from its own start state. */
  const exchangeOf = (option: Option, answer: Answer): Exchange =>
    play(
      {
        ...option.setup,
        gap: option.setup.gap ?? 6000,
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

/**
 * Does not let him build: walks in, guards what comes, and presses palm once it is close.
 * Caravan's "Loses to".
 */
const createWalkIn = planPolicy(() => ({
  guardCancels: false,
  follow: () => undefined,
  neutral: (v) => (v.threatened(16_000) ? [guard(v)] : v.distance > 8000 ? [RIGHT] : [A1]),
}));

/**
 * A good anti-air and a patient guard: guards what comes, meets a jump with updraft, and
 * punishes with palm what it has blocked. Whirlwind's "Loses to".
 */
const createPatientGuard = planPolicy(() => ({
  guardCancels: false,
  follow: () => undefined,
  neutral: (v) => {
    if (!v.opponent.grounded) return v.distance < 10_000 ? SPECIAL_INPUTS.updraft : [0];
    if (v.threatened(16_000)) return [guard(v)];
    const theirs = v.opponentCombat.action;
    return theirs.kind === 'move' && v.distance < 8500 ? [A1] : [guard(v)];
  },
}));

describe('each plan loses to the counter-policy of its "Loses to" line', () => {
  const PLANS = [
    ['Caravan', createCaravan, 'walk in, guard, then palm', createWalkIn],
    ['Whirlwind', createWhirlwind, 'anti-air and a patient guard', createPatientGuard],
  ] as const;

  const results = PLANS.map(([plan, create, counter, createCounter]) => {
    const { state, events } = playMatch(MATCH, [create(), createCounter()]);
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
