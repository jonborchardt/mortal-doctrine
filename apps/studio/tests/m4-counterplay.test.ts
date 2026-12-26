// M4.16 (ticket 0592): the Counterplay tables of docs/characters/bishop.md (nine rows) and
// dervish.md (eleven), and each plan's "Loses to" line, with the other fighter giving the answer
// with its own moves, under the game's session (the church; free play from a crafted state for a
// row, a whole match under the game's rules for a plan). Each character's own
// `tests/counterplay.test.ts` answers with a second copy of the same fighter; those scenarios are
// not importable, so the rows are written again here with the other fighter's moves (the
// duplication of #656 and #668). An answer that does not work is a finding: it must equal
// `FINDINGS`, each entry naming its ticket, and is not fixed here.
import { matchStats } from '@mortal-doctrine/analysis';
import {
  guard as bishopGuard,
  createMission,
  createPulpit,
  planPolicy as bishopPlan,
  SPECIAL_INPUTS as BISHOP_SPECIALS,
  view as bishopView,
} from '@mortal-doctrine/character-bishop/testing';
import {
  createCaravan,
  createWhirlwind,
  guard as dervishGuard,
  planPolicy as dervishPlan,
  SPECIAL_INPUTS as DERVISH_SPECIALS,
  view as dervishView,
} from '@mortal-doctrine/character-dervish/testing';
import { mirrorFrame } from '@mortal-doctrine/movement/testing';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  deserializeState,
  serializeState,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import {
  from,
  hold,
  playMatch,
  route as playRoute,
  run,
  scripted,
  type Policy,
  type Run,
} from '@mortal-doctrine/simulation/testing';
import { describe, expect, it } from 'vitest';
import { freePlay, gameSession, type FighterId } from './m4-session';

/** The answers found not to work, each `row: answer (#ticket)`, and the plans that lose no round. */
const FINDINGS: readonly string[] = [];

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3, A4, A5 } = InputBit;

type Combat = SimulationState['combat'][number];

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
/** The move `player` is in, from its own move list. */
const moveOf = (state: SimulationState, player: 0 | 1) => {
  const { action, data } = state.combat[player];
  return action.kind === 'move' ? data.moves.find(({ id }) => id === action.move) : undefined;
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
  const theirs = actionOf(state, opponentOf(player));
  const move = moveOf(state, opponentOf(player));
  return theirs.kind === 'move' && move !== undefined && theirs.frame >= move.startup + move.active;
}

/** Each fighter's own guard (by the level of what is coming), held every tick. */
const guarding =
  (fighter: FighterId): Policy =>
  (state, player) =>
    facing(
      state,
      player,
      fighter === 'bishop'
        ? bishopGuard(bishopView(state, player))
        : dervishGuard(dervishView(state, player)),
    );

const crouched = (button: InputFrame) => [DOWN, DOWN | button];
/** The inputs that start the moves the rows play, facing right, the button on the last frame. */
const START: Readonly<Record<FighterId, Readonly<Record<string, readonly InputFrame[]>>>> = {
  bishop: {
    'open-hand': [A1],
    usher: [A2],
    'finger-wag': [RIGHT | A3],
    'turn-old': [A4],
    'pole-jab': [A1],
    'banner-swing': [A2],
    'pole-prod': crouched(A2),
    hoist: [A3],
    ...BISHOP_SPECIALS,
  },
  dervish: {
    palm: [A1],
    'streamer-snap': [A2],
    'streamer-skim': crouched(A2),
    'streamer-lash': [A3],
    spin: [A4],
    'trance-spin': [A4],
    ...DERVISH_SPECIALS,
  },
};
const MOVES = {
  bishop: freePlay('bishop', 'bishop').combat?.[0].moves ?? [],
  dervish: freePlay('dervish', 'dervish').combat?.[0].moves ?? [],
};

