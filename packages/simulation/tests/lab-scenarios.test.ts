// The Combat Lab's fireball and throw scenarios (`@mortal-doctrine/combat/testing`) through
// `step`: each small scenario fighter is valid, starts the scenario's move on its `start` frame
// and keeps the move that competes for the same input (ticket 0558). In the browser:
// `e2e/studio-combat.spec.ts`.
import {
  COMBAT_LAB_ARENA,
  FIREBALL_SCENARIO,
  THROW_SCENARIO,
} from '@mortal-doctrine/combat/testing';
import { InputBit } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import { createInitialState, step, type SimulationState } from '../src/index';

const { LEFT, A3, A5 } = InputBit;

function initial(scenario: typeof FIREBALL_SCENARIO): SimulationState {
  const { commands, data } = scenario;
  if (!commands || !data) throw new Error(`Scenario ${scenario.id} has no fighter of its own`);
  return createInitialState({ commands, combat: [data, data], arena: COMBAT_LAB_ARENA });
}

/** `frame move` of every move player 0 starts in `frames` ticks of `inputs` (player 1 idle). */
function starts(state: SimulationState, inputs: (frame: number) => number, frames: number) {
  const started: string[] = [];
  for (let frame = 0; frame < frames; frame++) {
    const result = step(state, [inputs(frame), 0]);
    state = result.state;
    for (const event of result.events) {
      if (event.type === 'move-start' && event.player === 0) {
        started.push(`${event.frame} ${event.move}`);
      }
    }
  }
  return started;
}

describe('Combat Lab scenarios on small fighters', () => {
  it.each([FIREBALL_SCENARIO, THROW_SCENARIO])(
    '$id: its script starts its move on its start frame, and nothing else',
    (scenario) => {
      expect(starts(initial(scenario), (frame) => scenario.inputs(frame)[0], 60)).toEqual([
        `${scenario.start} ${scenario.move.id}`,
      ]);
    },
  );

  it('fireball: the button alone starts the heavy, which the motion wins over', () => {
    expect(FIREBALL_SCENARIO.data?.moves.map(({ id }) => id)).toEqual([
      'super',
      'special',
      'fireball',
      'heavy',
    ]);
    expect(starts(initial(FIREBALL_SCENARIO), (frame) => (frame === 2 ? A3 : 0), 10)).toEqual([
      '2 heavy',
    ]);
  });

  it('throw: back + A5 starts the back throw, which comes before the throw', () => {
    expect(THROW_SCENARIO.data?.moves.map(({ id }) => id)).toEqual(['back-throw', 'throw']);
    // Player 0 faces right: back is LEFT.
    expect(starts(initial(THROW_SCENARIO), (frame) => (frame === 2 ? LEFT | A5 : 0), 10)).toEqual([
      '2 back-throw',
    ]);
  });
});
