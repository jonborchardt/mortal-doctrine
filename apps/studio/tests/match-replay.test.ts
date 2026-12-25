// The Match Flow Lab's presentation (M4.04, ticket 0580), headless: the lab's scripted match on
// the production presenter, camera, effects and audio player, live and through
// `@mortal-doctrine/replay` playback (straight, and with a seek back mid-round). Each `ko` and
// `round-start` gives exactly one cue and one effect, the HUD's announcements are the same in
// every run, and the camera keeps both pushboxes in view through the intro, the round reset and
// the round end.
import { createAudioPlayer, type TriggeredCue } from '@mortal-doctrine/audio';
import { createFakeAudioContext, FakeGestureTarget } from '@mortal-doctrine/audio/testing';
import { visibleSpan, type CameraOutput } from '@mortal-doctrine/camera';
import { createEffectsRenderable } from '@mortal-doctrine/effects';
import {
  createPresenter,
  createTickSource,
  matchEffects,
  matchHud,
  toneAudio,
  type Tick,
} from '@mortal-doctrine/match-view';
import { pushboxOf } from '@mortal-doctrine/movement';
import { createReplayPlayer, createReplayRecorder } from '@mortal-doctrine/replay';
import {
  createSimulationRunner,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { characterPose, CHARACTERS } from '../src/labs/fighters';
import {
  MATCH_LAB_CAMERA,
  MATCH_LAB_OPTIONS,
  MATCH_LAB_STAGE,
  matchLabInputs,
  type MatchLabScript,
} from '../src/labs/match/session';

/** Past the match's end for both scripts (the deciding KO is on frame 283, plus 60 of round end). */
const FRAMES = 420;
const MATCH_TYPES = ['ko', 'round-start'];
const EFFECT_OF = { ko: 'core/ko-burst', 'round-start': 'core/round-flash' } as const;

/** One presented frame. */
interface Presented {
  readonly state: SimulationState;
  readonly events: readonly SimulationEvent[];
  readonly camera: CameraOutput;
  /** The effects this frame spawned, `id key`. */
  readonly spawned: readonly string[];
  readonly cues: readonly TriggeredCue[];
  readonly announcement: string | null;
}

/**
 * The lab's presentation without a canvas or speakers: the production presenter (camera inside),
 * effects renderable and audio player on a fake context, with the lab's camera, effects and
 * cues. One per timeline, as the lab makes one on Reset.
 */
function createHeadless(initial: SimulationState) {
  const effects = createEffectsRenderable(matchEffects(MATCH_LAB_STAGE.effects, CHARACTERS));
  const context = createFakeAudioContext();
  const gestures = new FakeGestureTarget();
  const audio = createAudioPlayer({ ...toneAudio(context, CHARACTERS), gestureTarget: gestures });
  gestures.dispatchEvent(new Event('pointerdown'));
  expect(audio.state).toBe('unlocked');
  const frames: Presented[] = [];
  const active = () => effects.active.map(({ id, key }) => `${id} ${key}`);
  let lastFrame = -1;
  let spawned: string[] = [];
  const presenter = createPresenter({
    camera: MATCH_LAB_CAMERA,
    initial,
    pose: characterPose,
    audio,
    draw({ state, events, view }) {
      // A lower frame clears the effects, so nothing drawn before it counts as known.
      const known = new Set(state.frame < lastFrame ? [] : active());
      lastFrame = state.frame;
      effects.update({ state, previous: undefined, alpha: 0, events, view });
      spawned = active().filter((effect) => !known.has(effect));
    },
  });
  return {
    frames,
    present(state: SimulationState, ticks: readonly Tick[]) {
      const started = context.sources.length;
      const camera = presenter.present(state, ticks);
      const { log } = audio;
      frames.push({
        state,
        events: ticks.flatMap((tick) => tick.events),
        camera,
        spawned,
        cues: log.slice(log.length - (context.sources.length - started)),
        announcement: matchHud(state).announcement,
      });
    },
  };
}
type Headless = ReturnType<typeof createHeadless>;

/** The lab's scripted match, stepped one tick per presented frame and recorded. */
function liveRun(script: MatchLabScript) {
  const runner = createSimulationRunner(MATCH_LAB_OPTIONS);
  const recorder = createReplayRecorder({
    options: MATCH_LAB_OPTIONS,
    characters: [CHARACTERS[0].id, CHARACTERS[1].id],
    getState: () => runner.state,
  });
  const source = createTickSource(
    () => runner.state,
    recorder.provider(() => matchLabInputs(script, runner.state)),
  );
  const live = createHeadless(runner.state);
  live.present(runner.state, []);
  for (let frame = 0; frame < FRAMES; frame++) {
    const ticks = source.run(() => runner.stepOnce(source.inputs));
    live.present(runner.state, ticks);
  }
  return { live, replay: recorder.finish() };
}

/** Run-length: each announcement once per stretch of frames that show it. */
const sequence = (announcements: readonly (string | null)[]) =>
  announcements.filter((text, index) => index === 0 || text !== announcements[index - 1]);
/** Per match event (`type frame`), how many there were. */
const tally = (keys: readonly string[]) => {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
};

/** Each `ko` and `round-start` has exactly one cue and one effect of its own. */
function expectOneEach(run: Headless) {
  const events = run.frames
    .flatMap(({ events: all }) => all)
    .filter(({ type }) => MATCH_TYPES.includes(type));
  const cues = run.frames
    .flatMap(({ cues: all }) => all)
    .filter(({ type }) => MATCH_TYPES.includes(type));
  expect(tally(cues.map(({ type, frame }) => `${type} ${frame}`))).toEqual(
    tally(events.map(({ type, frame }) => `${type} ${frame}`)),
  );
  for (const { type, cue } of cues) expect(cue).toBe(type);
  const effects = run.frames.flatMap(({ spawned }) => spawned);
  for (const type of MATCH_TYPES as (keyof typeof EFFECT_OF)[]) {
    const own = effects.filter((effect) => effect.startsWith(`${EFFECT_OF[type]} `));
    expect(new Set(own).size, type).toBe(own.length);
    expect(own, type).toHaveLength(events.filter((event) => event.type === type).length);
  }
  return events;
}

describe.each(['p1', 'trade'] as const)('the match lab, script %s', (script) => {
  const { live, replay } = liveRun(script);

  it('plays a two-round match with one cue and one effect per ko and round-start', () => {
    const events = expectOneEach(live);
    expect(events.filter(({ type }) => type === 'round-start')).toHaveLength(2);
    expect(events.filter(({ type }) => type === 'ko')).toHaveLength(script === 'trade' ? 4 : 2);
    expect(live.frames.at(-1)?.state.match?.phase).toBe('match-end');
    expect(sequence(live.frames.map(({ announcement }) => announcement))).toEqual(
      script === 'trade'
        ? [
            'Round 1',
            'Fight',
            null,
            'Double KO',
            'Draw',
            'Final round',
            'Fight',
            null,
            'Double KO',
            'Draw',
          ]
        : [
            'Round 1',
            'Fight',
            null,
            'KO',
            'P1 wins',
            'Round 2',
            'Fight',
            null,
            'KO',
            'P1 wins the match',
          ],
    );
  });

  it('plays back with the same cues, effects, camera and announcements', () => {
    const player = createReplayPlayer(replay);
    const playback = createHeadless(player.state);
    playback.present(player.state, []);
    for (let tick = player.stepOnce(); tick; tick = player.stepOnce()) {
      playback.present(player.state, [tick]);
    }
    expect(player.desync).toBeNull();
    expect(playback.frames.map(({ state }) => state.frame)).toEqual(
      live.frames.map(({ state }) => state.frame),
    );
    expect(playback.frames.map(({ cues }) => cues)).toEqual(live.frames.map(({ cues }) => cues));
    expect(playback.frames.map(({ spawned }) => spawned)).toEqual(
      live.frames.map(({ spawned }) => spawned),
    );
    expect(playback.frames.map(({ camera }) => camera)).toEqual(
      live.frames.map(({ camera }) => camera),
    );
    expect(playback.frames.map(({ announcement }) => announcement)).toEqual(
      live.frames.map(({ announcement }) => announcement),
    );
    expectOneEach(playback);
  });

  it('plays back through a seek back mid-round with one cue and one effect each still', () => {
    // Mid-round 2's fight (round 2 starts on 164, its fight on 194): played to 260, then a
    // restore to 220, then on to the end.
    const player = createReplayPlayer(replay);
    const playback = createHeadless(player.state);
    playback.present(player.state, []);
    while (player.frame < 260) playback.present(player.state, [player.stepOnce()!]);
    player.seek(220);
    expect(player.state.match).toMatchObject({ round: 2, phase: 'fight' });
    playback.present(player.state, []);
    for (let tick = player.stepOnce(); tick; tick = player.stepOnce()) {
      playback.present(player.state, [tick]);
    }
    expect(player.desync).toBeNull();
    expectOneEach(playback);
    // Frame by frame, the last showing of each frame (after the seek) is the live one.
    const byFrame = new Map(
      playback.frames.map(({ state, announcement }) => [state.frame, announcement]),
    );
    expect([...byFrame.keys()].sort((a, b) => a - b)).toEqual(
      live.frames.map(({ state }) => state.frame),
    );
    expect(live.frames.map(({ state }) => byFrame.get(state.frame))).toEqual(
      live.frames.map(({ announcement }) => announcement),
    );
  });

  it('re-simulates a presented ko and round-start after a seek back: one cue each, effects again', () => {
    // Played to 260 (round 2's fight), then a restore to 10 frames before round 1's KO, so the
    // KO and round 2's round-start are presented twice. Audio plays each event identity once;
    // the backwards frame clears the effects, so each is drawn again.
    const liveEvents = live.frames
      .flatMap(({ events }) => events)
      .filter(({ type }) => MATCH_TYPES.includes(type));
    const firstKo = liveEvents.find(({ type }) => type === 'ko')!.frame;
    const player = createReplayPlayer(replay);
    const playback = createHeadless(player.state);
    playback.present(player.state, []);
    while (player.frame < 260) playback.present(player.state, [player.stepOnce()!]);
    player.seek(firstKo - 10);
    playback.present(player.state, []);
    for (let tick = player.stepOnce(); tick; tick = player.stepOnce()) {
      playback.present(player.state, [tick]);
    }
    expect(player.desync).toBeNull();
    const key = ({ type, frame }: { type: string; frame: number }) => `${type} ${frame}`;
    const events = playback.frames
      .flatMap(({ events: all }) => all)
      .filter(({ type }) => MATCH_TYPES.includes(type));
    const twice = (frame: number) => frame >= firstKo - 10 && frame < 260;
    expect(liveEvents.some(({ type, frame }) => type === 'round-start' && twice(frame))).toBe(true);
    expect(tally(events.map(key))).toEqual(
      new Map(
        [...tally(liveEvents.map(key))].map(([k, n]) => [
          k,
          twice(Number(k.split(' ')[1])) ? 2 * n : n,
        ]),
      ),
    );
    const cues = playback.frames
      .flatMap(({ cues: all }) => all)
      .filter(({ type }) => MATCH_TYPES.includes(type));
    expect(tally(cues.map(key))).toEqual(tally(liveEvents.map(key)));
    const effects = playback.frames.flatMap(({ spawned }) => spawned);
    for (const type of MATCH_TYPES as (keyof typeof EFFECT_OF)[]) {
      const own = effects.filter((effect) => effect.startsWith(`${EFFECT_OF[type]} `));
      expect(own, type).toHaveLength(events.filter((event) => event.type === type).length);
      expect(new Set(own).size, type).toBe(
        liveEvents.filter((event) => event.type === type).length,
      );
    }
  });
});

it('keeps both pushboxes in the presented view through the intro, the round reset and round end', () => {
  const { live } = liveRun('p1');
  const { width } = MATCH_LAB_CAMERA.viewport;
  const phases = new Set<string>();
  let resets = 0;
  for (const { state, camera } of live.frames) {
    const { phase, round, elapsed } = state.match!;
    const reset = phase === 'intro' && elapsed === 0 && round > 1;
    if (reset) resets += 1;
    if (phase !== 'intro' && phase !== 'round-end') continue;
    phases.add(phase);
    const span = visibleSpan(camera.view, width);
    for (const fighter of state.fighters) {
      const { width: boxWidth } = pushboxOf(fighter);
      const box = { left: fighter.x - boxWidth / 2, right: fighter.x + boxWidth / 2 };
      const where = `frame ${state.frame} ${phase}${reset ? ' (reset)' : ''}`;
      expect(box.left, where).toBeGreaterThanOrEqual(span.left);
      expect(box.right, where).toBeLessThanOrEqual(span.right);
    }
  }
  expect([...phases].sort()).toEqual(['intro', 'round-end']);
  expect(resets).toBe(1);
});
