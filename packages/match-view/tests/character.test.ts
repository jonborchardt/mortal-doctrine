// The full character definition (ticket 0541) through the public entry points: the schema, the
// loader with its cross-checks, the texture check and what the loaded values give the match view.
import type { CombatAction } from '@mortal-doctrine/combat';
import { parseTextureManifest } from '@mortal-doctrine/renderer';
import { evaluate, loadRig } from '@mortal-doctrine/rig';
import {
  createInitialState,
  serializeState,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  checkCharacterTextures,
  clipCoverage,
  clipFor,
  fullCharacterDefinitionSchema,
  loadCharacter,
  ownPresentation,
  poseFor,
  sessionOptions,
  type MatchStageOptions,
} from '../src/index';
import { CLIPS, PLACEHOLDER_CHARACTER, SESSION_OPTIONS, STAGE } from '../src/testing';

/** A deep, mutable copy of the fixture with `change` applied. */
function broken(change: (definition: MutableDefinition) => void): unknown {
  const copy = structuredClone(PLACEHOLDER_CHARACTER) as unknown as MutableDefinition;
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
    clips: {
      [key: string]: unknown;
      moves: Record<string, Clip>;
      throws: Record<string, Clip>;
      walk: Clip;
    };
  };
}

const LOADED = loadCharacter(PLACEHOLDER_CHARACTER);

