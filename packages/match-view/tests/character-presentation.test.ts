// Per-character presentation in a mixed match (ticket 0581): a character with its own effects
// and cues against one without. Each event shows and plays what its owner maps, everything else
// the core defaults, once per event in live play, on repeated presents and in a replay.
import { createAudioPlayer } from '@mortal-doctrine/audio';
import { createFakeAudioContext, FakeGestureTarget } from '@mortal-doctrine/audio/testing';
import { createEffectsRenderable } from '@mortal-doctrine/effects';
import { InputBit } from '@mortal-doctrine/sim-core';
import { createInitialState, step, type SimulationEvent } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  createPresenter,
  loadCharacter,
  matchEffects,
  poseFor,
  sessionOptions,
  toneAudio,
  type Tick,
} from '../src/index';
import { CAMERA_CONFIG, PLACEHOLDER_CHARACTER, SEED, STAGE } from '../src/testing';

const { RIGHT, LEFT, DOWN, A1, A3 } = InputBit;

/** Player 0: the placeholder with its own hit spark and thud, and its fireball's own cast. */
const OWNER = loadCharacter({
  ...PLACEHOLDER_CHARACTER,
  id: 'owner',
  presentation: {
    ...PLACEHOLDER_CHARACTER.presentation,
    effects: [
      { id: 'owner/spark', kind: 'sprite', lifetimeMs: 200, colour: 0x40ff80, size: 30 },
      { id: 'owner/cast', kind: 'sprite', lifetimeMs: 200, colour: 0x40ff80, size: 50 },
    ],
    cues: [
      { id: 'owner/thud', bus: 'sfx', variations: ['land-thud'] },
      { id: 'owner/cast', bus: 'sfx', variations: ['wall-sting'] },
    ],
    mapping: {
      events: { hit: { effect: 'owner/spark', cue: 'owner/thud' } },
      moves: {
        fireball: {
          'move-start': { cue: 'owner/cast' },
          'projectile-spawn': { effect: 'owner/cast', cue: 'owner/cast' },
          // Only the effect: the cue of a fireball's hit is the character's hit cue.
          hit: { effect: 'owner/cast' },
        },
      },
    },
  },
});
/** Player 1: the same fighter with no presentation data of its own. */
const PLAIN = loadCharacter({ ...PLACEHOLDER_CHARACTER, id: 'plain' });
const CHARACTERS = [OWNER, PLAIN] as const;
const INITIAL = createInitialState({ seed: SEED, ...sessionOptions(CHARACTERS) });

const FRAMES = 420;
/**
 * Player 0 throws the fireball at once (quarter-circle forward + A3), which hits player 1. Then
 * both walk in; player 0 strikes with the light, and 60 frames later player 1 strikes back.
 */
function run(): Tick[] {
  const motion = [DOWN, DOWN | RIGHT, RIGHT, RIGHT | A3];
  const ticks: Tick[] = [];
  let state = INITIAL;
  let close: number | undefined;
  for (let frame = 0; frame < FRAMES; frame++) {
    if (close === undefined && frame > 150 && state.fighters[1].x - state.fighters[0].x < 7000) {
      close = frame;
    }
    const result = step(state, [
      motion[frame] ?? (frame < 150 ? 0 : close === undefined ? RIGHT : frame === close ? A1 : 0),
      frame < 150 || close !== undefined ? (frame === (close ?? -1) + 60 ? A1 : 0) : LEFT,
    ]);
    state = result.state;
    ticks.push(result);
  }
  return ticks;
}
const TICKS = run();
const EVENTS = TICKS.flatMap(({ events }) => events);
const of = <T extends SimulationEvent['type']>(type: T) =>
  EVENTS.filter((event): event is Extract<SimulationEvent, { type: T }> => event.type === type);

