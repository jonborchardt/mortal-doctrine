// Match flow through `step` (M4.02, ticket 0578): the frame tables of `intro`, `fight`,
// `round-end` and `match-end`, the KO tick, the round reset against a fresh state, double KOs,
// the end of a match, the edge cases (hitstop, throw, projectile, combo, inputs from before the
// reset), the events and their order, mirror symmetry, determinism and restore in every phase,
// and the round timer and time-out (M4.03, ticket 0579), the round winner (M4.04, ticket 0580),
// and nothing connecting once a round is decided, a time-out included (ticket 0613).
// The combat-side rules (`knockOut`, `resetCombat`) are also tested in
// packages/combat/tests/knockout.test.ts; replay equivalence is in packages/replay/tests.
import { combatBoxes, projectileBoxes, type FighterCombatData } from '@mortal-doctrine/combat';
import {
  CHAIN_LIGHT,
  FIXTURE_COMBAT_DATA,
  FIXTURE_COMMANDS,
  MOVE_SET_BURST,
  MOVE_SET_FIREBALL,
  MOVE_SET_THROW,
  MOVE_SET_THROW_DATA,
  moveSetCommands,
  moveSetFighter,
  PUNCH,
  TWO_HIT_FIREBALL,
} from '@mortal-doctrine/combat/testing';
import type { CommandDefinition } from '@mortal-doctrine/commands';
import { CHARGE } from '@mortal-doctrine/commands/testing';
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  DEFAULT_MATCH_RULES,
  deserializeState,
  SCHEMA_VERSION,
  serializeState,
  simulationStateSchema,
  step,
  type InitialStateOptions,
  type MatchRules,
  type SimulationEvent,
  type SimulationState,
} from '../src/index';
import { MATCH_ARENA, SHORT_MATCH_RULES } from '../src/testing';

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3, A4, A5, A6 } = InputBit;
const EVERYTHING = RIGHT | UP | A1 | A2 | A3 | A4 | A5 | A6;
const MATCH_TYPES = ['round-start', 'fight', 'ko', 'time-up', 'round-end', 'match-end'];

const I = SHORT_MATCH_RULES.introFrames; // 5
const E = SHORT_MATCH_RULES.roundEndFrames; // 7
/** The fixture jab (A1): 3 startup, 50 damage. One jab knocks a `FRAIL` fighter out. */
const FRAIL: FighterCombatData = { ...FIXTURE_COMBAT_DATA, maxHealth: 50 };
const JAB_TICKS = 3;

/** Fixture fighters 7000 apart (`MATCH_ARENA`), 50 health each, short non-default rules. */
const OPTIONS = {
  seed: 7,
  commands: FIXTURE_COMMANDS,
  combat: [FRAIL, FRAIL],
  arena: MATCH_ARENA,
  match: SHORT_MATCH_RULES,
} satisfies InitialStateOptions;

interface Tick {
  /** The state the tick ran on. */
  readonly before: SimulationState;
  readonly state: SimulationState;
  readonly events: readonly SimulationEvent[];
}
type Script = (state: SimulationState) => FrameInputs;

function play(state: SimulationState, script: Script, count: number): Tick[] {
  const ticks: Tick[] = [];
  for (let i = 0; i < count; i++) {
    const result = step(state, script(state));
    ticks.push({ before: state, ...result });
    state = result.state;
  }
  return ticks;
}

/** A script from each player's inputs by frame (0 where none is given). */
const byFrame =
  (p0: Record<number, InputFrame>, p1: Record<number, InputFrame> = {}): Script =>
  ({ frame }) => [p0[frame] ?? 0, p1[frame] ?? 0];
/** `input` held on frames `from..to`. */
const held = (from: number, to: number, input: InputFrame): Record<number, InputFrame> =>
  Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [from + i, input]));

const last = (ticks: readonly Tick[]) => ticks.at(-1)!.state;
const matchOf = (state: SimulationState) => state.match!;
const health = (state: SimulationState) => state.combat.map((fighter) => fighter.health);
const stunOf = (state: SimulationState, player: 0 | 1) => {
  const { action } = state.combat[player];
  return action.kind === 'stun' ? action.stun : action.kind;
};
const matchEvents = (ticks: readonly Tick[]) =>
  ticks.flatMap((tick) => tick.events.filter((event) => MATCH_TYPES.includes(event.type)));
const typesOf = (tick: Tick | undefined) => tick?.events.map((event) => event.type);
/** The tick that ran frame `frame`. */
const tickAt = (ticks: readonly Tick[], frame: number) =>
  ticks.find((tick) => tick.before.frame === frame)!;

/**
 * Every tick's state is the same text after a serialize and deserialize round trip, and the
 * restored state continues under `script` to the run's final state.
 */
function expectRestorable(ticks: readonly Tick[], script: Script) {
  const final = serializeState(last(ticks));
  ticks.forEach((tick, index) => {
    const text = serializeState(tick.state);
    const restored = deserializeState(text);
    expect(serializeState(restored), `frame ${tick.state.frame}`).toBe(text);
    const rest = play(restored, script, ticks.length - 1 - index);
    expect(serializeState(rest.at(-1)?.state ?? restored), `from frame ${tick.state.frame}`).toBe(
      final,
    );
  });
}

// The frame table of a match in which each round's winner jabs on the first `fight` tick:
// round r's intro starts on tick START[r], its fight on FIGHT[r], its KO lands on KO[r].
const START = [0, I + JAB_TICKS + E + 1, 2 * (I + JAB_TICKS + E + 1)] as const; // 0, 16, 32
const FIGHT = START.map((start) => start + I); // 5, 21, 37
const KO = FIGHT.map((fight) => fight + JAB_TICKS); // 8, 24, 40
/** One jab per round on its first `fight` tick, by `winners[round]` (`'both'`: a trade). */
const jabs = (...winners: readonly (0 | 1 | 'both')[]): Script => {
  const presses = (player: 0 | 1) =>
    Object.fromEntries(
      winners.flatMap((winner, round) =>
        winner === player || winner === 'both' ? [[FIGHT[round]!, A1]] : [],
      ),
    );
  return byFrame(presses(0), presses(1));
};
const THREE_ROUNDS = jabs(0, 1, 0);
/** Ticks until the match that ends on round 3's KO is in `match-end`, and a few more. */
const FULL = KO[2]! + E + 11;

describe('match rules and options', () => {
  it('has the default rules the ticket lists', () => {
    expect(DEFAULT_MATCH_RULES).toEqual({
      roundsToWin: 2,
      introFrames: 90,
      roundEndFrames: 180,
      timerFrames: 5940,
    });
  });

  it('starts round 1 in intro with no wins, and round-trips', () => {
    const state = createInitialState({ ...OPTIONS, match: DEFAULT_MATCH_RULES });
    expect(state.match).toEqual({
      rules: DEFAULT_MATCH_RULES,
      round: 1,
      phase: 'intro',
      elapsed: 0,
      wins: [0, 0],
      timer: 5940,
    });
    expect(deserializeState(serializeState(state))).toEqual(state);
  });

  it('rejects invalid rules, naming the path', () => {
    for (const rules of [
      { ...SHORT_MATCH_RULES, roundsToWin: 0 },
      { ...SHORT_MATCH_RULES, introFrames: 0 },
      { ...SHORT_MATCH_RULES, roundEndFrames: 1.5 },
      { ...SHORT_MATCH_RULES, roundEndFrames: 2 ** 31 },
    ]) {
      expect(() => createInitialState({ ...OPTIONS, match: rules })).toThrow(
        /state\.match\.rules\./,
      );
    }
    const extra = { ...SHORT_MATCH_RULES, timer: 99 } as MatchRules;
    expect(() => createInitialState({ ...OPTIONS, match: extra })).toThrow(/state\.match\.rules/);
  });

  it('rejects a match slice that contradicts itself', () => {
    const state = createInitialState(OPTIONS);
    const withMatch = (patch: object) =>
      JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        state: { ...state, match: { ...state.match, ...patch } },
      });
    expect(() => deserializeState(withMatch({ elapsed: I }))).toThrow(/state\.match\.elapsed/);
    expect(() => deserializeState(withMatch({ wins: [3, 0] }))).toThrow(/state\.match\.wins\.0/);
    expect(() => deserializeState(withMatch({ wins: [2, 0] }))).toThrow(/state\.match\.result/);
    expect(() => deserializeState(withMatch({ phase: 'match-end' }))).toThrow(
      /state\.match\.phase/,
    );
  });
});

