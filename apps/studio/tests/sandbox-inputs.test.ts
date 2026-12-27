// The Combat Sandbox's input display (`inputs.ts`, ticket 0662): the runs it reads from the input
// history the real simulation keeps, with the facing the simulation stores.
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import { createInitialState, playerFacing, step } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { playground } from '../src/labs/sandbox/fighters';
import { inputRuns, runText } from '../src/labs/sandbox/inputs';
import { buttonNames } from '../src/labs/sandbox/moves';

const { LEFT, RIGHT, UP, DOWN, A2 } = InputBit;
const { characters, session } = playground(['bishop', 'bishop']);
const names = buttonNames(characters[0]);

/** `player`'s runs after `frames` (its own input, the other idle) from the initial state. */
function runsAfter(player: 0 | 1, frames: readonly InputFrame[]) {
  let state = createInitialState(session);
  for (const frame of frames) {
    const inputs: FrameInputs = player === 0 ? [frame, 0] : [0, frame];
    ({ state } = step(state, inputs));
  }
  const { history, capacity } = state.input;
  const facing = playerFacing(state)[player];
  return { facing, runs: inputRuns(history[player], capacity, facing) };
}
const hold = (frame: InputFrame, count: number) => Array.from({ length: count }, () => frame);
const texts = (runs: ReturnType<typeof inputRuns>) => runs.map((run) => runText(run, names));

describe('the sandbox input display', () => {
  it('reads a failed special newest first: the direction, the buttons, the frames held', () => {
    // Down, then forward with no diagonal between, then forward + A2: no quarter circle.
    const { runs } = runsAfter(0, [...hold(DOWN, 4), ...hold(RIGHT, 3), RIGHT | A2]);
    expect(runs).toEqual([
      { direction: 'forward', buttons: ['A2'], frames: 1, capped: false },
      { direction: 'forward', buttons: [], frames: 3, capped: false },
      { direction: 'down', buttons: [], frames: 4, capped: false },
    ]);
    expect(texts(runs)).toEqual(['→ medium 1', '→ 3', '↓ 4']);
  });

  it('follows facing: for player 2, who faces left, RIGHT is back and LEFT is forward', () => {
    const { facing, runs } = runsAfter(1, [RIGHT, LEFT, DOWN | LEFT, UP | RIGHT]);
    expect(facing).toBe('left');
    expect(runs.map(({ direction }) => direction)).toEqual([
      'up-back',
      'down-forward',
      'forward',
      'back',
    ]);
    expect(texts(runs)).toEqual(['↖ 1', '↘ 1', '→ 1', '← 1']);
    // The same keys for player 1, who faces right, read the other way.
    expect(runsAfter(0, [RIGHT, LEFT]).runs.map(({ direction }) => direction)).toEqual([
      'back',
      'forward',
    ]);
  });

  it('resolves opposing directions as resolveDirection does', () => {
    const { runs } = runsAfter(1, [LEFT | RIGHT, LEFT | RIGHT | DOWN, UP | DOWN]);
    expect(runs.map(({ direction }) => direction)).toEqual(['up', 'down', 'neutral']);
  });

  it('shows a run that reaches the oldest kept frame of a full history as a lower bound', () => {
    const capacity = createInitialState(session).input.capacity;
    // One short of full: the count is exact.
    expect(texts(runsAfter(0, hold(DOWN, capacity - 1)).runs)).toEqual([`↓ ${capacity - 1}`]);
    // Held longer than the history keeps.
    const { runs } = runsAfter(0, [...hold(DOWN, capacity + 10), A2]);
    expect(runs).toEqual([
      { direction: 'neutral', buttons: ['A2'], frames: 1, capped: false },
      { direction: 'down', buttons: [], frames: capacity - 1, capped: true },
    ]);
    expect(texts(runs)).toEqual(['· medium 1', `↓ ${capacity - 1}+`]);
  });

  it('names a button without a plain press command by its id', () => {
    const { runs } = runsAfter(0, [InputBit.A6 | InputBit.A1]);
    expect(texts(runs)).toEqual(['· light + A6 1']);
  });
});
