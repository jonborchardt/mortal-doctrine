// The Combat Sandbox's composition headless: the playground options through the simulation
// runner, the tick source and the presenter, as `SandboxLab.tsx` wires them.
import { createAudioPlayer } from '@mortal-doctrine/audio';
import { createFakeAudioContext, FakeGestureTarget } from '@mortal-doctrine/audio/testing';
import { createPresenter, createTickSource, type Tick } from '@mortal-doctrine/match-view';
import { CAMERA_CONFIG, toneAudio } from '@mortal-doctrine/match-view/testing';
import { hashState } from '@mortal-doctrine/replay';
import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  createSimulationRunner,
  simulationStateSchema,
  step,
} from '@mortal-doctrine/simulation';
import { expect, it } from 'vitest';
import { characterPose, PLAYGROUND_SESSION } from '../src/labs/fighters';

const { RIGHT, DOWN, A1, A2, A3 } = InputBit;
const FRAMES = 400;
// Player 1 walks in for 120 frames (the pushboxes touch long before), then: an unguarded light;
// a light that player 2 guards on the tick it connects (back is RIGHT); and the chain, timed as
// `combatChainScript`. It walks in again before each, to undo the pushback.
const HIT = 130;
const BLOCK = 190;
const CHAIN = 250;
function fight(frame: number): FrameInputs {
  const p1: Record<number, number> = {
    [HIT]: A1,
    [BLOCK]: A1,
    [CHAIN]: A1,
    [CHAIN + 4]: A3,
    [CHAIN + 16]: DOWN,
    [CHAIN + 17]: DOWN | RIGHT,
    [CHAIN + 18]: RIGHT | A2,
  };
  const walking = frame < 120 || (frame >= 160 && frame < 185) || (frame >= 220 && frame < 245);
  return [p1[frame] ?? (walking ? RIGHT : 0), frame === BLOCK + 3 ? RIGHT : 0];
}

/** Runs the fight one tick per display frame, presenting each; returns every tick. */
function run(): Tick[] {
  const runner = createSimulationRunner(PLAYGROUND_SESSION);
  runner.pause();
  const source = createTickSource(() => runner.state, fight);
  const gestures = new FakeGestureTarget();
  const audio = createAudioPlayer({
    ...toneAudio(createFakeAudioContext()),
    gestureTarget: gestures,
  });
  const drawn: number[] = [];
  const presenter = createPresenter({
    camera: CAMERA_CONFIG,
    pose: characterPose,
    initial: createInitialState(PLAYGROUND_SESSION),
    audio,
    draw: ({ state }) => drawn.push(state.frame),
  });
  const ticks: Tick[] = [];
  for (let frame = 0; frame < FRAMES; frame++) {
    const stepped = source.run(() => runner.stepOnce(source.inputs));
    expect(stepped).toHaveLength(1);
    presenter.present(runner.state, stepped);
    ticks.push(...stepped);
  }
  audio.dispose();
  expect(drawn).toEqual(ticks.map(({ state }) => state.frame));
  return ticks;
}

const combat = (ticks: readonly Tick[]) =>
  ticks.flatMap(({ events }) =>
    events.flatMap((event) =>
      event.type === 'hit' || event.type === 'block' || event.type === 'combo-end'
        ? [`${event.frame} ${event.type} ${event.damage}`]
        : [],
    ),
  );

it('a scripted fight (hit, block, chain) is deterministic, restorable and refills on combo-end', () => {
  const first = run();
  expect(combat(first)).toEqual([
    `${HIT + 3} hit 30`,
    `${HIT + 19} combo-end 30`,
    `${BLOCK + 3} block 2`,
    `${CHAIN + 3} hit 30`,
    `${CHAIN + 11} hit 70`,
    `${CHAIN + 24} hit 120`,
    `${CHAIN + 51} combo-end 220`,
  ]);

  // Two runs: equal state hashes and events.
  const second = run();
  expect(second.map(({ state }) => hashState(state))).toEqual(
    first.map(({ state }) => hashState(state)),
  );
  expect(second.map(({ events }) => events)).toEqual(first.map(({ events }) => events));

  // Serialized and restored mid-chain, the rest is the same.
  const middle = first[CHAIN + 12]!.state;
  expect(middle.combat[0].combo).toMatchObject({ hits: 2 });
  let state = simulationStateSchema.parse(JSON.parse(JSON.stringify(middle)));
  expect(state).toEqual(middle);
  for (const expected of first.slice(CHAIN + 13)) {
    const result = step(state, fight(state.frame));
    ({ state } = result);
    expect(hashState(state)).toBe(hashState(expected.state));
    expect(result.events).toEqual(expected.events);
  }

  // Player 2's health: down on each hit, chip kept, full again on the tick of each combo-end.
  const health = (frame: number) => first[frame]!.state.combat[1].health;
  expect(health(HIT + 3)).toBe(970);
  expect(health(HIT + 18)).toBe(970);
  expect(health(HIT + 19)).toBe(1000);
  expect(health(BLOCK + 3)).toBe(998);
  expect(health(CHAIN + 2)).toBe(998);
  expect(health(CHAIN + 3)).toBe(968);
  expect(health(CHAIN + 50)).toBe(778);
  expect(health(CHAIN + 51)).toBe(1000);
  // Never a health of 0 (or anything but full) held across a combo end.
  for (const { state: after, events } of first)
    for (const event of events)
      if (event.type === 'combo-end') {
        const { health: value, data } = after.combat[event.defender];
        expect(value, `frame ${event.frame}`).toBe(data.maxHealth);
      }
  expect(first.every(({ state: { combat } }) => combat.every((f) => f.health > 0))).toBe(true);
});
