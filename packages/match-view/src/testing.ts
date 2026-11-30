// Public test fixtures (`@mortal-doctrine/match-view/testing`): the placeholder match, built
// from the other packages' fixtures. For tests and labs. `apps/game` imports it too until
// content packages exist (see `docs/testing.md`); no other production code may.
import {
  defineClip,
  key,
  loadClip,
  sample,
  type AnimatedPose,
  type Clip,
} from '@mortal-doctrine/animation';
import {
  BLOCKSTUN_CROUCHING,
  BLOCKSTUN_STANDING,
  HITSTUN_AIR,
  HITSTUN_CROUCHING,
  HITSTUN_STANDING,
  LANDING,
  MOVE_CLIPS,
  RAISE_STAFF,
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
import type { FighterState } from '@mortal-doctrine/movement';
import { extendRig, loadRig, type RigData } from '@mortal-doctrine/rig';
import { MANNEQUIN_RIG } from '@mortal-doctrine/rig/testing';
import {
  createInitialState,
  type InitialStateOptions,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import type { MatchStageOptions, PresenterOptions } from './index';

/** The fixture every placeholder match starts from: both fighters carry the fixture move set. */
export const SEED = 1_180_199;
export const SESSION_OPTIONS = {
  seed: SEED,
  commands: [...GENERIC_COMMANDS, ...MOVE_SET_COMMANDS],
  combat: [MOVE_SET_COMBAT_DATA, MOVE_SET_COMBAT_DATA],
} as const satisfies InitialStateOptions;

const PLAYGROUND_COMBAT_DATA = { ...MOVE_SET_COMBAT_DATA, refillOnComboEnd: true };
/**
 * `SESSION_OPTIONS` for free play (`apps/game`, the Combat Sandbox): each fighter's health
 * refills when a combo against it ends, so play never stops.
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

const WALK = loadClip(WALK_CYCLE);
const AIR = loadClip(RAISE_STAFF);
const IDLE = loadClip(defineClip('idle', 1, {}));
const CROUCH = loadClip(
  defineClip('crouch', 1, { bones: { root: { scale: [key(0, { x: 1, y: 0.6 })] } } }),
);
const MOVES = new Map(Object.entries(MOVE_CLIPS).map(([id, data]) => [id, loadClip(data)]));
const STUNS = {
  hitstun: { standing: loadClip(HITSTUN_STANDING), crouching: loadClip(HITSTUN_CROUCHING) },
  blockstun: { standing: loadClip(BLOCKSTUN_STANDING), crouching: loadClip(BLOCKSTUN_CROUCHING) },
};
const HIT_IN_AIR = loadClip(HITSTUN_AIR);
const LAND = loadClip(LANDING);

type FighterActivity = 'idle' | 'walk' | 'crouch' | 'air';

export function fighterActivity(fighter: FighterState): FighterActivity {
  if (!fighter.grounded) return 'air';
  if (fighter.crouching) return 'crouch';
  return fighter.vx === 0 ? 'idle' : 'walk';
}

/**
 * The clip fighter `player` is shown in and the clip frame it is sampled at. A function of the
 * snapshot only, not an animation state machine:
 *
 * - in a move, the move's clip (`MOVE_CLIPS`, by move id) at the action's own `frame`;
 * - stunned, the stun's clip at `duration - frames left` (hitstun and blockstun by stance, the
 *   landing, or the one held pose of an air stun);
 * - neutral, the movement state: the walk cycle on the simulation frame, the raised staff in the
 *   air, the crouch or the idle pose.
 *
 * Neither a move frame nor a stun count changes during hitstop, and the walk cycle is held on
 * frame 0 then, so the pose holds for as long as the simulation is frozen. Throws for a move
 * without a clip.
 */
export function fighterClip(
  state: SimulationState,
  player: 0 | 1,
): { readonly clip: Clip; readonly frame: number } {
  const fighter = state.fighters[player];
  const { action, hitstop } = state.combat[player];
  if (action.kind === 'move') {
    const clip = MOVES.get(action.move);
    if (!clip) throw new Error(`No clip for move "${action.move}"`);
    return { clip, frame: action.frame };
  }
  if (action.kind === 'stun') {
    if (action.stun === 'air') return { clip: HIT_IN_AIR, frame: 0 };
    const clip =
      action.stun === 'landing'
        ? LAND
        : STUNS[action.stun][fighter.crouching ? 'crouching' : 'standing'];
    return { clip, frame: Math.max(0, clip.duration - action.frames) };
  }
  switch (fighterActivity(fighter)) {
    case 'walk':
      return { clip: WALK, frame: hitstop > 0 ? 0 : state.frame % WALK.duration };
    case 'air':
      return { clip: AIR, frame: AIR.duration };
    case 'crouch':
      return { clip: CROUCH, frame: 0 };
    case 'idle':
      return { clip: IDLE, frame: 0 };
  }
}

/** The pose of fighter `player` in a snapshot: `fighterClip` sampled. */
export function fighterPose(state: SimulationState, player: 0 | 1): AnimatedPose {
  const { clip, frame } = fighterClip(state, player);
  return sample(clip, frame);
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
  'hips',
];

/**
 * The mannequin's drawn limbs: one slot each on its arms, hips, thighs and shins, behind the
 * body. Without them the staff floats at the hand and the lowest drawn part is the spine, 110
 * world units above the feet.
 */
const LIMBS: RigData = {
  schemaVersion: 1,
  id: 'limbs',
  bones: [],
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
 * `mountMatchStage` options for the placeholder match. The manifests are the Studio fixtures
 * (`apps/studio/public/fixtures`), which the page's own origin must serve. The rig is the
 * mannequin plus its drawn limbs (arms, hips and legs), so the figure stands on its origin and
 * the staff is held at the end of its right arm.
 */
export const STAGE: MatchStageOptions = {
  viewport: CAMERA_CONFIG.viewport,
  arena: ARENA,
  arenaManifest: '/fixtures/arena/manifest.json',
  rig: loadRig(extendRig(MANNEQUIN_RIG, LIMBS)),
  skeletonManifest: '/fixtures/skeleton/manifest.json',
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
