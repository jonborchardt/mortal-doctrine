// The Combat Sandbox's training dummy (`dummy.ts`) as player 2 against a scripted player 1,
// through `step` with the playground options, and the corner walk-in.
import { PLAYGROUND_SESSION_OPTIONS } from '@mortal-doctrine/match-view/testing';
import { pushboxOf } from '@mortal-doctrine/movement';
import { createReplayPlayer, createReplayRecorder, hashState } from '@mortal-doctrine/replay';
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  createSimulationRunner,
  simulationStateSchema,
  step,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  createDummy,
  DUMMY_BEHAVIOURS,
  REARM_FRAMES,
  walkToCorner,
  type DummyBehaviour,
} from '../src/labs/sandbox/dummy';

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3 } = InputBit;
type Script = (frame: number) => InputFrame;

/** Player 1 walks in until the pushboxes touch (frame 105), then stands. */
const WALK_IN = 120;
/** `presses` by frame, walking right before `WALK_IN` and on the `walking` frames. */
const p1 =
  (
    presses: Record<number, InputFrame>,
    walking: (frame: number) => boolean = () => false,
  ): Script =>
  (frame) =>
    presses[frame] ?? (frame < WALK_IN || walking(frame) ? RIGHT : 0);

interface Run {
  readonly state: SimulationState;
  readonly states: readonly SimulationState[];
  readonly inputs: readonly FrameInputs[];
  /** Player 1's `hit` and `block` events against the dummy, as `frame type`. */
  readonly contacts: readonly string[];
  readonly events: readonly SimulationEvent[];
}

/** Steps `count` ticks from the playground fixture with `behaviour` as player 2. */
function run(
  script: Script,
  behaviour: DummyBehaviour,
  count: number,
  recording?: readonly InputFrame[],
): Run {
  const dummy = createDummy();
  let state = createInitialState(PLAYGROUND_SESSION_OPTIONS);
  const states: SimulationState[] = [];
  const inputs: FrameInputs[] = [];
  const events: SimulationEvent[] = [];
  for (let tick = 0; tick < count; tick++) {
    const frame: FrameInputs = [script(state.frame), dummy.input(behaviour, state, recording)];
    const result = step(state, frame);
    ({ state } = result);
    states.push(state);
    inputs.push(frame);
    events.push(...result.events);
  }
  const contacts = events.flatMap((event) =>
    (event.type === 'hit' || event.type === 'block') && event.defender === 1
      ? [`${event.frame} ${event.type}`]
      : [],
  );
  return { state, states, inputs, contacts, events };
}

describe('stand, crouch and jump', () => {
  const idle: Script = () => 0;

  it('stand stays grounded, standing and in place', () => {
    const { states } = run(idle, 'stand', 60);
    expect(states.every(({ fighters: [, p2] }) => p2.grounded && !p2.crouching)).toBe(true);
    expect(new Set(states.map(({ fighters: [, p2] }) => p2.x))).toEqual(new Set([72_000]));
  });

  it('crouch is crouching', () => {
    const { states } = run(idle, 'crouch', 60);
    expect(states.every(({ fighters: [, p2] }) => p2.grounded && p2.crouching)).toBe(true);
  });

  it('jump leaves the ground, again and again', () => {
    const { states, events } = run(idle, 'jump', 120);
    expect(states.some(({ fighters: [, p2] }) => !p2.grounded && p2.y > 0)).toBe(true);
    const jumps = events.filter((event) => event.type === 'jump' && event.player === 1);
    expect(jumps.length).toBeGreaterThan(1);
  });
});

