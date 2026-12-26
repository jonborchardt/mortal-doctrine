// The full character definition (the simulation base format plus its presentation part) and its
// loader: the runtime rig, clip table and own presentation of a definition, cross-checked. Pure:
// it draws nothing and uses no browser API.
import { clipDataSchema, loadClip, type Clip } from '@mortal-doctrine/animation';
import { AUDIO_BUSES, TONES, type CueDefinition } from '@mortal-doctrine/audio';
import {
  effectDefinitionSchema,
  type EffectDefinition,
  type EffectTarget,
} from '@mortal-doctrine/effects';
import { loadRig, rigDataSchema, type Rig } from '@mortal-doctrine/rig';
import {
  characterDefinitionSchema,
  parseCharacterDefinition,
  type CharacterGameplay,
  type InitialStateOptions,
} from '@mortal-doctrine/simulation';
import { z } from 'zod';
import {
  coverageProblems,
  type ClipTable,
  type MatchClip,
  type NeutralClips,
  type StanceClips,
} from './clip-table';

const stanceClipsSchema = z
  .strictObject({ standing: clipDataSchema, crouching: clipDataSchema })
  .readonly();
const clipsByMoveSchema = z.record(z.string(), clipDataSchema).readonly();
const neutralClipsSchema = z
  .strictObject({
    idle: clipDataSchema,
    walk: clipDataSchema,
    crouch: clipDataSchema,
    air: clipDataSchema,
  })
  .readonly();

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
    neutral: z
      .strictObject({
        state: z.string().min(1),
        values: z.record(z.string(), neutralClipsSchema).readonly(),
      })
      .readonly()
      .optional(),
    stateAttachment: z
      .strictObject({
        state: z.string().min(1),
        slot: z.string().min(1),
        values: z.record(z.string(), z.string().min(1)).readonly(),
      })
      .readonly()
      .optional(),
    attachmentsByMode: z
      .strictObject({
        state: z.string().min(1),
        values: z.record(z.string(), z.record(z.string(), z.string().min(1)).readonly()).readonly(),
      })
      .readonly()
      .optional(),
  } satisfies Record<keyof ClipTable, z.ZodType>)
  .readonly();

/** The event types a character can map to its own effects and cues. */
const PRESENTATION_EVENTS = ['hit', 'block', 'move-start', 'projectile-spawn'] as const;
type PresentationEvent = (typeof PRESENTATION_EVENTS)[number];

/** What one event shows and plays: an effect (with its offset, in sub-units) and a cue, by id. */
const targetSchema = z
  .strictObject({
    effect: z.string().min(1).optional(),
    offset: z.strictObject({ x: z.int(), y: z.int() }).readonly().optional(),
    cue: z.string().min(1).optional(),
  })
  .readonly();
const targetsSchema = z.partialRecord(z.enum(PRESENTATION_EVENTS), targetSchema).readonly();
/** A character's targets by event type. */
type PresentationTargets = z.infer<typeof targetsSchema>;

/**
 * The full character definition: the simulation base schema with `presentation` required: `rig`
 * and `clips` in their authored form (degrees) and, optionally, the character's own `effects`
 * and `cues` (ids `<character>/<name>`; a cue's `variations` are sound ids of the audio
 * package's `TONES`), the `mapping` of its events (and, under `moves`, of one move's events) to
 * them, under `projectiles` the manifest texture id a projectile-spawning move's projectile
 * is drawn with, and under `alternate` the colour (24-bit) each listed rig attachment's texture
 * is multiplied by when the character is player 2 of a mirror match. Strict at every level it
 * adds.
 */