/** Player 0 (`fighter`) plays a route through its cancel graph; afterwards it guards. */
const route = (fighter: FighterId, steps: readonly string[]) =>
  playRoute(steps, { start: START[fighter], moves: MOVES[fighter], after: guarding(fighter) });

/**
 * Guards (the fighter's own guard, or `guard`) until it has blocked, then presses `button` on its
 * first free tick: the punish, or the fast button in the gap of a string. A standing button out
 * of a crouching guard takes one tick to stand up first.
 */
function blockThenPunish(
  fighter: FighterId,
  button: InputFrame,
  guard: Policy = guarding(fighter),
): Policy {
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
    return guard(state, player);
  };
}

/** Guards; once the opponent's move is past its active frames and it is free, presses `button`. */
function guardThenPunish(
  fighter: FighterId,
  button: InputFrame,
  guard: Policy = guarding(fighter),
): Policy {
  const punish = blockThenPunish(fighter, button, guard);
  return (state, player) =>
    recovering(state, player) ? punish(state, player) : guard(state, player);
}

/** A standing guard, or a crouching one, held every tick. */
const STANDING: Policy = (state, player) => facing(state, player, LEFT);
const CROUCHING: Policy = (state, player) => facing(state, player, DOWN | LEFT);

/**
 * The guard cancel: guards, and out of blockstun presses A3 + A4 once the opponent's move has no
 * hit left to come.
 */
const guardCancel =
  (fighter: FighterId): Policy =>
  (state, player) => {
    const theirs = actionOf(state, opponentOf(player));
    const move = moveOf(state, opponentOf(player));
    const groups = new Set(move?.hitboxes.flatMap(({ boxes }) => boxes.map((b) => b.group)));
    const last = theirs.kind !== 'move' || theirs.connected.length >= groups.size;
    return stunned(state, player, 'blockstun') && last
      ? (state.fighters[player].crouching ? DOWN : 0) | A3 | A4
      : guarding(fighter)(state, player);
  };

/** One player's crafted start: `meter`, character state values (a trance gets its full timer). */
interface Side {
  readonly meter?: number;
  readonly state?: Readonly<Record<string, number>>;
}
interface Setup {
  /** Distance between the origins; 6000 is point blank (the pushboxes touch). */
  readonly gap?: number;
  readonly sides?: readonly [Side, Side];
}

/** A free-play exchange of `one` (player 0, at x 40000) against `two`, set up as asked. */
function exchangeState(one: FighterId, two: FighterId, setup: Setup = {}): SimulationState {
  const initial = createInitialState(freePlay(one, two));
  const { gap = 6000 } = setup;
  const side = (player: 0 | 1): Combat => {
    const combat = initial.combat[player];
    const { meter = 0, state } = setup.sides?.[player] ?? {};
    const trance = combat.data.state?.find(({ id }) => id === 'trance');
    const timer = trance?.kind === 'mode' && state?.trance === 1 ? trance.frames : undefined;
    return {
      ...combat,
      resources: { meter },
      ...(state && { state: { ...combat.state, ...state } }),
      ...(timer !== undefined && { stateTimers: { trance: timer } }),
    };
  };
  const [f0, f1] = initial.fighters;
  return deserializeState(
    serializeState({
      ...initial,
      fighters: [
        { ...f0, x: 40_000 },
        { ...f1, x: 40_000 + gap },
      ],
      combat: [side(0), side(1)],
    }),
  );
}

/** What an exchange cost player 0, whose option is tested. */
interface Exchange {
  /** Damage of the unblocked hits (and throws) he took and dealt. */
  readonly taken: number;
  readonly dealt: number;
  /** `meter` he spent (guard cancel, cancel entries, costed moves), and whirl on follow-ups. */
  readonly spent: number;
  readonly whirlSpent: number;
  readonly events: readonly SimulationEvent[];
  readonly state: SimulationState;
}

const total = (record: Readonly<Record<string, number>>) =>
  Object.values(record).reduce((sum, amount) => sum + amount, 0);

