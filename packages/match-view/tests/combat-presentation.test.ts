import { createAudioPlayer, parseCueRegistry } from '@mortal-doctrine/audio';
import {
  createFakeAudioContext,
  FakeGestureTarget,
  FIXTURE_CUES,
} from '@mortal-doctrine/audio/testing';
import type { CameraOutput } from '@mortal-doctrine/camera';
import { FIXTURE_CAMERA_CONFIG } from '@mortal-doctrine/camera/testing';
import {
  createEffectsRenderable,
  parseEffectDefinitions,
  parseEffectMapping,
} from '@mortal-doctrine/effects';
import { CORE_EFFECTS, CORE_MAPPING } from '@mortal-doctrine/effects/testing';
import { worldToScreen } from '@mortal-doctrine/renderer';
import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  step,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { createPresenter, type DrawFrame, type Tick } from '../src/index';
import {
  CAMERA_CONFIG,
  CUES,
  EFFECT_MAPPING,
  EFFECTS,
  PRESENTATION,
  SESSION_OPTIONS,
  STAGE,
  toneAudio,
} from '../src/testing';

const { RIGHT, DOWN, A1, A3 } = InputBit;
const HIT_SPARK = 'core/hit-spark';
const BLOCK_SPARK = 'core/block-spark';
// Frames per run: enough to walk in, strike and let the shake settle.
const STRIKE_FRAMES = 240;
// Player one stops walking and strikes once the fighters are closer than this (sub-units).
const CLOSE_DISTANCE = 7000;

/**
 * Player one walks in until the pushboxes touch, then presses the light once. With `guard`,
 * player two holds back (away from player one) from that press until it has blocked the light.
 */
function strike(guard: boolean): Tick[] {
  const ticks: Tick[] = [];
  let state = createInitialState(SESSION_OPTIONS);
  let pressed: number | undefined;
  let blocked = false;
  for (let i = 0; i < STRIKE_FRAMES; i++) {
    const close = state.fighters[1].x - state.fighters[0].x < CLOSE_DISTANCE;
    if (close && pressed === undefined) pressed = state.frame;
    const inputs: FrameInputs = [
      !close ? RIGHT : pressed === state.frame ? A1 : 0,
      guard && pressed !== undefined && !blocked ? RIGHT : 0,
    ];
    const result = step(state, inputs);
    state = result.state;
    blocked ||= result.events.some((event) => event.type === 'block');
    ticks.push(result);
  }
  return ticks;
}

/**
 * Player one throws the fireball (quarter-circle forward + A3) from the start positions. With
 * `guard`, player two holds back throughout (it walks to the wall, where it blocks).
 */
function fireball(guard: boolean): Tick[] {
  const ticks: Tick[] = [];
  let state = createInitialState(SESSION_OPTIONS);
  const motion = [DOWN, DOWN | RIGHT, RIGHT, RIGHT | A3];
  for (let i = 0; i < STRIKE_FRAMES; i++) {
    const result = step(state, [motion[i] ?? 0, guard ? RIGHT : 0]);
    state = result.state;
    ticks.push(result);
  }
  return ticks;
}

/** The first `type` event of a run. */
function first<T extends 'hit' | 'block'>(ticks: readonly Tick[], type: T) {
  const event = ticks.flatMap(({ events }) => events).find((e) => e.type === type);
  if (!event) throw new Error(`the run has no ${type}`);
  return event as Extract<SimulationEvent, { type: T }>;
}

/** The fixture's effects, audio (on a fake context, unlocked) and camera, without a canvas. */
function createHeadless() {
  const effects = createEffectsRenderable(STAGE.effects);
  const context = createFakeAudioContext();
  const gestureTarget = new FakeGestureTarget();
  const tones = toneAudio(context);
  const audio = createAudioPlayer({ ...tones, gestureTarget });
  gestureTarget.dispatchEvent(new Event('pointerdown'));
  const frames: DrawFrame[] = [];
  const presenter = createPresenter({
    ...PRESENTATION,
    audio,
    draw(frame) {
      effects.update({ ...frame, previous: undefined, alpha: 0 });
      frames.push(frame);
    },
  });
  return { effects, context, buffers: tones.buffers, audio, frames, presenter };
}

/** Presents a run one tick per drawn frame; returns the camera output of every frame. */
function presentAll(ticks: readonly Tick[]): CameraOutput[] {
  const presenter = createPresenter({ ...PRESENTATION, audio: { play() {} }, draw() {} });
  return ticks.map((tick) => presenter.present(tick.state, [tick]));
}

const magnitude = ({ shake }: CameraOutput) => Math.hypot(shake.x, shake.y);

