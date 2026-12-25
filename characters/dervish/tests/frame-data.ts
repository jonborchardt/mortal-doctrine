// The Dervish's part of the frame-data measurer (`measure` of `@mortal-doctrine/simulation/testing`):
// his moves, start inputs and start states and his air presses. The README's frame-data table is
// what it measures.
import type { FrameDataOptions } from '@mortal-doctrine/simulation/testing';
import { MOVES, POINT_BLANK, session, setupFor, START } from './harness';

export const FRAME_DATA: FrameDataOptions = {
  moves: MOVES,
  start: START,
  // The trance and whirl the move's `requires` needs, at point blank or out of reach.
  startState: (id, { far, meter }) =>
    session({ ...setupFor(id, meter), gap: far ? 40_000 : POINT_BLANK }),
  airPress: {
    'air-knee': 26,
    'air-heel': 23,
    'air-lash': 18,
    'air-spin': 22,
  },
  blockedMove: 'palm',
};