describe('free play (no match rules)', () => {
  const FREE = {
    seed: OPTIONS.seed,
    commands: OPTIONS.commands,
    combat: OPTIONS.combat,
    arena: OPTIONS.arena,
  } satisfies InitialStateOptions;

  it('has no match key, before or after stepping, and emits no match event', () => {
    const initial = createInitialState(FREE);
    expect('match' in initial).toBe(false);
    const ticks = play(initial, jabs(0, 0, 0), FULL);
    expect(ticks.every((tick) => !('match' in tick.state))).toBe(true);
    expect(matchEvents(ticks)).toEqual([]);
    expect(serializeState(last(ticks))).not.toContain('"match"');
  });

  it('is endless: health stays at 0, nothing is knocked out and inputs count from tick 0', () => {
    const ticks = play(createInitialState(FREE), byFrame({ 0: A1 }), 60);
    expect(typesOf(ticks[0])).toEqual(['command', 'move-start']);
    expect(health(last(ticks))).toEqual([50, 0]);
    expect(last(ticks).combat[1].ko).toBeUndefined();
    expect(stunOf(last(ticks), 1)).toBe('neutral');
  });

  it('rejects a version-11 state, naming version 12', () => {
    expect(SCHEMA_VERSION).toBe(12);
    const old = serializeState(createInitialState(FREE)).replace(
      '"schemaVersion":12',
      '"schemaVersion":11',
    );
    expect(() => deserializeState(old)).toThrow(
      'Unsupported simulation state schemaVersion 11; supported: 12',
    );
  });
});

describe('frame tables (AC1)', () => {
  const ticks = play(createInitialState(OPTIONS), THREE_ROUNDS, FULL);

  it('ends the round on the exact tick health reaches 0', () => {
    const before = tickAt(ticks, KO[0]! - 1);
    expect(health(before.state)).toEqual([50, 50]);
    expect(matchOf(before.state).phase).toBe('fight');
    const ko = tickAt(ticks, KO[0]!);
    expect(health(ko.state)).toEqual([50, 0]);
    expect(matchOf(ko.state)).toMatchObject({ phase: 'round-end', elapsed: 0, wins: [1, 0] });
    expect(ko.state.combat[1].ko).toBe(true);
    expect(stunOf(ko.state, 1)).toBe('down');
  });

  it('runs intro for exactly introFrames ticks and round-end for exactly roundEndFrames', () => {
    // The phase each tick ran in, run-length encoded.
    const runs: [string, number][] = [];
    for (const { before } of ticks) {
      const { phase } = matchOf(before);
      const run = runs.at(-1);
      if (run?.[0] === phase) run[1] += 1;
      else runs.push([phase, 1]);
    }
    const fight = JAB_TICKS + 1; // the press tick and the three ticks to the hit
    expect(runs).toEqual([
      ['intro', I],
      ['fight', fight],
      ['round-end', E],
      ['intro', I],
      ['fight', fight],
      ['round-end', E],
      ['intro', I],
      ['fight', fight],
      ['round-end', E],
      ['match-end', 10],
    ]);
    expect([I, E]).toEqual([5, 7]);
    expect(ticks.map(({ before }) => matchOf(before).round)).toEqual(
      ticks.map(({ before }) => (before.frame < START[1] ? 1 : before.frame < START[2] ? 2 : 3)),
    );
  });

  it('ignores inputs in intro, round-end and match-end: the run equals one with neutral inputs', () => {
    // Everything held on odd ticks and left + down on even ones, outside `fight` only: presses,
    // releases, motions and a jump, on top of the three scripted jabs.
    const mashed: Script = (state) => {
      if (matchOf(state).phase === 'fight') return THREE_ROUNDS(state);
      return state.frame % 2 === 1 ? [EVERYTHING, EVERYTHING] : [LEFT | DOWN, LEFT | DOWN];
    };
    const noisy = play(createInitialState(OPTIONS), mashed, FULL + 100);
    const quiet = play(createInitialState(OPTIONS), THREE_ROUNDS, FULL + 100);
    expect(noisy.map((tick) => serializeState(tick.state))).toEqual(
      quiet.map((tick) => serializeState(tick.state)),
    );
    expect(noisy.map((tick) => tick.events)).toEqual(quiet.map((tick) => tick.events));
    // No command, movement or move outside `fight`.
    for (const tick of noisy) {
      if (matchOf(tick.before).phase === 'fight') continue;
      const started = tick.events.filter(
        (event) => event.type === 'command' || event.type === 'move-start' || event.type === 'jump',
      );
      expect(started).toEqual([]);
      expect(tick.state.input.history.every((frames) => (frames.at(-1) ?? 0) === 0)).toBe(true);
    }
    // In intro nothing moves at all.
    for (const tick of noisy.filter(({ before }) => matchOf(before).phase === 'intro')) {
      expect(tick.state.fighters).toEqual(tick.before.fighters);
      expect(tick.state.combat).toEqual(tick.before.combat);
    }
  });

  it('still rejects invalid inputs outside fight', () => {
    expect(() => step(createInitialState(OPTIONS), [0] as unknown as FrameInputs)).toThrow();
  });
});

describe('round reset (AC2)', () => {
  // A fighter with resources, named state, a two-hit fireball and a limited move out of
  // hitstun, and a charge command, so that every reset value can be away from its start.
  const light = { ...CHAIN_LIGHT, cancels: [] };
  const burst = { ...MOVE_SET_BURST, fromStun: { hitstun: { limit: 2 } } };
  const fighter = moveSetFighter(TWO_HIT_FIREBALL, light, burst);
  const commands: CommandDefinition[] = [...moveSetCommands(fighter), CHARGE];
  const options = {
    seed: 0x1234_5678,
    historyCapacity: 30,
    commands,
    combat: [fighter, { ...fighter, maxHealth: 60 }],
    arena: MATCH_ARENA,
    match: SHORT_MATCH_RULES,
  } satisfies InitialStateOptions;
  const fresh = createInitialState(options);
  // Player 0 enters the fireball from the first fight tick. Its command fires on the third
  // tick, while the fighter still crouches, so the buffer starts the move one tick later. The
  // projectile spawns on move frame 12 inside player 1 and knocks it out (60 damage); its
  // second hit keeps it in flight.
  const ko = I + 3 + TWO_HIT_FIREBALL.projectile!.frame;
  const script = byFrame({ [I]: DOWN, [I + 1]: DOWN | RIGHT, [I + 2]: RIGHT | A3 });
  const round = play(fresh, script, ko + E);
  const natural = last(round);
  // What one scripted round does not reach is set by hand on the last state before the reset
  // (state is plain data): an airborne fighter, hitstop, a buffer, stun uses, named state and
  // its timer, throw protection and charge counters.
  const [p0, p1] = natural.fighters;
  const [c0, c1] = natural.combat;
  const dirty = simulationStateSchema.parse({
    ...natural,
    fighters: [{ ...p0, x: 9000, y: 4000, vx: 300, vy: -200, grounded: false, facing: -1 }, p1],
    commands: {
      ...natural.commands,
      charges: natural.commands.charges.map((counters) =>
        counters.map((counter) => counter && { run: 30, since: 0 }),
      ),
    },
    combat: [
      {
        ...c0,
        hitstop: 2,
        buffered: [{ command: 'punch', frames: 3 }],
        stunUses: [{ move: 'burst', stun: 'hitstun', uses: 1 }],
        state: { marked: 1, streak: 2, stance: 1 },
        stateTimers: { stance: 40 },
        throwProtected: 4,
      },
      { ...c1, hitstop: 2 },
    ],
  });
  const before = dirty;
  const after = step(before, [EVERYTHING, EVERYTHING]).state;

  it('is reached by a KO that leaves a projectile in flight and resources gained', () => {
    expect(tickAt(round, ko).events.map((event) => event.type)).toContain('ko');
    expect(matchOf(before)).toMatchObject({ phase: 'round-end', elapsed: E - 1, wins: [1, 0] });
    expect(before.combat[0].projectiles).toHaveLength(1);
    expect(before.combat[1].resources).toEqual({ meter: 5, focus: 1 });
    expect(matchOf(after)).toMatchObject({ phase: 'intro', round: 2, elapsed: 0 });
  });

  const fields: [string, (state: SimulationState) => unknown][] = [
    ['health', (s) => s.combat.map((f) => f.health)],
    ['x', (s) => s.fighters.map((f) => f.x)],
    ['y', (s) => s.fighters.map((f) => f.y)],
    ['vx', (s) => s.fighters.map((f) => f.vx)],
    ['vy', (s) => s.fighters.map((f) => f.vy)],
    ['grounded', (s) => s.fighters.map((f) => f.grounded)],
    ['facing', (s) => s.fighters.map((f) => f.facing)],
    ['action (stun, throw sequence, knockdown)', (s) => s.combat.map((f) => f.action)],
    ['hitstop', (s) => s.combat.map((f) => f.hitstop)],
    ['buffered', (s) => s.combat.map((f) => f.buffered)],
    ['projectiles', (s) => s.combat.map((f) => f.projectiles)],
    ['named state', (s) => s.combat.map((f) => f.state)],
    ['state timers', (s) => s.combat.map((f) => f.stateTimers)],
    ['stunUses', (s) => s.combat.map((f) => f.stunUses)],
    ['throw protection', (s) => s.combat.map((f) => f.throwProtected)],
    ['ko', (s) => s.combat.map((f) => f.ko)],
    ['input history', (s) => s.input],
    ['command charge counters', (s) => s.commands.charges],
  ];
  it.each(fields)('resets %s to the fresh value', (_name, read) => {
    expect(read(before)).not.toEqual(read(fresh));
    expect(read(after)).toEqual(read(fresh));
  });

  it('resets combo, crouching, guarding and the definitions and data to the fresh values', () => {
    expect(after.combat.map((f) => f.combo)).toEqual([null, null]);
    expect(after.combat.map((f) => f.guarding)).toEqual([undefined, undefined]);
    expect(after.fighters.map((f) => f.crouching)).toEqual([false, false]);
    expect(after.commands.definitions).toEqual(fresh.commands.definitions);
    expect(after.combat.map((f) => f.data)).toEqual(fresh.combat.map((f) => f.data));
    expect(after.fighters.map((f) => f.params)).toEqual(fresh.fighters.map((f) => f.params));
    expect(after.arena).toEqual(fresh.arena);
  });

  it('carries resources, wins, rng and frame, and nothing else', () => {
    expect(after.combat.map((f) => f.resources)).toEqual(before.combat.map((f) => f.resources));
    expect(after.combat[1].resources).not.toEqual(fresh.combat[1].resources);
    expect(matchOf(after).wins).toEqual(matchOf(before).wins);
    expect(matchOf(after).wins).toEqual([1, 0]);
    expect(after.rng).toEqual(before.rng);
    expect(after.frame).toBe(before.frame + 1);
    // The whole state: a fresh one with the carried values and the next round's match slice.
    const expected: SimulationState = {
      ...fresh,
      frame: before.frame + 1,
      rng: before.rng,
      combat: [
        { ...fresh.combat[0], resources: before.combat[0].resources! },
        { ...fresh.combat[1], resources: before.combat[1].resources! },
      ],
      match: { ...matchOf(fresh), round: 2, wins: [1, 0] },
    };
    expect(after).toEqual(expected);
    expect(serializeState(after)).toBe(serializeState(expected));
    expect(serializeState(deserializeState(serializeState(after)))).toBe(serializeState(after));
  });
});

