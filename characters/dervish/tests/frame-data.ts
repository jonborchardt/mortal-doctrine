// The Dervish's part of the frame-data measurer (`measure` of `@mortal-doctrine/simulation/testing`):
// his moves, start inputs and start states and his air presses. The README's frame-data table is
// what it measures.
import type { FrameDataOptions } from '@mortal-doctrine/simulation/testing';
import { AIR_PRESS, START } from '../src/testing';
import { MOVES, POINT_BLANK, session, setupFor } from './harness';

export const FRAME_DATA: FrameDataOptions = {
  moves: MOVES,
  start: START,
  // The trance and whirl the move's `requires` needs, at point blank or out of reach.
  startState: (id, { far, meter }) =>
    session({ ...setupFor(id, meter), gap: far ? 40_000 : POINT_BLANK }),
  airPress: AIR_PRESS,
  blockedMove: 'palm',
};
