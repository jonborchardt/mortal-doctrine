import {
  DEFAULT_FIGHTER_COMBAT_DATA,
  fighterCombatDataSchema,
  unknownMoveCommands,
} from '@mortal-doctrine/combat';
import { commandListSchema, requiredHistory } from '@mortal-doctrine/commands';
import {
  arenaRulesSchema,
  DEFAULT_ARENA_RULES,
  DEFAULT_MOVEMENT_PARAMETERS,
  movementParametersSchema,
} from '@mortal-doctrine/movement';
import { frameInputsSchema } from '@mortal-doctrine/sim-core';
import {
  characterDefinitionSchema,
  createInitialState,
  matchRulesSchema,
  MAX_HISTORY_CAPACITY,
} from '@mortal-doctrine/simulation';
import { z } from 'zod';

export const REPLAY_VERSION = 1;

const hashSchema = z.string().regex(/^[0-9a-f]{8}$/, 'expected 8 lowercase hex digits');

const checksumSchema = z
  .object({
    /** The state before tick `frame` runs, i.e. after `inputs[0..frame)`. */
    frame: z.int().min(0),
    stateHash: hashSchema,
    inputsHash: hashSchema,
  })
  .readonly();

/** Movement parameters for player 0 and player 1. */
export const movementPairSchema = z
  .tuple([movementParametersSchema, movementParametersSchema])
  .readonly();

export const DEFAULT_MOVEMENT_PAIR = [
  DEFAULT_MOVEMENT_PARAMETERS,
  DEFAULT_MOVEMENT_PARAMETERS,
] as const;

/** Combat data for player 0 and player 1. */
export const combatPairSchema = z
  .tuple([fighterCombatDataSchema, fighterCombatDataSchema])
  .readonly();

export const DEFAULT_COMBAT_PAIR = [
  DEFAULT_FIGHTER_COMBAT_DATA,
  DEFAULT_FIGHTER_COMBAT_DATA,
] as const;

const characterIdSchema = characterDefinitionSchema.unwrap().shape.id;
/**
 * Player 0's and player 1's character ids, under the character definition's id rule. Optional:
 * the options carry all the gameplay data; the ids only tell a presenter what to draw.
 */
export const replayCharactersSchema = z.tuple([characterIdSchema, characterIdSchema]).readonly();

export const replaySchema = z
  .object({
    replayVersion: z.literal(REPLAY_VERSION),
    /** `createInitialState` options, always explicit when recorded. */
    options: z
      .object({
        seed: z.int().min(0).max(0xffff_ffff),
        historyCapacity: z.int().min(1).max(MAX_HISTORY_CAPACITY),
        /** Missing on import (replays exported before commands were recorded) reads as none. */
        commands: commandListSchema.default([]),
        /** Missing on import (replays exported before they were recorded) read as the defaults. */
        movement: movementPairSchema.default(DEFAULT_MOVEMENT_PAIR),
        arena: arenaRulesSchema.default(DEFAULT_ARENA_RULES),
        combat: combatPairSchema.default(DEFAULT_COMBAT_PAIR),
        /** Match rules, present only for a session recorded with them; absent: free play. */
        match: matchRulesSchema.optional(),
      })
      .readonly(),
    characters: replayCharactersSchema.optional(),
    checksumInterval: z.int().min(1),
    /** The complete input stream: `inputs[f]` is what tick `f` was stepped with. */
    inputs: z.array(frameInputsSchema).readonly(),
    checksums: z.array(checksumSchema).readonly(),
  })
  .superRefine((replay, ctx) => {
    const { checksums, inputs, options } = replay;
    let commandsFit = true;
    options.commands.forEach((definition, index) => {
      const needed = requiredHistory(definition);
      if (needed > options.historyCapacity) {
        commandsFit = false;
        ctx.addIssue({
          code: 'custom',
          path: ['options', 'commands', index],
          message: `needs ${needed} history frames, more than historyCapacity ${options.historyCapacity}`,
        });
      }
    });
    // The combat rule the state schema also applies; reported here so that it is never blamed
    // on the arena below.
    const unknown = unknownMoveCommands(
      options.combat,
      options.commands.map((definition) => definition.id),
    );
    for (const { player, move, command } of unknown) {
      ctx.addIssue({
        code: 'custom',
        path: ['options', 'combat', player, 'moves', move, 'command'],
        message: `unknown command "${command}"`,
      });
    }
    if (commandsFit && unknown.length === 0) {
      // Every field is valid on its own here, the commands fit the history and every move names
      // a defined command, so what `createInitialState` still rejects is an arena that does not
      // fit the fighters' pushboxes. The simulation's own validation is reused rather than copied.
      try {
        createInitialState(options);
      } catch (cause) {
        ctx.addIssue({
          code: 'custom',
          path: ['options', 'arena'],
          message: cause instanceof Error ? cause.message : String(cause),
        });
      }
    }
    const issue = (index: number, message: string) =>
      ctx.addIssue({ code: 'custom', path: ['checksums', index, 'frame'], message });
    checksums.forEach(({ frame }, index) => {
      if (frame > inputs.length) {
        issue(index, `frame ${frame} is outside 0..${inputs.length}`);
      }
      const previous = checksums[index - 1];
      if (previous && frame <= previous.frame) {
        issue(index, `frame ${frame} does not ascend from ${previous.frame}`);
      }
    });
    const last = checksums.at(-1);
    if (!last) {
      ctx.addIssue({ code: 'custom', path: ['checksums'], message: 'needs at least one checksum' });
    } else if (last.frame !== inputs.length) {
      issue(
        checksums.length - 1,
        `last checksum frame ${last.frame} must equal the input count ${inputs.length}`,
      );
    }
  })
  .readonly();

export type Replay = z.infer<typeof replaySchema>;
export type ReplayChecksum = z.infer<typeof checksumSchema>;

export function serializeReplay(replay: Replay): string {
  return JSON.stringify(replay);
}

/**
 * Parses and validates replay JSON. Throws on text that is not JSON, on an unknown
 * `replayVersion` (naming found and supported) and on schema failures (naming the failing path).
 */
export function deserializeReplay(json: string): Replay {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (cause) {
    throw new Error(`Replay is not valid JSON: ${String(cause)}`, { cause });
  }
  const envelope: object = typeof parsed === 'object' && parsed !== null ? parsed : {};
  const version: unknown = 'replayVersion' in envelope ? envelope.replayVersion : undefined;
  if (version !== REPLAY_VERSION) {
    throw new Error(
      `Unsupported replayVersion ${JSON.stringify(version) ?? 'undefined'}; supported: ${REPLAY_VERSION}`,
    );
  }
  const result = replaySchema.safeParse(parsed);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `${['replay', ...issue.path.map(String)].join('.')}: ${issue.message}`,
    );
    throw new Error(`Invalid replay: ${problems.join('; ')}`);
  }
  return result.data;
}