describe('block', () => {
  const T = WALK_IN;
  it.each([
    ['light', { [T]: A1 }, 1],
    ['heavy', { [T]: A3 }, 1],
    // The low is the light button while crouching: only a crouching guard stops it.
    ['low', { [T]: DOWN, [T + 1]: DOWN | A1 }, 1],
    // Only a standing guard stops the overhead (startup 12, the longest walk back).
    ['overhead', { [T]: A2 }, 1],
    ['special', { [T]: DOWN, [T + 1]: DOWN | RIGHT, [T + 2]: RIGHT | A2 }, 1],
    // The heavy cancelled into the special on block: both are blocked.
    ['special', { [T]: A3, [T + 5]: DOWN, [T + 6]: DOWN | RIGHT, [T + 7]: RIGHT | A2 }, 2],
  ] as const)('blocks the %s at close range', (move, presses, blocks) => {
    const { contacts, events, state } = run(p1(presses), 'block', T + 80);
    expect(contacts).toHaveLength(blocks);
    expect(contacts.every((contact) => contact.endsWith(' block'))).toBe(true);
    expect(events.findLast((event) => event.type === 'block')).toMatchObject({ move });
    // Neutral again once it is over: the dummy holds nothing.
    expect(state.combat[1].action).toEqual({ kind: 'neutral' });
    expect(state.fighters[1].vx).toBe(0);
  });

  it('holds back away from player 1 on either side, and nothing while player 1 is neutral', () => {
    const dummy = createDummy();
    const initial = createInitialState(PLAYGROUND_SESSION_OPTIONS);
    expect(dummy.input('block', initial)).toBe(0);
    const attacking = step(initial, [A1, 0]).state;
    expect(dummy.input('block', attacking)).toBe(RIGHT);
    // Sides swapped: the dummy is on the left, so back is LEFT.
    const [a, b] = attacking.fighters;
    const swapped = {
      ...attacking,
      fighters: [
        { ...a, x: b.x },
        { ...b, x: a.x },
      ] as const,
    };
    expect(dummy.input('block', swapped)).toBe(LEFT);
  });

  it("guards while player 1's fireball flies, after its move has ended", () => {
    // From the start positions: the fireball starts on 3, ends on 45 and arrives after that.
    const presses = [DOWN, DOWN | RIGHT, RIGHT, RIGHT | A3];
    const { contacts, events, states } = run((frame) => presses[frame] ?? 0, 'block', 200);
    expect(states[50]?.combat[0].action).toEqual({ kind: 'neutral' });
    expect(states[50]?.combat[0].projectiles).toHaveLength(1);
    expect(contacts).toHaveLength(1);
    expect(contacts[0]).toMatch(/ block$/);
    expect(events.find((event) => event.type === 'block')).toMatchObject({
      move: 'fireball',
      projectile: 15,
    });
  });
});

describe('block-after-first-hit', () => {
  it('never guards inside a true combo: light, heavy, special all hit, as one combo', () => {
    // Timed as `combatChainScript`: heavy in the light's hitstop, the special's motion later.
    const T = WALK_IN;
    const chain = {
      [T]: A1,
      [T + 4]: A3,
      [T + 16]: DOWN,
      [T + 17]: DOWN | RIGHT,
      [T + 18]: RIGHT | A2,
    };
    const { contacts, events } = run(p1(chain), 'block-after-first-hit', T + 90);
    expect(contacts).toEqual([`${T + 3} hit`, `${T + 11} hit`, `${T + 24} hit`]);
    const ends = events.filter((event) => event.type === 'combo-end');
    expect(ends).toEqual([expect.objectContaining({ attacker: 0, hits: 3, damage: 220 })]);
  });

  it('blocks after a gap, and lets the first hit land again after its re-arm window', () => {
    // Two lights with a gap; then, after walking back in and waiting out the window, a third.
    const SECOND = WALK_IN + 30;
    const WALK_BACK_IN = SECOND + 30;
    const THIRD = WALK_BACK_IN + 20 + REARM_FRAMES + 10;
    const script = p1(
      { [WALK_IN]: A1, [SECOND]: A1, [THIRD]: A1 },
      (frame) => frame >= WALK_BACK_IN && frame < WALK_BACK_IN + 20,
    );
    const { contacts } = run(script, 'block-after-first-hit', THIRD + 30);
    expect(contacts).toEqual([`${WALK_IN + 3} hit`, `${SECOND + 3} block`, `${THIRD + 3} hit`]);
  });

  it('forgets the first hit on reset', () => {
    const dummy = createDummy();
    let state = createInitialState(PLAYGROUND_SESSION_OPTIONS);
    const script = p1({ [WALK_IN]: A1 });
    for (let tick = 0; tick < WALK_IN + 25; tick++) {
      ({ state } = step(state, [script(state.frame), dummy.input('block-after-first-hit', state)]));
    }
    // Hit once, so it guards the next move; after a reset it does not.
    const attacking = step(state, [A1, 0]).state;
    expect(dummy.input('block-after-first-hit', attacking)).toBe(RIGHT);
    dummy.reset();
    expect(dummy.input('block-after-first-hit', attacking)).toBe(0);
  });
});