export const fullCharacterDefinitionSchema = characterDefinitionSchema
  .unwrap()
  .extend({
    presentation: z
      .strictObject({
        rig: rigDataSchema,
        clips: clipsSchema,
        effects: z.array(effectDefinitionSchema).readonly().optional(),
        cues: z
          .array(
            z
              .strictObject({
                id: z.string().min(1),
                bus: z.enum(AUDIO_BUSES),
                variations: z.array(z.string().min(1)).min(1).readonly(),
              })
              .readonly(),
          )
          .readonly()
          .optional(),
        mapping: z
          .strictObject({
            events: targetsSchema.optional(),
            moves: z.record(z.string(), targetsSchema).readonly().optional(),
          })
          .readonly()
          .optional(),
        projectiles: z.record(z.string(), z.string().min(1)).readonly().optional(),
        alternate: z.record(z.string(), z.int().min(0).max(0xffffff)).readonly().optional(),
      })
      .readonly(),
  })
  .readonly();

/** What a character package writes. */
export type FullCharacterDefinitionData = z.input<typeof fullCharacterDefinitionSchema>;

/** A loaded character's own presentation: every part present, empty when not authored. */
export interface CharacterPresentation {
  readonly effects: readonly EffectDefinition[];
  /** The character's cues; no event type triggers them (`events` is empty), the mapping does. */
  readonly cues: readonly CueDefinition[];
  readonly mapping: {
    readonly events: PresentationTargets;
    /** Move id → that move's targets, which come before `events`. */
    readonly moves: Readonly<Record<string, PresentationTargets>>;
  };
  /** Projectile-spawning move id → the manifest texture id its projectile is drawn with. */
  readonly projectiles: Readonly<Record<string, string>>;
  /**
   * Rig attachment id → the 24-bit colour its texture is multiplied by when this character is
   * player 2 of a mirror match (`mountMatchStage`).
   */
  readonly alternate: Readonly<Record<string, number>>;
}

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
  /** The character's own effects, cues, event mapping and projectile textures. */
  readonly presentation: CharacterPresentation;
  /** `/content/character-<id>/manifest.json` (ADR 0008), derived from the definition's `id`. */
  readonly manifestUrl: string;
}

const message = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

