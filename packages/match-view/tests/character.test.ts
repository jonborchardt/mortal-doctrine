// The full character definition (ticket 0541) through the public entry points: the schema, the
// loader with its cross-checks, the texture check and what the loaded values give the match view.
import type { CombatAction } from '@mortal-doctrine/combat';
import { parseTextureManifest } from '@mortal-doctrine/renderer';
import { evaluate } from '@mortal-doctrine/rig';
import { createInitialState, type SimulationState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  checkCharacterTextures,
  clipCoverage,
  fullCharacterDefinitionSchema,
  loadCharacter,
  poseFor,
  type MatchStageOptions,
} from '../src/index';
import { CLIPS, MANNEQUIN_CHARACTER, STAGE } from '../src/testing';

/** A deep, mutable copy of the fixture with `change` applied. */
function broken(change: (definition: MutableDefinition) => void): unknown {
  const copy = structuredClone(MANNEQUIN_CHARACTER) as unknown as MutableDefinition;
  change(copy);
  return copy;
}
type Clip = { duration: number; bones?: Record<string, object> };
interface MutableDefinition {
  [key: string]: unknown;
  gameplay: { combat: { moves: { id: string; command: string }[] } };
  presentation: {
    [key: string]: unknown;
    rig: { bones: { id: string }[] };
    clips: { moves: Record<string, Clip>; throws: Record<string, Clip>; walk: Clip };
  };
}

const LOADED = loadCharacter(MANNEQUIN_CHARACTER);

describe('full character definition', () => {
  it('is plain JSON data whose parse is stable over a round trip', () => {
    const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
    const parsed = fullCharacterDefinitionSchema.parse(MANNEQUIN_CHARACTER);
    expect(fullCharacterDefinitionSchema.parse(json(MANNEQUIN_CHARACTER))).toEqual(parsed);
    expect(fullCharacterDefinitionSchema.parse(json(parsed))).toEqual(parsed);
  });

  it('loads into the placeholder rig and a clip table that covers the moves', () => {
    expect(clipCoverage(LOADED.gameplay.combat.moves, LOADED.clips)).toEqual([]);
    expect(LOADED.clips).toEqual(CLIPS);
    expect(LOADED.rig).toEqual(STAGE.rig);
    // The same from JSON text, as a content file would arrive.
    expect(loadCharacter(JSON.parse(JSON.stringify(MANNEQUIN_CHARACTER)))).toEqual(LOADED);
  });

  it('converts authored degrees to radians exactly once', () => {
    const { rig, clips } = MANNEQUIN_CHARACTER.presentation;
    expect(rig.bones.find((bone) => bone.id === 'pelvis')?.rotation).toBe(180);
    expect(LOADED.rig.bones.find((bone) => bone.id === 'pelvis')?.rest.rotation).toBe(
      180 * (Math.PI / 180),
    );
    expect(clips.walk.bones?.['shin-left']?.rotation?.[1]?.value).toBe(30);
    expect(LOADED.clips.walk.bones['shin-left']?.rotation?.[1]?.value).toBe(30 * (Math.PI / 180));
  });

  it('gives the match view a rig, a manifest URL and poses for idle and every move', () => {
    const { gameplay, rig, clips, manifestUrl } = LOADED;
    const stage: Pick<MatchStageOptions, 'rig' | 'skeletonManifest'> = {
      rig,
      skeletonManifest: manifestUrl,
    };
    expect(stage.skeletonManifest).toBe('/content/character-mannequin/manifest.json');

    const initial = createInitialState({
      commands: gameplay.commands,
      movement: [gameplay.movement, gameplay.movement],
      combat: [gameplay.combat, gameplay.combat],
    });
    expect(() => evaluate(rig, poseFor(clips, initial, 0))).not.toThrow();
    expect(gameplay.combat.moves.length).toBeGreaterThan(0);
    for (const move of gameplay.combat.moves) {
      const action: CombatAction = {
        kind: 'move',
        move: move.id,
        frame: 1,
        connected: [],
        blocked: [],
      };
      const inMove: SimulationState = {
        ...initial,
        combat: [{ ...initial.combat[0], action }, initial.combat[1]],
      };
      expect(() => evaluate(rig, poseFor(clips, inMove, 0)), move.id).not.toThrow();
    }
  });
});

