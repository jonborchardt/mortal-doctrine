// The character definition's gameplay part (ticket 0541): the base schema, the parse with its
// version and command checks, and a session built from a definition. Simulation-layer imports
// only: no rig, clip or presentation code.
import {
  combatBrawlScript,
  MOVE_SET_COMBAT_DATA,
  MOVE_SET_COMMANDS,
} from '@mortal-doctrine/combat/testing';
import { GENERIC_COMMANDS } from '@mortal-doctrine/commands/testing';
import { DEFAULT_MOVEMENT_PARAMETERS } from '@mortal-doctrine/movement';
import { describe, expect, it } from 'vitest';
import {
  characterDefinitionSchema,
  createInitialState,
  parseCharacterDefinition,
  type InitialStateOptions,
} from '../src/index';
import { GAMEPLAY_CHARACTER, runFrames } from '../src/testing';

const SEED = 77;
const broken = (change: (definition: Record<string, unknown>) => void): unknown => {
  const copy = JSON.parse(JSON.stringify(GAMEPLAY_CHARACTER)) as Record<string, unknown>;
  change(copy);
  return copy;
};

describe('character definition, gameplay part', () => {
  it('is plain JSON data whose parse is stable over a round trip', () => {
    const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
    const parsed = characterDefinitionSchema.parse(GAMEPLAY_CHARACTER);
    expect(characterDefinitionSchema.parse(json(GAMEPLAY_CHARACTER))).toEqual(parsed);
    expect(characterDefinitionSchema.parse(json(parsed))).toEqual(parsed);
    expect(parseCharacterDefinition(GAMEPLAY_CHARACTER)).toEqual(parsed);
  });

  it('accepts a presentation part without inspecting it', () => {
    const parsed = parseCharacterDefinition({ ...GAMEPLAY_CHARACTER, presentation: { any: 1 } });
    expect(parsed.presentation).toEqual({ any: 1 });
  });

  it('builds the same session as hand-built options', () => {
    const { gameplay } = parseCharacterDefinition(GAMEPLAY_CHARACTER);
    const fromDefinition = createInitialState({
      seed: SEED,
      commands: gameplay.commands,
      movement: [gameplay.movement, gameplay.movement],
      combat: [gameplay.combat, gameplay.combat],
    });
    const reference = createInitialState({
      seed: SEED,
      commands: [...GENERIC_COMMANDS, ...MOVE_SET_COMMANDS],
      movement: [DEFAULT_MOVEMENT_PARAMETERS, DEFAULT_MOVEMENT_PARAMETERS],
      combat: [MOVE_SET_COMBAT_DATA, MOVE_SET_COMBAT_DATA],
    } satisfies InitialStateOptions);
    expect(fromDefinition).toEqual(reference);

    const ran = runFrames(fromDefinition, combatBrawlScript, 360);
    const expected = runFrames(reference, combatBrawlScript, 360);
    expect(ran.state).toEqual(expected.state);
    expect(ran.events).toEqual(expected.events);
    // The script did something: moves started and hits landed.
    const kinds = new Set(ran.events.map((event) => event.type));
    expect(kinds).toContain('move-start');
    expect(kinds).toContain('hit');
  });

  it('rejects a move whose command is not defined, naming every such move', () => {
    const definition = broken((copy) => {
      const { combat } = copy.gameplay as { combat: { moves: { command: string }[] } };
      combat.moves[2]!.command = 'no-such-command';
      combat.moves[4]!.command = 'nor-this';
    });
    const message =
      /^Invalid character definition: character\.gameplay\.combat\.moves\.2\.command: unknown command "no-such-command"; character\.gameplay\.combat\.moves\.4\.command: unknown command "nor-this"$/;
    expect(() => parseCharacterDefinition(definition)).toThrow(message);
  });

  it('rejects an unknown schemaVersion before the schema runs', () => {
    expect(() => parseCharacterDefinition({ schemaVersion: 2, id: 'Not Checked' })).toThrow(
      'Unsupported character schemaVersion 2; supported: 1',
    );
    expect(() => parseCharacterDefinition({})).toThrow(
      'Unsupported character schemaVersion undefined; supported: 1',
    );
  });

  it('rejects an id that is not kebab-case and an empty name, with their paths', () => {
    const definition = broken((copy) => {
      copy.id = 'Monk_One';
      copy.name = '';
    });
    expect(() => parseCharacterDefinition(definition)).toThrow(
      /character\.id: id "Monk_One" must be kebab-case; character\.name: /,
    );
  });

  it('rejects unknown keys, at the top level and in the gameplay part', () => {
    expect(() => parseCharacterDefinition({ ...GAMEPLAY_CHARACTER, manifest: '/x.json' })).toThrow(
      /^Invalid character definition: character: .*"manifest"/,
    );
    const definition = broken((copy) => {
      (copy.gameplay as Record<string, unknown>).stats = {};
    });
    expect(() => parseCharacterDefinition(definition)).toThrow(/character\.gameplay: .*"stats"/);
  });
});
