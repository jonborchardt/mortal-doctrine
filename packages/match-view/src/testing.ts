// Public test fixtures (`@mortal-doctrine/match-view/testing`): the placeholder match, built
// from the other packages' fixtures. For tests and labs. `apps/game` imports it too for the
// camera, effects, cues and seed (see `docs/testing.md`); no other production code may.
import { defineClip, key, type AnimatedPose, type Clip } from '@mortal-doctrine/animation';
import {
  BLOCKSTUN_CROUCHING,
  BLOCKSTUN_STANDING,
  FALLING,
  HITSTUN_AIR,
  HITSTUN_CROUCHING,
  HITSTUN_STANDING,
  KNOCKED_DOWN,
  LANDING,
  RAISE_STAFF,
  THROWN,
  WAKE_UP,
  WALK_CYCLE,
} from '@mortal-doctrine/animation/testing';
import { parseArena } from '@mortal-doctrine/arena';
import { PLACEHOLDER_ARENA } from '@mortal-doctrine/arena/testing';
import type { AudioContextLike, AudioPlayerOptions, CueDefinition } from '@mortal-doctrine/audio';
import { createToneBuffers, FIXTURE_CUES } from '@mortal-doctrine/audio/testing';
import type { CameraConfig } from '@mortal-doctrine/camera';
import { FIXTURE_CAMERA_CONFIG } from '@mortal-doctrine/camera/testing';
import { moveFrames } from '@mortal-doctrine/combat';
import type { EffectDefinition, EffectMapping } from '@mortal-doctrine/effects';
import { CORE_EFFECTS, CORE_MAPPING } from '@mortal-doctrine/effects/testing';
import { MANNEQUIN_RIG } from '@mortal-doctrine/rig/testing';
import {
  createInitialState,
  type InitialStateOptions,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { GAMEPLAY_CHARACTER } from '@mortal-doctrine/simulation/testing';
import { loadCharacter, type FullCharacterDefinitionData } from './character';
import { clipFor, poseFor } from './clip-table';
import type { ClipTable, MatchStageOptions, PresenterOptions } from './index';

const { gameplay } = GAMEPLAY_CHARACTER;

/**
 * The fixture every placeholder match starts from: both fighters are the simulation fixture
 * `GAMEPLAY_CHARACTER`, a small placeholder fighter.
 */
export const SEED = 1_180_199;
export const SESSION_OPTIONS = {
  seed: SEED,
  commands: gameplay.commands,
  combat: [gameplay.combat, gameplay.combat],
} as const satisfies InitialStateOptions;

export const ARENA = parseArena(PLACEHOLDER_ARENA);
/**
 * The arena supplies the camera's visual bounds. The headroom covers the airborne mannequin
 * pose: the raised hand (`grip-right`) is 199 world units above the feet
 * (`characters/mannequin/tests/headroom.test.ts`) and the 56-unit staff sprite, held 45° from
 * upright, ends about 238 above them.
 */
export const CAMERA_CONFIG: CameraConfig = {
  ...FIXTURE_CAMERA_CONFIG,
  bounds: ARENA.visualBounds,
  headroom: 25_000,
  // A hit shakes harder and longer than a block; both are shorter than a landing.
  shake: {
    ...FIXTURE_CAMERA_CONFIG.shake,
    hit: { amplitude: 9, frames: 8 },
    block: { amplitude: 3, frames: 5 },
  },
};

/**
 * The placeholder effects: the core fixtures plus an orange particle spark for a hit, a pale
 * blue flash for a block, a red burst for a KO and a large gold flash for a round's start.
 */
export const EFFECTS: readonly EffectDefinition[] = [
  ...CORE_EFFECTS,
  {
    id: 'core/hit-spark',
    kind: 'particles',
    lifetimeMs: 300,
    colour: 0xff8a2a,
    size: 8,
    count: 10,
    distance: 60,
  },
  { id: 'core/block-spark', kind: 'sprite', lifetimeMs: 250, colour: 0x8fd8ff, size: 36 },
  {
    id: 'core/ko-burst',
    kind: 'particles',
    lifetimeMs: 700,
    colour: 0xff3b30,
    size: 12,
    count: 16,
    distance: 110,
  },
  { id: 'core/round-flash', kind: 'sprite', lifetimeMs: 500, colour: 0xffd84a, size: 120 },
];
/**
 * The core mapping with `hit` and `block` at their contact point as their own sparks, `ko` at
 * the knocked-out fighter's chest and `round-start` (no player) at the midpoint of the fighters,
 * above their heads.
 */
export const EFFECT_MAPPING: EffectMapping = {
  ...CORE_MAPPING,
  hit: { effect: 'core/hit-spark' },
  block: { effect: 'core/block-spark' },
  ko: { effect: 'core/ko-burst', offset: { x: 0, y: 9000 } },
  'round-start': { effect: 'core/round-flash', offset: { x: 0, y: 22_000 } },
};
/**
 * The fixture cues plus a low thump for a hit, a short high clack for a block, a long low boom
 * for a KO and a bell for a round's start.
 */
export const CUES: readonly CueDefinition[] = [
  ...FIXTURE_CUES,
  { id: 'hit', bus: 'sfx', variations: ['hit-thump'], events: ['hit'] },
  { id: 'block', bus: 'sfx', variations: ['block-clack'], events: ['block'] },
  { id: 'ko', bus: 'sfx', variations: ['ko-boom'], events: ['ko'] },
  { id: 'round-start', bus: 'sfx', variations: ['round-bell'], events: ['round-start'] },
];
/** The match cues' tones (frequency Hz, duration ms), beside the audio fixture's. */
const MATCH_TONES = {
  'ko-boom': { frequency: 80, durationMs: 600 },
  'round-bell': { frequency: 990, durationMs: 350 },
} as const;

const STAFF = { 'held-right': [{ frame: 0, attachment: 'staff' }] };
/** A placeholder clip of `frames` frames: the right arm, staff in hand, swings to `to` degrees. */
const swing = (id: string, frames: number, to: number) =>
  defineClip(id, frames, {
    bones: { 'upper-arm-right': { rotation: [key(0, -150), key(frames, to)] } },
    attachments: STAFF,
  });

/**
 * The full placeholder character definition: the simulation gameplay fixture plus the rig
 * fixture `MANNEQUIN_RIG` (no drawn limbs) and, as authored data, one placeholder clip per move,
 * as long as the move, one per throw sequence, and the animation fixtures' stun and neutral
 * clips. `loadCharacter` accepts it. Not a character package's data: no app serves a manifest
 * for it, so a stage that is drawn passes its own `characters`.
 */
export const PLACEHOLDER_CHARACTER = {
  ...GAMEPLAY_CHARACTER,
  presentation: {
    rig: MANNEQUIN_RIG,
    clips: {
      moves: Object.fromEntries(
        gameplay.combat.moves.map((move) => [move.id, swing(move.id, moveFrames(move), -90)]),
      ),
      hitstun: { standing: HITSTUN_STANDING, crouching: HITSTUN_CROUCHING },
      blockstun: { standing: BLOCKSTUN_STANDING, crouching: BLOCKSTUN_CROUCHING },
      airStun: HITSTUN_AIR,
      landing: LANDING,
      falling: FALLING,
      down: KNOCKED_DOWN,
      wakeup: WAKE_UP,
      // The forward throw swings the arm down in front, the back throw up and over.
      throws: Object.fromEntries(
        gameplay.combat.moves.flatMap((move) =>
          move.throw
            ? [
                [
                  move.id,
                  swing(`${move.id}-sequence`, move.throw.frames, move.throw.x > 0 ? -90 : 90),
                ],
              ]
            : [],
        ),
      ),
      thrown: THROWN,
      idle: defineClip('idle', 1, {}),
      walk: WALK_CYCLE,
      crouch: defineClip('crouch', 1, {
        bones: { root: { scale: [key(0, { x: 1, y: 0.6 })] } },
      }),
      air: RAISE_STAFF,
      // The match clips: the staff raised in the intro and overhead in a win, the spine slumped
      // in a time-out loss, and the knocked-down pose under its own id.
      intro: swing('intro', 20, -90),
      win: swing('win', 20, 0),
      timeOutLoss: defineClip('time-out-loss', 1, { bones: { spine: { rotation: [key(0, 25)] } } }),
      ko: { ...KNOCKED_DOWN, id: 'ko' },
    },
  },
} satisfies FullCharacterDefinitionData;

const PLACEHOLDER_LOADED = loadCharacter(PLACEHOLDER_CHARACTER);

/** The placeholder clip table: `PLACEHOLDER_CHARACTER`'s clips, loaded. */
export const CLIPS: ClipTable = PLACEHOLDER_LOADED.clips;

export { fighterActivity } from './clip-table';

/** The public `clipFor` over the placeholder table (`CLIPS`). */
export function fighterClip(
  state: SimulationState,
  player: 0 | 1,
): { readonly clip: Clip; readonly frame: number } {
  return clipFor(CLIPS, state, player);
}

/** The public `poseFor` over the placeholder table: `fighterClip` sampled. */
export function fighterPose(state: SimulationState, player: 0 | 1): AnimatedPose {
  return poseFor(CLIPS, state, player);
}

/** `createPresenter` options for the placeholder match; add `audio` and `draw`. */
export const PRESENTATION = {
  camera: CAMERA_CONFIG,
  initial: createInitialState(SESSION_OPTIONS),
  pose: fighterPose,
} as const satisfies Partial<PresenterOptions>;

/**
 * `mountMatchStage` options for the placeholder match: the viewport, the arena, its manifest (the
 * Studio fixture, `apps/studio/public/fixtures`) and the effects. `characters` is
 * `PLACEHOLDER_CHARACTER` loaded, for both players, which has no assets: the apps and labs
 * replace it with their character packages' (`{ ...STAGE, characters }`).
 */
export const STAGE: MatchStageOptions = {
  viewport: CAMERA_CONFIG.viewport,
  arena: ARENA,
  arenaManifest: '/fixtures/arena/manifest.json',
  characters: [PLACEHOLDER_LOADED, PLACEHOLDER_LOADED],
  effects: { definitions: EFFECTS, mapping: EFFECT_MAPPING },
};

/** `createAudioPlayer` options for the placeholder tone cues; add `gestureTarget`. */
export function toneAudio(context: AudioContextLike) {
  const rate = context.sampleRate;
  // Decaying sine tones, as the audio fixture synthesizes its own.
  const tones = Object.entries(MATCH_TONES).map(([id, { frequency, durationMs }]) => {
    const length = Math.max(1, Math.round((rate * durationMs) / 1000));
    const buffer = context.createBuffer(1, length, rate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      samples[i] = 0.3 * Math.sin((2 * Math.PI * frequency * i) / rate) * (1 - i / length);
    }
    return [id, buffer] as const;
  });
  return {
    context,
    cues: CUES,
    buffers: { ...createToneBuffers(context), ...Object.fromEntries(tones) },
  } satisfies Partial<AudioPlayerOptions>;
}

export {
  SECOND_CHARACTER,
  SECOND_FRAMES,
  SECOND_MOVES,
  SECOND_SCRIPT,
  TAIL_BONES,
} from './second-character';