describe('loadCharacter rejects', () => {
  it('a move whose command is not defined', () => {
    const definition = broken((copy) => {
      copy.gameplay.combat.moves[3]!.command = 'no-such-command';
    });
    expect(() => loadCharacter(definition)).toThrow(
      'character.gameplay.combat.moves.3.command: unknown command "no-such-command"',
    );
  });

  it('a move without a clip, and a move or throw clip of the wrong length', () => {
    const noClip = broken((copy) => {
      delete copy.presentation.clips.moves.light;
    });
    expect(() => loadCharacter(noClip)).toThrow(
      'Invalid character definition: character.presentation.clips.moves.light: No clip for move "light"',
    );

    const [throwId] = Object.keys(MANNEQUIN_CHARACTER.presentation.clips.throws);
    const wrong = broken((copy) => {
      delete copy.presentation.clips.throws[throwId!];
      copy.presentation.clips.moves.light!.duration += 1;
    });
    const thrown = (() => {
      try {
        loadCharacter(wrong);
      } catch (cause) {
        return String(cause);
      }
      return '';
    })();
    expect(thrown).toMatch(
      /character\.presentation\.clips\.moves\.light: Clip for move "light" is \d+ frames long/,
    );
    expect(thrown).toContain(
      `character.presentation.clips.throws.${throwId}: No throw clip for move "${throwId}"`,
    );
  });

  it('a clip channel for a bone the rig does not have', () => {
    const definition = broken((copy) => {
      copy.presentation.clips.walk.bones!.tail = {};
    });
    expect(() => loadCharacter(definition)).toThrow(
      'Invalid character definition: character.presentation.clips.walk.bones.tail: unknown bone "tail" in clip "walk-cycle"',
    );
  });

  it('a clip or a rig its own loader rejects, under its definition path', () => {
    const definition = broken((copy) => {
      copy.presentation.rig.bones.push(copy.presentation.rig.bones[0]!);
      copy.presentation.clips.walk.duration = 1;
    });
    expect(() => loadCharacter(definition)).toThrow(
      /character\.presentation\.rig: Invalid rig "mannequin": duplicate bone id .*; character\.presentation\.clips\.walk: Invalid clip "walk-cycle": /,
    );
  });

  it('an unknown schemaVersion, naming the supported one', () => {
    expect(() => loadCharacter({ ...MANNEQUIN_CHARACTER, schemaVersion: 2 })).toThrow(
      'Unsupported character schemaVersion 2; supported: 1',
    );
  });

  it('an id that is not kebab-case', () => {
    expect(() => loadCharacter({ ...MANNEQUIN_CHARACTER, id: 'Monk_One' })).toThrow(
      'character.id: id "Monk_One" must be kebab-case',
    );
  });

  it('unknown keys, including an authored manifest, and a missing presentation part', () => {
    expect(() => loadCharacter({ ...MANNEQUIN_CHARACTER, manifest: '/m.json' })).toThrow(
      /^Invalid character definition: character: .*"manifest"/,
    );
    const extra = broken((copy) => {
      copy.presentation.meshes = [];
    });
    expect(() => loadCharacter(extra)).toThrow(/character\.presentation: .*"meshes"/);
    expect(() => loadCharacter({ ...MANNEQUIN_CHARACTER, presentation: undefined })).toThrow(
      /character\.presentation: /,
    );
  });
});

describe('checkCharacterTextures', () => {
  const ids = LOADED.rig.attachments.map((attachment) => attachment.id);
  const manifest = (textureIds: readonly string[]) =>
    parseTextureManifest(
      {
        schemaVersion: 1,
        textures: Object.fromEntries(textureIds.map((id) => [id, `textures/${id}@2x.png`])),
      },
      'https://example.test/content/character-mannequin/manifest.json',
    );

  it('passes when the manifest has a texture for every rig attachment', () => {
    expect(ids.length).toBeGreaterThan(2);
    expect(() => checkCharacterTextures(LOADED, manifest(ids))).not.toThrow();
  });

  it('fails naming each attachment without a texture', () => {
    const [first, second, ...rest] = ids;
    expect(() => checkCharacterTextures(LOADED, manifest(rest))).toThrow(
      `Invalid character textures (/content/character-mannequin/manifest.json): rig attachment "${first}" has no texture "${first}"; rig attachment "${second}" has no texture "${second}"`,
    );
  });
});