describe('double KO (AC3)', () => {
  const koTick = (script: Script, round: number) =>
    tickAt(play(createInitialState(OPTIONS), script, FULL), KO[round]!);

  it('is a drawn round: two ko events, round-end with no winner and a win for each', () => {
    const tick = koTick(jabs('both'), 0);
    expect(health(tick.state)).toEqual([0, 0]);
    expect(tick.events.filter((event) => MATCH_TYPES.includes(event.type))).toEqual([
      { type: 'ko', frame: KO[0], player: 0 },
      { type: 'ko', frame: KO[0], player: 1 },
      { type: 'round-end', frame: KO[0], round: 1, winner: null },
    ]);
    expect(matchOf(tick.state).wins).toEqual([1, 1]);
    expect(tick.state.combat.map((fighter) => fighter.ko)).toEqual([true, true]);
    expect(matchOf(tick.state).result).toBeUndefined();
  });

  it('from wins [1,1] ends the match with no winner', () => {
    const tick = koTick(jabs('both', 'both'), 1);
    expect(matchOf(tick.before).wins).toEqual([1, 1]);
    expect(tick.events.slice(-2)).toEqual([
      { type: 'round-end', frame: KO[1], round: 2, winner: null },
      { type: 'match-end', frame: KO[1], winner: null },
    ]);
    expect(matchOf(tick.state)).toMatchObject({ wins: [2, 2], result: { winner: null } });
  });

  it('from wins [1,0] ends the match with player 0 winning', () => {
    const tick = koTick(jabs(0, 'both'), 1);
    expect(matchOf(tick.before).wins).toEqual([1, 0]);
    expect(tick.events.slice(-2)).toEqual([
      { type: 'round-end', frame: KO[1], round: 2, winner: null },
      { type: 'match-end', frame: KO[1], winner: 0 },
    ]);
    expect(matchOf(tick.state)).toMatchObject({ wins: [2, 1], result: { winner: 0 } });
  });
});

describe('end of the match (AC4)', () => {
  const ticks = play(createInitialState(OPTIONS), jabs(1, 1), KO[1]! + E + 1);

  it('fires match-end on the tick the deciding KO lands, then enters match-end after round-end', () => {
    expect(matchEvents(ticks).filter((event) => event.type === 'match-end')).toEqual([
      { type: 'match-end', frame: KO[1], winner: 1 },
    ]);
    expect(matchOf(tickAt(ticks, KO[1]!).state).phase).toBe('round-end');
    expect(matchOf(tickAt(ticks, KO[1]! + E - 1).state).phase).toBe('round-end');
    expect(matchOf(tickAt(ticks, KO[1]! + E).state)).toMatchObject({
      phase: 'match-end',
      round: 2,
      elapsed: 0,
      wins: [0, 2],
      result: { winner: 1 },
    });
  });

  it('is terminal: 600 more ticks with any inputs change neither wins nor health', () => {
    const ended = last(ticks);
    const more = play(ended, ({ frame }) => [frame % 3 ? EVERYTHING : LEFT, A1 | A2], 600);
    for (const tick of more) {
      expect(tick.state.match).toEqual(ended.match);
      expect(health(tick.state)).toEqual([0, 50]);
      expect(matchEvents([tick])).toEqual([]);
    }
    expect(last(more).frame).toBe(ended.frame + 600);
    expect(stunOf(last(more), 0)).toBe('down');
  });
});

