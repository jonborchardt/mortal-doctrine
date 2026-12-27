// The Dervish's own effects and cues in a headless Dervish-against-Dervish run, through the
// match's own composition (`matchEffects`, `toneAudio` on a fake audio context,
// `createPresenter`): the start and the hits of `reel` (a special, ticket 0671), the start of
// `enter-trance`, of a building spin and of a follow-up, an `updraft` hit and a strike's hit each
// spawn his effect and play his cue once, and a blocked
// `updraft` shows no mark; presenting a frame again adds none; the recording played back gives
// the same.
import { createAudioPlayer } from '@mortal-doctrine/audio';
import { createFakeAudioContext, FakeGestureTarget } from '@mortal-doctrine/audio/testing';
import { createEffectsRenderable } from '@mortal-doctrine/effects';
import {
  createPresenter,
  loadCharacter,
  matchEffects,
  poseFor,
  sessionOptions,
  toneAudio,
  type Tick,
} from '@mortal-doctrine/match-view';
import { CAMERA_CONFIG, SEED, STAGE } from '@mortal-doctrine/match-view/testing';
import { createReplayPlayer, createReplayRecorder } from '@mortal-doctrine/replay';
import type { FrameInputs, InputFrame } from '@mortal-doctrine/sim-core';
import { createInitialState, createSimulationRunner, step } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { DERVISH } from '../src/index';
import { DOWN, inTrance, POINT_BLANK, RIGHT, START, whirlOf } from './harness';

const LOADED = loadCharacter(DERVISH);
const CHARACTERS = [LOADED, LOADED] as const;
const OPTIONS = { seed: SEED, ...sessionOptions(CHARACTERS) };
const INITIAL = createInitialState(OPTIONS);

/** Player 0's moves, in order, and what player 1 holds meanwhile (he faces left: back is right). */
const STEPS: readonly { move: string; defender?: InputFrame }[] = [
  { move: 'reel' },
  { move: 'spin' },
  { move: 'under-turn' },
  { move: 'spin' },
  { move: 'low-spin' },
  { move: 'updraft' },
  { move: 'enter-trance' },
  { move: 'updraft', defender: DOWN | RIGHT },
  { move: 'palm' },
];

/**
 * Player 0 walks in and plays `STEPS`, each when both are free again, walking back in between:
 * a `reel` whose two hits land (1 whirl), a `spin` (2), `under-turn` (spends one), a `spin`, a
 * `low-spin` (3) and an `updraft` that hits (still 3), `enter-trance`, an `updraft` into player 1's crouching guard, and `palm`.
 * Player 1 stands still but for that guard. Returns the inputs, tick by tick.
 */
function script(): FrameInputs[] {
  const queue: InputFrame[] = [];
  const inputs: FrameInputs[] = [];
  let state = INITIAL;
  let next = 0;
  let defender: InputFrame = 0;
  let tail = 0;
  for (let frame = 0; frame < 1500 && tail < 30; frame++) {
    const free =
      queue.length === 0 &&
      state.combat.every((c) => c.action.kind === 'neutral' && c.hitstop === 0) &&
      state.fighters.every((fighter) => fighter.y === 0);
    if (free) {
      defender = 0;
      const current = STEPS[next];
      if (!current) tail++;
      else if (state.fighters[1].x - state.fighters[0].x > POINT_BLANK) queue.push(RIGHT);
      else {
        queue.push(...START[current.move]!);
        defender = current.defender ?? 0;
        next++;
      }
    }
    const frameInputs: FrameInputs = [queue.shift() ?? 0, defender];
    inputs.push(frameInputs);
    state = step(state, frameInputs).state;
  }
  expect(next, 'every step was played').toBe(STEPS.length);
  return inputs;
}
const INPUTS = script();
const TICKS: Tick[] = [];
{
  let state = INITIAL;
  for (const inputs of INPUTS) {
    const tick = step(state, inputs);
    TICKS.push(tick);
    state = tick.state;
  }
}
const EVENTS = TICKS.flatMap(({ events }) => events);

/** The match's effects and audio (fake context, unlocked) for two Dervishes, without a canvas. */
function createHeadless() {
  const effects = createEffectsRenderable(matchEffects(STAGE.effects, CHARACTERS));
  const gestureTarget = new FakeGestureTarget();
  const audio = createAudioPlayer({
    ...toneAudio(createFakeAudioContext(), CHARACTERS),
    gestureTarget,
  });
  gestureTarget.dispatchEvent(new Event('pointerdown'));
  /** Every cue triggered so far: the player's own log keeps only the newest. */
  const cues: { frame: number; type: string; cue: string }[] = [];
  const seen = new WeakSet<object>();
  const presenter = createPresenter({
    camera: CAMERA_CONFIG,
    initial: INITIAL,
    pose: (state, player) => poseFor(CHARACTERS[player].clips, state, player),
    audio: {
      play(events) {
        audio.play(events);
        for (const entry of audio.log) {
          if (seen.has(entry)) continue;
          seen.add(entry);
          cues.push({ frame: entry.frame, type: entry.type, cue: entry.cue });
        }
      },
    },
    draw: (frame) => effects.update({ ...frame, previous: undefined, alpha: 0 }),
  });
  /** Each spawned effect, with the frame and type of the event that spawned it. */
  const spawned = () =>
    effects.active.map(({ id, key }) => {
      const event = Object.fromEntries(
        JSON.parse(key.slice(0, key.lastIndexOf('#'))) as [string, unknown][],
      ) as { type: string; frame: number };
      return `${event.frame} ${event.type} ${id}`;
    });
  const summary = () => ({
    effects: spawned(),
    cues: cues.map(({ frame, type, cue }) => `${frame} ${type} ${cue}`),
  });
  return { presenter, summary, release: () => effects.destroy() };
}