/** The match's effects and audio (fake context, unlocked) for `CHARACTERS`, without a canvas. */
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
  const timeline = () =>
    createPresenter({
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
  /** Each spawned effect with the event that spawned it (no effect ever expires here). */
  const spawned = () =>
    effects.active.map(({ id, key }) => ({
      id,
      event: Object.fromEntries(
        JSON.parse(key.slice(0, key.lastIndexOf('#'))) as [string, unknown][],
      ) as { type: string; frame: number; attacker?: number; player?: number; move?: string },
    }));
  return { effects, audio, cues, timeline, spawned };
}

describe('the scripted mixed match', () => {
  it('has both fighters hitting, a fireball and core-only events', () => {
    const hits = of('hit');
    expect(hits.filter((hit) => hit.attacker === 0).map((hit) => hit.move)).toEqual([
      'fireball',
      'light',
    ]);
    expect(hits.filter((hit) => hit.attacker === 1).map((hit) => hit.move)).toEqual(['light']);
    expect(of('projectile-spawn').map(({ player, move }) => [player, move])).toEqual([
      [0, 'fireball'],
    ]);
    expect(of('command').length).toBeGreaterThan(0);
  });
});

describe("each fighter's own effects and cues", () => {
  const live = createHeadless();
  const presenter = live.timeline();
  for (const tick of TICKS) presenter.present(tick.state, [tick]);
  const effectOf = (
    type: string,
    where: (event: { attacker?: number; move?: string }) => boolean,
  ) =>
    live
      .spawned()
      .filter(({ event }) => event.type === type && where(event))
      .map(({ id }) => id);
  const cueOf = (type: string, frame: number) =>
    live.cues.filter((cue) => cue.type === type && cue.frame === frame).map(({ cue }) => cue);
  const hit = (attacker: 0 | 1, move: string) => {
    const event = of('hit').find((e) => e.attacker === attacker && e.move === move);
    if (!event) throw new Error(`no ${move} hit by ${attacker}`);
    return event;
  };

  it("spawns the owner's spark and plays its cue for its hit, the core ones for the other's", () => {
    expect(effectOf('hit', (e) => e.attacker === 0 && e.move === 'light')).toEqual(['owner/spark']);
    expect(cueOf('hit', hit(0, 'light').frame)).toEqual(['owner/thud']);
    expect(effectOf('hit', (e) => e.attacker === 1)).toEqual(['core/hit-spark']);
    expect(cueOf('hit', hit(1, 'light').frame)).toEqual(['hit']);
  });

  it("uses a move's own entries first, each of effect and cue on its own", () => {
    const [spawn] = of('projectile-spawn');
    expect(effectOf('projectile-spawn', () => true)).toEqual(['owner/cast']);
    expect(cueOf('projectile-spawn', spawn!.frame)).toEqual(['owner/cast']);
    // The fireball's hit: the move's effect, the character's hit cue.
    expect(effectOf('hit', (e) => e.move === 'fireball')).toEqual(['owner/cast']);
    expect(cueOf('hit', hit(0, 'fireball').frame)).toEqual(['owner/thud']);
    // Its start has a cue of its own and no effect: the core mapping has none for a move start.
    const start = of('move-start').find((e) => e.player === 0 && e.move === 'fireball');
    expect(cueOf('move-start', start!.frame)).toEqual(['owner/cast']);
    expect(effectOf('move-start', () => true)).toEqual([]);
  });

  it('leaves unmapped events to the core defaults', () => {
    const commands = of('command');
    expect(effectOf('command', () => true)).toEqual(commands.map(() => 'core/command-flash'));
    expect(live.cues.filter(({ type }) => type === 'command').map(({ cue }) => cue)).toEqual(
      commands.map(() => 'command'),
    );
    // Player 1's own move starts and player 0's light start map to nothing.
    const starts = of('move-start').filter((e) => !(e.player === 0 && e.move === 'fireball'));
    expect(starts.length).toBeGreaterThan(1);
    expect(live.cues.filter(({ type }) => type === 'move-start')).toHaveLength(1);
  });
});

describe('once per event', () => {
  const summary = (headless: ReturnType<typeof createHeadless>) => ({
    effects: headless.spawned().map(({ id, event }) => `${event.frame} ${event.type} ${id}`),
    cues: headless.cues.map(({ frame, type, cue }) => `${frame} ${type} ${cue}`),
  });
  const once = createHeadless();
  const first = once.timeline();
  for (const tick of TICKS) first.present(tick.state, [tick]);
  const expected = summary(once);

  it('fires nothing twice when a frame is presented again with the same ticks', () => {
    // One effect and one cue per hit, three hits.
    expect(of('hit')).toHaveLength(3);
    expect(expected.effects.filter((entry) => entry.includes(' hit '))).toHaveLength(3);
    expect(expected.cues.filter((entry) => entry.includes(' hit '))).toHaveLength(3);
    const repeated = createHeadless();
    const presenter = repeated.timeline();
    for (const tick of TICKS) {
      presenter.present(tick.state, [tick]);
      presenter.present(tick.state, [tick]);
      presenter.present(tick.state, []);
    }
    expect(summary(repeated)).toEqual(expected);
  });

  it('fires the same again, once, when the ticks are replayed as a new timeline', () => {
    // A replay: the host clears the audio player and the effects and starts a new presenter.
    once.audio.clear();
    once.effects.clear();
    once.cues.length = 0;
    const replay = once.timeline();
    // Display frames of three ticks each, as a replay played fast would feed them.
    for (let index = 0; index < TICKS.length; index += 3) {
      const batch = TICKS.slice(index, index + 3);
      replay.present(batch.at(-1)!.state, batch);
    }
    expect(summary(once)).toEqual(expected);
  });
});
