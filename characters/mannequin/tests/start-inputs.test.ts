// Ticket 0640: the mannequin's start inputs (`./testing`) start their moves. A wrong entry would
// silently drop a move from the combo explorer, so each one is played from neutral, facing right,
// and must start its move on the tick of its button.
import { loadCharacter, sessionOptions } from '@mortal-doctrine/match-view';
import {
  createInitialState,
  deserializeState,
  serializeState,
  step,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { MANNEQUIN } from '../src/index';
import { COMBO_STARTS, START } from '../src/testing';

const LOADED = loadCharacter(MANNEQUIN);
const INITIAL = createInitialState({ seed: 1, ...sessionOptions([LOADED, LOADED]) });

/** The initial state with player 0's named state and resources set, as the explorer crafts it. */
function withSetup(
  state: Readonly<Record<string, number>> = {},
  resources: Readonly<Record<string, number>> = {},
  stateTimers?: Readonly<Record<string, number>>,
): SimulationState {
  const fighter = INITIAL.combat[0];
  return deserializeState(
    serializeState({
      ...INITIAL,
      combat: [
        {
          ...fighter,
          state: { ...fighter.state, ...state },
          resources: { ...fighter.resources, ...resources },
          ...(stateTimers && { stateTimers }),
        },
        INITIAL.combat[1],
      ],
    }),
  );
}

const fury = COMBO_STARTS.find(({ label }) => label === 'fury')!.setup;
/** What a move needs to start: the `super` 50 `meter`, the `fury-jab` the `fury` stance. */
const START_STATE: Readonly<Record<string, SimulationState>> = {
  super: withSetup({}, { meter: 50 }),
  'fury-jab': withSetup(fury.state, {}, fury.stateTimers),
};

/** The tick player 0 starts `move` on when `frames` are played from `state`, if it does. */
function startTick(state: SimulationState, frames: readonly number[], move: string) {
  let now = state;
  for (let tick = 0; tick < frames.length; tick++) {
    const next = step(now, [frames[tick] ?? 0, 0]);
    const started = next.events.find(
      (event) => event.type === 'move-start' && event.player === 0 && event.move === move,
    );
    if (started) return started.frame;
    now = next.state;
  }
  return undefined;
}

describe('the mannequin start inputs', () => {
  it('cover every move that starts from neutral', () => {
    const fromNeutral = MANNEQUIN.gameplay.combat.moves
      .filter(({ fromStun }) => !fromStun)
      .map(({ id }) => id);
    expect(Object.keys(START).sort()).toEqual(fromNeutral.sort());
  });

  it.each(Object.entries(START))('%s starts on the tick of its button', (move, frames) => {
    const state = START_STATE[move] ?? INITIAL;
    expect(startTick(state, frames, move)).toBe(state.frame + frames.length - 1);
  });

  it('lists the default named-state start first, empty', () => {
    expect(COMBO_STARTS[0]).toEqual({ label: 'neutral', setup: {} });
  });
});
