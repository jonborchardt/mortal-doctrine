// The Bishop's own effects and cues in a headless Bishop-against-Bishop run, through the match's
// own composition (`matchEffects`, `toneAudio` on a fake audio context, `createPresenter`): his
// switches, his purse leaving the hand, the purse's hit, a strike's hit and the start and the hit
// of `outreach` (a special, ticket 0671) each spawn his effect and play his cue once; presenting a
// frame again adds none; the recording played back gives the same.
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
import { BISHOP } from '../src/index';
import { A1, A4, RIGHT, START } from './harness';

const LOADED = loadCharacter(BISHOP);
const CHARACTERS = [LOADED, LOADED] as const;
const OPTIONS = { seed: SEED, ...sessionOptions(CHARACTERS) };
const INITIAL = createInitialState(OPTIONS);

/**
 * Player 0 switches to the Old Testament (A4), throws the purse (`collection`), which flies across
 * and hits player 1, then walks in and lands `pole-jab` (A1 in Old), switches back to the New
 * Testament (A4) and walks in to land `outreach`. Player 1 stands still. Returns the inputs, tick
 * by tick.
 */
function script(): FrameInputs[] {
  const queue: InputFrame[] = [A4, ...Array<InputFrame>(20).fill(0), ...START.collection!];
  const inputs: FrameInputs[] = [];
  let state = INITIAL;
  let struck = false;
  let turned = false;
  let reached = false;
  for (let frame = 0; frame < 480; frame++) {
    const free = state.combat.every(
      (c) => c.action.kind === 'neutral' && c.hitstop === 0 && !c.projectiles?.length,
    );
    const close = state.fighters[1].x - state.fighters[0].x < 7000;
    let input = queue.shift() ?? 0;
    if (input === 0 && frame > 60 && free && !struck) {
      input = close ? A1 : RIGHT;
      struck = close;
    } else if (input === 0 && free && struck && !turned) {
      input = A4;
      turned = true;
    } else if (input === 0 && free && turned && !reached) {
      queue.push(...(close ? START.outreach! : [RIGHT]));
      input = queue.shift()!;
      reached = close;
    }
    inputs.push([input, 0]);
    state = step(state, [input, 0]).state;
  }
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

/** The match's effects and audio (fake context, unlocked) for two Bishops, without a canvas. */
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

/** The seven events of the script whose look and sound are his own. */
function ownEvents() {
  const find = (what: string, where: (event: (typeof EVENTS)[number]) => boolean) => {
    const found = EVENTS.filter(where);
    expect(found, what).toHaveLength(1);
    return found[0]!;
  };
  return [
    {
      event: find('turn-old start', (e) => e.type === 'move-start' && e.move === 'turn-old'),
      effect: 'bishop/turn-old',
      cue: 'bishop/turn-old',
    },
    {
      event: find('purse spawn', (e) => e.type === 'projectile-spawn' && e.move === 'collection'),
      effect: 'bishop/purse-toss',
      cue: 'bishop/jingle',
    },
    {
      event: find('purse hit', (e) => e.type === 'hit' && e.move === 'collection'),
      effect: 'bishop/coin-burst',
      cue: 'bishop/coins',
    },
    {
      event: find('pole-jab hit', (e) => e.type === 'hit' && e.move === 'pole-jab'),
      effect: 'bishop/hit-glint',
      cue: 'bishop/hit',
    },
    {
      event: find('turn-new start', (e) => e.type === 'move-start' && e.move === 'turn-new'),
      effect: 'bishop/turn-new',
      cue: 'bishop/turn-new',
    },
    {
      event: find('outreach start', (e) => e.type === 'move-start' && e.move === 'outreach'),
      effect: 'bishop/outreach-surge',
      cue: 'bishop/surge',
    },
    {
      event: find('outreach hit', (e) => e.type === 'hit' && e.move === 'outreach'),
      effect: 'bishop/heavy-thud',
      cue: 'bishop/thud',
    },
  ];
}

describe('his own effects and cues, headless', () => {
  const live = createHeadless();
  for (const tick of TICKS) live.presenter.present(tick.state, [tick]);
  const expected = live.summary();
  live.release();

  it('plays the switches, the purse, its hit, a strike hit and `outreach`, all by player 0', () => {
    const own = ownEvents();
    for (const { event } of own) {
      expect('player' in event ? event.player : 'attacker' in event && event.attacker).toBe(0);
    }
    expect(EVENTS.filter((e) => e.type === 'hit')).toHaveLength(3);
  });

  it('spawns his effect and plays his cue exactly once for each of them', () => {
    for (const { event, effect, cue } of ownEvents()) {
      const at = `${event.frame} ${event.type}`;
      expect(expected.effects.filter((entry) => entry.startsWith(`${at} `))).toEqual([
        `${at} ${effect}`,
      ]);
      expect(expected.cues.filter((entry) => entry.startsWith(`${at} `))).toEqual([`${at} ${cue}`]);
    }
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
      characters: ['bishop', 'bishop'],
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