describe('edge cases (AC5)', () => {
  it('KO during hitstop: the round-end count includes the frozen ticks', () => {
    const ticks = play(createInitialState(OPTIONS), jabs(0), KO[0]! + E + 1);
    // The jab's 3 ticks of hitstop start on the KO tick and freeze the first round-end ticks.
    expect(tickAt(ticks, KO[0]!).state.combat[0].hitstop).toBe(3);
    expect(tickAt(ticks, KO[0]! + 2).before.combat[0].hitstop).toBeGreaterThan(0);
    expect(matchOf(tickAt(ticks, KO[0]! + E - 1).state)).toMatchObject({
      phase: 'round-end',
      elapsed: E - 1,
    });
    expect(matchOf(tickAt(ticks, KO[0]! + E).state)).toMatchObject({ phase: 'intro', round: 2 });
  });

  it("KO by a throw's damage frame: the fighter stays thrown, then down after the release", () => {
    const thrower = moveSetFighter(MOVE_SET_THROW);
    const rules = { ...SHORT_MATCH_RULES, roundEndFrames: 120 };
    const state = createInitialState({
      commands: moveSetCommands(thrower),
      combat: [thrower, { ...thrower, maxHealth: MOVE_SET_THROW_DATA.damage }],
      arena: MATCH_ARENA,
      match: rules,
    });
    // A5 on the first fight tick: the throw connects after its 3 startup ticks.
    const connect = I + MOVE_SET_THROW.startup;
    const ko = connect + MOVE_SET_THROW_DATA.damageFrame;
    const release = connect + MOVE_SET_THROW_DATA.frames;
    const ticks = play(state, byFrame({ [I]: A5 }), ko + rules.roundEndFrames);
    expect(typesOf(tickAt(ticks, connect))).toContain('throw');
    // Phase 3 deals the damage; phase 7 knocks out with no new stun: the throw still holds.
    expect(typesOf(tickAt(ticks, ko))).toEqual([
      'hit',
      'combo',
      'combo-end',
      'resource-change',
      'ko',
      'round-end',
    ]);
    expect(tickAt(ticks, ko).state.combat[1]).toMatchObject({ health: 0, ko: true });
    expect(stunOf(tickAt(ticks, ko).state, 1)).toBe('thrown');
    expect(tickAt(ticks, release).events).toContainEqual({
      type: 'stun-start',
      frame: release,
      player: 1,
      kind: 'down',
    });
    // Down for good: no wake-up when the throw's 30-frame knockdown and the wake-up have run.
    const rest = ticks.filter(({ before }) => before.frame > release);
    expect(rest.length).toBeGreaterThan(MOVE_SET_THROW_DATA.knockdown + 20);
    expect(
      rest.flatMap((tick) => tick.events).filter((event) => event.type !== 'move-end'),
    ).toEqual([]);
    expect(stunOf(last(ticks), 1)).toBe('down');
    expect(matchOf(last(ticks)).phase).toBe('round-end');
    expect(health(last(ticks))).toEqual([1000, 0]);
    expectRestorable(ticks, byFrame({ [I]: A5 }));
  });

  it('a projectile overlapping a fighter after the KO does nothing', () => {
    // Player 0's fireball is fast and low, player 1's slow and high, so they pass each other:
    // player 0's knocks player 1 out while player 1's is still on its way to player 0.
    const projectile = MOVE_SET_FIREBALL.projectile!;
    const fast = {
      ...MOVE_SET_FIREBALL,
      projectile: {
        ...projectile,
        offset: { x: 6000, y: 4000 },
        velocity: { vx: 2400, vy: 0 },
      },
    };
    const p0 = moveSetFighter(fast);
    const p1 = { ...moveSetFighter(MOVE_SET_FIREBALL), maxHealth: projectile.hitbox.damage };
    const rules = { ...SHORT_MATCH_RULES, roundEndFrames: 150 };
    const state = createInitialState({
      commands: moveSetCommands(p0),
      combat: [p0, p1],
      arena: { width: 96_000, maxSeparation: 30_000 },
      match: rules,
    });
    const script = byFrame(
      { [I]: DOWN, [I + 1]: DOWN | RIGHT, [I + 2]: RIGHT | A3 },
      { [I]: DOWN, [I + 1]: DOWN | LEFT, [I + 2]: LEFT | A3 },
    );
    const ticks = play(state, script, I + 140);
    const ko = ticks.find((tick) => typesOf(tick)?.includes('ko'))!;
    expect(ko.events.filter((event) => event.type === 'ko')).toEqual([
      { type: 'ko', frame: ko.before.frame, player: 1 },
    ]);
    const after = ticks.filter(({ before }) => before.frame > ko.before.frame);
    // Player 1's fireball is in flight at the KO and later overlaps player 0's hurtbox.
    expect(ko.state.combat[1].projectiles).toHaveLength(1);
    const overlapping = after.filter(({ state: { combat, fighters } }) => {
      const [hurt] = combatBoxes(combat, fighters)[0].hurtboxes;
      const [shot] = projectileBoxes(combat)[1];
      return (
        hurt !== undefined &&
        shot !== undefined &&
        shot.x < hurt.x + hurt.width &&
        hurt.x < shot.x + shot.width &&
        shot.y < hurt.y + hurt.height &&
        hurt.y < shot.y + shot.height
      );
    });
    expect(overlapping.length).toBeGreaterThan(0);
    const contacts = after
      .flatMap((tick) => tick.events)
      .filter((event) => event.type === 'hit' || event.type === 'block');
    expect(contacts).toEqual([]);
    expect(after.every((tick) => tick.state.combat[0].health === 1000)).toBe(true);
    expect(matchOf(last(ticks))).toMatchObject({ phase: 'round-end', wins: [1, 0] });
    // The knocked-out fighter has named state and a projectile in flight: `ko` stays the last key.
    expect(ko.state.combat[1].state).toBeDefined();
    expectRestorable(ticks, script);
  });

  it('a KO blow inside a combo ends the combo on the KO tick', () => {
    // The fixture heavy (A3) hits twice, 40 then 60: the second hit of the combo is the KO.
    const data = { ...FIXTURE_COMBAT_DATA, maxHealth: 100 };
    const state = createInitialState({ ...OPTIONS, combat: [data, data] });
    const ticks = play(state, byFrame({ [I]: A3 }), I + 12);
    const ko = ticks.find((tick) => typesOf(tick)?.includes('ko'))!;
    const frame = ko.before.frame;
    expect(ko.before.combat[0].combo).toMatchObject({ hits: 1, damage: 40 });
    expect(ko.events).toMatchObject([
      { type: 'hit', damage: 60 },
      { type: 'stun-start', player: 1, kind: 'hitstun' },
      { type: 'combo', hits: 2, damage: 100 },
      { type: 'ko', frame, player: 1 },
      { type: 'stun-start', frame, player: 1, kind: 'down' },
      { type: 'combo-end', frame, attacker: 0, defender: 1, hits: 2, damage: 100 },
      { type: 'round-end', frame, round: 1, winner: 0 },
    ]);
    expect(ko.state.combat[0].combo).toBeNull();
  });

  it('a fighter knocked out in the air falls and lands down, and stays down', () => {
    // Player 1 jumps on the first fight tick; player 0's jab catches it in the air.
    const state = createInitialState({
      ...OPTIONS,
      match: { ...SHORT_MATCH_RULES, roundEndFrames: 90 },
    });
    const ticks = play(state, byFrame({ [I + 1]: A1 }, { [I]: UP }), I + 90);
    const ko = ticks.find((tick) => typesOf(tick)?.includes('ko'))!;
    expect(ko.state.fighters[1].grounded).toBe(false);
    expect(ko.state.combat[1]).toMatchObject({ ko: true, action: { stun: 'falling', down: 0 } });
    const after = ticks.filter(({ before }) => before.frame > ko.before.frame);
    expect(
      after.flatMap((tick) => tick.events).filter((event) => event.type === 'stun-start'),
    ).toEqual([expect.objectContaining({ player: 1, kind: 'down' })]);
    expect(last(ticks).fighters[1].grounded).toBe(true);
    expect(stunOf(last(ticks), 1)).toBe('down');
    expectRestorable(ticks, byFrame({ [I + 1]: A1 }, { [I]: UP }));
  });

  describe('commands, charges and buffered input from before the reset', () => {
    // A motion and a charge command with 40-frame windows, far longer than the 7 neutral
    // ticks of round-end plus intro here, each with a move of its own.
    const motion: CommandDefinition = {
      id: 'motion',
      motion: ['down', 'down-forward', 'forward'],
      trigger: { buttons: ['A2'], edge: 'press', chordWindow: 0 },
      maxFrames: 40,
    };
    const charge: CommandDefinition = {
      id: 'charged',
      charge: { direction: 'back', frames: 10 },
      motion: ['forward'],
      trigger: { buttons: ['A3'], edge: 'press', chordWindow: 0 },
      maxFrames: 40,
    };
    const [jab] = FIXTURE_COMBAT_DATA.moves;
    const data = (maxHealth: number): FighterCombatData => ({
      ...FIXTURE_COMBAT_DATA,
      maxHealth,
      buffer: 5,
      moves: [
        { ...jab!, id: 'motion-move', command: 'motion' },
        { ...jab!, id: 'charged-move', command: 'charged' },
        jab!,
      ],
    });
    const rules = { roundsToWin: 2, introFrames: 3, roundEndFrames: 4 };
    const options = (health: number) =>
      ({
        commands: [motion, charge, PUNCH],
        combat: [data(1000), data(health)],
        arena: MATCH_ARENA,
        match: rules,
      }) satisfies InitialStateOptions;
    // Player 0 holds back for 10 fight ticks (a full charge), jabs, then enters the first two
    // steps of the motion on the last two ticks before the hit lands; 7 neutral ticks later,
    // on the first fight tick of the next round, it presses forward with both buttons, then the
    // jab's button again one tick later (inside the 5-frame buffer of anything before it).
    const first = rules.introFrames; // 3
    const jabAt = first + 10; // 13
    const ko = jabAt + JAB_TICKS; // 16
    const next = ko + rules.roundEndFrames + rules.introFrames + 1; // 24
    const script = byFrame({
      ...held(first, jabAt - 1, LEFT),
      [jabAt]: LEFT | A1,
      [jabAt + 1]: LEFT,
      [ko - 1]: DOWN,
      [ko]: DOWN | RIGHT | A1,
      [next]: RIGHT | A2 | A3,
    });
    const started = (ticks: readonly Tick[]) =>
      ticks
        .flatMap((tick) => tick.events)
        .filter((event) => event.type === 'command' || event.type === 'move-start')
        .filter((event) => event.frame >= next)
        .map(
          (event) => `${event.frame} ${event.type} ${'move' in event ? event.move : event.command}`,
        );

    it('none of them starts a move in the next round', () => {
      expect(rules.introFrames + rules.roundEndFrames).toBeLessThan(motion.maxFrames);
      expect(rules.introFrames + rules.roundEndFrames).toBeLessThan(charge.maxFrames);
      const ticks = play(createInitialState(options(50)), script, next + 12);
      const at = tickAt(ticks, ko);
      expect(typesOf(at)).toContain('ko');
      // Right before the reset: the charge is full, the motion half entered, a command buffered.
      expect(at.state.commands.charges[0][1]).toMatchObject({ since: ko - jabAt - 1 });
      expect(at.state.input.history[0].slice(-2)).toEqual([DOWN, DOWN | RIGHT | A1]);
      expect(at.state.combat[0].buffered).toEqual([{ command: 'punch', frames: 5 }]);
      expect(matchOf(tickAt(ticks, next).before)).toMatchObject({ phase: 'fight', round: 2 });
      expect(started(ticks)).toEqual([]);
      expect(
        ticks.filter(({ before }) => before.frame >= next).map((t) => stunOf(t.state, 0)),
      ).toEqual(Array.from({ length: 12 }, () => 'neutral'));
    });

    it('control: with no KO the same inputs complete both commands (only the reset stops them)', () => {
      const ticks = play(createInitialState(options(1000)), script, next + 12);
      expect(matchEvents(ticks).map((event) => event.type)).toEqual(['round-start', 'fight']);
      expect(started(ticks).slice(0, 2)).toEqual([
        `${next} command motion`,
        `${next} command charged`,
      ]);
      expect(started(ticks)).toContainEqual(expect.stringMatching(/ move-start motion-move$/));
    });
  });
});

