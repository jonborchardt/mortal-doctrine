// The Bishop's part of the frame-data measurer (`measure` of `@mortal-doctrine/simulation/testing`):
// his moves, start inputs and start states, his air presses and his Reference texts. The README's
// frame-data table is what it measures.
import type { FrameDataOptions } from '@mortal-doctrine/simulation/testing';
import { AIR_PRESS, modeOf, START } from '../src/testing';
import { MOVES, POINT_BLANK, session } from './harness';

export const FRAME_DATA: FrameDataOptions = {
  moves: MOVES,
  start: START,
  // The Testament the move needs, at point blank or out of reach.
  startState: (id, { far, meter }) =>
    session({
      gap: far ? 40_000 : POINT_BLANK,
      testament: [modeOf(id) ?? 'new', 'new'],
      meter: [meter, 0],
    }),
  airPress: AIR_PRESS,
  blockedMove: 'open-hand',
  projectileText: 'the purse, at point blank',
  crouchPassText: 'point blank; it passes over a crouching defender',
};
