// The Combat Sandbox's fighter choice (ticket 0585): each player picks a loaded character
// package. Two mannequins, the default, are the playground the lab always ran; the Bishop mounts
// as either player, starts his own moves and is posed from his own clips.
import { clipFor, poseFor } from '@mortal-doctrine/match-view';
import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
import { createInitialState, step } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { CHARACTER_PACKAGES, loadPackage } from '../src/labs/character/review';
import { CHARACTERS, PLAYGROUND_SESSION } from '../src/labs/fighters';
import {
  DEFAULT_FIGHTERS,
  fightersLabel,
  playground,
  SANDBOX_FIGHTERS,
} from '../src/labs/sandbox/fighters';

const { A1, A4 } = InputBit;

describe('the sandbox fighter choice', () => {
  it('offers the mannequin first, then the Bishop', () => {
    expect(SANDBOX_FIGHTERS.map(({ id }) => id)).toEqual(['mannequin', 'bishop']);
    expect(SANDBOX_FIGHTERS[0]).toBe(CHARACTERS[0]);
    expect(DEFAULT_FIGHTERS).toEqual(['mannequin', 'mannequin']);
  });

  it('gives the unchanged playground for two mannequins', () => {
    const { characters, session } = playground(DEFAULT_FIGHTERS);
    expect(characters).toEqual(CHARACTERS);
    expect(session).toEqual(PLAYGROUND_SESSION);
    expect(fightersLabel(DEFAULT_FIGHTERS)).toBe('Two mannequin fighters');
  });

  it.each([
    { ids: ['bishop', 'mannequin'], bishop: 0, label: 'The Bishop and Mannequin' },
    { ids: ['mannequin', 'bishop'], bishop: 1, label: 'Mannequin and The Bishop' },
    { ids: ['bishop', 'bishop'], bishop: 0, label: 'The Bishop and The Bishop' },
  ] as const)('mounts the Bishop as a player: $label', ({ ids, bishop, label }) => {
    const { characters, session } = playground(ids);
    expect(fightersLabel(ids)).toBe(label);
    expect(characters[bishop].manifestUrl).toBe('/content/character-bishop/manifest.json');
    // The Sandbox's free-play rules are on both fighters, whatever the character.
    for (const combat of session.combat) {
      expect(combat).toMatchObject({ refillOnComboEnd: true, airBlock: true });
    }
    let state = createInitialState(session);
    expect(state.combat[bishop].data.moves).toHaveLength(27);

    // A1 starts his fastest New Testament button; its pose comes from his own clip.
    const press = (bit: number): FrameInputs => (bishop === 0 ? [bit, 0] : [0, bit]);
    state = step(state, press(A1)).state;
    expect(state.combat[bishop].action).toMatchObject({ kind: 'move', move: 'open-hand' });
    const { clip } = clipFor(characters[bishop].clips, state, bishop);
    expect(clip.id).toBe('open-hand');
    expect(poseFor(characters[bishop].clips, state, bishop).bones).toHaveProperty('mitre');

    // Once it has ended, A4 switches his Testament: the same button is then the pole jab.
    for (let tick = 0; tick < 20; tick++) state = step(state, [0, 0]).state;
    state = step(state, press(A4)).state;
    expect(state.combat[bishop].action).toMatchObject({ kind: 'move', move: 'turn-old' });
    for (let tick = 0; tick < 20; tick++) state = step(state, [0, 0]).state;
    state = step(state, press(A1)).state;
    expect(state.combat[bishop].action).toMatchObject({ kind: 'move', move: 'pole-jab' });
  });
});

describe('the character labs list', () => {
  it('lists the mannequin first, then the Bishop, and both load valid', async () => {
    expect(CHARACTER_PACKAGES.map(({ id }) => id)).toEqual(['mannequin', 'bishop']);
    for (const entry of CHARACTER_PACKAGES) {
      const { character, problems } = await loadPackage(entry);
      expect(problems, entry.id).toEqual([]);
      expect(character?.id).toBe(entry.id);
      expect(character?.name).toBe(entry.name);
    }
  });
});
