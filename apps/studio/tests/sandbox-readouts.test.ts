// The Combat Sandbox's frame-data readouts (`readouts.ts`), folded over scripted `step` runs.
import { combatSliceSchema, setResource, type FighterCombatData } from '@mortal-doctrine/combat';
import { FIXTURE_COMBAT_DATA, FIXTURE_COMMANDS } from '@mortal-doctrine/combat/testing';
import { PLAYGROUND_SESSION_OPTIONS } from '@mortal-doctrine/match-view/testing';
import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  step,
  type InitialStateOptions,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { createReadouts, foldReadouts, readoutTexts } from '../src/labs/sandbox/readouts';

const { RIGHT, DOWN, A1, A2, A3, A4, A5, A6 } = InputBit;
const FIXTURE_OPTIONS = {
  commands: FIXTURE_COMMANDS,
  combat: [FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA],
} satisfies InitialStateOptions;
/** Standing pushboxes are 6000 wide in a 96000 arena: the right wall holds x at 93000. */
const RIGHT_WALL = 93_000;
const MID: [number, number] = [40_000, 46_000];
const CORNER: [number, number] = [RIGHT_WALL - 6000, RIGHT_WALL];
/** Player 2 starts on the right: back is RIGHT. */
const STAND_GUARD = RIGHT;
const CROUCH_GUARD = RIGHT | DOWN;

/** The initial state with the fighters moved to `x0` and `x1` (player 1 on the left). */
function at(options: InitialStateOptions, [x0, x1]: [number, number]): SimulationState {
  const initial = createInitialState(options);
  const [p0, p1] = initial.fighters;
  return {
    ...initial,
    fighters: [
      { ...p0, x: x0 },
      { ...p1, x: x1 },
    ],
  };
}

/** Folds `count` ticks of `script` from `state`; returns the readouts and the last snapshot. */
function fold(state: SimulationState, script: (frame: number) => FrameInputs, count = 50) {
  const readouts = createReadouts();
  for (let tick = 0; tick < count; tick++) {
    const result = step(state, script(state.frame));
    ({ state } = result);
    foldReadouts(readouts, state, result.events);
  }
  return { readouts, state };
}

/** Player 1 presses `button` on frame 0; player 2 holds `guard`. */
const attack = (button: number, guard: number) => (frame: number) =>
  [frame === 0 ? button : 0, guard] as const;
/** Player 1 crouches and sweeps on frame 1; player 2 holds `guard`. */
const sweep = (guard: number) => (frame: number) =>
  [frame === 1 ? DOWN | A1 : frame < 20 ? DOWN : 0, guard] as const;

describe('frame advantage and startup over the combat fixtures', () => {
  it.each([
    // [move, startup, hit or block, advantage, start, inputs]
    ['jab', 3, 'hit', '+3', MID, attack(A1, 0)],
    ['flick', 0, 'hit', '-1', MID, attack(A2, 0)],
    ['two-hit', 2, 'hit', '+8', MID, attack(A3, 0)],
    ['jab', 3, 'block', '-1', CORNER, attack(A1, STAND_GUARD)],
    ['flick', 0, 'block', '-2', MID, attack(A2, CROUCH_GUARD)],
    ['two-hit', 2, 'block', '+2', CORNER, attack(A3, STAND_GUARD)],
    ['sweep', 5, 'block', '-4', MID, sweep(CROUCH_GUARD)],
  ] as const)('%s (startup %i) on %s is %s', (move, startup, type, advantage, start, inputs) => {
    const { readouts, state } = fold(at(FIXTURE_OPTIONS, [...start]), inputs);
    const data = FIXTURE_COMBAT_DATA.moves.find(({ id }) => id === move);
    expect(startup).toBe(data?.startup);
    expect(readouts.lastMove).toEqual({ player: 0, move, startup });
    expect(readouts.contact).toMatchObject({ type, attacker: 0, move });
    expect(readoutTexts(readouts, state).advantage).toBe(advantage);
  });
});

