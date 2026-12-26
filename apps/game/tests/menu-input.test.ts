// `createMenuInput` turns both players' newly pressed directions and attack buttons into menu
// actions, ignores keys held when the menu opened and attacks pressed inside an optional grace
// period, and releases its two captures, its key listeners and its animation-frame poll on
// `dispose`. The captures and the frame clock are fakes the test drives; the bindings and the
// bits are the real ones.
import { InputBit } from '@mortal-doctrine/sim-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMenuInput, type MenuAction } from '../src/menu-input';

const fakes = vi.hoisted(() => ({
  captures: [] as { held: number; disposed: boolean }[],
  /** What a new capture holds already. */
  initial: 0,
}));

vi.mock('@mortal-doctrine/input', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@mortal-doctrine/input')>();
  return {
    ...actual,
    createInputCapture: () => {
      const capture = {
        held: fakes.initial,
        disposed: false,
        sample: () => (capture.disposed ? 0 : capture.held),
        dispose: () => (capture.disposed = true),
      };
      fakes.captures.push(capture);
      return capture;
    },
  };
});

let frames: Map<number, () => void>;
/** Stands in for `window`: the key listeners go on it. */
let keyTarget: EventTarget;
/** Runs the pending animation frames once. */
const tick = () => {
  const pending = [...frames.values()];
  frames.clear();
  for (const run of pending) run();
};
const key = (type: 'keydown' | 'keyup', code: string, repeat = false) =>
  keyTarget.dispatchEvent(Object.assign(new Event(type), { code, repeat }));

beforeEach(() => {
  fakes.captures = [];
  fakes.initial = 0;
  frames = new Map();
  let next = 0;
  keyTarget = new EventTarget();
  vi.stubGlobal('window', keyTarget);
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
    frames.set(++next, run);
    return next;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
});
afterEach(() => vi.unstubAllGlobals());

function open(options?: { confirmGraceFrames?: number }) {
  const actions: [0 | 1, MenuAction][] = [];
  const menu = createMenuInput((player, action) => actions.push([player, action]), options);
  const [p1, p2] = fakes.captures.slice(-2) as [
    (typeof fakes.captures)[0],
    (typeof fakes.captures)[0],
  ];
  return { menu, actions, p1, p2 };
}

describe('createMenuInput', () => {
  it('reports each newly pressed direction and attack button of either player once', () => {
    const { actions, p1, p2 } = open();
    p1.held = InputBit.RIGHT;
    p2.held = InputBit.UP;
    tick();
    // Still held on the next poll: nothing new to report.
    tick();
    p1.held = InputBit.RIGHT | InputBit.A3;
    p2.held = 0;
    tick();
    expect(actions).toEqual([
      [0, 'next'],
      [1, 'previous'],
      [0, 'confirm'],
    ]);
  });

  it('ignores a pad button held when it opened until it is released and pressed again', () => {
    fakes.initial = InputBit.A1;
    const { actions, p1 } = open();
    tick();
    expect(actions).toEqual([]);
    p1.held = 0;
    tick();
    p1.held = InputBit.A1;
    tick();
    expect(actions).toEqual([[0, 'confirm']]);
  });

  it('ignores the auto-repeat of a key held when it opened, also on the poll of its release', () => {
    const { actions, p1 } = open();
    // The capture never saw the first keydown: the key shows up through its repeats.
    key('keydown', 'KeyU', true);
    p1.held = InputBit.A1;
    tick();
    key('keydown', 'KeyU', true);
    key('keyup', 'KeyU');
    // The sample on the poll after the release still latches the repeat.
    tick();
    p1.held = 0;
    tick();
    expect(actions).toEqual([]);
    key('keydown', 'KeyU');
    p1.held = InputBit.A1;
    tick();
    expect(actions).toEqual([[0, 'confirm']]);
  });

  it('acts on a fresh press of a held key whose keyup was lost', () => {
    const { actions, p1 } = open();
    key('keydown', 'KeyU', true);
    p1.held = InputBit.A1;
    tick();
    // The window lost focus: no keyup, and the capture drops the key.
    p1.held = 0;
    tick();
    key('keydown', 'KeyU');
    p1.held = InputBit.A1;
    tick();
    expect(actions).toEqual([[0, 'confirm']]);
  });

  it('does not confirm on an attack newly pressed inside the grace period', () => {
    const { actions, p1, p2 } = open({ confirmGraceFrames: 3 });
    tick();
    p2.held = InputBit.A1;
    tick();
    p2.held = 0;
    p1.held = InputBit.A4;
    tick();
    expect(actions).toEqual([]);
  });

  it('consumes a press begun inside the grace period until it is released and pressed again', () => {
    const { actions, p1 } = open({ confirmGraceFrames: 3 });
    p1.held = InputBit.A1;
    tick();
    tick();
    tick();
    // Past the period, still held: nothing new.
    tick();
    tick();
    expect(actions).toEqual([]);
    p1.held = 0;
    tick();
    p1.held = InputBit.A1;
    tick();
    tick();
    expect(actions).toEqual([[0, 'confirm']]);
  });

  it('reports directions inside the grace period', () => {
    const { actions, p1, p2 } = open({ confirmGraceFrames: 3 });
    p1.held = InputBit.RIGHT;
    p2.held = InputBit.UP;
    tick();
    expect(actions).toEqual([
      [0, 'next'],
      [1, 'previous'],
    ]);
  });

  it('releases both captures, its key listeners and its frame poll on dispose', () => {
    const { menu, actions, p1 } = open();
    const removed = vi.spyOn(keyTarget, 'removeEventListener');
    expect(frames.size).toBe(1);
    menu.dispose();
    expect(frames.size).toBe(0);
    expect(fakes.captures.map(({ disposed }) => disposed)).toEqual([true, true]);
    expect(removed.mock.calls.map(([type]) => type).sort()).toEqual(['keydown', 'keyup']);
    p1.held = InputBit.A1;
    tick();
    expect(actions).toEqual([]);
  });
});
