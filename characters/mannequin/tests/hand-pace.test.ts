// The mannequin's motion specials at a hand pace (ticket 0661): each step held 6 frames, the button
// pressed with the last step held, at most `window - 1` frames after the first step's last frame.
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import { createInitialState, parseCharacterDefinition, step } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { MANNEQUIN } from '../src/index';

const { gameplay: GAMEPLAY } = parseCharacterDefinition(MANNEQUIN);
const OPTIONS = {
  commands: GAMEPLAY.commands,
  combat: [GAMEPLAY.combat, GAMEPLAY.combat] as const,
  movement: [GAMEPLAY.movement, GAMEPLAY.movement] as const,
};

const { LEFT, RIGHT, DOWN, A1, A2, A3, A4, A5, A6 } = InputBit;
const BUTTONS: Readonly<Record<string, InputFrame>> = { A1, A2, A3, A4, A5, A6 };
/** Facing right. */
const DIRECTIONS: Readonly<Record<string, InputFrame>> = {
  forward: RIGHT,
  back: LEFT,
  down: DOWN,
  'down-forward': DOWN | RIGHT,
  'down-back': DOWN | LEFT,
};

/** The window of each motion special, and the steps and button of its definition. */
const WINDOWS: Readonly<Record<string, number>> = {
  'quarter-circle': 21,
  'dragon-punch': 21,
  'half-circle': 33,
  special: 21,
  super: 21,
  fireball: 21,
};
// The four-step 360 `spin` keeps its own window (no move uses it).
const SPECIALS = GAMEPLAY.commands.flatMap(({ id, motion, trigger, maxFrames }) =>
  motion && motion.length > 1 && id !== 'spin'
    ? [{ id, maxFrames, steps: motion.map((s) => DIRECTIONS[s] ?? 0), button: trigger.buttons }]
    : [],
);

/** Press and release commands, chords and the one-frame `back-throw`. */
const ONE_FRAME = GAMEPLAY.commands.flatMap(({ id, maxFrames }) => (maxFrames === 1 ? [id] : []));

/** Each step held 6 frames, the last held on; its button `gap` frames after the first step's 6th. */
function handPaced(steps: readonly InputFrame[], button: InputFrame, gap: number): InputFrame[] {
  const frames = steps.flatMap((direction) => Array<InputFrame>(6).fill(direction));
  const last = steps.at(-1) ?? 0;
  // The first step's 6th frame is index 5, so the button goes at index 5 + gap.
  const press = 5 + gap;
  if (frames.length > press) throw new Error(`gap ${gap} is shorter than the steps`);
  while (frames.length < press) frames.push(last);
  return [...frames, last | button];
}

/** Player 0's command ids on each frame of `script`, then 10 neutral frames. */
function commands(script: readonly InputFrame[]): string[][] {
  let state = createInitialState(OPTIONS);
  return [...script, ...Array<InputFrame>(10).fill(0)].map((input) => {
    const result = step(state, [input, 0]);
    state = result.state;
    return result.events.flatMap((e) =>
      e.type === 'command' && e.player === 0 ? [e.command] : [],
    );
  });
}

describe('the mannequin motion specials at a hand pace', () => {
  it('give every multi-step motion its hand-paced window', () => {
    expect(Object.fromEntries(SPECIALS.map(({ id, maxFrames }) => [id, maxFrames]))).toEqual(
      WINDOWS,
    );
  });

  it.each(SPECIALS)('$id fires on the last press in its window', ({ id, steps, button }) => {
    const window = WINDOWS[id] ?? 0;
    const script = handPaced(steps, BUTTONS[button[0] ?? ''] ?? 0, window - 1);
    expect(script).toHaveLength(6 * steps.length + 8);
    expect(commands(script)[script.length - 1]).toContain(id);
  });

  it.each(SPECIALS)('$id does not fire one frame later', ({ id, steps, button }) => {
    const window = WINDOWS[id] ?? 0;
    const fired = commands(handPaced(steps, BUTTONS[button[0] ?? ''] ?? 0, window)).flat();
    expect(fired).not.toContain(id);
  });

  it.each(Object.keys(BUTTONS))(
    'crouch, release, walk forward 30 frames, then %s: no motion special',
    (button) => {
      const script = [
        ...Array<InputFrame>(10).fill(DOWN),
        ...Array<InputFrame>(5).fill(0),
        ...Array<InputFrame>(30).fill(RIGHT),
        RIGHT | (BUTTONS[button] ?? 0),
      ];
      // Only press commands fire.
      const fired = commands(script).flat();
      expect(fired.filter((id) => !ONE_FRAME.includes(id))).toEqual([]);
    },
  );
});