describe('over the sandbox move set', () => {
  const start = () => at(PLAYGROUND_SESSION_OPTIONS, [...CORNER]);

  it.each([
    // [move, button, on hit, on block]: hit on the first active frame (combat README).
    ['light', A1, '+5', '+1'],
    ['heavy', A3, '+2', '-4'],
  ] as const)('%s is %s on hit and %s on block', (move, button, onHit, onBlock) => {
    const hit = fold(start(), attack(button, 0));
    expect(hit.readouts.contact).toMatchObject({ type: 'hit', move });
    expect(readoutTexts(hit.readouts, hit.state).advantage).toBe(onHit);
    const block = fold(start(), attack(button, STAND_GUARD));
    expect(block.readouts.contact).toMatchObject({ type: 'block', move });
    expect(readoutTexts(block.readouts, block.state).advantage).toBe(onBlock);
  });

  it('shows the last move, the contact, its damage and the advantage once both are free', () => {
    const texts = (count: number) => {
      const { readouts, state } = fold(start(), attack(A3, 0), count);
      return readoutTexts(readouts, state);
    };
    expect(texts(0)).toEqual({
      'last-move': '-',
      startup: '-',
      contact: '-',
      'contact-damage': '-',
      advantage: '-',
      combo: '-',
      tech: '-',
      'p1-action': 'neutral',
      'p2-action': 'neutral',
      'p1-resources': 'meter 0/100 focus 1/3',
      'p2-resources': 'meter 0/100 focus 1/3',
      'p1-named-state': 'marked 0/1 streak 0/3 stance neutral',
      'p2-named-state': 'marked 0/1 streak 0/3 stance neutral',
      'p1-guard': '-',
      'p2-guard': '-',
      'p1-projectiles': '-',
      'p2-projectiles': '-',
    });
    // The heavy (startup 4) hits on tick 4, for 70 with 16 hitstun; nobody is free yet.
    expect(texts(5)).toEqual({
      'last-move': 'P1 heavy',
      startup: '4',
      contact: 'P1 heavy hit',
      'contact-damage': '70',
      advantage: '-',
      combo: 'P1 1 hits 70 live',
      tech: '-',
      'p1-action': 'move heavy 4',
      'p2-action': 'stun hitstun 16',
      // P2 gains 5 meter for being hit.
      'p1-resources': 'meter 0/100 focus 1/3',
      'p2-resources': 'meter 5/100 focus 1/3',
      'p1-named-state': 'marked 0/1 streak 0/3 stance neutral',
      'p2-named-state': 'marked 0/1 streak 0/3 stance neutral',
      'p1-guard': '-',
      'p2-guard': '-',
      'p1-projectiles': '-',
      'p2-projectiles': '-',
    });
    expect(texts(50)).toMatchObject({
      contact: 'P1 heavy hit',
      advantage: '+2',
      combo: 'P1 1 hits 70 ended',
      'p1-action': 'neutral',
      'p2-action': 'neutral',
    });
    const blocked = fold(start(), attack(A3, STAND_GUARD));
    expect(readoutTexts(blocked.readouts, blocked.state)).toMatchObject({
      contact: 'P1 heavy block',
      'contact-damage': '5',
      advantage: '-4',
      combo: '-',
    });
  });

  it('marks a counter-hit contact, and only the latest contact', () => {
    // P2's overhead on 0 (12 frames of startup); P1's light on 1 hits it on 4, in that startup.
    // P1's second light on 40 hits P2 standing (no counter).
    const script = (frame: number) =>
      [frame === 1 || frame === 40 ? A1 : 0, frame === 0 ? A2 : 0] as const;
    const counter = fold(start(), script, 10);
    expect(counter.readouts.contact).toMatchObject({ type: 'hit', move: 'light', counter: true });
    expect(readoutTexts(counter.readouts, counter.state)).toMatchObject({
      contact: 'P1 light hit counter',
    });
    const later = fold(start(), script, 50);
    expect(later.readouts.contact).toMatchObject({ type: 'hit', move: 'light', counter: false });
    expect(readoutTexts(later.readouts, later.state).contact).toBe('P1 light hit');
  });

  it("reads each player's resources, amount over max, and a super spending meter", () => {
    const initial = start();
    expect(readoutTexts(createReadouts(), initial)).toMatchObject({
      'p1-resources': 'meter 0/100 focus 1/3',
      'p2-resources': 'meter 0/100 focus 1/3',
    });
    // Refilled (the training control): P1's super (quarter circle + A1, on 3) spends 50; P2,
    // hit by it, gains 5.
    const full = { ...initial, combat: setResource(initial.combat, 0, 'meter', 100) };
    const motion = [DOWN, DOWN | RIGHT, RIGHT, RIGHT | A1];
    const supered = fold(full, (frame) => [motion[frame] ?? 0, 0] as const, 20);
    expect(readoutTexts(supered.readouts, supered.state)).toMatchObject({
      'last-move': 'P1 super',
      'p1-resources': 'meter 50/100 focus 1/3',
      'p2-resources': 'meter 5/100 focus 1/3',
    });
    // No resources declared: a dash.
    const plain = createInitialState(FIXTURE_OPTIONS);
    expect(readoutTexts(createReadouts(), plain)['p1-resources']).toBe('-');
  });

  it("reads each fighter's named state in data order: counters over max, modes by name", () => {
    /** Every tick's named-state texts of `count` ticks of `script`. */
    const run = (script: (frame: number) => FrameInputs, count: number) => {
      let state = start();
      return Array.from({ length: count }, () => {
        ({ state } = step(state, script(state.frame)));
        const texts = readoutTexts(createReadouts(), state);
        return [texts['p1-named-state'], texts['p2-named-state']];
      });
    };
    const initial = 'marked 0/1 streak 0/3 stance neutral';
    expect(readoutTexts(createReadouts(), start())).toMatchObject({
      'p1-named-state': initial,
      'p2-named-state': initial,
    });
    // The overhead on 0 enters fury for 90 ticks; it hits on 12 (5 frames of hitstop), so the
    // stance is back to neutral after tick 95.
    const overhead = run(attack(A2, 0), 97);
    expect(overhead[0]).toEqual(['marked 0/1 streak 0/3 stance fury 90', initial]);
    expect(overhead[1]?.[0]).toBe('marked 0/1 streak 0/3 stance fury 89');
    expect(overhead[94]?.[0]).toBe('marked 0/1 streak 0/3 stance fury 1');
    expect(overhead[95]?.[0]).toBe(initial);
    // The low (crouching A1 on 1) sets the flag; a lunge hit (A4 on 30, connecting on 34) adds
    // to the streak. Player 2's state does not move.
    const low = run(
      (frame) => [frame === 1 ? DOWN | A1 : frame === 0 ? DOWN : frame === 30 ? A4 : 0, 0] as const,
      40,
    );
    expect(low[0]?.[0]).toBe(initial);
    expect(low[1]?.[0]).toBe('marked 1/1 streak 0/3 stance neutral');
    expect(low[34]?.[0]).toBe('marked 1/1 streak 1/3 stance neutral');
    expect(low.every(([, p2]) => p2 === initial)).toBe(true);
    // No state declared: a dash.
    const plain = createInitialState(FIXTURE_OPTIONS);
    expect(readoutTexts(createReadouts(), plain)).toMatchObject({
      'p1-named-state': '-',
      'p2-named-state': '-',
    });
  });

  it('counts the chain as one live combo, then keeps its totals', () => {
    // Light, heavy buffered in its hitstop, the special's motion: timed as `combatChainScript`.
    const chain: Record<number, number> = {
      0: A1,
      4: A3,
      16: DOWN,
      17: DOWN | RIGHT,
      18: RIGHT | A2,
    };
    const script = (frame: number) => [chain[frame] ?? 0, 0] as const;
    const live = fold(start(), script, 25);
    expect(live.readouts.combo).toEqual({ attacker: 0, hits: 3, damage: 220, live: true });
    expect(live.readouts.lastMove).toEqual({ player: 0, move: 'special', startup: 6 });
    expect(readoutTexts(live.readouts, live.state)['p2-action']).toMatch(/^stun hitstun \d+$/);
    const ended = fold(start(), script, 80);
    expect(ended.readouts.combo).toEqual({ attacker: 0, hits: 3, damage: 220, live: false });
  });
});