/**
 * Loads a character definition: the gameplay parse (`parseCharacterDefinition`), the full
 * schema, `loadRig` and `loadClip` for every clip (the one degrees-to-radians conversion), then
 * the cross-checks: every clip's bone channels name bones of the rig, and `clipCoverage` reports
 * no gap for the definition's moves, and `clips.neutral` names a mode of the definition and
 * values of it, and `clips.stateAttachment` names a counter of the definition, values in its
 * range, a slot of the rig and attachments of that slot, and `clips.attachmentsByMode` names a
 * mode of the definition, values of it, slots of the rig and for each an attachment of that slot;
 * then the presentation data: own effect
 * and cue ids start with `<id>/` and are unique, a cue's variations are sounds of `TONES`, the
 * mapping names moves of the definition and effects and cues of its own, and `projectiles` names
 * moves that spawn a projectile, and `alternate` names attachments of the rig. Throws one error
 * listing every problem of the first stage that fails, each with its definition path
 * (`character.presentation.clips.moves.<moveId>: ...`).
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
  const optional = (key: MatchClip) => {
    const clip = authored[key];
    return clip ? { [key]: load(key, clip) } : {};
  };
  const stances = (kind: 'hitstun' | 'blockstun'): StanceClips => ({
    standing: load(`${kind}.standing`, authored[kind].standing),
    crouching: load(`${kind}.crouching`, authored[kind].crouching),
  });
  let clips: ClipTable = {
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
  if (authored.neutral) {
    const { state, values } = authored.neutral;
    const path = 'character.presentation.clips.neutral';
    const entry = gameplay.combat.state?.find((candidate) => candidate.id === state);
    if (!entry) problems.push(`${path}.state: unknown state "${state}"`);
    else if (entry.kind !== 'mode') {
      problems.push(`${path}.state: state "${state}" is a counter, not a mode`);
    }
    const loaded = Object.entries(values).map(([value, set]): [string, NeutralClips] => {
      if (entry?.kind === 'mode' && !entry.values.includes(value)) {
        problems.push(`${path}.values.${value}: unknown value "${value}"`);
      }
      const clip = (key: keyof NeutralClips) => load(`neutral.values.${value}.${key}`, set[key]);
      return [
        value,
        { idle: clip('idle'), walk: clip('walk'), crouch: clip('crouch'), air: clip('air') },
      ];
    });
    clips = { ...clips, neutral: { state, values: Object.fromEntries(loaded) } };
  }
  if (authored.stateAttachment) {
    const { state, slot, values } = authored.stateAttachment;
    const path = 'character.presentation.clips.stateAttachment';
    const entry = gameplay.combat.state?.find((candidate) => candidate.id === state);
    if (!entry) problems.push(`${path}.state: unknown state "${state}"`);
    else if (entry.kind !== 'counter') {
      problems.push(`${path}.state: state "${state}" is a mode, not a counter`);
    }
    if (!presentation.rig.slots.some((candidate) => candidate.id === slot)) {
      problems.push(`${path}.slot: unknown slot "${slot}"`);
    }
    for (const [value, attachment] of Object.entries(values)) {
      // Canonical decimal only ("1", not "01" or "1.0"): `poseFor` looks up `String(value)`.
      if (
        entry?.kind === 'counter' &&
        !(/^(0|-?[1-9]\d*)$/.test(value) && +value >= entry.min && +value <= entry.max)
      ) {
        problems.push(
          `${path}.values.${value}: "${value}" is not an integer from ${entry.min} to ${entry.max}`,
        );
      }
      const owner = presentation.rig.attachments.find(({ id }) => id === attachment)?.slot;
      if (owner === undefined) {
        problems.push(`${path}.values.${value}: unknown attachment "${attachment}"`);
      } else if (owner !== slot) {
        problems.push(
          `${path}.values.${value}: attachment "${attachment}" belongs to slot "${owner}"`,
        );
      }
    }
    clips = { ...clips, stateAttachment: authored.stateAttachment };
  }
  if (authored.attachmentsByMode) {
    const { state, values } = authored.attachmentsByMode;
    const path = 'character.presentation.clips.attachmentsByMode';
    const entry = gameplay.combat.state?.find((candidate) => candidate.id === state);
    if (!entry) problems.push(`${path}.state: unknown state "${state}"`);
    else if (entry.kind !== 'mode') {
      problems.push(`${path}.state: state "${state}" is a counter, not a mode`);
    }
    for (const [value, slots] of Object.entries(values)) {
      if (entry?.kind === 'mode' && !entry.values.includes(value)) {
        problems.push(`${path}.values.${value}: unknown value "${value}"`);
      }
      for (const [slot, attachment] of Object.entries(slots)) {
        const where = `${path}.values.${value}.${slot}`;
        const owner = presentation.rig.attachments.find(({ id }) => id === attachment)?.slot;
        if (!presentation.rig.slots.some((candidate) => candidate.id === slot)) {
          problems.push(`${where}: unknown slot "${slot}"`);
        } else if (owner === undefined) {
          problems.push(`${where}: unknown attachment "${attachment}"`);
        } else if (owner !== slot) {
          problems.push(`${where}: attachment "${attachment}" belongs to slot "${owner}"`);
        }
      }
    }
    clips = { ...clips, attachmentsByMode: authored.attachmentsByMode };
  }

  for (const { key, problem } of coverageProblems(gameplay.combat.moves, clips)) {
    problems.push(`character.presentation.clips.${key}: ${problem}`);
  }

  const at = 'character.presentation';
  const effects = presentation.effects ?? [];
  const cues = (presentation.cues ?? []).map((cue): CueDefinition => ({
    ...cue,
    variations: [...cue.variations],
    events: [],
  }));
  const mapping = {
    events: presentation.mapping?.events ?? {},
    moves: presentation.mapping?.moves ?? {},
  };
  const projectiles = presentation.projectiles ?? {};
  const alternate = presentation.alternate ?? {};
  const own = (kind: 'effect' | 'cue', list: readonly { readonly id: string }[]): Set<string> => {
    const ids = new Set<string>();
    list.forEach((entry, index) => {
      const path = `${at}.${kind}s.${index}.id`;
      if (!OWN_ID.test(entry.id) || !entry.id.startsWith(`${id}/`)) {
        problems.push(`${path}: ${kind} id "${entry.id}" must be "${id}/<name>" in kebab-case`);
      }
      if (ids.has(entry.id)) problems.push(`${path}: duplicate ${kind} id "${entry.id}"`);
      ids.add(entry.id);
    });
    return ids;
  };
  const known = { effect: own('effect', effects), cue: own('cue', cues) };
  cues.forEach((cue, index) =>
    cue.variations.forEach((sound, variation) => {
      if (!Object.hasOwn(TONES, sound)) {
        problems.push(`${at}.cues.${index}.variations.${variation}: unknown sound "${sound}"`);
      }
    }),
  );
  const checkTargets = (path: string, targets: PresentationTargets) => {
    for (const [type, target] of Object.entries(targets)) {
      for (const kind of ['effect', 'cue'] as const) {
        const named = target[kind];
        if (named !== undefined && !known[kind].has(named)) {
          problems.push(`${path}.${type}.${kind}: unknown ${kind} "${named}"`);
        }
      }
    }
  };
  const moves = new Map(gameplay.combat.moves.map((move) => [move.id, move]));
  checkTargets(`${at}.mapping.events`, mapping.events);
  for (const [move, targets] of Object.entries(mapping.moves)) {
    const path = `${at}.mapping.moves.${move}`;
    if (!moves.has(move)) problems.push(`${path}: unknown move "${move}"`);
    checkTargets(path, targets);
  }
  for (const move of Object.keys(projectiles)) {
    const data = moves.get(move);
    if (!data) problems.push(`${at}.projectiles.${move}: unknown move "${move}"`);
    else if (!data.projectile) {
      problems.push(`${at}.projectiles.${move}: move "${move}" spawns no projectile`);
    }
  }

  const attachments = new Set(presentation.rig.attachments.map((attachment) => attachment.id));
  for (const attachment of Object.keys(alternate)) {
    if (!attachments.has(attachment)) {
      problems.push(`${at}.alternate.${attachment}: unknown attachment "${attachment}"`);
    }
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
    presentation: { effects, cues, mapping, projectiles, alternate },
    manifestUrl: `/content/character-${id}/manifest.json`,
  };
}

/** `<owner>/<name>`, both kebab-case: the form of an effect id, used for cue ids too. */
const OWN_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * What `character` itself maps an event of `type` (of its move `move`, when the event has one)
 * to: the move's entry first, then the character's entry for the type, each of `effect` and
 * `cue` on its own. A part it maps nowhere is absent: the core defaults apply.
 */