describe('events (AC6)', () => {
  const ticks = play(createInitialState(OPTIONS), THREE_ROUNDS, FULL);

  it('emits the match events of a full match on the exact frames of the table', () => {
    expect(matchEvents(ticks)).toEqual([
      { type: 'round-start', frame: 0, round: 1 },
      { type: 'fight', frame: 5, round: 1 },
      { type: 'ko', frame: 8, player: 1 },
      { type: 'round-end', frame: 8, round: 1, winner: 0 },
      { type: 'round-start', frame: 16, round: 2 },
      { type: 'fight', frame: 21, round: 2 },
      { type: 'ko', frame: 24, player: 0 },
      { type: 'round-end', frame: 24, round: 2, winner: 1 },
      { type: 'round-start', frame: 32, round: 3 },
      { type: 'fight', frame: 37, round: 3 },
      { type: 'ko', frame: 40, player: 1 },
      { type: 'round-end', frame: 40, round: 3, winner: 0 },
      { type: 'match-end', frame: 40, winner: 0 },
    ]);
    expect([START, FIGHT, KO]).toEqual([
      [0, 16, 32],
      [5, 21, 37],
      [8, 24, 40],
    ]);
    expect(matchOf(last(ticks))).toMatchObject({ wins: [2, 1], result: { winner: 0 } });
  });

  it('orders them within the tick: phase 0 first, phase 7 after the combat events', () => {
    expect(typesOf(tickAt(ticks, 0))).toEqual(['round-start']);
    expect(typesOf(tickAt(ticks, 5))).toEqual(['fight', 'command', 'move-start']);
    expect(typesOf(tickAt(ticks, 8))).toEqual([
      'hit',
      'stun-start',
      'combo',
      'ko',
      'stun-start',
      'combo-end',
      'round-end',
    ]);
    expect(typesOf(tickAt(ticks, 40))?.slice(-5)).toEqual([
      'ko',
      'stun-start',
      'combo-end',
      'round-end',
      'match-end',
    ]);
    // A double KO: each player's ko with its own stun-start and the opponent's combo-end.
    const trade = tickAt(play(createInitialState(OPTIONS), jabs('both'), KO[0]! + 1), KO[0]!);
    expect(trade.events.slice(-7)).toMatchObject([
      { type: 'ko', player: 0 },
      { type: 'stun-start', player: 0, kind: 'down' },
      { type: 'combo-end', attacker: 1, defender: 0 },
      { type: 'ko', player: 1 },
      { type: 'stun-start', player: 1, kind: 'down' },
      { type: 'combo-end', attacker: 0, defender: 1 },
      { type: 'round-end', winner: null },
    ]);
  });

  it("stamps every event with the input state's frame, and freezes it", () => {
    for (const tick of ticks) {
      expect(Object.isFrozen(tick.events)).toBe(true);
      for (const event of tick.events) {
        expect(event.frame).toBe(tick.before.frame);
        expect(Object.isFrozen(event)).toBe(true);
      }
    }
  });
});

describe('mirror, determinism and restore over a full three-round match (AC7)', () => {
  const ticks = play(createInitialState(OPTIONS), THREE_ROUNDS, FULL);

  it('gives swapped wins and winners for player-swapped inputs on identical fighters', () => {
    const swapped = play(createInitialState(OPTIONS), jabs(1, 0, 1), FULL);
    expect(matchOf(last(ticks))).toMatchObject({ wins: [2, 1], result: { winner: 0 } });
    expect(matchOf(last(swapped))).toMatchObject({ wins: [1, 2], result: { winner: 1 } });
    const swap = (winner: 0 | 1 | null) => (winner === null ? null : winner === 0 ? 1 : 0);
    expect(matchEvents(swapped)).toEqual(
      matchEvents(ticks).map((event) =>
        event.type === 'ko'
          ? { ...event, player: swap(event.player) }
          : event.type === 'round-end' || event.type === 'match-end'
            ? { ...event, winner: swap(event.winner) }
            : event,
      ),
    );
    ticks.forEach((tick, index) => {
      const other = swapped[index]!.state;
      expect(health(other)).toEqual([...health(tick.state)].reverse());
      expect(matchOf(other).wins).toEqual([...matchOf(tick.state).wins].reverse());
      expect(matchOf(other).phase).toBe(matchOf(tick.state).phase);
      expect([stunOf(other, 0), stunOf(other, 1)]).toEqual([
        stunOf(tick.state, 1),
        stunOf(tick.state, 0),
      ]);
    });
  });

  it('is deterministic: two runs are identical on every tick', () => {
    const again = play(createInitialState(OPTIONS), THREE_ROUNDS, FULL);
    expect(again.map((tick) => serializeState(tick.state))).toEqual(
      ticks.map((tick) => serializeState(tick.state)),
    );
    expect(again.map((tick) => tick.events)).toEqual(ticks.map((tick) => tick.events));
  });

  it('continues identically after serialize and deserialize on every tick of every phase', () => {
    const final = serializeState(last(ticks));
    const phases = new Set<string>();
    ticks.forEach((tick, index) => {
      phases.add(matchOf(tick.state).phase);
      const text = serializeState(tick.state);
      const restored = deserializeState(text);
      expect(restored).toEqual(tick.state);
      expect(serializeState(restored)).toBe(text);
      const rest = play(restored, THREE_ROUNDS, ticks.length - 1 - index);
      expect(serializeState(rest.at(-1)?.state ?? restored)).toBe(final);
      expect(rest.map((t) => t.events)).toEqual(ticks.slice(index + 1).map((t) => t.events));
    });
    expect([...phases].sort()).toEqual(['fight', 'intro', 'match-end', 'round-end']);
  });

  it('round-trips every tick of a KO, a round reset and a second KO for fighters with named state', () => {
    // Regression (review 1.1): a knocked-out fighter's `ko` key was written before `state`.
    const fighter = moveSetFighter(MOVE_SET_FIREBALL);
    const frail = { ...fighter, maxHealth: MOVE_SET_FIREBALL.projectile!.hitbox.damage };
    const rules = { ...SHORT_MATCH_RULES, roundEndFrames: 40 };
    const state = createInitialState({
      commands: moveSetCommands(fighter),
      combat: [frail, frail],
      arena: MATCH_ARENA,
      match: rules,
    });
    // A fireball (down, down-forward, forward + A3) from each `fight` tick on, every 30 frames:
    // player 0 throws in round 1, player 1 in round 2.
    const fireball = (toward: number, phase: number) => (frame: number) =>
      [DOWN, DOWN | toward, toward | A3][(frame - phase) % 30] ?? 0;
    const script: Script = ({ frame, match }) =>
      match?.round === 1 ? [fireball(RIGHT, I)(frame), 0] : [0, fireball(LEFT, I)(frame)];
    const ticks = play(state, script, 160);
    expect(ticks.some((tick) => tick.state.combat[1].ko && tick.state.combat[1].state)).toBe(true);
    expect(ticks.some((tick) => tick.state.combat[0].ko && tick.state.combat[0].state)).toBe(true);
    expect(matchOf(last(ticks))).toMatchObject({ round: 3, wins: [1, 1] });
    expectRestorable(ticks, script);
  });
});