describe('knockdown over the sandbox move set', () => {
  /** Every tick's texts and events of `count` ticks of `script` from the corner. */
  const ticks = (script: (frame: number) => FrameInputs, count: number) => {
    let state = at(PLAYGROUND_SESSION_OPTIONS, [...CORNER]);
    const readouts = createReadouts();
    return Array.from({ length: count }, () => {
      const result = step(state, script(state.frame));
      ({ state } = result);
      foldReadouts(readouts, state, result.events);
      return { texts: readoutTexts(readouts, state), events: result.events };
    });
  };
  const frameOf = (run: ReturnType<typeof ticks>, type: string, player: 0 | 1) =>
    run.findIndex(({ events }) =>
      events.some((event) => event.type === type && 'player' in event && event.player === player),
    );

  it('a sweep: P2 goes down and wakes up, and the advantage waits for the wake-up', () => {
    // Hit on 7 (knockdown 30, hitstop 4): P1 free on 32, P2 down to 41, wakeup 42..53, free on 54.
    const run = ticks((frame) => [frame === 1 ? DOWN | A3 : frame < 30 ? DOWN : 0, 0], 60);
    expect(run[7]?.texts).toMatchObject({ contact: 'P1 sweep hit', 'p2-action': 'stun down 30' });
    expect(run[41]?.texts['p2-action']).toBe('stun down 0');
    expect(run[42]?.texts['p2-action']).toBe('stun wakeup 11');
    expect(run[53]?.texts).toMatchObject({ 'p2-action': 'stun wakeup 0', advantage: '-' });
    expect(frameOf(run, 'move-end', 0)).toBe(32);
    expect(frameOf(run, 'stun-end', 1)).toBe(54);
    expect(run[54]?.texts).toMatchObject({ 'p2-action': 'neutral', advantage: '+22' });
  });

  it('a launcher: P2 falls, goes down on landing, and the advantage is measured at its wake-up', () => {
    const run = ticks((frame) => [frame === 0 ? A6 : 0, 0], 90);
    expect(run[6]?.texts).toMatchObject({
      contact: 'P1 launcher hit',
      'p2-action': 'stun falling 0',
    });
    const landed = frameOf(run, 'land', 1);
    const free = frameOf(run, 'stun-end', 1);
    expect(run[landed]?.texts['p2-action']).toBe('stun down 12');
    expect(run[landed + 13]?.texts['p2-action']).toBe('stun wakeup 11');
    expect(free).toBe(landed + 12 + 1 + 12);
    expect(run[free - 1]?.texts.advantage).toBe('-');
    const advantage = free - frameOf(run, 'move-end', 0);
    expect(run[free]?.texts.advantage).toBe(`+${advantage}`);
    expect([landed, free, advantage]).toEqual([48, 73, 45]);
  });

  it('a throw: the sequence, the damage as a one-hit combo, then down and the advantage', () => {
    // Connect on 3, damage on 23, release on 43 (down 30), wake-up from 74, P2 free on 86.
    const run = ticks((frame) => [frame === 0 ? A5 : 0, STAND_GUARD], 90);
    expect(run[3]?.texts).toMatchObject({
      'p1-action': 'throw throw 0',
      'p2-action': 'stun thrown 40',
      contact: '-',
    });
    expect(run[23]?.texts).toMatchObject({
      'p1-action': 'throw throw 20',
      'p2-action': 'stun thrown 20',
      contact: 'P1 throw hit',
      'contact-damage': '90',
      combo: 'P1 1 hits 90 ended',
    });
    expect(run[43]?.texts).toMatchObject({ 'p1-action': 'neutral', 'p2-action': 'stun down 30' });
    expect(frameOf(run, 'stun-end', 1)).toBe(86);
    expect(run[86]?.texts).toMatchObject({ 'p2-action': 'neutral', advantage: '+43' });
    expect(run[89]?.texts.tech).toBe('-');
  });

  it('a throw tech names the fighter that broke it, and a block does not', () => {
    // P1 throws on 0 and connects on 3; P2 presses throw on 4 and breaks it.
    const run = ticks((frame) => [frame === 0 ? A5 : 0, frame === 4 ? A5 : 0], 30);
    const tick = run.findIndex(({ events }) => events.some(({ type }) => type === 'throw-tech'));
    const frame = run[tick]?.events.find(({ type }) => type === 'throw-tech')?.frame;
    expect(tick).toBe(4);
    expect(run[tick]?.texts).toMatchObject({
      tech: `P2 frame ${frame}`,
      'p1-action': 'stun blockstun 12',
      'p2-action': 'stun blockstun 12',
    });
    expect(run[tick - 1]?.texts.tech).toBe('-');
    // Both throw on the same tick: both tech, one readout naming both.
    const both = ticks((frame) => [frame === 0 ? A5 : 0, frame === 0 ? A5 : 0], 10);
    const last = both.at(-1)?.texts.tech;
    expect(last).toMatch(/^P1 P2 frame \d+$/);
    // A blocked light: the same blockstun, but no tech.
    const blocked = ticks((frame) => [frame === 0 ? A1 : 0, STAND_GUARD], 30);
    expect(blocked.at(-1)?.texts).toMatchObject({ contact: 'P1 light block', tech: '-' });
  });
});

