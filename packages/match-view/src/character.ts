// The full character definition (the simulation base format plus its presentation part) and its
// loader: the runtime rig and clip table of a definition, cross-checked. Pure: no Pixi, no
// browser APIs.
import { clipDataSchema, loadClip, type Clip } from '@mortal-doctrine/animation';
import { loadRig, rigDataSchema, type Rig } from '@mortal-doctrine/rig';
import {
  characterDefinitionSchema,
  parseCharacterDefinition,
  type CharacterGameplay,
  type InitialStateOptions,
} from '@mortal-doctrine/simulation';
import { z } from 'zod';
import { clipCoverage, type ClipTable, type StanceClips } from './clip-table';

const stanceClipsSchema = z
  .strictObject({ standing: clipDataSchema, crouching: clipDataSchema })
  .readonly();
const clipsByMoveSchema = z.record(z.string(), clipDataSchema).readonly();

/** Authored clips, inline, under exactly the keys of `ClipTable`; the two maps are records. */
const clipsSchema = z
  .strictObject({
    moves: clipsByMoveSchema,
    hitstun: stanceClipsSchema,
    blockstun: stanceClipsSchema,
    airStun: clipDataSchema,
    landing: clipDataSchema,
    falling: clipDataSchema,
    down: clipDataSchema,
    wakeup: clipDataSchema,
    throws: clipsByMoveSchema,
    thrown: clipDataSchema,
    idle: clipDataSchema,
    walk: clipDataSchema,
    crouch: clipDataSchema,
    air: clipDataSchema,
    intro: clipDataSchema.optional(),
    win: clipDataSchema.optional(),
    timeOutLoss: clipDataSchema.optional(),
    ko: clipDataSchema.optional(),
  } satisfies Record<keyof ClipTable, z.ZodType>)
  .readonly();

/**
 * The full character definition: the simulation base schema with `presentation` required as
 * `{ rig, clips }`, both in their authored form (degrees). Strict at every level it adds.
 */
export const fullCharacterDefinitionSchema = characterDefinitionSchema
  .unwrap()
  .extend({
    presentation: z.strictObject({ rig: rigDataSchema, clips: clipsSchema }).readonly(),
  })
  .readonly();

/** What a character package writes. */
export type FullCharacterDefinitionData = z.input<typeof fullCharacterDefinitionSchema>;

/** What `loadCharacter` returns: the runtime values a match is built from. */
export interface LoadedCharacter {
  /** The definition's `id`. */
  readonly id: string;
  /** The definition's display `name` (the HUD's, `createHud`'s `names`). */
  readonly name: string;
  /** The parsed gameplay part, for `createInitialState` options. */
  readonly gameplay: CharacterGameplay;
  /** The runtime rig (radians), drawn by `mountMatchStage` (`characters`). */
  readonly rig: Rig;
  /** The runtime clips (radians), for `poseFor`. */
  readonly clips: ClipTable;
  /** `/content/character-<id>/manifest.json` (ADR 0008), derived from the definition's `id`. */
  readonly manifestUrl: string;
}

const message = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

/**
 * Loads a character definition: the gameplay parse (`parseCharacterDefinition`), the full
 * schema, `loadRig` and `loadClip` for every clip (the one degrees-to-radians conversion), then
 * the cross-checks: every clip's bone channels name bones of the rig, and `clipCoverage` reports
 * no gap for the definition's moves. Throws one error listing every problem of the first stage
 * that fails, each with its definition path (`character.presentation.clips.moves.<moveId>: ...`).
 */