export function ownPresentation(
  character: LoadedCharacter,
  type: string,
  move?: string,
): { readonly effect?: EffectTarget; readonly cue?: string } {
  const { events, moves } = character.presentation.mapping;
  if (!(PRESENTATION_EVENTS as readonly string[]).includes(type)) return {};
  const event = type as PresentationEvent;
  const layers = [
    move !== undefined && Object.hasOwn(moves, move) ? moves[move]?.[event] : undefined,
    events[event],
  ];
  const effect = layers.find((layer) => layer?.effect !== undefined);
  const cue = layers.find((layer) => layer?.cue !== undefined)?.cue;
  return {
    ...(effect?.effect !== undefined && {
      effect: { effect: effect.effect, ...(effect.offset && { offset: effect.offset }) },
    }),
    ...(cue !== undefined && { cue }),
  };
}

/**
 * Checks a loaded character against its parsed asset manifest (`parseTextureManifest`'s record):
 * every rig attachment needs a texture of its id, and every projectile texture must be in the
 * manifest. Throws naming each attachment without one and each missing projectile texture.
 */
export function checkCharacterTextures(
  character: LoadedCharacter,
  textures: Readonly<Record<string, string>>,
): void {
  const problems = [
    ...character.rig.attachments
      .filter(({ id }) => !Object.hasOwn(textures, id))
      .map(({ id }) => `rig attachment "${id}" has no texture "${id}"`),
    ...Object.entries(character.presentation.projectiles)
      .filter(([, id]) => !Object.hasOwn(textures, id))
      .map(([move, id]) => `projectile of move "${move}" has no texture "${id}"`),
  ];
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