describe('proximity guard and projectiles over the sandbox move set', () => {
  /** Every tick's texts of `count` ticks of `script` from `start`. */
  const texts = (start: SimulationState, script: (frame: number) => FrameInputs, count: number) => {
    let state = start;
    const readouts = createReadouts();
    return Array.from({ length: count }, () => {
      const result = step(state, script(state.frame));
      ({ state } = result);
      foldReadouts(readouts, state, result.events);
      return readoutTexts(readouts, state);
    });
  };

  it('reads guarding while P2 holds back inside the overhead proximity box, until it blocks', () => {
    // From the corner (6000 apart): the overhead on 0 (12 frames of startup, blocked on 12).
    const run = texts(at(PLAYGROUND_SESSION_OPTIONS, [...CORNER]), attack(A2, STAND_GUARD), 20);
    expect(run.slice(0, 12).map((tick) => tick['p2-guard'])).toEqual(
      Array.from({ length: 12 }, () => 'guarding'),
    );
    // While guarding, P2's action is still neutral: the guard readout is what shows it.
    expect(run[5]).toMatchObject({ 'p2-action': 'neutral', 'p1-guard': '-' });
    expect(run[12]).toMatchObject({ 'p2-guard': '-', 'p2-action': 'stun blockstun 10' });
    // Holding nothing, no guard.
    const open = texts(at(PLAYGROUND_SESSION_OPTIONS, [...CORNER]), attack(A2, 0), 12);
    expect(open.every((tick) => tick['p2-guard'] === '-')).toBe(true);
  });

  it("lists P1's fireball in flight with its position, after its move has ended", () => {
    // From the start positions: the fireball starts on 3, spawns on 15 at 30400, 10000 (P1 walked
    // forward on the motion's forward frames) and flies 600 a tick.
    const motion = [DOWN, DOWN | RIGHT, RIGHT, RIGHT | A3];
    const run = texts(
      createInitialState(PLAYGROUND_SESSION_OPTIONS),
      (frame) => [motion[frame] ?? 0, 0] as const,
      60,
    );
    expect(run[14]?.['p1-projectiles']).toBe('-');
    expect(run[15]?.['p1-projectiles']).toBe('fireball 30400 10000');
    expect(run[16]?.['p1-projectiles']).toBe('fireball 31000 10000');
    expect(run[50]).toMatchObject({
      'p1-action': 'neutral',
      'p1-projectiles': 'fireball 51400 10000',
    });
    expect(run.every((tick) => tick['p2-projectiles'] === '-')).toBe(true);
  });
});

describe('named state whose id is an inherited property name', () => {
  it('reads a timed mode called constructor at its default without a timer', () => {
    // Two timed modes: `constructor` at its default (no timer) and `other` away from it, so
    // `stateTimers` exists and holds only `other`.
    const data: FighterCombatData = {
      ...FIXTURE_COMBAT_DATA,
      state: [
        { kind: 'mode', id: 'constructor', values: ['idle', 'built'], frames: 9 },
        { kind: 'mode', id: 'other', values: ['off', 'on'], frames: 9 },
      ],
    };
    const initial = createInitialState({ commands: FIXTURE_COMMANDS, combat: [data, data] });
    const [p1, p2] = initial.combat;
    const combat = combatSliceSchema.parse([
      { ...p1, state: { ...p1.state, other: 1 }, stateTimers: { other: 4 } },
      p2,
    ]);
    expect(combat[0].stateTimers).toEqual({ other: 4 });
    expect(readoutTexts(createReadouts(), { ...initial, combat })).toMatchObject({
      'p1-named-state': 'constructor idle other on 4',
      'p2-named-state': 'constructor idle other off',
    });
  });
});