describe('full character definition', () => {
  it('is plain JSON data whose parse is stable over a round trip', () => {
    const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
    const parsed = fullCharacterDefinitionSchema.parse(PLACEHOLDER_CHARACTER);
    expect(fullCharacterDefinitionSchema.parse(json(PLACEHOLDER_CHARACTER))).toEqual(parsed);
    expect(fullCharacterDefinitionSchema.parse(json(parsed))).toEqual(parsed);
  });

  it('loads into the placeholder rig and a clip table that covers the moves', () => {
    expect(clipCoverage(LOADED.gameplay.combat.moves, LOADED.clips)).toEqual([]);
    expect(LOADED.clips).toEqual(CLIPS);
    // No `clips.neutral` authored: the table has no such key (#599).
    expect('neutral' in LOADED.clips).toBe(false);
    expect(LOADED.rig).toEqual(loadRig(PLACEHOLDER_CHARACTER.presentation.rig));
    expect(STAGE.characters).toEqual([LOADED, LOADED]);
    // The same from JSON text, as a content file would arrive.
    expect(loadCharacter(JSON.parse(JSON.stringify(PLACEHOLDER_CHARACTER)))).toEqual(LOADED);
  });

  it('converts authored degrees to radians exactly once', () => {
    const { rig, clips } = PLACEHOLDER_CHARACTER.presentation;
    expect(rig.bones.find((bone) => bone.id === 'hips')?.rotation).toBe(90);
    expect(LOADED.rig.bones.find((bone) => bone.id === 'hips')?.rest.rotation).toBe(
      90 * (Math.PI / 180),
    );
    expect(clips.walk.bones?.['shin-left']?.rotation?.[1]?.value).toBe(30);
    expect(LOADED.clips.walk.bones['shin-left']?.rotation?.[1]?.value).toBe(30 * (Math.PI / 180));
  });

  it('gives the match view a rig, a manifest URL and poses for idle and every move', () => {
    const { gameplay, rig, clips, manifestUrl } = LOADED;
    const stage: Pick<MatchStageOptions, 'characters'> = { characters: [LOADED, LOADED] };
    expect(stage.characters[0].manifestUrl).toBe('/content/character-placeholder/manifest.json');
    expect(manifestUrl).toBe(stage.characters[1].manifestUrl);

    const initial = createInitialState(sessionOptions([LOADED, LOADED]));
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

    const [throwId] = Object.keys(PLACEHOLDER_CHARACTER.presentation.clips.throws);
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

  it('a definition without the match clips, under character.presentation.clips.<key>', () => {
    const definition = broken((copy) => {
      for (const key of ['intro', 'win', 'timeOutLoss', 'ko']) delete copy.presentation.clips[key];
    });
    expect(() => loadCharacter(definition)).toThrow(
      'Invalid character definition: character.presentation.clips.intro: No match clip "intro"; ' +
        'character.presentation.clips.win: No match clip "win"; ' +
        'character.presentation.clips.timeOutLoss: No match clip "timeOutLoss"; ' +
        'character.presentation.clips.ko: No match clip "ko"',
    );
    const noKo = broken((copy) => {
      delete copy.presentation.clips.ko;
    });
    expect(() => loadCharacter(noKo)).toThrow(
      'Invalid character definition: character.presentation.clips.ko: No match clip "ko"',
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
    expect(() => loadCharacter({ ...PLACEHOLDER_CHARACTER, schemaVersion: 2 })).toThrow(
      'Unsupported character schemaVersion 2; supported: 1',
    );
  });

  it('an id that is not kebab-case', () => {
    expect(() => loadCharacter({ ...PLACEHOLDER_CHARACTER, id: 'Monk_One' })).toThrow(
      'character.id: id "Monk_One" must be kebab-case',
    );
  });

  it('unknown keys, including an authored manifest, and a missing presentation part', () => {
    expect(() => loadCharacter({ ...PLACEHOLDER_CHARACTER, manifest: '/m.json' })).toThrow(
      /^Invalid character definition: character: .*"manifest"/,
    );
    const extra = broken((copy) => {
      copy.presentation.meshes = [];
    });
    expect(() => loadCharacter(extra)).toThrow(/character\.presentation: .*"meshes"/);
    expect(() => loadCharacter({ ...PLACEHOLDER_CHARACTER, presentation: undefined })).toThrow(
      /character\.presentation: /,
    );
  });
});

describe('clips.neutral: neutral clips per mode value (#599)', () => {
  type Neutral = { state: string; values: Record<string, Record<string, Clip>> };
  /** The placeholder with its plain neutral clips also under its mode `stance` at `fury`. */
  const withNeutral = (change: (neutral: Neutral) => void = () => {}): unknown =>
    broken((copy) => {
      const { idle, walk, crouch, air } = structuredClone(PLACEHOLDER_CHARACTER.presentation.clips);
      const neutral = { state: 'stance', values: { fury: { idle, walk, crouch, air } } };
      change(neutral as unknown as Neutral);
      copy.presentation.clips.neutral = neutral;
    });

  it('loads the variant clips of a valid entry, and round-trips the schema', () => {
    const { clips } = loadCharacter(withNeutral());
    expect(clips.neutral).toEqual({
      state: 'stance',
      values: {
        fury: { idle: CLIPS.idle, walk: CLIPS.walk, crouch: CLIPS.crouch, air: CLIPS.air },
      },
    });
    expect({ ...clips, neutral: undefined }).toEqual({ ...CLIPS, neutral: undefined });
    expect(loadCharacter(JSON.parse(JSON.stringify(withNeutral()))).clips).toEqual(clips);
    // The loaded table drives `clipFor` by the snapshot's mode value.
    const initial = createInitialState(sessionOptions([LOADED, LOADED]));
    const [p1, p2] = initial.combat;
    const fury: SimulationState = {
      ...initial,
      frame: 3,
      fighters: [{ ...initial.fighters[0], vx: 300 }, initial.fighters[1]],
      combat: [{ ...p1, state: { ...p1.state, stance: 1 }, stateTimers: { stance: 9 } }, p2],
    };
    expect(clipFor(clips, fury, 0).clip).toBe(clips.neutral?.values.fury?.walk);
    expect(clipFor(clips, fury, 1).clip).toBe(clips.idle);
  });

  it.each([
    [
      'a state the definition does not declare',
      (neutral: Neutral) => void (neutral.state = 'testament'),
      'character.presentation.clips.neutral.state: unknown state "testament"',
    ],
    [
      'a counter as the state',
      (neutral: Neutral) => void (neutral.state = 'streak'),
      'character.presentation.clips.neutral.state: state "streak" is a counter, not a mode',
    ],
    [
      'a value the mode lacks',
      (neutral: Neutral) => void (neutral.values.rage = neutral.values.fury!),
      'character.presentation.clips.neutral.values.rage: unknown value "rage"',
    ],
    [
      'a variant clip channel for a bone the rig does not have',
      (neutral: Neutral) => void (neutral.values.fury!.walk!.bones!.tail = {}),
      'character.presentation.clips.neutral.values.fury.walk.bones.tail: unknown bone "tail" in clip "walk-cycle"',
    ],
  ])('rejects %s, with its path', (_name, change, problem) => {
    expect(() => loadCharacter(withNeutral(change))).toThrow(problem);
    expect(() => loadCharacter(withNeutral(change))).toThrow(/^Invalid character definition: /);
  });

  it('rejects a value without all four clips and an unknown key, by the schema', () => {
    expect(() =>
      loadCharacter(withNeutral((neutral) => void delete neutral.values.fury!.air)),
    ).toThrow(/character\.presentation\.clips\.neutral\.values\.fury\.air: /);
    expect(() =>
      loadCharacter(withNeutral((neutral) => Object.assign(neutral, { fallback: 'idle' }))),
    ).toThrow(/character\.presentation\.clips\.neutral: .*"fallback"/);
  });
});

describe('clips.stateAttachment: a slot attachment per counter value (#664)', () => {
  type Entry = { state: string; slot: string; values: Record<string, string> };
  /** The placeholder showing its staff in `held-right` while its counter `streak` is at 2. */
  const withEntry = (change: (entry: Entry) => void = () => {}): unknown =>
    broken((copy) => {
      const entry: Entry = { state: 'streak', slot: 'held-right', values: { '2': 'staff' } };
      change(entry);
      copy.presentation.clips.stateAttachment = entry;
    });
  const ENTRY = { state: 'streak', slot: 'held-right', values: { '2': 'staff' } };

  it('loads a valid entry onto the clip table, and round-trips the schema', () => {
    const { clips, rig } = loadCharacter(withEntry());
    expect(clips.stateAttachment).toEqual(ENTRY);
    expect({ ...clips, stateAttachment: undefined }).toEqual({
      ...CLIPS,
      stateAttachment: undefined,
    });
    expect('stateAttachment' in LOADED.clips).toBe(false);
    expect(loadCharacter(JSON.parse(JSON.stringify(withEntry()))).clips).toEqual(clips);
    // The loaded table drives `poseFor` by the snapshot's counter value.
    const initial = createInitialState(sessionOptions([LOADED, LOADED]));
    const [p1, p2] = initial.combat;
    const held = (streak: number, player: 0 | 1) => {
      const state: SimulationState = {
        ...initial,
        combat: [{ ...p1, state: { ...p1.state, streak } }, p2],
      };
      return evaluate(rig, poseFor(clips, state, player)).slots.find(
        (slot) => slot.id === 'held-right',
      )?.attachment;
    };
    expect([0, 1, 2, 3].map((streak) => held(streak, 0))).toEqual([null, null, 'staff', null]);
    expect(held(2, 1)).toBeNull();
  });

  it.each([
    [
      'a state the definition does not declare',
      (entry: Entry) => void (entry.state = 'testament'),
      'character.presentation.clips.stateAttachment.state: unknown state "testament"',
    ],
    [
      'a mode as the state',
      (entry: Entry) => void (entry.state = 'stance'),
      'character.presentation.clips.stateAttachment.state: state "stance" is a mode, not a counter',
    ],
    [
      'a slot the rig does not have',
      (entry: Entry) => void (entry.slot = 'tail'),
      'character.presentation.clips.stateAttachment.slot: unknown slot "tail"',
    ],
    [
      "a value above the counter's range",
      (entry: Entry) => void (entry.values['4'] = 'staff'),
      'character.presentation.clips.stateAttachment.values.4: "4" is not an integer from 0 to 3',
    ],
    [
      "a value below the counter's range",
      (entry: Entry) => void (entry.values['-1'] = 'staff'),
      'character.presentation.clips.stateAttachment.values.-1: "-1" is not an integer from 0 to 3',
    ],
    [
      'a value that is not an integer',
      (entry: Entry) => void (entry.values['1.5'] = 'staff'),
      'character.presentation.clips.stateAttachment.values.1.5: "1.5" is not an integer from 0 to 3',
    ],
    [
      'a value that is not a decimal integer',
      (entry: Entry) => void (entry.values['02'] = 'staff'),
      'character.presentation.clips.stateAttachment.values.02: "02" is not an integer from 0 to 3',
    ],
    [
      'an attachment the rig does not have',
      (entry: Entry) => void (entry.values['2'] = 'sword'),
      'character.presentation.clips.stateAttachment.values.2: unknown attachment "sword"',
    ],
    [
      'an attachment of another slot',
      (entry: Entry) => void (entry.values['2'] = 'face-angry'),
      'character.presentation.clips.stateAttachment.values.2: attachment "face-angry" belongs to slot "face"',
    ],
  ])('rejects %s, with its path', (_name, change, problem) => {
    expect(() => loadCharacter(withEntry(change))).toThrow(problem);
    expect(() => loadCharacter(withEntry(change))).toThrow(/^Invalid character definition: /);
  });

  it('rejects an unknown key and a missing one, by the schema', () => {
    expect(() =>
      loadCharacter(withEntry((entry) => Object.assign(entry, { fallback: 'staff' }))),
    ).toThrow(/character\.presentation\.clips\.stateAttachment: .*"fallback"/);
    expect(() =>
      loadCharacter(withEntry((entry) => void delete (entry as Partial<Entry>).slot)),
    ).toThrow(/character\.presentation\.clips\.stateAttachment\.slot: /);
  });
});

describe('clips.attachmentsByMode: slot attachments per mode value (#666)', () => {
  type Entry = { state: string; values: Record<string, Record<string, string>> };
  const ENTRY = { state: 'stance', values: { fury: { 'held-right': 'staff' } } };
  /** The placeholder showing its staff in `held-right` while its mode `stance` is at `fury`. */
  const withEntry = (change: (entry: Entry) => void = () => {}): unknown =>
    broken((copy) => {
      const entry: Entry = structuredClone(ENTRY);
      change(entry);
      copy.presentation.clips.attachmentsByMode = entry;
    });

  it('loads a valid entry onto the clip table unchanged, and round-trips the schema', () => {
    const { clips, rig } = loadCharacter(withEntry());
    expect(clips.attachmentsByMode).toEqual(ENTRY);
    expect({ ...clips, attachmentsByMode: undefined }).toEqual({
      ...CLIPS,
      attachmentsByMode: undefined,
    });
    expect('attachmentsByMode' in LOADED.clips).toBe(false);
    expect(loadCharacter(JSON.parse(JSON.stringify(withEntry()))).clips).toEqual(clips);
    // The loaded table drives `poseFor` by the snapshot's mode value.
    const initial = createInitialState(sessionOptions([LOADED, LOADED]));
    const [p1, p2] = initial.combat;
    const held = (stance: number, player: 0 | 1) => {
      const state: SimulationState = {
        ...initial,
        combat: [{ ...p1, state: { ...p1.state, stance } }, p2],
      };
      return evaluate(rig, poseFor(clips, state, player)).slots.find(
        (slot) => slot.id === 'held-right',
      )?.attachment;
    };
    expect([0, 1].map((stance) => held(stance, 0))).toEqual([null, 'staff']);
    expect(held(1, 1)).toBeNull();
  });

  const at = 'character.presentation.clips.attachmentsByMode';
  it.each([
    [
      'a state the definition does not declare',
      (entry: Entry) => void (entry.state = 'testament'),
      `${at}.state: unknown state "testament"`,
    ],
    [
      'a counter as the state',
      (entry: Entry) => void (entry.state = 'streak'),
      `${at}.state: state "streak" is a counter, not a mode`,
    ],
    [
      'a value the mode lacks',
      (entry: Entry) => void (entry.values.rage = entry.values.fury!),
      `${at}.values.rage: unknown value "rage"`,
    ],
    [
      'a slot the rig does not have',
      (entry: Entry) => void (entry.values.fury!.tail = 'staff'),
      `${at}.values.fury.tail: unknown slot "tail"`,
    ],
    [
      'an attachment the rig does not have',
      (entry: Entry) => void (entry.values.fury!['held-right'] = 'sword'),
      `${at}.values.fury.held-right: unknown attachment "sword"`,
    ],
    [
      'an attachment of another slot',
      (entry: Entry) => void (entry.values.fury!['held-right'] = 'face-angry'),
      `${at}.values.fury.held-right: attachment "face-angry" belongs to slot "face"`,
    ],
  ])('rejects %s, with its path', (_name, change, problem) => {
    expect(() => loadCharacter(withEntry(change))).toThrow(problem);
    expect(() => loadCharacter(withEntry(change))).toThrow(/^Invalid character definition: /);
  });

  it('rejects an unknown key and a missing one, by the schema', () => {
    expect(() =>
      loadCharacter(withEntry((entry) => Object.assign(entry, { slot: 'held-right' }))),
    ).toThrow(/character\.presentation\.clips\.attachmentsByMode: .*"slot"/);
    expect(() =>
      loadCharacter(withEntry((entry) => void delete (entry as Partial<Entry>).state)),
    ).toThrow(/character\.presentation\.clips\.attachmentsByMode\.state: /);
  });
});

/** The placeholder's own presentation: an effect, a cue, both mapped, and its fireball's art. */
const OWN = {
  effects: [
    { id: 'placeholder/spark', kind: 'sprite', lifetimeMs: 200, colour: 0x40ff80, size: 30 },
  ],
  cues: [{ id: 'placeholder/thud', bus: 'sfx', variations: ['land-thud', 'hit-thump'] }],
  mapping: {
    events: {
      hit: { effect: 'placeholder/spark', offset: { x: 0, y: 500 }, cue: 'placeholder/thud' },
    },
    moves: { fireball: { 'projectile-spawn': { cue: 'placeholder/thud' } } },
  },
  projectiles: { fireball: 'orb' },
};
type Own = typeof OWN;
/** The placeholder with `OWN`, after `change` on a copy of it. */
const presented = (change: (own: Own) => void = () => {}): unknown =>
  broken((copy) => {
    const own = structuredClone(OWN);
    change(own);
    Object.assign(copy.presentation, own);
  });

describe('presentation data', () => {
  it('loads: the loaded character carries it, and one without it carries empty parts', () => {
    const { presentation } = loadCharacter(presented());
    expect(presentation.effects).toEqual(OWN.effects);
    // A character's cue is triggered by its mapping, not by an event type.
    expect(presentation.cues).toEqual([{ ...OWN.cues[0], events: [] }]);
    expect(presentation.mapping).toEqual(OWN.mapping);
    expect(presentation.projectiles).toEqual(OWN.projectiles);
    expect(loadCharacter(JSON.parse(JSON.stringify(presented())))).toEqual(
      loadCharacter(presented()),
    );
    expect(LOADED.presentation).toEqual({
      effects: [],
      cues: [],
      mapping: { events: {}, moves: {} },
      projectiles: {},
      alternate: {},
    });
  });

  it('loads the alternate colours, and rejects an unknown attachment or a value out of range', () => {
    const [attachment] = LOADED.rig.attachments;
    if (!attachment) throw new Error('The placeholder rig has no attachment');
    const withAlternate = (alternate: Record<string, number>): unknown =>
      broken((copy) => Object.assign(copy.presentation, { alternate }));
    const data = withAlternate({ [attachment.id]: 0x8094c0 });
    expect(loadCharacter(data).presentation.alternate).toEqual({ [attachment.id]: 0x8094c0 });
    expect(loadCharacter(JSON.parse(JSON.stringify(data)))).toEqual(loadCharacter(data));

    expect(() => loadCharacter(withAlternate({ 'no-such-part': 0x8094c0 }))).toThrow(
      'character.presentation.alternate.no-such-part: unknown attachment "no-such-part"',
    );
    for (const value of [-1, 0x1000000, 0.5]) {
      expect(() => loadCharacter(withAlternate({ [attachment.id]: value }))).toThrow(
        `character.presentation.alternate.${attachment.id}: `,
      );
    }
  });

  it('resolves an event to the move entry, then the event entry, each part on its own', () => {
    const character = loadCharacter(presented());
    const spark = { effect: 'placeholder/spark', offset: { x: 0, y: 500 } };
    expect(ownPresentation(character, 'hit', 'light')).toEqual({
      effect: spark,
      cue: 'placeholder/thud',
    });
    expect(ownPresentation(character, 'projectile-spawn', 'fireball')).toEqual({
      cue: 'placeholder/thud',
    });
    expect(ownPresentation(character, 'block', 'light')).toEqual({});
    expect(ownPresentation(character, 'land')).toEqual({});
    expect(ownPresentation(LOADED, 'hit', 'light')).toEqual({});
  });

  it.each([
    [
      'a mapping for an unknown move',
      (own: Own) => Object.assign(own.mapping.moves, { 'no-such-move': {} }),
      'character.presentation.mapping.moves.no-such-move: unknown move "no-such-move"',
    ],
    [
      'a mapping to an unknown effect',
      (own: Own) => void (own.mapping.events.hit.effect = 'placeholder/missing'),
      'character.presentation.mapping.events.hit.effect: unknown effect "placeholder/missing"',
    ],
    [
      "a mapping to another owner's effect",
      (own: Own) => void (own.mapping.events.hit.effect = 'core/hit-spark'),
      'character.presentation.mapping.events.hit.effect: unknown effect "core/hit-spark"',
    ],
    [
      'a move mapping to an unknown cue',
      (own: Own) => void (own.mapping.moves.fireball['projectile-spawn'].cue = 'placeholder/hum'),
      'character.presentation.mapping.moves.fireball.projectile-spawn.cue: unknown cue "placeholder/hum"',
    ],
    [
      'a projectile texture on a move that spawns no projectile',
      (own: Own) => Object.assign(own.projectiles, { light: 'orb' }),
      'character.presentation.projectiles.light: move "light" spawns no projectile',
    ],
    [
      'a projectile texture on an unknown move',
      (own: Own) => Object.assign(own.projectiles, { 'no-such-move': 'orb' }),
      'character.presentation.projectiles.no-such-move: unknown move "no-such-move"',
    ],
    [
      "an effect id without the character's prefix",
      (own: Own) => void (own.effects[0]!.id = 'core/spark'),
      'character.presentation.effects.0.id: effect id "core/spark" must be "placeholder/<name>" in kebab-case',
    ],
    [
      "a cue id without the character's prefix",
      (own: Own) => void (own.cues[0]!.id = 'thud'),
      'character.presentation.cues.0.id: cue id "thud" must be "placeholder/<name>" in kebab-case',
    ],
    [
      'two effects of one id',
      (own: Own) => void own.effects.push(own.effects[0]!),
      'character.presentation.effects.1.id: duplicate effect id "placeholder/spark"',
    ],
    [
      'a cue variation that is no synthesized sound',
      (own: Own) => void (own.cues[0]!.variations[1] = 'gong'),
      'character.presentation.cues.0.variations.1: unknown sound "gong"',
    ],
  ])('rejects %s, with its path', (_name, change, problem) => {
    expect(() => loadCharacter(presented(change))).toThrow(problem);
  });

  it('rejects an event type a character cannot map and an invalid effect, by the schema', () => {
    expect(() =>
      loadCharacter(presented((own) => Object.assign(own.mapping.events, { land: {} }))),
    ).toThrow(/character\.presentation\.mapping\.events(\.land)?: /);
    expect(() => loadCharacter(presented((own) => void (own.effects[0]!.lifetimeMs = 0)))).toThrow(
      /character\.presentation\.effects\.0\.lifetimeMs: /,
    );
  });
});

describe('sessionOptions', () => {
  it('gives the placeholder character twice the placeholder session', () => {
    const options = sessionOptions([LOADED, LOADED]);
    expect(serializeState(createInitialState({ seed: SESSION_OPTIONS.seed, ...options }))).toBe(
      serializeState(createInitialState(SESSION_OPTIONS)),
    );
  });

  it("puts each character's movement and combat data on its own player", () => {
    const other = loadCharacter(
      broken((copy) => {
        copy.id = 'other';
        const gameplay = copy.gameplay as unknown as {
          combat: { maxHealth: number };
          movement: { walkForwardSpeed: number };
        };
        gameplay.combat.maxHealth += 100;
        gameplay.movement.walkForwardSpeed += 10;
      }),
    );
    const { movement, combat } = sessionOptions([LOADED, other]);
    expect(movement).toEqual([LOADED.gameplay.movement, other.gameplay.movement]);
    expect(combat).toEqual([LOADED.gameplay.combat, other.gameplay.combat]);
    expect(combat[1].maxHealth).toBe(combat[0].maxHealth + 100);
    const initial = createInitialState(sessionOptions([other, LOADED]));
    expect(initial.combat[0].health).toBe(initial.combat[1].health + 100);
  });

  /** The placeholder character as character "other" with its command list replaced by `change`'s result. */
  const withCommands = (
    change: (commands: Record<string, unknown>[]) => Record<string, unknown>[],
  ) =>
    loadCharacter(
      broken((copy) => {
        copy.id = 'other';
        const gameplay = copy.gameplay as unknown as { commands: Record<string, unknown>[] };
        gameplay.commands = change(gameplay.commands);
      }),
    );
  const ids = (commands: readonly { id: string }[]) => commands.map(({ id }) => id);
  const EXTRA = {
    id: 'extra',
    trigger: { buttons: ['A6'], edge: 'press', chordWindow: 0 },
    maxFrames: 1,
  };

  it("merges two lists by id: player 0's order, then player 1's new ids in its order", () => {
    // "other" has an id the placeholder lacks, first, then the placeholder's commands reversed.
    const other = withCommands((commands) => [EXTRA, ...commands.reverse()]);
    const placeholder = ids(LOADED.gameplay.commands);
    expect(ids(sessionOptions([LOADED, other]).commands)).toEqual([...placeholder, 'extra']);
    expect(ids(sessionOptions([other, LOADED]).commands)).toEqual([
      'extra',
      ...[...placeholder].reverse(),
    ]);
    expect(() => createInitialState(sessionOptions([LOADED, other]))).not.toThrow();
  });

  it('compares shared commands as parsed: authored key order does not matter', () => {
    const reordered = withCommands((commands) =>
      commands.map((command) => Object.fromEntries(Object.entries(command).reverse())),
    );
    // Guard: the authored keys start with `id`, so reversing them really changes the order.
    expect(Object.keys(PLACEHOLDER_CHARACTER.gameplay.commands[0]!)[0]).toBe('id');
    expect(ids(sessionOptions([LOADED, reordered]).commands)).toEqual(
      ids(LOADED.gameplay.commands),
    );
  });

  it('rejects one command id defined differently, naming both characters and the command', () => {
    const [first] = LOADED.gameplay.commands;
    const changed = withCommands(([head, ...rest]) => [
      { ...head, maxFrames: (head!.maxFrames as number) + 1 },
      ...rest,
    ]);
    expect(() => sessionOptions([LOADED, changed])).toThrow(
      `sessionOptions: characters "placeholder" and "other" define command "${first!.id}" differently`,
    );
    expect(() => sessionOptions([changed, LOADED])).toThrow(
      `sessionOptions: characters "other" and "placeholder" define command "${first!.id}" differently`,
    );
  });

  it("gives each loaded character its definition's id", () => {
    expect(LOADED.id).toBe(PLACEHOLDER_CHARACTER.id);
    expect(withCommands((commands) => commands).id).toBe('other');
  });

  it("gives each loaded character its definition's display name (M4.04)", () => {
    expect(LOADED.name).toBe(PLACEHOLDER_CHARACTER.name);
    const renamed = loadCharacter({ ...PLACEHOLDER_CHARACTER, name: 'Second Name' });
    expect(renamed.name).toBe('Second Name');
    expect(renamed.id).toBe(LOADED.id);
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
      'https://example.test/content/character-placeholder/manifest.json',
    );

  it('passes when the manifest has a texture for every rig attachment', () => {
    expect(ids.length).toBeGreaterThan(2);
    expect(() => checkCharacterTextures(LOADED, manifest(ids))).not.toThrow();
  });

  it('checks projectile textures: passes with them, fails naming a missing one', () => {
    const character = loadCharacter(presented());
    expect(() => checkCharacterTextures(character, manifest([...ids, 'orb']))).not.toThrow();
    expect(() => checkCharacterTextures(character, manifest(ids))).toThrow(
      'Invalid character textures (/content/character-placeholder/manifest.json): projectile of move "fireball" has no texture "orb"',
    );
  });

  it('fails naming each attachment without a texture', () => {
    const [first, second, ...rest] = ids;
    expect(() => checkCharacterTextures(LOADED, manifest(rest))).toThrow(
      `Invalid character textures (/content/character-placeholder/manifest.json): rig attachment "${first}" has no texture "${first}"; rig attachment "${second}" has no texture "${second}"`,
    );
  });
});
