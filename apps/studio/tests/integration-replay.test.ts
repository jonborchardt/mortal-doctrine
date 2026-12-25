import { createAudioPlayer, DEDUPE_WINDOW_FRAMES, type TriggeredCue } from '@mortal-doctrine/audio';
import { createFakeAudioContext, FakeGestureTarget } from '@mortal-doctrine/audio/testing';
import type { CameraOutput } from '@mortal-doctrine/camera';
import { createEffectsRenderable } from '@mortal-doctrine/effects';
import {
  createPresenter,
  hudStep,
  type DrawFrame,
  type HudMemory,
  type HudView,
  type Tick,
} from '@mortal-doctrine/match-view';
import { CAMERA_CONFIG, CUES, SEED, STAGE, toneAudio } from '@mortal-doctrine/match-view/testing';
import { createReplayPlayer } from '@mortal-doctrine/replay';
import { InputBit } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  type InputProvider,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { expect, it } from 'vitest';
import { characterPose, SESSION } from '../src/labs/fighters';
import { createSession, scriptedInputs } from '../src/labs/integration/session';

// 25 simulated seconds: longer than the effects and audio dedupe windows (600 frames).
const FRAMES = 1500;

/**
 * The lab's presentation without a canvas or speakers: the production camera (inside the
 * presenter), the production effects renderable fed as the renderer would feed it, and the
 * production audio player on a fake context, and the HUD's view model fed as the HUD is fed.
 * Logs what each presented frame produced.
 */
function createHeadless() {
  const effects = createEffectsRenderable(STAGE.effects);
  const context = createFakeAudioContext();
  const gestures = new FakeGestureTarget();
  const audio = createAudioPlayer({ ...toneAudio(context), gestureTarget: gestures });
  gestures.dispatchEvent(new Event('pointerdown'));
  expect(audio.state).toBe('unlocked');

  const cameras: CameraOutput[] = [];
  const poses: DrawFrame['poses'][] = [];
  const huds: HudView[] = [];
  /** Per presented frame: the simulation events of its ticks. */
  const events: SimulationEvent[][] = [];
  let hud: HudMemory | undefined;
  /** Per presented frame: the effects spawned by it, as `id key`. */
  const spawned: string[][] = [];
  /** Per presented frame: the cues triggered by it. */
  const cues: TriggeredCue[][] = [];
  const active = () => effects.active.map(({ id, key }) => `${id} ${key}`);
  let lastFrame = -1;

  const presenter = createPresenter({
    camera: CAMERA_CONFIG,
    initial: createInitialState(SESSION),
    pose: characterPose,
    audio,
    draw({ state, events, view, poses: drawn }) {
      // A lower frame clears the effects, so nothing drawn before it counts as known.
      const known = new Set(state.frame < lastFrame ? [] : active());
      lastFrame = state.frame;
      effects.update({ state, previous: undefined, alpha: 0, events, view });
      spawned.push(active().filter((effect) => !known.has(effect)));
      poses.push(drawn);
      const next = hudStep(hud, state, events);
      hud = next.memory;
      huds.push(next.view);
    },
  });

  return {
    cameras,
    poses,
    huds,
    events,
    spawned,
    cues,
    active,
    context,
    present(state: SimulationState, ticks: readonly Tick[]) {
      events.push(ticks.flatMap((tick) => tick.events));
      const started = context.sources.length;
      cameras.push(presenter.present(state, ticks));
      const { log } = audio;
      cues.push(log.slice(log.length - (context.sources.length - started)));
    },
  };
}

type Session = ReturnType<typeof createSession>;

/** Records `frames` frames of the session; returns what their presentation produced. */
function recordRun(session: Session, frames: number) {
  session.record();
  const live = createHeadless();
  for (let frame = 0; frame < frames; frame++) {
    const ticks = session.step();
    live.present(session.state, ticks);
  }
  session.stop();
  return live;
}

/**
 * Plays the recording back through the session, with a new presentation as the lab makes for a
 * new timeline, and expects it to produce what the live run did. Returns that presentation.
 */
function playBack(session: Session, live: ReturnType<typeof createHeadless>) {
  session.playReplay();
  const playback = createHeadless();
  while (!session.played) {
    const ticks = session.step();
    expect(ticks).toHaveLength(1);
    playback.present(session.state, ticks);
  }
  expect(session.desync).toBeNull();
  expect(session.played).toEqual(session.recorded);
  expect(playback.cameras).toEqual(live.cameras);
  expect(playback.spawned).toEqual(live.spawned);
  expect(playback.cues).toEqual(live.cues);
  expect(playback.poses).toEqual(live.poses);
  expect(playback.huds).toEqual(live.huds);
  expect(playback.events).toEqual(live.events);
  return playback;
}