// The round timer (M4.03, ticket 0579): its frame table, the time-out and its winner by health
// share, a KO on the last tick, no timer, the events, determinism and restore.
describe('round timer (M4.03)', () => {
  const N = 12;
  const TIMED = { ...SHORT_MATCH_RULES, timerFrames: N };
  /** 100 health: one fixture jab (50) leaves the fighter standing at 50. */
  const STURDY: FighterCombatData = { ...FIXTURE_COMBAT_DATA, maxHealth: 100 };
  const timed = (rules: MatchRules = TIMED, combat = [STURDY, STURDY] as const) =>
    createInitialState({ ...OPTIONS, combat, match: rules });
  const neutral: Script = () => [0, 0];
  /** The tick the timer reaches 0 in round 1: the N-th `fight` tick. */
  const UP_AT = I + N - 1;
  const timerOf = (state: SimulationState) => matchOf(state).timer;
  /** `state` with `health` and match fields set by hand (state is plain data). */
  const patched = (
    state: SimulationState,
    health: readonly [number, number],
    match: object = {},
  ): SimulationState =>
    simulationStateSchema.parse({
      ...state,
      combat: state.combat.map((fighter, player) => ({ ...fighter, health: health[player] })),
      match: { ...state.match, ...match },
    });
  /** Player 0 (or `who`) jabs on the first `fight` tick of every round. */
  const jabEachRound =
    (who: 0 | 1 | 'both' = 0): Script =>
    ({ match }) => {
      const press = match?.phase === 'fight' && match.elapsed === 0 ? A1 : 0;
      return [who === 1 ? 0 : press, who === 0 ? 0 : press];
    };

  describe('frame table (AC1)', () => {
    const ticks = play(timed(), neutral, UP_AT + 3);

    it('fires time-up on the N-th fight tick, round-end on the same tick, and stops at 0', () => {
      const up = tickAt(ticks, UP_AT);
      expect(matchEvents([up])).toEqual([
        { type: 'time-up', frame: UP_AT, round: 1 },
        { type: 'round-end', frame: UP_AT, round: 1, winner: null },
      ]);
      expect(matchOf(up.state)).toMatchObject({ phase: 'round-end', elapsed: 0, timer: 0 });
      expect(
        ticks.filter((tick) => tick.before.frame < UP_AT).flatMap((tick) => tick.events),
      ).not.toContainEqual(expect.objectContaining({ type: 'time-up' }));
      for (let k = 1; k <= N; k++) {
        expect(timerOf(tickAt(ticks, I + k - 1).state), `fight tick ${k}`).toBe(N - k);
      }
      expect([I, N, UP_AT]).toEqual([5, 12, 16]);
    });
  });

  describe('counting (AC2)', () => {
    // Two rounds, each won by time-out after player 0's jab: the match ends in match-end.
    const ticks = play(timed(), jabEachRound(), 2 * (I + N + E) + 20);

    it('holds in intro, round-end and match-end, counts every fight tick, and resets', () => {
      const phases = new Set<string>();
      for (const { before, state } of ticks) {
        const { phase } = matchOf(before);
        phases.add(phase);
        const resets = phase === 'round-end' && matchOf(state).phase === 'intro';
        if (phase === 'intro') expect(timerOf(state)).toBe(N);
        else if (phase === 'fight') expect(timerOf(state)).toBe(timerOf(before)! - 1);
        else if (resets) expect(timerOf(state)).toBe(N);
        else expect(timerOf(state)).toBe(timerOf(before));
      }
      expect([...phases].sort()).toEqual(['fight', 'intro', 'match-end', 'round-end']);
      expect(matchOf(last(ticks))).toMatchObject({ phase: 'match-end', timer: 0, wins: [2, 0] });
      expect(matchOf(tickAt(ticks, UP_AT + E).state)).toMatchObject({
        phase: 'intro',
        round: 2,
        timer: N,
      });
    });

    it('counts down by exactly 1 on fight ticks in hitstop', () => {
      // The jab lands on tick I + 3 with 3 ticks of hitstop for both fighters.
      const frozen = ticks.filter(
        ({ before }) => matchOf(before).phase === 'fight' && before.combat[0].hitstop > 0,
      );
      expect(frozen.map(({ before }) => before.frame).slice(0, 3)).toEqual([I + 4, I + 5, I + 6]);
      for (const { before, state } of frozen) {
        expect(timerOf(state)).toBe(timerOf(before)! - 1);
      }
    });
  });

  describe('time-out winner by health share (AC3)', () => {
    const timeOut = (state: SimulationState) => tickAt(play(state, neutral, UP_AT + 1), UP_AT);
    const roundEnd = (tick: Tick) => tick.events.find((event) => event.type === 'round-end');

    it('equal maxHealth: the higher health wins', () => {
      const tick = tickAt(play(timed(), jabEachRound(), UP_AT + 1), UP_AT);
      expect(health(tick.state)).toEqual([100, 50]);
      expect(roundEnd(tick)).toEqual({ type: 'round-end', frame: UP_AT, round: 1, winner: 0 });
      expect(matchOf(tick.state).wins).toEqual([1, 0]);
      const other = tickAt(play(timed(), jabEachRound(1), UP_AT + 1), UP_AT);
      expect(roundEnd(other)).toMatchObject({ winner: 1 });
      expect(matchOf(other.state).wins).toEqual([0, 1]);
    });

    it('different maxHealth: the larger share wins over the larger health', () => {
      const big = { ...FIXTURE_COMBAT_DATA, maxHealth: 1000 };
      // 100/100 against 950/1000: player 0 has less health but the larger share.
      const tick = timeOut(patched(timed(TIMED, [STURDY, big]), [100, 950]));
      expect(roundEnd(tick)).toMatchObject({ winner: 0 });
      expect(matchOf(tick.state).wins).toEqual([1, 0]);
    });

    it('equal shares: a drawn round, a win for each, and from [1,1] a drawn match', () => {
      const wide = { ...FIXTURE_COMBAT_DATA, maxHealth: 200 };
      for (const state of [
        timed(),
        patched(timed(), [30, 30]),
        patched(timed(TIMED, [STURDY, wide]), [50, 100]),
      ]) {
        const tick = timeOut(state);
        expect(roundEnd(tick)).toMatchObject({ winner: null });
        expect(matchOf(tick.state).wins).toEqual([1, 1]);
        expect(tick.events.some((event) => event.type === 'ko')).toBe(false);
        expect(tick.state.combat.map((fighter) => fighter.ko)).toEqual([undefined, undefined]);
      }
      const tick = timeOut(patched(timed(), [100, 100], { round: 3, wins: [1, 1] }));
      expect(tick.events.slice(-3)).toEqual([
        { type: 'time-up', frame: UP_AT, round: 3 },
        { type: 'round-end', frame: UP_AT, round: 3, winner: null },
        { type: 'match-end', frame: UP_AT, winner: null },
      ]);
      expect(matchOf(tick.state)).toMatchObject({ wins: [2, 2], result: { winner: null } });
    });

    it('is exact for shares one unit apart with maxHealth near 2^31 - 1', () => {
      const M = 2 ** 31 - 1;
      const data = (maxHealth: number) => ({ ...FIXTURE_COMBAT_DATA, maxHealth });
      // (M-1)(M-1) against (M-2)M: one apart, and equal as doubles.
      expect((M - 1) * (M - 1)).toBe((M - 2) * M);
      const first = timeOut(patched(timed(TIMED, [data(M), data(M - 1)]), [M - 1, M - 2]));
      expect(roundEnd(first)).toMatchObject({ winner: 0 });
      const second = timeOut(patched(timed(TIMED, [data(M - 1), data(M)]), [M - 2, M - 1]));
      expect(roundEnd(second)).toMatchObject({ winner: 1 });
      const equal = timeOut(patched(timed(TIMED, [data(M), data(M)]), [M - 1, M - 1]));
      expect(roundEnd(equal)).toMatchObject({ winner: null });
    });
  });

  describe('a KO on the last tick (AC4)', () => {
    // The fixture jab pressed on the first fight tick lands JAB_TICKS later: the timer's last tick.
    const LAST = { ...SHORT_MATCH_RULES, timerFrames: JAB_TICKS + 1 };

    it('is a KO: ko, then round-end with its winner, and no time-up', () => {
      const tick = tickAt(play(timed(LAST, [FRAIL, FRAIL]), jabEachRound(), KO[0]! + 1), KO[0]!);
      expect(timerOf(tick.state)).toBe(0);
      expect(matchEvents([tick])).toEqual([
        { type: 'ko', frame: KO[0], player: 1 },
        { type: 'round-end', frame: KO[0], round: 1, winner: 0 },
      ]);
    });

    it('a double KO on that tick is a double KO', () => {
      const tick = tickAt(
        play(timed(LAST, [FRAIL, FRAIL]), jabEachRound('both'), KO[0]! + 1),
        KO[0]!,
      );
      expect(matchEvents([tick])).toEqual([
        { type: 'ko', frame: KO[0], player: 0 },
        { type: 'ko', frame: KO[0], player: 1 },
        { type: 'round-end', frame: KO[0], round: 1, winner: null },
      ]);
    });
  });

  describe('no timer and the schema (AC5)', () => {
    it('without timerFrames: no timer key and no time-up in a fight longer than 5940 ticks', () => {
      const state = createInitialState({ ...OPTIONS, combat: [STURDY, STURDY] });
      expect('timer' in matchOf(state)).toBe(false);
      const ticks = play(state, neutral, I + 5940 + 60);
      expect(ticks.every((tick) => !('timer' in matchOf(tick.state)))).toBe(true);
      expect(matchEvents(ticks)).toEqual([
        { type: 'round-start', frame: 0, round: 1 },
        { type: 'fight', frame: I, round: 1 },
      ]);
      expect(matchOf(last(ticks)).phase).toBe('fight');
    });

    it('rejects invalid timerFrames, naming the path', () => {
      for (const timerFrames of [0, 1.5, 2 ** 31]) {
        expect(() =>
          createInitialState({ ...OPTIONS, match: { ...SHORT_MATCH_RULES, timerFrames } }),
        ).toThrow(/state\.match\.rules\.timerFrames/);
      }
    });

    it('rejects a timer that contradicts the rules, naming the path', () => {
      const text = (state: SimulationState, patch: object) =>
        JSON.stringify({
          schemaVersion: SCHEMA_VERSION,
          state: { ...state, match: { ...state.match, ...patch } },
        });
      const untimed = createInitialState(OPTIONS);
      const withTimer = timed();
      for (const json of [
        text(untimed, { timer: 3 }),
        text(withTimer, { timer: N + 1 }),
        text(withTimer, { timer: -1 }),
        // JSON leaves the undefined key out: a timed match with no timer.
        text(withTimer, { timer: undefined }),
      ]) {
        expect(() => deserializeState(json)).toThrow(/state\.match\.timer/);
      }
    });
  });

  describe('events (AC6)', () => {
    it('time-up comes after every non-match event of its tick, then round-end and match-end', () => {
      // The jab lands on the timer's last tick without a KO.
      const rules = { ...SHORT_MATCH_RULES, timerFrames: JAB_TICKS + 1 };
      const tick = tickAt(play(timed(rules), jabEachRound(), KO[0]! + 1), KO[0]!);
      expect(typesOf(tick)).toEqual(['hit', 'stun-start', 'combo', 'time-up', 'round-end']);
      const deciding = tickAt(
        play(patched(timed(rules), [100, 100], { wins: [1, 0] }), jabEachRound(), KO[0]! + 1),
        KO[0]!,
      );
      expect(typesOf(deciding)).toEqual([
        'hit',
        'stun-start',
        'combo',
        'time-up',
        'round-end',
        'match-end',
      ]);
      for (const { events, before } of [tick, deciding]) {
        expect(Object.isFrozen(events)).toBe(true);
        for (const event of events) {
          expect(event.frame).toBe(before.frame);
          expect(Object.isFrozen(event)).toBe(true);
        }
      }
    });
  });

  describe('determinism and restore (AC7)', () => {
    // Round 1 times out (a drawn round), round 2 ends by player 0's KO and the match.
    const script: Script = ({ match }) =>
      match?.round === 2 && match.phase === 'fight' && match.elapsed === 0 ? [A1, 0] : [0, 0];
    const start = () => createInitialState({ ...OPTIONS, match: TIMED });
    const ticks = play(start(), script, 2 * (I + N + E) + 10);

    it('has a time-out round and a KO round', () => {
      expect(matchEvents(ticks).map((event) => event.type)).toEqual([
        'round-start',
        'fight',
        'time-up',
        'round-end',
        'round-start',
        'fight',
        'ko',
        'round-end',
        'match-end',
      ]);
      expect(matchOf(last(ticks))).toMatchObject({ wins: [2, 1], result: { winner: 0 } });
    });

    it('is identical on every tick across two runs', () => {
      const again = play(start(), script, ticks.length);
      expect(again.map((tick) => serializeState(tick.state))).toEqual(
        ticks.map((tick) => serializeState(tick.state)),
      );
      expect(again.map((tick) => tick.events)).toEqual(ticks.map((tick) => tick.events));
    });

    it('continues identically after a round trip on fight ticks N-3 to N+1', () => {
      const final = serializeState(last(ticks));
      // Fight tick k ran frame I + k - 1.
      for (let k = N - 3; k <= N + 1; k++) {
        const index = ticks.findIndex((tick) => tick.before.frame === I + k - 1);
        const { state } = ticks[index]!;
        const text = serializeState(state);
        const restored = deserializeState(text);
        expect(restored).toEqual(state);
        expect(serializeState(restored)).toBe(text);
        const rest = play(restored, script, ticks.length - 1 - index);
        expect(serializeState(rest.at(-1)!.state)).toBe(final);
        expect(rest.map((t) => t.events)).toEqual(ticks.slice(index + 1).map((t) => t.events));
      }
    });
  });
});

