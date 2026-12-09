// The Combat Sandbox's composition headless, for the M2b scenario, counterplay and coverage
// tests: the playground options through the simulation runner (recorded by the replay recorder),
// the tick source and the presenter, as `SandboxLab.tsx` wires them, with the lab's HUD model,
// box overlay geometry and frame-data readouts computed on every tick.
import { createAudioPlayer } from '@mortal-doctrine/audio';
import { createFakeAudioContext, FakeGestureTarget } from '@mortal-doctrine/audio/testing';
import { combatBoxes, projectileBoxes } from '@mortal-doctrine/combat';
import {
  createPresenter,
  createTickSource,
  hudStep,
  screenBoxes,
  type HudMemory,
  type HudView,
  type ScreenBox,
  type Tick,
} from '@mortal-doctrine/match-view';
import {
  fighterClip,
  PLAYGROUND_SESSION_OPTIONS,
  PRESENTATION,
  toneAudio,
} from '@mortal-doctrine/match-view/testing';
import {
  createReplayPlayer,
  createReplayRecorder,
  hashState,
  type Replay,
} from '@mortal-doctrine/replay';
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  createSimulationRunner,
  simulationStateSchema,
  step,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { expect } from 'vitest';
import { createDummy, walkToCorner, type DummyBehaviour } from '../src/labs/sandbox/dummy';
import { createReadouts, foldReadouts, readoutTexts } from '../src/labs/sandbox/readouts';

export const { LEFT, RIGHT, UP, DOWN, A1, A2, A3, A4, A5, A6 } = InputBit;
/** Quarter-circle forward for a fighter facing right, the motion of the special, super and fireball. */
export const QCF = [DOWN, DOWN | RIGHT, RIGHT] as const;

/** Player 2's input: its own script, or a training dummy behaviour (with a playback recording). */
export type P2 =
  | ((frame: number, state: SimulationState) => InputFrame)
  | { readonly dummy: DummyBehaviour; readonly recording?: readonly InputFrame[] };

/**
 * A scripted session: `start` is where it begins, before the script's frame 0 (the start
 * positions, a short walk in, or the corner reset's walk-in), `p1` and `p2` the inputs from
 * there, by frames since the start.
 */
export interface Session {
  readonly start?: 'positions' | 'right-corner' | { readonly walk: number };
  readonly p1: (frame: number) => InputFrame;
  readonly p2?: P2;
  readonly frames: number;
}

/** What the lab shows on one tick. */
export interface Shown {
  readonly boxes: readonly ScreenBox[];
  readonly hud: HudView;
  readonly texts: Readonly<Record<string, string>>;
}

export interface Played {
  /** Every tick from the initial state, the walk-in's included. */
  readonly ticks: readonly Tick[];
  readonly shown: readonly Shown[];
  /** The script's frame 0: the index in `ticks` of its first tick (the absolute frame too). */
  readonly start: number;
  readonly replay: Replay;
}

/** `presses` by frame since the start, nothing otherwise. */
export const presses =
  (inputs: Readonly<Record<number, InputFrame>>) =>
  (frame: number): InputFrame =>
    inputs[frame] ?? 0;

/** The inputs of the corner reset's walk-in to the right wall, as the lab scripts it. */
const RIGHT_CORNER: readonly FrameInputs[] = (() => {
  const inputs: FrameInputs[] = [];
  let state = createInitialState(PLAYGROUND_SESSION_OPTIONS);
  walkToCorner('right', state, (frame) => {
    inputs.push(frame);
    return (state = step(state, frame).state);
  });
  return inputs;
})();

/**
 * Plays `session` through the sandbox's composition, one tick per display frame, recording it
 * from the initial state. On every tick it checks what the lab shows: both fighters' clips, a
 * screen box for every active hitbox, throw box, proximity box and projectile, the HUD view with
 * both players' resources, and a non-empty text for every readout.
 */
export function play(session: Session): Played {
  const runner = createSimulationRunner(PLAYGROUND_SESSION_OPTIONS);
  runner.pause();
  const recorder = createReplayRecorder({
    options: PLAYGROUND_SESSION_OPTIONS,
    getState: () => runner.state,
  });
  const dummy = createDummy();
  const prefix =
    session.start === 'right-corner'
      ? RIGHT_CORNER
      : typeof session.start === 'object'
        ? Array.from({ length: session.start.walk }, (): FrameInputs => [RIGHT, 0])
        : [];
  const start = prefix.length;
  const { p1, p2 = () => 0 } = session;
  const source = createTickSource(
    () => runner.state,
    (frame) => {
      const prefixed = prefix[frame];
      if (prefixed) return prefixed;
      const { state } = runner;
      const p2Input =
        typeof p2 === 'function'
          ? p2(frame - start, state)
          : dummy.input(p2.dummy, state, p2.recording);
      return [p1(frame - start), p2Input];
    },
  );
  const provider = recorder.provider(source.inputs);
  const gestures = new FakeGestureTarget();
  const audio = createAudioPlayer({
    ...toneAudio(createFakeAudioContext()),
    gestureTarget: gestures,
  });
  const readouts = createReadouts();
  let memory: HudMemory | undefined;
  let drawn: Shown | undefined;
  const presenter = createPresenter({
    ...PRESENTATION,
    initial: createInitialState(PLAYGROUND_SESSION_OPTIONS),
    audio,
    draw: ({ state, events, view }) => {
      foldReadouts(readouts, state, events);
      const hud = hudStep(memory, state, events);
      memory = hud.memory;
      drawn = {
        boxes: screenBoxes(state, view),
        hud: hud.view,
        texts: readoutTexts(readouts, state),
      };
    },
  });
  const ticks: Tick[] = [];
  const shown: Shown[] = [];
  for (let tick = 0; tick < start + session.frames; tick++) {
    const stepped = source.run(() => runner.stepOnce(provider));
    expect(stepped).toHaveLength(1);
    drawn = undefined;
    presenter.present(runner.state, stepped);
    if (!drawn) throw new Error(`frame ${runner.state.frame} was not drawn`);
    expectShown(runner.state, drawn);
    ticks.push(...stepped);
    shown.push(drawn);
  }
  audio.dispose();
  return { ticks, shown, start, replay: recorder.finish() };
}

