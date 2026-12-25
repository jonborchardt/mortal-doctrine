// The Bishop's part of the frame-data measurer (`measure` of `@mortal-doctrine/simulation/testing`):
// his moves, start inputs and start states, his air presses and his Reference texts. The README's
// frame-data table is what it measures.
import type { FrameDataOptions } from '@mortal-doctrine/simulation/testing';
import { modeOf, MOVES, POINT_BLANK, session, START } from './harness';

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
  airPress: {
    'air-knee': 26,
    'air-kick': 23,
    'air-stomp': 20,
  },
  blockedMove: 'open-hand',
  projectileText: 'the purse, at point blank',
  crouchPassText: 'point blank; it passes over a crouching defender',
};