// The last round's winner in the snapshot (M4.04, ticket 0580): `roundWinner` agrees with every
// `round-end` event, lives exactly in `round-end` and `match-end`, and a strike still running
// after a time-out does not change it (nor health: nothing connects once the round is decided).
describe('round winner (M4.04)', () => {
  const N = 12;
  const TIMED = { ...SHORT_MATCH_RULES, timerFrames: N };
  const STURDY: FighterCombatData = { ...FIXTURE_COMBAT_DATA, maxHealth: 100 };
  const UP_AT = I + N - 1;
  const timed = (match: object = {}) => {
    const state = createInitialState({ ...OPTIONS, combat: [STURDY, STURDY], match: TIMED });
    return simulationStateSchema.parse({ ...state, match: { ...state.match, ...match } });
  };

  /** Every `round-end` and `match-end` tick carries the winner of the last `round-end` event. */
  function expectRoundWinners(ticks: readonly Tick[], winners: readonly (0 | 1 | null)[]) {
    let winner: 0 | 1 | null | undefined;
    const seen: (0 | 1 | null)[] = [];
    for (const tick of ticks) {
      const ended = tick.events.find((event) => event.type === 'round-end');
      if (ended) seen.push((winner = ended.winner));
      const match = matchOf(tick.state);
      if (match.phase === 'round-end' || match.phase === 'match-end') {
        expect(match.roundWinner, `frame ${tick.before.frame}`).toBe(winner);
      } else {
        expect('roundWinner' in match, `frame ${tick.before.frame}`).toBe(false);
      }
    }
    expect(seen).toEqual(winners);
  }

  it('equals each KO round-end winner, the deciding one included, and is absent otherwise', () => {
    expectRoundWinners(play(createInitialState(OPTIONS), THREE_ROUNDS, FULL), [0, 1, 0]);
  });

  it('is null after a double KO, and the deciding double KO', () => {
    expectRoundWinners(play(createInitialState(OPTIONS), jabs('both', 'both'), FULL), [null, null]);
  });

  it('equals the time-out winner and is null after a drawn time-out', () => {
    const jab: Script = ({ match }) => [
      match?.phase === 'fight' && match.elapsed === 0 && match.round === 2 ? A1 : 0,
      0,
    ];
    // Round 1 a drawn time-out, round 2 a time-out won by player 0, which decides the match.
    const ticks = play(timed(), jab, 2 * (I + N + E) + 10);
    expectRoundWinners(ticks, [null, 0]);
    expect(matchOf(last(ticks))).toMatchObject({ phase: 'match-end', roundWinner: 0 });
    expect(matchOf(last(ticks)).result).toEqual({ winner: 0 });
  });

  describe('a strike whose active frames fall in round-end after a time-out', () => {
    // Player 0 jabs on the tick before the time-up: its active frames fall in round-end. From 1-1
    // in round 3 the drawn time-out decides the match (into match-end); in round 1 the round
    // resets.
    const script = byFrame({ [UP_AT - 1]: A1 });
    const runs = [
      { name: 'into match-end', start: () => timed({ round: 3, wins: [1, 1] }) },
      { name: 'to the round reset', start: () => timed() },
    ];
    const played = runs.map(({ start }) => play(start(), script, UP_AT + E + 5));

    it('control: without the time-up the same jab hits on the tick its active frames begin', () => {
      const untimed = createInitialState({ ...OPTIONS, combat: [STURDY, STURDY] });
      const hit = tickAt(play(untimed, script, UP_AT + JAB_TICKS), UP_AT + JAB_TICKS - 1);
      expect(typesOf(hit)).toContain('hit');
    });

    it('connects not at all, and health holds from the time-up tick to the reset or match-end', () => {
      const [deciding, first] = played as [Tick[], Tick[]];
      const up = tickAt(deciding, UP_AT);
      expect(matchEvents([up]).map((event) => event.type)).toEqual([
        'time-up',
        'round-end',
        'match-end',
      ]);
      const fixed = { roundWinner: null, wins: [2, 2], result: { winner: null } };
      expect(matchOf(up.state)).toMatchObject(fixed);
      expect(typesOf(tickAt(deciding, UP_AT - 1))).toContain('move-start');
      for (const tick of deciding.filter(({ before }) => before.frame >= UP_AT)) {
        expect(matchOf(tick.state)).toMatchObject(fixed);
      }
      expect(matchOf(last(deciding)).phase).toBe('match-end');
      expect(matchOf(tickAt(first, UP_AT + E).state)).toMatchObject({ phase: 'intro', round: 2 });
      for (const ticks of played) {
        const after = ticks.filter(({ before }) => before.frame >= UP_AT);
        expect(health(tickAt(ticks, UP_AT).state)).toEqual([100, 100]);
        for (const tick of after) {
          expect(health(tick.state), `frame ${tick.before.frame}`).toEqual([100, 100]);
          expect(typesOf(tick), `frame ${tick.before.frame}`).not.toContain('hit');
          expect(typesOf(tick), `frame ${tick.before.frame}`).not.toContain('block');
        }
      }
    });

    it('replays identically and continues identically after a restore on every tick', () => {
      runs.forEach(({ name, start }, index) => {
        const ticks = played[index]!;
        const again = play(start(), script, ticks.length);
        expect(
          again.map((tick) => serializeState(tick.state)),
          name,
        ).toEqual(ticks.map((tick) => serializeState(tick.state)));
        expect(again.map((tick) => tick.events)).toEqual(ticks.map((tick) => tick.events));
        expectRestorable(ticks, script);
      });
    });
  });

  it('restores identically on every tick of a three-round KO match', () => {
    expectRestorable(play(createInitialState(OPTIONS), THREE_ROUNDS, FULL), THREE_ROUNDS);
  });

  it('is rejected outside round-end and match-end, and required inside them', () => {
    const ticks = play(createInitialState(OPTIONS), THREE_ROUNDS, FULL);
    const text = (state: SimulationState, patch: object) =>
      JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        state: { ...state, match: { ...state.match, ...patch } },
      });
    const inPhase = (phase: string) =>
      ticks.find((tick) => matchOf(tick.state).phase === phase)!.state;
    for (const phase of ['intro', 'fight']) {
      for (const roundWinner of [0, 1, null]) {
        expect(() => deserializeState(text(inPhase(phase), { roundWinner }))).toThrow(
          /state\.match\.roundWinner/,
        );
      }
    }
    for (const phase of ['round-end', 'match-end']) {
      // JSON leaves the undefined key out.
      expect(() => deserializeState(text(inPhase(phase), { roundWinner: undefined }))).toThrow(
        /state\.match\.roundWinner/,
      );
      expect(() => deserializeState(text(inPhase(phase), { roundWinner: 2 }))).toThrow(
        /state\.match\.roundWinner/,
      );
      const state = inPhase(phase);
      expect(deserializeState(serializeState(state))).toEqual(state);
    }
  });
});