function exchange({ events, state }: Run): Exchange {
  const damage = (attacker: 0 | 1) =>
    events.reduce(
      (sum, e) => sum + (e.type === 'hit' && e.attacker === attacker ? e.damage : 0),
      0,
    );
  const data = [state.combat[0].data, state.combat[1].data] as const;
  const { moves, resources } = matchStats(data, events).players[0];
  const { stun, cancel, move } = resources.meter?.spent ?? { stun: {}, cancel: {}, move: {} };
  // Each start of a move with a negative `onStart` whirl effect paid that much.
  const whirlSpent = data[0].moves.reduce(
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
    spent: total(stun) + total(cancel) + total(move),
    whirlSpent,
    events,
    state,
  };
}

/** He lost the exchange: he took more than he dealt, or paid and landed nothing. */
const lost = ({ taken, dealt, spent, whirlSpent }: Exchange) =>
  taken > dealt || (spent + whirlSpent > 0 && dealt === 0);

const has = (events: readonly SimulationEvent[], match: Partial<SimulationEvent>) =>
  events.some((event) =>
    Object.entries(match).every(([key, value]) => Reflect.get(event, key) === value),
  );
/** Player 1 hit with one of `moves`. */
const hitBy = (events: readonly SimulationEvent[], ...moves: readonly string[]) =>
  events.some((e) => e.type === 'hit' && e.attacker === 1 && moves.includes(e.move));

/** The Bishop takes the option (player 0); the Dervish answers (player 1). */
const bishop = (setup: Setup, option: Policy, answer: Policy, ticks = 200): Exchange =>
  exchange(run(exchangeState('bishop', 'dervish', setup), option, answer, ticks));
/** The Dervish takes the option (player 0); the Bishop answers (player 1). */
const dervish = (setup: Setup, option: Policy, answer: Policy, ticks = 200): Exchange =>
  exchange(run(exchangeState('dervish', 'bishop', setup), option, answer, ticks));

const OLD = { testament: 1 } as const;

