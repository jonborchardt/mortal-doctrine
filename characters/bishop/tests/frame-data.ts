// The Bishop's part of the frame-data measurer (`measure` of `@mortal-doctrine/simulation/testing`):
// his moves, start inputs and start states, his air presses and his Reference texts. The README's
// frame-data table is what it measures.
import type { FrameDataOptions } from '@mortal-doctrine/simulation/testing';
import { AIR_PRESS, modeOf, START } from '../src/testing';
import type { SimulationState } from '@mortal-doctrine/simulation';
import { MOVES, POINT_BLANK, session } from './harness';

/**
 * The state with combo damage scaling off (`[100]`: every hit at full damage), so the table and
 * the design ranges show each move's authored damage, not what the scaling leaves of a
 * multi-hit move's later hits.
 */
const unscaled = (state: SimulationState): SimulationState => {
  const full = (fighter: SimulationState['combat'][number]) => ({
    ...fighter,
    data: { ...fighter.data, scaling: [100] },
  });
  return { ...state, combat: [full(state.combat[0]), full(state.combat[1])] };
};

export const FRAME_DATA: FrameDataOptions = {
  moves: MOVES,
  start: START,
  // The Testament the move needs, at point blank or out of reach.
  startState: (id, { far, meter }) =>
    unscaled(
      session({
        gap: far ? 40_000 : POINT_BLANK,
        testament: [modeOf(id) ?? 'new', 'new'],
        meter: [meter, 0],
      }),
    ),
  airPress: AIR_PRESS,
  blockedMove: 'open-hand',
  projectileText: 'the purse, at point blank',
  crouchPassText: 'point blank; it passes over a crouching defender',
};