/** The per-tick coverage of the sandbox, HUD, overlay and readouts. */
function expectShown(state: SimulationState, { boxes, hud, texts }: Shown): void {
  const at = `frame ${state.frame}`;
  const combat = combatBoxes(state.combat, state.fighters);
  const projectiles = projectileBoxes(state.combat);
  for (const player of [0, 1] as const) {
    expect(() => fighterClip(state, player), at).not.toThrow();
    expect(fighterClip(state, player).clip, at).toBeDefined();
    const count = (kind: ScreenBox['kind']) =>
      boxes.filter((box) => box.player === player && box.kind === kind).length;
    const { hitboxes, throw: throwBox, proximity } = combat[player];
    expect(count('hitbox'), at).toBe(hitboxes.length + projectiles[player].length);
    expect(count('throw'), at).toBe(throwBox ? 1 : 0);
    expect(count('proximity'), at).toBe(proximity ? 1 : 0);
    expect(
      hud[player].resources.map(({ id }) => id),
      at,
    ).toEqual(['meter', 'focus']);
  }
  for (const [key, text] of Object.entries(texts)) expect(text, `${at} ${key}`).not.toBe('');
}

const P = (player: 0 | 1) => `P${player + 1}`;

/** One event as text, its frame counted from `start`; `null` for the events left out. */
function eventText(event: SimulationEvent, start: number): string | null {
  const at = `${event.frame - start}`;
  switch (event.type) {
    case 'move-start':
      return `${at} ${P(event.player)} ${event.move}`;
    case 'hit':
    case 'block':
      return `${at} ${P(event.attacker)} ${event.move} ${event.type} ${event.damage}${event.type === 'hit' && event.counter ? ' counter' : ''}`;
    case 'stun-start':
      return `${at} ${P(event.player)} ${event.kind}`;
    case 'combo-end':
      return `${at} ${P(event.attacker)} combo-end ${event.hits} ${event.damage}`;
    case 'throw':
      return `${at} ${P(event.attacker)} throw connects`;
    case 'throw-tech':
      return `${at} ${P(event.player)} throw-tech`;
    case 'bounce':
      return `${at} ${P(event.player)} bounce ${event.surface}`;
    case 'projectile-spawn':
      return `${at} ${P(event.player)} projectile-spawn ${event.move}`;
    case 'projectile-remove':
      return `${at} ${P(event.player)} projectile-remove ${event.reason}`;
    default:
      return null;
  }
}

/**
 * The key events of `played` from its start, frames counted from it: moves starting, hits and
 * blocks (with damage, and `counter`), stuns starting, combo ends, throws, techs, bounces and
 * projectiles.
 */
export function keyEvents(played: Played): string[] {
  return played.ticks
    .slice(played.start)
    .flatMap(({ events }) => events.flatMap((event) => eventText(event, played.start) ?? []));
}

/** The state after the script's `frame`. */
export const stateAt = (played: Played, frame: number): SimulationState =>
  played.ticks[played.start + frame]!.state;

/**
 * The three equivalences: a second run gives the same hashes and events on every tick; the state
 * after the script's frame `restoreAt`, serialized and parsed, continues to the same hashes and
 * events; and the recording plays back through the replay player to the same per-tick hashes.
 */
export function expectEquivalences(session: Session, first: Played, restoreAt: number): void {
  const hashes = first.ticks.map(({ state }) => hashState(state));
  const second = play(session);
  expect(second.ticks.map(({ state }) => hashState(state))).toEqual(hashes);
  expect(second.ticks.map(({ events }) => events)).toEqual(first.ticks.map(({ events }) => events));

  const index = first.start + restoreAt;
  const middle = first.ticks[index]!.state;
  let state = simulationStateSchema.parse(JSON.parse(JSON.stringify(middle)));
  expect(state).toEqual(middle);
  for (const expected of first.ticks.slice(index + 1)) {
    const result = step(state, first.replay.inputs[state.frame]!);
    ({ state } = result);
    expect(hashState(state)).toBe(hashState(expected.state));
    expect(result.events).toEqual(expected.events);
  }

  const player = createReplayPlayer(first.replay);
  const replayed: string[] = [];
  while (player.stepOnce()) replayed.push(hashState(player.state));
  expect(player.desync).toBeNull();
  expect(replayed).toEqual(hashes);
}
