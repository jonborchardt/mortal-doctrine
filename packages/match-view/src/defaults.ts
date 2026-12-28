// The match's production defaults: the core effects and cues every fighter falls back to, the
// camera framing, the stage viewport and the seed. The game builds its match from these; the
// arena and the characters come from their content packages.
import {
  CORE_CUES,
  createToneBuffers,
  type AudioContextLike,
  type AudioPlayerOptions,
  type CueDefinition,
} from '@mortal-doctrine/audio';
import type { CameraConfig } from '@mortal-doctrine/camera';
import {
  CORE_EFFECTS,
  CORE_MAPPING,
  type EffectDefinition,
  type EffectMapping,
} from '@mortal-doctrine/effects';
import type { LoadedCharacter } from './character';
import { matchCues } from './presentation';
import type { MatchStageOptions } from './stage';

/** The seed a match starts from. */
export const SEED = 1_180_199;

/**
 * The core effects: the effects package's plus an orange particle spark for a hit, a pale blue
 * flash for a block, a red burst for a KO and a large gold flash for a round's start.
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
 * The audio package's core cues plus a low thump for a hit, a short high clack for a block, a
 * long low boom for a KO and a bell for a round's start.
 */
export const CUES: readonly CueDefinition[] = [
  ...CORE_CUES,
  { id: 'hit', bus: 'sfx', variations: ['hit-thump'], events: ['hit'] },
  { id: 'block', bus: 'sfx', variations: ['block-clack'], events: ['block'] },
  { id: 'ko', bus: 'sfx', variations: ['ko-boom'], events: ['ko'] },
  { id: 'round-start', bus: 'sfx', variations: ['round-bell'], events: ['round-start'] },
];

/**
 * The camera configuration without `bounds`, which are an arena's (`arena.visualBounds`): the
 * caller adds them. A 960×540 viewport; visible width 48000 (2 px per world unit) to 104000
 * sub-units. The headroom covers the airborne mannequin pose: the raised hand (`grip-right`) is
 * 199 world units above the feet (`characters/mannequin/tests/headroom.test.ts`) and the 56-unit
 * staff sprite, held 45° from upright, ends about 238 above them. On the ground it also keeps
 * the standing and neutral poses of the fighters and the Bishop's `hoist` (about 240 units)
 * below the HUD's meter and state rows, which end at screen y 80 (#677): a grounded top `T`
 * clears them while `T ≤ headroom × 380 / 460`. At the closest zoom every grounded top up to
 * about 249 world units is drawn below the HUD bars band's bottom at y 66 px (the health bars and
 * the first two rows under them, `hud.ts`; ticket 0646). It stays below 29833, above which the
 * view no longer widens for a jump's 20000 apex under `maxVisibleWidth`. Measured by the Bishop's,
 * the Dervish's and the mannequin's `tests/headroom.test.ts`. In the air the tops stay inside the
 * viewport, but near a jump's apex a raised staff, pole or hat may be drawn under the HUD bars,
 * which draw over the stage: that is deliberate (ticket 0646), because keeping it clear would
 * need a view wider than the arena (the apex fit is already about 102470 of the 104000 maximum
 * width). `land` and `wall-contact` shake; a hit shakes harder and longer than a block, and both
 * are shorter than a landing.
 * The camera package's `FIXTURE_CAMERA_CONFIG` (its `testing` entry) is a separate copy on
 * purpose: production code imports no `testing` entry.
 */
export const CAMERA_DEFAULTS: Omit<CameraConfig, 'bounds'> = {
  viewport: { width: 960, height: 540 },
  minVisibleWidth: 48_000,
  maxVisibleWidth: 104_000,
  margin: 8000,
  headroom: 29100,
  groundMargin: 80,
  smoothing: 0.15,
  shake: {
    land: { amplitude: 12, frames: 12 },
    'wall-contact': { amplitude: 6, frames: 8 },
    hit: { amplitude: 9, frames: 8 },
    block: { amplitude: 3, frames: 5 },
  },
};

/** `mountMatchStage` options without the arena, its manifest and the characters. */
export const STAGE_DEFAULTS = {
  viewport: CAMERA_DEFAULTS.viewport,
  effects: { definitions: EFFECTS, mapping: EFFECT_MAPPING },
} as const satisfies Pick<MatchStageOptions, 'viewport' | 'effects'>;

/**
 * `createAudioPlayer` options for the synthesized tone cues; add `gestureTarget`. With
 * `characters` (player 0, player 1), their own cues too: an event plays its owner's cue when the
 * owner maps one, else the core cue of its type.
 */
export function toneAudio(
  context: AudioContextLike,
  characters?: readonly [LoadedCharacter, LoadedCharacter],
) {
  return {
    context,
    ...(characters ? matchCues(CUES, characters) : { cues: CUES }),
    buffers: createToneBuffers(context),
  } satisfies Partial<AudioPlayerOptions>;
}
