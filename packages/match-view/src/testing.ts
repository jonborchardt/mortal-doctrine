// Public test fixtures (`@mortal-doctrine/match-view/testing`): the placeholder match, built
// from the other packages' fixtures and the production defaults (`./defaults`). For tests and
// labs; production code must not import this entry point.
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
import { createCamera, type CameraConfig } from '@mortal-doctrine/camera';
import { moveFrames } from '@mortal-doctrine/combat';
import type { View } from '@mortal-doctrine/renderer';
import { MANNEQUIN_RIG } from '@mortal-doctrine/rig/testing';
import {
  createInitialState,
  type InitialStateOptions,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { GAMEPLAY_CHARACTER } from '@mortal-doctrine/simulation/testing';
import { loadCharacter, type FullCharacterDefinitionData } from './character';
import { clipFor, poseFor } from './clip-table';
import { CAMERA_DEFAULTS, SEED, STAGE_DEFAULTS } from './defaults';
import type { ClipTable, MatchStageOptions, PresenterOptions } from './index';

export { CUES, EFFECT_MAPPING, EFFECTS, SEED, toneAudio } from './defaults';
export { hudRowsBottom } from './hud';

const { gameplay } = GAMEPLAY_CHARACTER;

/**
 * The fixture every placeholder match starts from: both fighters are the simulation fixture
 * `GAMEPLAY_CHARACTER`, a small placeholder fighter, on the production `SEED`.
 */
export const SESSION_OPTIONS = {
  seed: SEED,
  commands: gameplay.commands,
  combat: [gameplay.combat, gameplay.combat],
} as const satisfies InitialStateOptions;

export const ARENA = parseArena(PLACEHOLDER_ARENA);
/** The production camera defaults over the placeholder arena's visual bounds. */
export const CAMERA_CONFIG: CameraConfig = { ...CAMERA_DEFAULTS, bounds: ARENA.visualBounds };

/**
 * The closest framing `CAMERA_CONFIG` gives, as the production camera draws it: its view of the
 * placeholder match's first frame with both fighters standing at x 0 on the ground. The x origin
 * is arbitrary; tests read its scale and ground line.
 */
export const CLOSEST_VIEW: View = (() => {
  const initial = createInitialState(SESSION_OPTIONS);
  const [first, second] = initial.fighters;
  return createCamera(CAMERA_CONFIG).update({
    ...initial,
    fighters: [
      { ...first, x: 0, y: 0 },
      { ...second, x: 0, y: 0 },
    ],
  }).view;
})();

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
 * `mountMatchStage` options for the placeholder match: the production `STAGE_DEFAULTS` (viewport
 * and effects) plus the arena and its manifest (the Studio fixture,
 * `apps/studio/public/fixtures`). `characters` is `PLACEHOLDER_CHARACTER` loaded, for both
 * players, which has no assets: the apps and labs replace it with their character packages'
 * (`{ ...STAGE, characters }`).
 */
export const STAGE: MatchStageOptions = {
  ...STAGE_DEFAULTS,
  arena: ARENA,
  arenaManifest: '/fixtures/arena/manifest.json',
  characters: [PLACEHOLDER_LOADED, PLACEHOLDER_LOADED],
};

export {
  SECOND_CHARACTER,
  SECOND_FRAMES,
  SECOND_MOVES,
  SECOND_SCRIPT,
  TAIL_BONES,
} from './second-character';
