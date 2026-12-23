// A mixed match (ticket 0557): the mannequin against the second character, on the merged command
// list `sessionOptions` builds. Each player starts its own character's moves, and a run restored
// mid-way through its state JSON equals the uninterrupted run.
import { InputBit } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  deserializeState,
  serializeState,
  step,
  type InputProvider,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { loadCharacter, sessionOptions } from '../src/index';
import { MANNEQUIN_CHARACTER } from '../src/testing';
import { SECOND_CHARACTER } from './second-character';

const mannequin = loadCharacter(MANNEQUIN_CHARACTER);
const second = loadCharacter(SECOND_CHARACTER);
const options = sessionOptions([mannequin, second]);

const { RIGHT, LEFT, A1, A2 } = InputBit;
const FRAMES = 160;

/** Both walk in; player 0 presses A1 on 70; player 1 presses A1 on 40 and A2 on 110. */
const SCRIPT: InputProvider = (frame) => [
  frame < 60 ? RIGHT : frame === 70 ? A1 : 0,
  frame < 30 ? LEFT : frame === 40 ? A1 : frame === 110 ? A2 : 0,
];

interface Tick {
  readonly state: SimulationState;
  readonly events: readonly SimulationEvent[];
}

function run(restoreAt?: number): Tick[] {
  let state = createInitialState(options);
  const ticks: Tick[] = [];
  for (let frame = 0; frame < FRAMES; frame++) {
    if (frame === restoreAt) state = deserializeState(serializeState(state));
    const result = step(state, SCRIPT(frame));
    state = result.state;
    ticks.push(result);
  }
  return ticks;
}

const ticks = run();
const started = (player: 0 | 1) =>
  ticks.flatMap(({ events }) =>
    events.flatMap((event) =>
      event.type === 'move-start' && event.player === player ? [event.move] : [],
    ),
  );

describe('mixed match', () => {
  it("runs on both characters' commands", () => {
    expect(options.commands.map(({ id }) => id)).toEqual([
      ...mannequin.gameplay.commands.map(({ id }) => id),
      'claw',
      'lash',
    ]);
  });

  it("starts each player's own character's moves, and only those", () => {
    const own = (character: typeof mannequin) =>
      new Set(character.gameplay.combat.moves.map(({ id }) => id));
    const [zero, one] = [started(0), started(1)];
    expect(zero.length).toBeGreaterThan(0);
    expect(one).toEqual(['swipe', 'tail-lash']);
    for (const move of zero) expect(own(mannequin).has(move), move).toBe(true);
    for (const move of one) expect(own(second).has(move), move).toBe(true);
  });

  it('restored mid-run through its JSON, gives the same events and states', () => {
    const serialized = ticks.map(({ state }) => serializeState(state));
    const restored = run(75);
    expect(restored.map(({ state }) => serializeState(state))).toEqual(serialized);
    expect(restored.map(({ events }) => events)).toEqual(ticks.map(({ events }) => events));
  });
});