export function loadCharacter(data: unknown): LoadedCharacter {
  parseCharacterDefinition(data);
  const result = fullCharacterDefinitionSchema.safeParse(data);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `${['character', ...issue.path.map(String)].join('.')}: ${issue.message}`,
    );
    throw new Error(`Invalid character definition: ${problems.join('; ')}`);
  }
  const { id, name, gameplay, presentation } = result.data;
  const problems: string[] = [];

  let rig: Rig | undefined;
  try {
    rig = loadRig(presentation.rig);
  } catch (cause) {
    problems.push(`character.presentation.rig: ${message(cause)}`);
  }
  const bones = new Set(presentation.rig.bones.map((bone) => bone.id));

  const authored = presentation.clips;
  const load = (key: string, clip: (typeof authored)['idle']): Clip => {
    const path = `character.presentation.clips.${key}`;
    for (const bone of Object.keys(clip.bones)) {
      if (!bones.has(bone)) {
        problems.push(`${path}.bones.${bone}: unknown bone "${bone}" in clip "${clip.id}"`);
      }
    }
    try {
      return loadClip(clip);
    } catch (cause) {
      problems.push(`${path}: ${message(cause)}`);
      // Never returned to the caller: a problem makes `loadCharacter` throw.
      return clip;
    }
  };
  const byMove = (kind: 'moves' | 'throws'): Map<string, Clip> =>
    new Map(
      Object.entries(authored[kind]).map(([move, clip]) => [move, load(`${kind}.${move}`, clip)]),
    );
  const optional = (key: 'intro' | 'win' | 'timeOutLoss' | 'ko') => {
    const clip = authored[key];
    return clip ? { [key]: load(key, clip) } : {};
  };
  const stances = (kind: 'hitstun' | 'blockstun'): StanceClips => ({
    standing: load(`${kind}.standing`, authored[kind].standing),
    crouching: load(`${kind}.crouching`, authored[kind].crouching),
  });
  const clips: ClipTable = {
    moves: byMove('moves'),
    hitstun: stances('hitstun'),
    blockstun: stances('blockstun'),
    airStun: load('airStun', authored.airStun),
    landing: load('landing', authored.landing),
    falling: load('falling', authored.falling),
    down: load('down', authored.down),
    wakeup: load('wakeup', authored.wakeup),
    throws: byMove('throws'),
    thrown: load('thrown', authored.thrown),
    idle: load('idle', authored.idle),
    walk: load('walk', authored.walk),
    crouch: load('crouch', authored.crouch),
    air: load('air', authored.air),
    ...optional('intro'),
    ...optional('win'),
    ...optional('timeOutLoss'),
    ...optional('ko'),
  };

  for (const problem of clipCoverage(gameplay.combat.moves, clips)) {
    // `clipCoverage` names the match clip, or the move: its two throw-sequence messages start
    // "No throw clip" and "Throw clip".
    const key = /^No match clip "(.+)"$/.exec(problem)?.[1];
    const move = /for move "(.+?)"/.exec(problem)?.[1];
    const kind = /^(No throw|Throw) clip/.test(problem) ? 'throws' : 'moves';
    problems.push(`character.presentation.clips.${key ?? `${kind}.${move}`}: ${problem}`);
  }

  if (!rig || problems.length > 0) {
    throw new Error(`Invalid character definition: ${problems.join('; ')}`);
  }
  return {
    id,
    name,
    gameplay,
    rig,
    clips,
    manifestUrl: `/content/character-${id}/manifest.json`,
  };
}

/**
 * Checks a loaded character against its parsed asset manifest (`parseTextureManifest`'s record):
 * every rig attachment needs a texture of its id. Throws naming each attachment without one.
 */
export function checkCharacterTextures(
  character: LoadedCharacter,
  textures: Readonly<Record<string, string>>,
): void {
  const problems = character.rig.attachments
    .filter(({ id }) => !Object.hasOwn(textures, id))
    .map(({ id }) => `rig attachment "${id}" has no texture "${id}"`);
  if (problems.length > 0) {
    throw new Error(
      `Invalid character textures (${character.manifestUrl}): ${problems.join('; ')}`,
    );
  }
}

/**
 * `createInitialState` options for a match of two loaded characters (player 0, player 1): each
 * fighter's movement and combat data, and the one command list the simulation keeps for both
 * players: player 0's commands in order, then player 1's commands whose id player 0 lacks, in
 * player 1's order. Throws when both define one command id differently, naming both characters.
 */
export function sessionOptions(characters: readonly [LoadedCharacter, LoadedCharacter]) {
  const [{ id: oneId, gameplay: one }, { id: twoId, gameplay: two }] = characters;
  const byId = new Map(one.commands.map((command) => [command.id, command]));
  const commands = [...one.commands];
  for (const command of two.commands) {
    // Parsed Zod output has a deterministic key order, so its JSON compares definitions.
    const own = byId.get(command.id);
    if (own === undefined) {
      commands.push(command);
    } else if (JSON.stringify(own) !== JSON.stringify(command)) {
      throw new Error(
        `sessionOptions: characters "${oneId}" and "${twoId}" define command "${command.id}" differently`,
      );
    }
  }
  return {
    commands,
    movement: [one.movement, two.movement],
    combat: [one.combat, two.combat],
  } as const satisfies InitialStateOptions;
}