/** bishop.md's Counterplay table, each row's answers given by the Dervish. */
const BISHOP_ROWS: Readonly<Record<string, Readonly<Record<string, () => boolean>>>> = {
  'the Testament switch (raw turn-old / turn-new)': {
    // 14 to 16 frames with no guard: a long poke on sight, or close a light, hits it.
    'streamer-snap hits turn-old from range': () => {
      const result = bishop(
        { gap: 11_000 },
        scripted({ 0: A4 }, hold(1, 60, LEFT)),
        scripted({ 3: A2 }),
      );
      return (
        lost(result) &&
        has(result.events, { type: 'move-end', move: 'turn-old', reason: 'interrupted' })
      );
    },
    'palm hits turn-new close': () => {
      const result = bishop(
        { sides: [{ state: OLD }, {}] },
        scripted({ 0: A4 }, hold(1, 60, LEFT)),
        scripted({ 3: A1 }),
      );
      return (
        lost(result) &&
        has(result.events, { type: 'move-end', move: 'turn-new', reason: 'interrupted' })
      );
    },
  },
  'the costed switch (25)': {
    // After turn-old on block he is +2 but in Old (7 frames at the fastest): out of a standing
    // block (the special is a mid), a light pressed as he switches takes the turn back.
    'a light takes the turn back after turn-old on block': () => {
      const switching = (state: SimulationState) => {
        const action = actionOf(state, 0);
        return (
          state.combat[0].state?.testament === 1 ||
          (action.kind === 'move' && action.move === 'turn-old')
        );
      };
      const answer: Policy = (state, player) =>
        free(state, player) && switching(state) ? A1 : STANDING(state, player);
      const result = bishop(
        { sides: [{ meter: 25 }, {}] },
        route('bishop', ['outreach', 'turn-old', 'pole-jab']),
        answer,
      );
      return lost(result) && result.spent === 25 && hitBy(result.events, 'palm', 'toe-tap');
    },
  },
  'New pressure (lights, usher, tick throws)': {
    'the throw tech': () => {
      const tech: Policy = (state, player) =>
        stunned(state, player, 'thrown') ? A5 : facing(state, player, DOWN | LEFT);
      const result = bishop({}, scripted({ 0: A1, 20: A5 }, hold(40, 200, LEFT)), tech);
      return (
        has(result.events, { type: 'throw', attacker: 0 }) &&
        has(result.events, { type: 'throw-tech', player: 1 }) &&
        result.dealt === 0
      );
    },
    'standing on reaction to finger-wag, then a punish': () => {
      const result = bishop({}, route('bishop', ['finger-wag']), blockThenPunish('dervish', A1));
      return lost(result) && has(result.events, { type: 'block', attacker: 0, move: 'finger-wag' });
    },
    'the guard cancel when the string continues': () => {
      const result = bishop(
        { sides: [{}, { meter: 50 }] },
        route('bishop', ['open-hand', 'usher']),
        guardCancel('dervish'),
      );
      return lost(result) && hitBy(result.events, 'guard-cancel', 'guard-cancel-low');
    },
  },
  outreach: {
    // Blocked (standing: it is a mid) without 25 meter it is -5: a light punishes it.
    'a block, then a punish': () => {
      const result = bishop(
        {},
        route('bishop', ['outreach']),
        blockThenPunish('dervish', A1, STANDING),
      );
      return lost(result) && hitBy(result.events, 'palm');
    },
  },
  'collection (the projectile)': {
    // A jump over the purse on a read, into a punish of the 48 frames.
    'a jump over the purse into a punish': () => {
      const jumpIn: Policy = (state, player) => {
        const me = state.fighters[player];
        if (!me.grounded) return me.vy < 0 && me.y < 19_000 ? A2 : 0;
        const theirs = actionOf(state, 0);
        return theirs.kind === 'move' && theirs.move === 'collection' && theirs.frame < 3
          ? facing(state, player, UP | RIGHT)
          : 0;
      };
      const result = bishop(
        { gap: 23_000, sides: [{ state: OLD }, {}] },
        route('bishop', ['collection']),
        jumpIn,
      );
      return (
        lost(result) &&
        hitBy(result.events, 'air-heel') &&
        !has(result.events, { type: 'block', attacker: 0 })
      );
    },
  },
  'pole pokes (pole-jab, banner-swing, pole-skim)': {
    // He presses a second jab after the blocked one: the Dervish's light is first.
    'a block, then a light before the next jab': () => {
      const result = bishop(
        { sides: [{ state: OLD }, {}] },
        scripted({ 0: A1, 24: A1 }),
        blockThenPunish('dervish', A1),
      );
      return lost(result) && hitBy(result.events, 'palm');
    },
    'a whiff punish of banner-swing': () => {
      const whiffPunish: Policy = (state, player) =>
        !recovering(state, player)
          ? 0
          : distance(state) > 14_500
            ? facing(state, player, RIGHT)
            : A2;
      const result = bishop(
        { gap: 16_500, sides: [{ state: OLD }, {}] },
        route('bishop', ['banner-swing']),
        whiffPunish,
      );
      return lost(result) && hitBy(result.events, 'streamer-snap');
    },
    'crouching under pole-prod': () => {
      const under: Policy = (state, player) => (recovering(state, player) ? DOWN | A1 : DOWN);
      const result = bishop({ sides: [{ state: OLD }, {}] }, route('bishop', ['pole-prod']), under);
      return lost(result) && hitBy(result.events, 'toe-tap');
    },
  },
  'hoist (the anti-air)': {
    'a block, then a punish': () => {
      const result = bishop(
        { sides: [{ state: OLD }, {}] },
        route('bishop', ['hoist']),
        blockThenPunish('dervish', A2),
      );
      return lost(result) && hitBy(result.events, 'streamer-snap');
    },
    'baited with an empty walk-in, then a punish': () => {
      const bait: Policy = (state, player) =>
        !recovering(state, player) ? 0 : distance(state) > 9000 ? facing(state, player, RIGHT) : A2;
      const result = bishop(
        { gap: 10_000, sides: [{ state: OLD }, {}] },
        route('bishop', ['hoist']),
        bait,
      );
      return lost(result) && has(result.events, { type: 'hit', attacker: 1 });
    },
  },
  'final-appeal (50)': {
    'a guard, then the largest punish': () => {
      const result = bishop(
        { sides: [{ state: OLD, meter: 50 }, {}] },
        route('bishop', ['final-appeal']),
        blockThenPunish('dervish', A3),
      );
      return lost(result) && result.spent === 50 && hitBy(result.events, 'streamer-lash');
    },
  },
  'guard-cancel (50)': {
    // One palm, then the guard; the Bishop guard-cancels late in the blockstun (tick 14).
    'an attacker who stops pressing and guards': () => {
      let pressed = false;
      const punish = blockThenPunish('dervish', A2);
      const answer: Policy = (state, player) => {
        if (pressed) return punish(state, player);
        pressed = true;
        return A1;
      };
      const result = bishop(
        { sides: [{ meter: 50 }, {}] },
        scripted(hold(0, 13, LEFT), { 14: A3 | A4 }, hold(16, 200, LEFT)),
        answer,
      );
      return (
        lost(result) &&
        result.spent === 50 &&
        has(result.events, { type: 'block', attacker: 0, move: 'guard-cancel' }) &&
        hitBy(result.events, 'streamer-snap')
      );
    },
  },
};