type SimEvent = (typeof EVENTS)[number];
const BUILD = 'dervish/whirl-build';

/** The events of the script whose look and sound are his own, `count` of each. */
function ownEvents() {
  const find = (what: string, count: number, where: (event: SimEvent) => boolean) => {
    const found = EVENTS.filter(where);
    expect(found, what).toHaveLength(count);
    return found;
  };
  const start = (move: string) => (e: SimEvent) => e.type === 'move-start' && e.move === move;
  const hit = (move: string) => (e: SimEvent) => e.type === 'hit' && e.move === move;
  return [
    {
      events: find('reel start', 1, start('reel')),
      effect: 'dervish/reel-rush',
      cue: 'dervish/reel-rush',
    },
    {
      events: find('reel hits', 2, hit('reel')),
      effect: 'dervish/reel-burst',
      cue: 'dervish/reel',
    },
    {
      events: find('enter-trance start', 1, start('enter-trance')),
      effect: 'dervish/trance',
      cue: 'dervish/trance',
    },
    { events: find('spin start', 2, start('spin')), effect: BUILD, cue: BUILD },
    { events: find('low-spin start', 1, start('low-spin')), effect: BUILD, cue: BUILD },
    { events: find('updraft hit', 1, hit('updraft')), effect: BUILD, cue: 'dervish/updraft-hit' },
    {
      events: find('under-turn start', 1, start('under-turn')),
      effect: 'dervish/whirl-spend',
      cue: 'dervish/whirl-spend',
    },
    { events: find('palm hit', 1, hit('palm')), effect: 'dervish/hit-spark', cue: 'dervish/hit' },
  ];
}

describe('his own effects and cues, headless', () => {
  const live = createHeadless();
  for (const tick of TICKS) live.presenter.present(tick.state, [tick]);
  const expected = live.summary();
  live.release();

  it('plays the script: whirl built and spent, a trance entered, all by player 0', () => {
    for (const { events } of ownEvents()) {
      for (const event of events) {
        expect('player' in event ? event.player : 'attacker' in event && event.attacker).toBe(0);
      }
    }
    const last = TICKS.at(-1)!.state;
    expect(inTrance(last)).toBe(true);
    expect(whirlOf(last)).toBe(0);
    expect(EVENTS.filter((e) => e.type === 'move-start' && e.player === 1)).toEqual([]);
  });

  it('spawns his effect and plays his cue exactly once for each of them', () => {
    for (const { events, effect, cue } of ownEvents()) {
      for (const event of events) {
        const at = `${event.frame} ${event.type}`;
        expect(expected.effects.filter((entry) => entry.startsWith(`${at} `))).toEqual([
          `${at} ${effect}`,
        ]);
        expect(expected.cues.filter((entry) => entry.startsWith(`${at} `))).toEqual([
          `${at} ${cue}`,
        ]);
      }
    }
  });

  it('shows no mark of his when the same `updraft` is blocked', () => {
    const blocks = EVENTS.filter((e) => e.type === 'block');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ move: 'updraft', attacker: 0 });
    const at = `${blocks[0]!.frame} block `;
    const shown = [...expected.effects, ...expected.cues].filter((entry) => entry.startsWith(at));
    expect(shown.filter((entry) => entry.includes('dervish/'))).toEqual([]);
    // The build mark came with the one `updraft` that hit, and with the three spins.
    expect(expected.effects.filter((entry) => entry.endsWith(` ${BUILD}`))).toHaveLength(4);
  });

  it('adds nothing when a frame is presented again', () => {
    const repeated = createHeadless();
    for (const tick of TICKS) {
      repeated.presenter.present(tick.state, [tick]);
      repeated.presenter.present(tick.state, [tick]);
      repeated.presenter.present(tick.state, []);
    }
    expect(repeated.summary()).toEqual(expected);
    repeated.release();
  });

  it('gives the same effects and cues when the recording is played back', () => {
    const runner = createSimulationRunner(OPTIONS);
    const recorder = createReplayRecorder({
      options: OPTIONS,
      characters: ['dervish', 'dervish'],
      getState: () => runner.state,
    });
    const provider = recorder.provider((frame) => INPUTS[frame] ?? [0, 0]);
    for (let tick = 0; tick < INPUTS.length; tick++) runner.stepOnce(provider);
    const player = createReplayPlayer(recorder.finish());
    const replayed = createHeadless();
    for (let result = player.stepOnce(); result; result = player.stepOnce()) {
      replayed.presenter.present(result.state, [result]);
    }
    expect(player.desync).toBeNull();
    expect(player.frame).toBe(INPUTS.length);
    expect(replayed.summary()).toEqual(expected);
    replayed.release();
  });
});