// 1,500 frames recorded, played back and compared deeply: longer than Vitest's 5 s default on a
// loaded CI runner.
it(
  'a recorded session replays with the same camera, effects, cues and poses',
  { timeout: 60_000 },
  () => {
    const session = createSession(scriptedInputs(SEED));
    const live = recordRun(session, FRAMES);
    expect(session.recorded?.frame).toBe(FRAMES);

    // The run produced something to compare, and every effect and cue exactly once.
    const liveEffects = live.spawned.flat();
    expect(liveEffects.length).toBeGreaterThan(100);
    expect(new Set(liveEffects).size).toBe(liveEffects.length);
    expect(live.cues.flat().length).toBe(live.context.sources.length);
    // Every cue, the block included: a fighter that walks back guards in the seeded run (the next
    // test covers the block on its own). The session is free play, so the match cues (`ko`,
    // `round-start`, M4.04) cannot fire; `match-replay.test.ts` covers them.
    const matchCues = ['ko', 'round-start'];
    expect(new Set(live.cues.flat().map((cue) => cue.cue))).toEqual(
      new Set(CUES.map((cue) => cue.id).filter((id) => !matchCues.includes(id))),
    );
    expect(CUES.map((cue) => cue.id)).toEqual(expect.arrayContaining(matchCues));
    expect(CUES.map((cue) => cue.id)).toEqual(expect.arrayContaining(['hit', 'block']));
    expect(liveEffects.some((effect) => effect.startsWith('core/hit-spark '))).toBe(true);
    expect(live.cameras.some(({ shake }) => shake.x !== 0 || shake.y !== 0)).toBe(true);
    // One HUD view per presented frame, with damage, a trail and a combo to compare.
    expect(live.huds).toHaveLength(FRAMES);
    const players = live.huds.flat();
    expect(players.some(({ health }) => health < 1)).toBe(true);
    expect(players.some(({ health, trail }) => trail > health)).toBe(true);
    expect(players.some(({ combo }) => combo !== null)).toBe(true);
    // Through the character definition (ticket 0549): a named-state change and the mannequin's
    // conditional `fury-jab` happen in the recording, so the playback equalities cover them.
    const liveEvents = live.events.flat();
    expect(liveEvents.some((event) => event.type === 'state-change')).toBe(true);
    expect(
      liveEvents.some((event) => event.type === 'move-start' && event.move === 'fury-jab'),
    ).toBe(true);

    const playback = playBack(session, live);

    // A seek back inside the dedupe windows, then the player's own ticks into the same
    // presentation: the cleared effects come back once each and no cue plays again.
    const replay = session.replay;
    if (!replay) throw new Error('the session kept no recording');
    const back = FRAMES - DEDUPE_WINDOW_FRAMES / 2;
    const player = createReplayPlayer(replay);
    player.seek(back);
    const sources = playback.context.sources.length;
    playback.present(player.state, []);
    expect(playback.active()).toEqual([]);
    const again: Tick[] = [];
    for (let tick = player.stepOnce(); tick; tick = player.stepOnce()) again.push(tick);
    expect(again).toHaveLength(FRAMES - back);
    for (const tick of again) playback.present(tick.state, [tick]);
    const expected = live.spawned.slice(back).flat();
    expect(expected.length).toBeGreaterThan(10);
    expect(playback.active()).toEqual(expected);
    expect(playback.context.sources.length).toBe(sources);

    // The last tick delivered a second time changes nothing.
    const last = again.at(-1);
    if (!last) throw new Error('no tick was re-simulated');
    playback.present(last.state, [last]);
    expect(playback.active()).toEqual(expected);
    expect(playback.context.sources.length).toBe(sources);
    expect(playback.cameras.at(-1)).toEqual(playback.cameras.at(-2));
  },
);

// Long enough for the pushboxes to touch from the fixture's starting positions.
const WALK_FRAMES = 150;
/**
 * Player one walks in and strikes with the light every 40 frames, closing in again after the
 * first; player two guards the first (holds back, away from player one) and takes the rest. A
 * function of the frame only.
 */
const guardThenHit: InputProvider = (frame) => {
  if (frame < WALK_FRAMES) return [InputBit.RIGHT, 0];
  const since = frame - WALK_FRAMES;
  const one = since % 40 === 0 ? InputBit.A1 : since > 20 && since < 40 ? InputBit.RIGHT : 0;
  return [one, since < 6 ? InputBit.RIGHT : 0];
};

it('a guarded and an unguarded strike replay with the same sparks, cues and shake', () => {
  const session = createSession(guardThenHit);
  const live = recordRun(session, WALK_FRAMES + 120);

  const ids = live.spawned.flat().map((effect) => effect.split(' ')[0]);
  expect(ids.filter((id) => id === 'core/block-spark')).toHaveLength(1);
  expect(ids.filter((id) => id === 'core/hit-spark').length).toBeGreaterThanOrEqual(1);
  const cues = live.cues.flat().map(({ type, cue }) => `${type} → ${cue}`);
  expect(cues.filter((cue) => cue === 'block → block')).toHaveLength(1);
  expect(cues).toContain('hit → hit');
  expect(cues.indexOf('block → block')).toBeLessThan(cues.indexOf('hit → hit'));
  expect(live.cues.flat().length).toBe(live.context.sources.length);
  expect(live.cameras.some(({ shake }) => shake.x !== 0 || shake.y !== 0)).toBe(true);

  playBack(session, live);
});