/** The Bishop's anti-air: in Old, `hoist` when the opponent is in the air within `reach`. */
const hoistAntiAir =
  (reach: number): Policy =>
  (state, player) =>
    free(state, player) && !state.fighters[opponentOf(player)].grounded && distance(state) <= reach
      ? A3
      : 0;

const TRANCE = { sides: [{ state: { trance: 1 } }, {}] } as const;

/** dervish.md's Counterplay table, each row's answers given by the Bishop. */
const DERVISH_ROWS: Readonly<Record<string, Readonly<Record<string, () => boolean>>>> = {
  'building whirl with spaced spins': {
    // Each spaced spin moves him forward: pole-jab, in Old, meets it.
    'a long poke meets it': () => {
      const result = dervish(
        { gap: 13_000, sides: [{}, { state: OLD }] },
        scripted({ 0: A4 }, hold(1, 100, LEFT)),
        scripted({ 3: A1 }),
      );
      return (
        lost(result) &&
        result.dealt === 0 &&
        hitBy(result.events, 'pole-jab') &&
        has(result.events, { type: 'move-end', move: 'spin', reason: 'interrupted' })
      );
    },
  },
  'enter-trance': {
    'raw, a hit during its 35 frames': () => {
      const result = dervish(
        { sides: [{ state: { whirl: 3 } }, {}] },
        scripted(from(0, START.dervish['enter-trance'] ?? []), hold(4, 100, LEFT)),
        scripted({ 6: A2 }),
      );
      return (
        lost(result) &&
        has(result.events, { type: 'move-end', move: 'enter-trance', reason: 'interrupted' })
      );
    },
    'the confirm denied by guarding streamer-lash': () => {
      const result = dervish(
        { sides: [{ state: { whirl: 3 } }, {}] },
        route('dervish', ['streamer-lash', 'enter-trance']),
        blockThenPunish('bishop', A1),
      );
      return (
        lost(result) &&
        has(result.events, { type: 'block', attacker: 0, move: 'streamer-lash' }) &&
        !has(result.events, { type: 'move-start', player: 0, move: 'enter-trance' }) &&
        hitBy(result.events, 'open-hand')
      );
    },
  },
  'the trance': {
    'a guard, standing on reaction to trance-over-turn': () => {
      const result = dervish(
        TRANCE,
        route('dervish', ['trance-spin', 'trance-over-turn']),
        guarding('bishop'),
      );
      return (
        result.dealt === 0 &&
        has(result.events, { type: 'block', attacker: 0, move: 'trance-spin' }) &&
        has(result.events, { type: 'block', attacker: 0, move: 'trance-over-turn' })
      );
    },
    'the guard cancel when a string continues': () => {
      const result = dervish(
        { sides: [{ state: { trance: 1 } }, { meter: 50 }] },
        route('dervish', ['trance-spin', 'trance-under-turn']),
        guardCancel('bishop'),
      );
      return lost(result) && hitBy(result.events, 'guard-cancel', 'guard-cancel-low');
    },
    'it runs out by itself': () => {
      const result = dervish(
        TRANCE,
        route('dervish', ['trance-spin', 'trance-over-turn']),
        guarding('bishop'),
        450,
      );
      return result.state.combat[0].state?.trance === 0;
    },
  },
  'follow-ups (over-turn, under-turn)': {
    'a fast button in the gap after reel beats over-turn': () => {
      const result = dervish(
        { sides: [{ state: { whirl: 1 } }, {}] },
        route('dervish', ['reel', 'over-turn']),
        blockThenPunish('bishop', A1),
      );
      return (
        lost(result) &&
        result.whirlSpent === 1 &&
        hitBy(result.events, 'open-hand') &&
        has(result.events, { type: 'move-end', move: 'over-turn', reason: 'interrupted' })
      );
    },
    // Guard low and stand late: the low comes inside reel's blockstun, which keeps its height.
    'under-turn guarded low, then a punish': () => {
      const result = dervish(
        { sides: [{ state: { whirl: 1 } }, {}] },
        route('dervish', ['reel', 'under-turn']),
        guardThenPunish('bishop', A1, CROUCHING),
      );
      return (
        lost(result) &&
        result.whirlSpent === 1 &&
        has(result.events, { type: 'block', attacker: 0, move: 'under-turn' }) &&
        hitBy(result.events, 'open-hand')
      );
    },
  },
  'reel (the advancing spin)': {
    'a block, then a punish': () => {
      const result = dervish(
        { gap: 12_000 },
        route('dervish', ['reel']),
        blockThenPunish('bishop', A1),
      );
      return (
        lost(result) &&
        has(result.events, { type: 'block', attacker: 0, move: 'reel' }) &&
        hitBy(result.events, 'open-hand')
      );
    },
  },
  'the 25-meter advancing cancel': {
    'a fast button in the gap of the cancel': () => {
      const result = dervish(
        { sides: [{ meter: 25 }, {}] },
        route('dervish', ['spin', 'reel']),
        blockThenPunish('bishop', A1),
      );
      return (
        lost(result) &&
        result.spent === 25 &&
        hitBy(result.events, 'open-hand') &&
        has(result.events, { type: 'move-end', move: 'reel', reason: 'interrupted' })
      );
    },
  },
  'streamer pokes (streamer-snap, streamer-skim, streamer-lash)': {
    'streamer-snap blocked, then a light before the next': () => {
      const result = dervish({}, scripted({ 0: A2, 29: A2 }), blockThenPunish('bishop', A1));
      return (
        lost(result) &&
        has(result.events, { type: 'block', attacker: 0, move: 'streamer-snap' }) &&
        hitBy(result.events, 'open-hand')
      );
    },
    'streamer-skim blocked, then a punish': () => {
      const result = dervish(
        {},
        scripted(from(0, START.dervish['streamer-skim'] ?? [])),
        blockThenPunish('bishop', A1),
      );
      return (
        lost(result) &&
        has(result.events, { type: 'block', attacker: 0, move: 'streamer-skim' }) &&
        hitBy(result.events, 'open-hand', 'knuckle-rap')
      );
    },
    'a whiff punish of streamer-lash': () => {
      const whiffPunish: Policy = (state, player) =>
        !recovering(state, player)
          ? 0
          : distance(state) > 14_500
            ? facing(state, player, RIGHT)
            : A1;
      const result = dervish(
        { gap: 17_500, sides: [{}, { state: OLD }] },
        route('dervish', ['streamer-lash']),
        whiffPunish,
      );
      return (
        lost(result) &&
        !has(result.events, { type: 'block', attacker: 0 }) &&
        hitBy(result.events, 'pole-jab')
      );
    },
  },
  'jump-ins and air-spin': {
    'hoist beats the jump-in': () => {
      const result = dervish(
        { gap: 16_000, sides: [{}, { state: OLD }] },
        scripted({ 0: UP | RIGHT, 22: A2 }),
        hoistAntiAir(10_000),
      );
      return lost(result) && result.dealt === 0 && hitBy(result.events, 'hoist');
    },
    'an early hoist beats the air-spin cross-up': () => {
      const result = dervish(
        { gap: 7000, sides: [{}, { state: OLD }] },
        scripted({ 0: UP | RIGHT, 10: A4 }),
        hoistAntiAir(10_000),
      );
      return lost(result) && result.dealt === 0 && hitBy(result.events, 'hoist');
    },
  },
  'updraft (the anti-air)': {
    'a block, then a full punish': () => {
      const result = dervish({}, route('dervish', ['updraft']), blockThenPunish('bishop', A3));
      return (
        lost(result) &&
        has(result.events, { type: 'block', attacker: 0, move: 'updraft' }) &&
        hitBy(result.events, 'glad-hand')
      );
    },
    'a low attack beats its startup': () => {
      const result = dervish({}, route('dervish', ['updraft']), scripted(from(0, crouched(A2))));
      return (
        lost(result) &&
        hitBy(result.events, 'shin-kick') &&
        has(result.events, { type: 'move-end', move: 'updraft', reason: 'interrupted' })
      );
    },
  },
  'grand-finale (50)': {
    'a guard, then the largest punish': () => {
      const result = dervish(
        { sides: [{ meter: 50 }, {}] },
        route('dervish', ['grand-finale']),
        blockThenPunish('bishop', A3),
      );
      return (
        lost(result) &&
        result.spent === 50 &&
        result.dealt === 0 &&
        hitBy(result.events, 'glad-hand')
      );
    },
  },
  'guard-cancel (50)': {
    // One open-hand, then the guard; the Dervish guard-cancels late in the blockstun (tick 14).
    'an attacker who stops pressing and guards': () => {
      let pressed = false;
      const punish = blockThenPunish('bishop', A2);
      const answer: Policy = (state, player) => {
        if (pressed) return punish(state, player);
        pressed = true;
        return A1;
      };
      const result = dervish(
        { sides: [{ meter: 50 }, {}] },
        scripted(hold(0, 13, LEFT), { 14: A3 | A4 }, hold(16, 200, LEFT)),
        answer,
      );
      return (
        lost(result) &&
        result.spent === 50 &&
        has(result.events, { type: 'block', attacker: 0, move: 'guard-cancel' }) &&
        hitBy(result.events, 'usher')
      );
    },
  },
};