// Nothing connects once a round is decided (ticket 0613): from the tick after a time-out, as after
// a KO, no strike, throw or projectile connects for either fighter and a throw in progress deals no
// damage; fighters are not frozen. Hits on the time-up tick itself still count.
describe('after a time-out nothing connects (ticket 0613)', () => {
  /** `rules`' fresh state for `combat`, with match fields patched by hand (state is plain data). */
  const begin = (
    options: Omit<InitialStateOptions, 'match'>,
    rules: MatchRules,
    match: object = {},
  ): SimulationState => {
    const state = createInitialState({ ...options, match: rules });
    return simulationStateSchema.parse({ ...state, match: { ...state.match, ...match } });
  };
  /** The tick the timer of `rules` runs out in round 1. */
  const upAt = (rules: MatchRules) => I + rules.timerFrames! - 1;
  const contacts = (ticks: readonly Tick[]) =>
    ticks.flatMap((tick) => tick.events).filter((e) => e.type === 'hit' || e.type === 'block');

  it('a hit on the time-up tick itself still counts: hit before time-up, winner by its damage', () => {
    const STURDY: FighterCombatData = { ...FIXTURE_COMBAT_DATA, maxHealth: 100 };
    const rules = { ...SHORT_MATCH_RULES, timerFrames: JAB_TICKS + 1 };
    const ticks = play(
      begin({ ...OPTIONS, combat: [STURDY, STURDY] }, rules),
      byFrame({ [I]: A1 }),
      upAt(rules) + 1,
    );
    const up = tickAt(ticks, upAt(rules));
    const types = typesOf(up)!;
    expect(types).toContain('hit');
    expect(types.indexOf('hit')).toBeLessThan(types.indexOf('time-up'));
    expect(health(up.state)).toEqual([100, 50]);
    expect(up.events).toContainEqual({
      type: 'round-end',
      frame: up.before.frame,
      round: 1,
      winner: 0,
    });
    expect(matchOf(up.state)).toMatchObject({ roundWinner: 0, wins: [1, 0] });
  });

  describe('a projectile in flight on the time-up tick', () => {
    const p0 = moveSetFighter(MOVE_SET_FIREBALL);
    const options = {
      commands: moveSetCommands(p0),
      combat: [p0, p0] as const,
      arena: { width: 96_000, maxSeparation: 30_000 },
    };
    const script = byFrame({ [I]: DOWN, [I + 1]: DOWN | RIGHT, [I + 2]: RIGHT | A3 });
    // Control: with no timer the fireball hits player 1 on tick `hitAt`.
    const free = play(begin(options, SHORT_MATCH_RULES), script, I + 120);
    const hitAt = free.find((tick) => typesOf(tick)?.includes('hit'))!.before.frame;
    // The timer runs out 3 ticks before that.
    const timerFrames = hitAt - 3 - I + 1;
    /** Player 1's hurtbox overlaps player 0's projectile at the end of the tick. */
    const overlapping = ({ state: { combat, fighters } }: Tick) => {
      const [hurt] = combatBoxes(combat, fighters)[1].hurtboxes;
      const [shot] = projectileBoxes(combat)[0];
      return (
        hurt !== undefined &&
        shot !== undefined &&
        shot.x < hurt.x + hurt.width &&
        hurt.x < shot.x + shot.width &&
        shot.y < hurt.y + hurt.height &&
        hurt.y < shot.y + shot.height
      );
    };
    const runs = [
      {
        phase: 'round-end',
        start: () => begin(options, { ...SHORT_MATCH_RULES, roundEndFrames: 200, timerFrames }),
      },
      {
        phase: 'match-end',
        start: () =>
          begin(
            options,
            { ...SHORT_MATCH_RULES, roundEndFrames: 1, timerFrames },
            { round: 3, wins: [1, 1] },
          ),
      },
    ] as const;

    it.each(runs)(
      'overlaps player 1 in $phase, connects not at all, and still flies and is removed',
      ({ phase, start }) => {
        expect(typesOf(tickAt(free, hitAt))).toContain('hit');
        const ticks = play(start(), script, hitAt + 200);
        const up = tickAt(ticks, hitAt - 3);
        expect(typesOf(up)).toContain('time-up');
        expect(up.state.combat[0].projectiles).toHaveLength(1);
        const after = ticks.filter(({ before }) => before.frame >= hitAt - 3);
        const overlaps = after.filter(overlapping);
        expect(overlaps.length).toBeGreaterThan(0);
        expect(overlaps.every((tick) => matchOf(tick.state).phase === phase)).toBe(true);
        expect(contacts(after)).toEqual([]);
        expect(after.every((tick) => tick.state.combat[1].health === 1000)).toBe(true);
        // It travels on and goes by lifetime or the arena edge.
        const xs = after.flatMap((tick) => tick.state.combat[0].projectiles?.map((p) => p.x) ?? []);
        expect(xs.length).toBeGreaterThan(1);
        expect(xs.every((x, i) => i === 0 || x > xs[i - 1]!)).toBe(true);
        const removed = after
          .flatMap((tick) => tick.events)
          .filter((event) => event.type === 'projectile-remove');
        expect(removed).toEqual([expect.objectContaining({ player: 0 })]);
        expect(['expired', 'off-screen']).toContain(
          (removed[0] as { reason: string } | undefined)?.reason,
        );
        expect(last(ticks).combat[0].projectiles ?? []).toEqual([]);
        const again = play(start(), script, ticks.length);
        expect(again.map((tick) => tick.events)).toEqual(ticks.map((tick) => tick.events));
        expectRestorable(ticks, script);
      },
    );
  });

  describe('throws', () => {
    const thrower = moveSetFighter(MOVE_SET_THROW);
    const options = {
      commands: moveSetCommands(thrower),
      combat: [thrower, thrower] as const,
      arena: MATCH_ARENA,
    };
    const script = byFrame({ [I]: A5 });
    // A5 on the first fight tick: the throw box is active from tick `connect`.
    const connect = I + MOVE_SET_THROW.startup;
    const damageAt = connect + MOVE_SET_THROW_DATA.damageFrame;
    const release = connect + MOVE_SET_THROW_DATA.frames;

    it('a throw that connected before the time-up deals no damage; the defender is still released', () => {
      // The timer runs out on the tick after the throw connects.
      const rules = {
        ...SHORT_MATCH_RULES,
        roundEndFrames: 120,
        timerFrames: MOVE_SET_THROW.startup + 2,
      };
      expect(upAt(rules)).toBe(connect + 1);
      const ticks = play(begin(options, rules), script, release + 5);
      expect(typesOf(tickAt(ticks, connect))).toContain('throw');
      expect(typesOf(tickAt(ticks, connect + 1))).toContain('time-up');
      const after = ticks.filter(({ before }) => before.frame > connect);
      const types = after.flatMap((tick) => typesOf(tick)!);
      for (const type of ['hit', 'combo', 'combo-end']) expect(types).not.toContain(type);
      expect(matchOf(tickAt(ticks, damageAt).before).phase).toBe('round-end');
      expect(tickAt(ticks, damageAt).state.combat[1].action).toMatchObject({ stun: 'thrown' });
      for (const tick of after) expect(health(tick.state)).toEqual([1000, 1000]);
      expect(last(ticks).combat[1].resources).toEqual(ticks[0]!.state.combat[1].resources);
      expect(tickAt(ticks, release).events).toContainEqual({
        type: 'stun-start',
        frame: release,
        player: 1,
        kind: 'down',
      });
      expect(matchOf(last(ticks))).toMatchObject({ phase: 'round-end', roundWinner: null });
      const again = play(begin(options, rules), script, ticks.length);
      expect(again.map((tick) => tick.events)).toEqual(ticks.map((tick) => tick.events));
      expectRestorable(ticks, script);
    });

    it('a throw box active only after the time-up connects not at all', () => {
      // The timer runs out on the tick before the throw box is active.
      const rules = {
        ...SHORT_MATCH_RULES,
        roundEndFrames: 40,
        timerFrames: MOVE_SET_THROW.startup,
      };
      expect(upAt(rules)).toBe(connect - 1);
      const ticks = play(begin(options, rules), script, connect + 30);
      expect(typesOf(tickAt(ticks, I))).toContain('move-start');
      const types = ticks.flatMap((tick) => typesOf(tick)!);
      expect(types).not.toContain('throw');
      expect(contacts(ticks)).toEqual([]);
      expect(ticks.every((tick) => tick.state.combat[1].action.kind === 'neutral')).toBe(true);
      expect(ticks.flatMap((tick) => tick.events)).toContainEqual(
        expect.objectContaining({
          type: 'move-end',
          player: 0,
          move: 'throw',
          reason: 'completed',
        }),
      );
      const again = play(begin(options, rules), script, ticks.length);
      expect(again.map((tick) => tick.events)).toEqual(ticks.map((tick) => tick.events));
      expectRestorable(ticks, script);
    });
  });
});
