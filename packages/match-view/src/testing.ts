// Public test fixtures (`@mortal-doctrine/match-view/testing`): the placeholder match, built
// from the other packages' fixtures. For tests and labs. `apps/game` imports it too for the
// camera, effects, cues and seed, and `@mortal-doctrine/character-mannequin` re-exports the
// mannequin from it (see `docs/testing.md`); no other production code may.
import {
  defineClip,
  key,
  loadClip,
  type AnimatedPose,
  type Clip,
} from '@mortal-doctrine/animation';
import {
  BLOCKSTUN_CROUCHING,
  BLOCKSTUN_STANDING,
  FALLING,
  HITSTUN_AIR,
  HITSTUN_CROUCHING,
  HITSTUN_STANDING,
  KNOCKED_DOWN,
  LANDING,
  MOVE_CLIPS,
  RAISE_STAFF,
  THROW_CLIPS,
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
import { MOVE_SET_COMBAT_DATA, MOVE_SET_COMMANDS } from '@mortal-doctrine/combat/testing';
import { GENERIC_COMMANDS } from '@mortal-doctrine/commands/testing';
import type { EffectDefinition, EffectMapping } from '@mortal-doctrine/effects';
import { CORE_EFFECTS, CORE_MAPPING } from '@mortal-doctrine/effects/testing';
import { extendRig, type RigData } from '@mortal-doctrine/rig';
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

/** The fixture every placeholder match starts from: both fighters carry the fixture move set. */
export const SEED = 1_180_199;
export const SESSION_OPTIONS = {
  seed: SEED,
  commands: [...GENERIC_COMMANDS, ...MOVE_SET_COMMANDS],
  combat: [MOVE_SET_COMBAT_DATA, MOVE_SET_COMBAT_DATA],
} as const satisfies InitialStateOptions;

const PLAYGROUND_COMBAT_DATA = { ...MOVE_SET_COMBAT_DATA, refillOnComboEnd: true, airBlock: true };
/**
 * `SESSION_OPTIONS` for free play, the fixture for tests of the playground rules: each fighter's
 * health refills when a combo against it ends, so play never stops, and air blocking is on.
 * The Combat Sandbox runs `PLAYGROUND_SESSION` from `apps/studio/src/labs/fighters.ts`.
 */
export const PLAYGROUND_SESSION_OPTIONS = {
  ...SESSION_OPTIONS,
  combat: [PLAYGROUND_COMBAT_DATA, PLAYGROUND_COMBAT_DATA],
} as const satisfies InitialStateOptions;

export const ARENA = parseArena(PLACEHOLDER_ARENA);
/**
 * The arena supplies the camera's visual bounds. The headroom covers the airborne mannequin
 * pose: the raised hand (`grip-right`) is 199 world units above the feet
 * (`tests/headroom.test.ts`) and the 56-unit staff sprite, held 45° from upright, ends about
 * 238 above them.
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
 * The placeholder effects: the core fixtures plus an orange particle spark for a hit and a pale
 * blue flash for a block.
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
];
/** The core mapping with `hit` and `block` at their contact point as their own sparks. */
export const EFFECT_MAPPING: EffectMapping = {
  ...CORE_MAPPING,
  hit: { effect: 'core/hit-spark' },
  block: { effect: 'core/block-spark' },
};
/** The fixture cues plus a low thump for a hit and a short high clack for a block. */
export const CUES: readonly CueDefinition[] = [
  ...FIXTURE_CUES,
  { id: 'hit', bus: 'sfx', variations: ['hit-thump'], events: ['hit'] },
  { id: 'block', bus: 'sfx', variations: ['block-clack'], events: ['block'] },
];

/**
 * The placeholder clip table: the animation fixtures' clips, moves by move id (`MOVE_CLIPS`) and
 * throw sequences by move id (`THROW_CLIPS`).
 */
export const CLIPS: ClipTable = {
  moves: new Map(Object.entries(MOVE_CLIPS).map(([id, data]) => [id, loadClip(data)])),
  hitstun: { standing: loadClip(HITSTUN_STANDING), crouching: loadClip(HITSTUN_CROUCHING) },
  blockstun: { standing: loadClip(BLOCKSTUN_STANDING), crouching: loadClip(BLOCKSTUN_CROUCHING) },
  airStun: loadClip(HITSTUN_AIR),
  landing: loadClip(LANDING),
  falling: loadClip(FALLING),
  down: loadClip(KNOCKED_DOWN),
  wakeup: loadClip(WAKE_UP),
  throws: new Map(Object.entries(THROW_CLIPS).map(([id, data]) => [id, loadClip(data)])),
  thrown: loadClip(THROWN),
  idle: loadClip(defineClip('idle', 1, {})),
  walk: loadClip(WALK_CYCLE),
  crouch: loadClip(
    defineClip('crouch', 1, { bones: { root: { scale: [key(0, { x: 1, y: 0.6 })] } } }),
  ),
  air: loadClip(RAISE_STAFF),
};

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

const LIMB_BONES = [
  'upper-arm-left',
  'forearm-left',
  'upper-arm-right',
  'forearm-right',
  'thigh-left',
  'thigh-right',
  'shin-left',
  'shin-right',
  'pelvis',
  'hips',
];

/**
 * The mannequin's drawn limbs: one slot each on its arms, hips, thighs and shins, behind the
 * body. Without them the staff floats at the hand and the lowest drawn part is the spine, 110
 * world units above the feet. `pelvis` is the hip joint cover: a bone pointing down from the
 * hip pivot, whose part hides the thighs' tops as they turn (a sprite starts at its bone's
 * pivot, so the `hips` part cannot reach below it).
 */
const LIMBS: RigData = {
  schemaVersion: 1,
  id: 'limbs',
  bones: [
    {
      id: 'pelvis',
      parent: 'hips',
      translation: { x: 0, y: 0 },
      rotation: 180,
      scale: { x: 1, y: 1 },
      length: 8,
    },
  ],
  slots: LIMB_BONES.map((bone, index) => ({
    id: bone,
    bone,
    drawOrder: index - LIMB_BONES.length,
    attachment: `${bone}-plain`,
  })),
  attachments: LIMB_BONES.map((slot) => ({ id: `${slot}-plain`, slot })),
  anchors: [],
};

/**
 * The full mannequin character definition: the simulation gameplay fixture plus the mannequin
 * rig with its drawn limbs (arms, hips and legs, so the figure stands on its origin and the staff
 * is held at the end of its right arm) and the clip data `CLIPS` is built from, in their
 * authored form. `loadCharacter` accepts it.
 */
export const MANNEQUIN_CHARACTER = {
  ...GAMEPLAY_CHARACTER,
  presentation: {
    rig: extendRig(MANNEQUIN_RIG, LIMBS),
    clips: {
      moves: MOVE_CLIPS,
      hitstun: { standing: HITSTUN_STANDING, crouching: HITSTUN_CROUCHING },
      blockstun: { standing: BLOCKSTUN_STANDING, crouching: BLOCKSTUN_CROUCHING },
      airStun: HITSTUN_AIR,
      landing: LANDING,
      falling: FALLING,
      down: KNOCKED_DOWN,
      wakeup: WAKE_UP,
      throws: THROW_CLIPS,
      thrown: THROWN,
      idle: defineClip('idle', 1, {}),
      walk: WALK_CYCLE,
      crouch: defineClip('crouch', 1, {
        bones: { root: { scale: [key(0, { x: 1, y: 0.6 })] } },
      }),
      air: RAISE_STAFF,
    },
  },
} as const satisfies FullCharacterDefinitionData;

const MANNEQUIN_LOADED = loadCharacter(MANNEQUIN_CHARACTER);

/**
 * `mountMatchStage` options for the placeholder match: the mannequin (`MANNEQUIN_CHARACTER`,
 * loaded) for both players. The arena manifest is the Studio fixture
 * (`apps/studio/public/fixtures`) and the mannequin's is `/content/character-mannequin/`, which
 * the page's own origin must serve.
 */
export const STAGE: MatchStageOptions = {
  viewport: CAMERA_CONFIG.viewport,
  arena: ARENA,
  arenaManifest: '/fixtures/arena/manifest.json',
  characters: [MANNEQUIN_LOADED, MANNEQUIN_LOADED],
  effects: { definitions: EFFECTS, mapping: EFFECT_MAPPING },
};

/** `createAudioPlayer` options for the placeholder tone cues; add `gestureTarget`. */
export function toneAudio(context: AudioContextLike) {
  return {
    context,
    cues: CUES,
    buffers: createToneBuffers(context),
  } satisfies Partial<AudioPlayerOptions>;
}

export {
  SECOND_CHARACTER,
  SECOND_FRAMES,
  SECOND_MOVES,
  SECOND_SCRIPT,
  TAIL_BONES,
} from './second-character';
