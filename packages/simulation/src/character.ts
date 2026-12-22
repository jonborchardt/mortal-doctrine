// The character definition's base format: the one value a character package exports. This
// package validates the gameplay part; `presentation` (rig and clips) is validated by
// `@mortal-doctrine/match-view`, which extends this schema.
import { fighterCombatDataSchema, unknownMoveCommands } from '@mortal-doctrine/combat';
import { commandListSchema } from '@mortal-doctrine/commands';
import { movementParametersSchema } from '@mortal-doctrine/movement';
import { z } from 'zod';

export const CHARACTER_SCHEMA_VERSION = 1;

/**
 * A character definition as the simulation layer sees it. Strict: an unknown key is rejected.
 * `presentation` is accepted and not inspected here.
 */
export const characterDefinitionSchema = z
  .strictObject({
    schemaVersion: z.literal(CHARACTER_SCHEMA_VERSION),
    /** The character id, kebab-case (`docs/content-conventions.md`, Identifiers). */
    id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, {
      error: (issue) => `id ${JSON.stringify(issue.input)} must be kebab-case`,
    }),
    /** The display name. */
    name: z.string().min(1),
    gameplay: z
      .strictObject({
        combat: fighterCombatDataSchema,
        /** Every command the moves name, in priority order. */
        commands: commandListSchema,
        movement: movementParametersSchema,
      })
      .readonly(),
    presentation: z.unknown().optional(),
  })
  .readonly();

/** What authors write: fields the composed schemas default may be omitted. */
export type CharacterDefinitionData = z.input<typeof characterDefinitionSchema>;
/** A parsed definition. */
export type CharacterDefinition = z.output<typeof characterDefinitionSchema>;
/** A parsed definition's gameplay part: what `createInitialState` options are built from. */
export type CharacterGameplay = CharacterDefinition['gameplay'];

/**
 * Validates a character definition's gameplay part: rejects an unknown `schemaVersion`, runs the
 * schema, then checks that every move's command is one of `gameplay.commands`. Throws one error
 * listing every problem with its path (`character.gameplay.combat.moves.2.command: ...`).
 */
export function parseCharacterDefinition(data: unknown): CharacterDefinition {
  const version: unknown =
    typeof data === 'object' && data !== null && 'schemaVersion' in data
      ? data.schemaVersion
      : undefined;
  if (version !== CHARACTER_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported character schemaVersion ${JSON.stringify(version)}; supported: ${CHARACTER_SCHEMA_VERSION}`,
    );
  }
  const result = characterDefinitionSchema.safeParse(data);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `${['character', ...issue.path.map(String)].join('.')}: ${issue.message}`,
    );
    throw new Error(`Invalid character definition: ${problems.join('; ')}`);
  }
  const { combat, commands } = result.data.gameplay;
  const ids = commands.map((command) => command.id);
  // The rule is per player; one fighter's data is checked once, as player 0.
  const problems = unknownMoveCommands([combat, { ...combat, moves: [] }], ids).map(
    ({ move, command }) =>
      `character.gameplay.combat.moves.${move}.command: unknown command "${command}"`,
  );
  if (problems.length > 0) {
    throw new Error(`Invalid character definition: ${problems.join('; ')}`);
  }
  return result.data;
}