describe('the fixture mappings', () => {
  it('are valid and keep the inherited entries', () => {
    const definitions = parseEffectDefinitions(EFFECTS);
    expect(definitions).toEqual(EFFECTS);
    expect(parseEffectMapping(EFFECT_MAPPING, definitions)).toEqual(EFFECT_MAPPING);
    expect(parseCueRegistry(CUES)).toEqual(CUES);

    expect(EFFECTS.slice(0, CORE_EFFECTS.length)).toEqual(CORE_EFFECTS);
    for (const type of ['land', 'jump', 'wall-contact', 'command'] as const) {
      expect(EFFECT_MAPPING[type], type).toEqual(CORE_MAPPING[type]);
    }
    expect(CUES.slice(0, FIXTURE_CUES.length)).toEqual(FIXTURE_CUES);
    expect(CAMERA_CONFIG.shake).toMatchObject(FIXTURE_CAMERA_CONFIG.shake);
  });

  it('map hit and block to two new, different sparks, cues and shakes', () => {
    const byId = new Map(EFFECTS.map((definition) => [definition.id, definition]));
    const hit = byId.get(EFFECT_MAPPING.hit!.effect);
    const block = byId.get(EFFECT_MAPPING.block!.effect);
    expect(hit?.id).toBe(HIT_SPARK);
    expect(block?.id).toBe(BLOCK_SPARK);
    expect(CORE_EFFECTS.map(({ id }) => id)).not.toContain(hit?.id);
    expect(CORE_EFFECTS.map(({ id }) => id)).not.toContain(block?.id);
    expect(hit?.colour).not.toBe(block?.colour);
    expect(hit?.kind).not.toBe(block?.kind);

    const cueFor = (type: string) => CUES.filter((cue) => cue.events.includes(type));
    expect(cueFor('hit')).toHaveLength(1);
    expect(cueFor('block')).toHaveLength(1);
    expect(cueFor('hit')[0]!.id).not.toBe(cueFor('block')[0]!.id);
    expect(cueFor('hit')[0]!.variations).not.toEqual(cueFor('block')[0]!.variations);

    const { hit: hitShake, block: blockShake } = CAMERA_CONFIG.shake;
    expect(hitShake!.amplitude).toBeGreaterThan(blockShake!.amplitude);
  });
});

describe.each([
  { type: 'hit', guard: false, spark: HIT_SPARK, cue: 'hit', sound: 'hit-thump', by: strike },
  {
    type: 'block',
    guard: true,
    spark: BLOCK_SPARK,
    cue: 'block',
    sound: 'block-clack',
    by: strike,
  },
  { type: 'hit', guard: false, spark: HIT_SPARK, cue: 'hit', sound: 'hit-thump', by: fireball },
  {
    type: 'block',
    guard: true,
    spark: BLOCK_SPARK,
    cue: 'block',
    sound: 'block-clack',
    by: fireball,
  },
] as const)('one $type by $by.name', ({ type, guard, spark, cue, sound, by }) => {
  const event = first(by(guard), type);

  it('is the projectile event when thrown, else the strike event', () => {
    expect('projectile' in event).toBe(by === fireball);
  });

  it('spawns one spark and triggers one cue, once', () => {
    const { effects, context, buffers, audio } = createHeadless();
    const state: SimulationState = { ...PRESENTATION.initial, frame: event.frame + 1 };
    const view = { scale: 2, originX: 100, originY: 500 };
    for (let i = 0; i < 2; i++) {
      effects.update({ state, previous: undefined, alpha: 0, events: [event], view });
      audio.play([event]);
    }
    expect(effects.active.map(({ id }) => id)).toEqual([spark]);
    expect(effects.container.children[0]?.position).toMatchObject(
      worldToScreen(view, event.contact.x, event.contact.y),
    );
    expect(audio.log.map((entry) => ({ type: entry.type, cue: entry.cue }))).toEqual([
      { type, cue },
    ]);
    expect(context.sources).toHaveLength(1);
    // The cue's own sound: the buffer `toneAudio` synthesized for it.
    expect(buffers[sound]).toBeDefined();
    expect(context.sources[0]!.buffer).toBe(buffers[sound]);
  });
});

describe('camera shake', () => {
  it('shakes harder for a hit than for a block and settles exactly', () => {
    const peaks = ([false, true] as const).map((guard) => {
      const type = guard ? 'block' : 'hit';
      const ticks = strike(guard);
      const outputs = presentAll(ticks);
      const at = ticks.findIndex(({ events }) => events.some((e) => e.type === type));
      const { frames } = CAMERA_CONFIG.shake[type]!;
      // Nothing else of the run shakes: the fighters only walk and strike.
      expect(outputs.slice(0, at).every((output) => magnitude(output) === 0)).toBe(true);
      const shaking = outputs.slice(at, at + frames);
      expect(shaking.some((output) => magnitude(output) > 0)).toBe(true);
      for (const output of outputs.slice(at + frames)) {
        expect(output.shake).toEqual({ x: 0, y: 0 });
        expect(output.view).toEqual(output.steady);
      }
      return Math.max(...shaking.map(magnitude));
    });
    expect(peaks[0]).toBeGreaterThan(peaks[1]!);
    expect(peaks[1]).toBeGreaterThan(0);
  });
});

describe('hitstop', () => {
  it('holds the spark at the contact point while the view shakes, with no second effect or cue', () => {
    const ticks = strike(false);
    const hit = first(ticks, 'hit');
    const live = createHeadless();
    const views = new Set<string>();
    let sparks: string[] | undefined;
    let sources: number | undefined;
    for (const tick of ticks) {
      live.presenter.present(tick.state, [tick]);
      if (tick.state.frame <= hit.frame || tick.state.combat[0].hitstop === 0) continue;
      const frame = live.frames.at(-1)!;
      const active = live.effects.active;
      const index = active.findIndex(({ id }) => id === HIT_SPARK);
      expect(active.filter(({ id }) => id === HIT_SPARK)).toHaveLength(1);
      expect(live.effects.container.children[index]?.position).toMatchObject(
        worldToScreen(frame.view, hit.contact.x, hit.contact.y),
      );
      // Frozen: the same effects and the same sources as on the first frozen frame.
      views.add(JSON.stringify(frame.view));
      sparks ??= active.map(({ key }) => key);
      sources ??= live.context.sources.length;
      expect(active.map(({ key }) => key)).toEqual(sparks);
      expect(live.context.sources.length).toBe(sources);
    }
    // Several frozen frames were drawn, through a view that moved.
    expect(views.size).toBeGreaterThan(2);
    expect(live.audio.log.filter(({ cue }) => cue === 'hit')).toHaveLength(1);
  });
});