/** A fight for player 1 that reaches every dummy: walk in, light, the chain, a low, an overhead. */
const FIGHT = p1(
  {
    [WALK_IN]: A1,
    [WALK_IN + 60]: A1,
    [WALK_IN + 64]: A3,
    [WALK_IN + 76]: DOWN,
    [WALK_IN + 77]: DOWN | RIGHT,
    [WALK_IN + 78]: RIGHT | A2,
    [WALK_IN + 200]: DOWN,
    [WALK_IN + 201]: DOWN | A1,
    [WALK_IN + 260]: A2,
  },
  (frame) => frame % 60 >= 30 && frame % 60 < 50,
);
const FIGHT_FRAMES = 420;
/** A recorded player 2 sequence: a walk in, a crouch, a jump back and two attacks. */
const RECORDING: readonly InputFrame[] = [
  ...Array.from({ length: 9 }, () => LEFT),
  DOWN,
  DOWN | A1,
  0,
  UP | RIGHT,
  A3,
  0,
  0,
  LEFT | A1,
];

/**
 * A session as the lab runs it, recorded from frame 0 with the replay recorder: an optional
 * corner walk-in, then `FIGHT` against `behaviour`. Returns the replay and the final state.
 */
function record(behaviour: DummyBehaviour, corner?: 'left' | 'right') {
  const runner = createSimulationRunner(PLAYGROUND_SESSION_OPTIONS);
  const recorder = createReplayRecorder({
    options: PLAYGROUND_SESSION_OPTIONS,
    getState: () => runner.state,
  });
  const dummy = createDummy();
  let next: FrameInputs = [0, 0];
  const provider = recorder.provider(() => next);
  const stepWith = (inputs: FrameInputs) => {
    next = inputs;
    runner.stepOnce(provider);
    return runner.state;
  };
  if (corner) walkToCorner(corner, runner.state, stepWith);
  const start = runner.state.frame;
  for (let tick = 0; tick < FIGHT_FRAMES; tick++) {
    const { state } = runner;
    stepWith([FIGHT(state.frame - start), dummy.input(behaviour, state, RECORDING)]);
  }
  return { replay: recorder.finish(), state: runner.state, start };
}

describe('playback', () => {
  it('loops the recording frame by frame on the recorded input stream', () => {
    const L = RECORDING.length;
    const { replay } = record('playback');
    expect(replay.inputs.length).toBeGreaterThanOrEqual(3 * L);
    replay.inputs.forEach(([, p2], frame) => {
      expect(p2, `frame ${frame}`).toBe(RECORDING[frame % L]);
    });
  });

  it('restarts the loop on reset, and is neutral without a recording', () => {
    const dummy = createDummy();
    const state = createInitialState(PLAYGROUND_SESSION_OPTIONS);
    const take = (count: number) =>
      Array.from({ length: count }, () => dummy.input('playback', state, RECORDING));
    expect(take(3)).toEqual(RECORDING.slice(0, 3));
    dummy.reset();
    expect(take(3)).toEqual(RECORDING.slice(0, 3));
    expect(dummy.input('playback', state)).toBe(0);
  });
});

describe('corner reset', () => {
  it.each(['left', 'right'] as const)('%s: both fighters at rest at that wall', (side) => {
    let state = createInitialState(PLAYGROUND_SESSION_OPTIONS);
    const end = walkToCorner(side, state, (inputs) => ({ state } = step(state, inputs)).state);
    expect(end).toBe(state);
    const [p1End, p2End] = end.fighters;
    for (const [player, fighter] of end.fighters.entries()) {
      expect(fighter).toMatchObject({ y: 0, vx: 0, vy: 0, grounded: true, crouching: false });
      expect(end.combat[player]).toMatchObject({ action: { kind: 'neutral' }, health: 1000 });
    }
    // Inside the walls, the one on that side touching its wall, the other touching it.
    const half = pushboxOf(p1End).width / 2;
    expect(pushboxOf(p2End).width / 2).toBe(half);
    const { width } = end.arena;
    expect([p1End.x, p2End.x]).toEqual(
      side === 'left' ? [half, 3 * half] : [width - 3 * half, width - half],
    );
    // Nobody switched sides; they face each other.
    expect([p1End.facing, p2End.facing]).toEqual([1, -1]);
    expect(simulationStateSchema.parse(JSON.parse(JSON.stringify(end)))).toEqual(end);
  });
});

describe('replay', () => {
  it.each([
    ...DUMMY_BEHAVIOURS.map((behaviour) => [behaviour, undefined] as const),
    ['block', 'left'],
    ['playback', 'right'],
  ] as const)('%s (corner reset: %s) replays without a desync', (behaviour, corner) => {
    const { replay, state, start } = record(behaviour, corner);
    expect(start > 0).toBe(corner !== undefined);
    expect(replay.inputs).toHaveLength(start + FIGHT_FRAMES);
    const player = createReplayPlayer(replay);
    player.seek(player.length);
    expect(player.desync).toBeNull();
    expect(player.frame).toBe(replay.inputs.length);
    expect(hashState(player.state)).toBe(hashState(state));
  });
});
