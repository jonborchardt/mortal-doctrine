// The labs' URL selection (ticket 0548): what a wanted move or clip and frame resolve to once a
// definition changed under them, and the clip keys the Animation Lab lists for a character.
import { MANNEQUIN } from '@mortal-doctrine/character-mannequin';
import { describe, expect, it } from 'vitest';
import { CHARACTER_PACKAGES, loadPackage, validate } from '../src/labs/character/review';
import { clipEntries, findById, resolveSelection } from '../src/labs/selection';

const LIGHT = { id: 'light', last: 10 };
const HEAVY = { id: 'heavy', last: 18 };
const ENTRIES = [LIGHT, HEAVY];

describe('resolveSelection', () => {
  it('keeps the id and the frame while both still exist', () => {
    expect(resolveSelection(ENTRIES, 'heavy', 3)).toEqual({ entry: HEAVY, frame: 3 });
    expect(resolveSelection(ENTRIES, 'heavy', 18)).toEqual({ entry: HEAVY, frame: 18 });
  });

  it('falls back to the first entry when the id is gone or missing', () => {
    expect(resolveSelection(ENTRIES, 'fury-jab', 3)).toEqual({ entry: LIGHT, frame: 3 });
    expect(resolveSelection(ENTRIES, null, 0)).toEqual({ entry: LIGHT, frame: 0 });
  });

  it('clamps the frame when the entry got shorter, and a bad frame to 0', () => {
    const shorter = { id: 'heavy', last: 12 };
    expect(resolveSelection([LIGHT, shorter], 'heavy', 18)).toEqual({ entry: shorter, frame: 12 });
    expect(resolveSelection(ENTRIES, 'light', -4)).toEqual({ entry: LIGHT, frame: 0 });
    expect(resolveSelection(ENTRIES, 'light', Number.NaN)).toEqual({ entry: LIGHT, frame: 0 });
  });

  it('selects nothing from nothing', () => {
    expect(resolveSelection([], 'light', 0)).toBeUndefined();
  });
});

describe('findById', () => {
  it('finds the entry with the id, or the first entry when there is none', () => {
    expect(findById([LIGHT, HEAVY], 'heavy')).toBe(HEAVY);
    expect(findById([LIGHT, HEAVY], 'fury-jab')).toBe(LIGHT);
    expect(findById([LIGHT, HEAVY], null)).toBe(LIGHT);
  });
});

describe('clipEntries', () => {
  const { clips } = MANNEQUIN.presentation;
  const stances = ['standing', 'crouching'];
  // The authored table's keys, flattened without the lab's code: the move and throw keys are read
  // from the definition; the stance keys and the single clips are typed here by hand from the
  // `ClipTable` fields, so a new field needs a line here.
  const expected = [
    ...Object.keys(clips.moves).map((id) => `moves.${id}`),
    ...stances.map((stance) => `hitstun.${stance}`),
    ...stances.map((stance) => `blockstun.${stance}`),
    ...Object.keys(clips.throws).map((id) => `throws.${id}`),
    ...[
      'airStun',
      'landing',
      'falling',
      'down',
      'wakeup',
      'thrown',
      'idle',
      'walk',
      'crouch',
      'air',
      'intro',
      'win',
      'timeOutLoss',
      'ko',
    ],
  ];

  it('lists one entry per clip table key of the mannequin, with the clip duration as last', () => {
    const { character } = validate(MANNEQUIN);
    if (!character) throw new Error('the mannequin does not load');
    const entries = clipEntries(character.clips);
    expect(entries.map(({ id }) => id).sort()).toEqual([...expected].sort());
    for (const { clip, last } of entries) expect(last).toBe(clip.duration);
    // Two keys, one clip: the key is what tells them apart.
    const byKey = new Map(entries.map(({ id, clip }) => [id, clip]));
    expect(byKey.get('moves.fury-jab')?.id).toBe('light');
    expect(byKey.get('moves.light')?.id).toBe('light');
  });

  it('lists the neutral clips of each listed mode value as neutral.<value>.<clip> (#599)', () => {
    const { character } = validate(MANNEQUIN);
    if (!character) throw new Error('the mannequin does not load');
    const { idle, walk, crouch, air } = character.clips;
    const plain = clipEntries(character.clips).map(({ id }) => id);
    // No shipped character authors `clips.neutral`: nothing new is listed for them.
    expect(plain.filter((id) => id.startsWith('neutral'))).toEqual([]);
    const entries = clipEntries({
      ...character.clips,
      neutral: { state: 'stance', values: { fury: { idle: walk, walk, crouch, air } } },
    });
    expect(entries.map(({ id }) => id)).toEqual([
      ...plain,
      'neutral.fury.idle',
      'neutral.fury.walk',
      'neutral.fury.crouch',
      'neutral.fury.air',
    ]);
    const added = entries.find(({ id }) => id === 'neutral.fury.idle');
    expect(added).toEqual({ id: 'neutral.fury.idle', clip: walk, last: walk.duration });
    expect(added?.clip).not.toBe(idle);
  });

  it('lists no entry for the slot attachment per counter value: it is not a clip (#664)', () => {
    const { character } = validate(MANNEQUIN);
    if (!character) throw new Error('the mannequin does not load');
    const stateAttachment = { state: 'whirl', slot: 'sash-tails', values: { '1': 'sash-tails-1' } };
    expect(clipEntries({ ...character.clips, stateAttachment })).toEqual(
      clipEntries(character.clips),
    );
  });
});

describe('loadPackage', () => {
  it('loads the mannequin package valid', async () => {
    expect((await loadPackage(CHARACTER_PACKAGES[0])).problems).toEqual([]);
  });

  it('reports a package whose import throws as one problem at character', async () => {
    const entry = {
      ...CHARACTER_PACKAGES[0],
      load: () => Promise.reject(new Error('Invalid clip "light": clip.duration: too small')),
    };
    expect(await loadPackage(entry)).toEqual({
      character: undefined,
      problems: [{ path: 'character', message: 'Invalid clip "light": clip.duration: too small' }],
    });
  });
});