/** Each answer that did not work, `row: answer`. */
const failing = (rows: Readonly<Record<string, Readonly<Record<string, () => boolean>>>>) =>
  Object.entries(rows).flatMap(([row, answers]) =>
    Object.entries(answers).flatMap(([answer, works]) => (works() ? [] : [`${row}: ${answer}`])),
  );
const findings = (prefix: string) =>
  FINDINGS.filter((entry) => !entry.includes(' plan')).flatMap((entry) => {
    const [, row = ''] = /^(.*?) \(#\d+\)$/.exec(entry) ?? [];
    return row.startsWith(prefix) ? [row.slice(prefix.length)] : [];
  });

describe.each([
  ['bishop.md', 'the Bishop', 'the Dervish', BISHOP_ROWS, 9],
  ['dervish.md', 'the Dervish', 'the Bishop', DERVISH_ROWS, 11],
] as const)('%s Counterplay against %s, answered by %s', (doc, _option, _answer, rows, count) => {
  it(`covers the ${count} rows of the table`, () => {
    expect(Object.keys(rows)).toHaveLength(count);
  });

  it('the answers that do not work are exactly the recorded findings', () => {
    const found = failing(rows);
    console.log(`${doc}: answers that did not work: ${found.length ? found.join('; ') : 'none'}`);
    expect(found).toEqual(findings(`${doc}: `));
  });
});

/** Walks in, guards what comes and presses its light once it is close. */
const walkIn = (fighter: FighterId) =>
  (fighter === 'bishop' ? bishopPlan : dervishPlan)(() => ({
    guardCancels: false,
    follow: () => undefined,
    neutral: (v: { threatened(reach: number): boolean; distance: number }) =>
      v.threatened(16_000)
        ? [fighter === 'bishop' ? LEFT : DOWN | LEFT]
        : v.distance > 8000
          ? [RIGHT]
          : [A1],
  }));

/** The Dervish keeps him out: backs away when close and pokes streamer-snap in its range. */
const createKeepOut = dervishPlan(() => ({
  guardCancels: false,
  follow: () => undefined,
  neutral: (v) => {
    if (v.threatened(16_000)) return [dervishGuard(v)];
    return v.distance < 9000 ? [LEFT] : v.distance <= 13_000 ? [A2] : [0];
  },
}));

/**
 * The Bishop's anti-air and patient guard: in Old, `hoist` against a jump, his guard against what
 * comes, and `banner-swing` when the opponent is in a move in its range (the swing against the
 * advancing `reel`, as the Matchup sections put it).
 */
const createPatientGuard = bishopPlan(() => ({
  guardCancels: false,
  follow: () => undefined,
  neutral: (v) => {
    if (v.testament === 'new') return [A4];
    if (!v.opponent.grounded) return v.distance < 11_000 ? [A3] : [0];
    if (v.threatened(16_000)) return [bishopGuard(v)];
    return v.opponentCombat.action.kind === 'move' && v.distance < 13_000 ? [A2] : [bishopGuard(v)];
  },
}));

describe('each plan loses a round to the other fighter playing its "Loses to" line', () => {
  const PLANS = [
    [
      'Pulpit',
      'bishop',
      createPulpit,
      'the Dervish walks in and stays',
      'dervish',
      walkIn('dervish'),
    ],
    ['Mission', 'bishop', createMission, 'the Dervish keeps him out', 'dervish', createKeepOut],
    [
      'Caravan',
      'dervish',
      createCaravan,
      'the Bishop walks in and stays',
      'bishop',
      walkIn('bishop'),
    ],
    [
      'Whirlwind',
      'dervish',
      createWhirlwind,
      'the Bishop anti-airs and guards',
      'bishop',
      createPatientGuard,
    ],
  ] as const;

  const results = PLANS.map(([plan, fighter, create, counter, other, createCounter]) => {
    const { state, events } = playMatch(gameSession(fighter, other), [create(), createCounter()]);
    const rounds = events.flatMap((e) => (e.type === 'round-end' ? [e.winner] : []));
    return { plan, counter, rounds, ended: state.match?.phase === 'match-end' };
  });
  const unbeaten = results
    .filter(({ rounds }) => !rounds.some((winner) => winner === 1))
    .map(({ plan }) => `${plan} plan`);

  it.each(results)('$plan against "$counter"', ({ plan, counter, rounds, ended }) => {
    console.log(
      `${plan} against "${counter}": round winners ${JSON.stringify(rounds)} (0: the plan)`,
    );
    expect(ended).toBe(true);
  });

  it('the plans that lose no round are exactly the recorded findings', () => {
    expect(unbeaten).toEqual(
      FINDINGS.flatMap((entry) => {
        const [, plan = ''] = /^(.* plan)(?: .*)? \(#\d+\)$/.exec(entry) ?? [];
        return plan ? [plan] : [];
      }),
    );
  });
});
