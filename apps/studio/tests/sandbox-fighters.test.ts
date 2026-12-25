// The Combat Sandbox's fighter choice (tickets 0585, 0588): each player picks a loaded character
// package. Two mannequins, the default, are the playground the lab always ran; the Bishop and
// the Dervish each mount as either player, start their own moves and are posed from their own
// clips.
import { BISHOP } from '@mortal-doctrine/character-bishop';
import { DERVISH } from '@mortal-doctrine/character-dervish';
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

const { LEFT, RIGHT, UP, A1, A3, A4 } = InputBit;

describe('the sandbox fighter choice', () => {
  it('offers the mannequin first, then the Bishop and the Dervish', () => {
    expect(SANDBOX_FIGHTERS.map(({ id }) => id)).toEqual(['mannequin', 'bishop', 'dervish']);
    expect(SANDBOX_FIGHTERS[0]).toBe(CHARACTERS[0]);
    expect(DEFAULT_FIGHTERS).toEqual(['mannequin', 'mannequin']);
  });

  it('gives the unchanged playground for two mannequins', () => {
    const { characters, session } = playground(DEFAULT_FIGHTERS);
    expect(characters).toEqual(CHARACTERS);
    expect(session).toEqual(PLAYGROUND_SESSION);
    for (const combat of session.combat) expect(combat.airBlock).toBe(true);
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
    // Health refills for both fighters, whatever the character. Air blocking is the mannequin's
    // playground rule: a character package keeps its own data's value (off for the Bishop).
    session.combat.forEach((combat, player) => {
      expect(combat.refillOnComboEnd).toBe(true);
      if (ids[player] === 'mannequin') expect(combat.airBlock).toBe(true);
      else expect(combat.airBlock).toBe(BISHOP.gameplay.combat.airBlock);
      if (ids[player] === 'bishop') expect(combat.airBlock).not.toBe(true);
    });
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

  it.each([
    { ids: ['dervish', 'mannequin'], dervish: 0, label: 'The Dervish and Mannequin' },
    { ids: ['mannequin', 'dervish'], dervish: 1, label: 'Mannequin and The Dervish' },
    { ids: ['bishop', 'dervish'], dervish: 1, label: 'The Bishop and The Dervish' },
    { ids: ['dervish', 'dervish'], dervish: 0, label: 'The Dervish and The Dervish' },
  ] as const)('mounts the Dervish as a player: $label', ({ ids, dervish, label }) => {
    const { characters, session } = playground(ids);
    expect(fightersLabel(ids)).toBe(label);
    expect(characters[dervish].manifestUrl).toBe('/content/character-dervish/manifest.json');
    // As for the Bishop: health refills for both, air blocking only for a mannequin; a character
    // package keeps its own data's value (off for the Dervish and the Bishop).
    session.combat.forEach((combat, player) => {
      expect(combat.refillOnComboEnd).toBe(true);
      if (ids[player] === 'mannequin') expect(combat.airBlock).toBe(true);
      else expect(combat.airBlock).not.toBe(true);
      if (ids[player] === 'dervish') {
        expect(combat.airBlock).toBe(DERVISH.gameplay.combat.airBlock);
      }
    });
    let state = createInitialState(session);
    expect(state.combat[dervish].data.moves).toHaveLength(26);

    // A1 starts his fastest button; its pose comes from his own clip, on his own rig.
    const press = (bit: number): FrameInputs => (dervish === 0 ? [bit, 0] : [0, bit]);
    state = step(state, press(A1)).state;
    expect(state.combat[dervish].action).toMatchObject({ kind: 'move', move: 'palm' });
    expect(clipFor(characters[dervish].clips, state, dervish).clip.id).toBe('palm');
    const { bones } = poseFor(characters[dervish].clips, state, dervish);
    expect(bones).toHaveProperty('hat');
    expect(bones).toHaveProperty('streamer-ribbon-tip');

    // Once it has ended, A4 is his spin, which builds whirl as it starts.
    for (let tick = 0; tick < 20; tick++) state = step(state, [0, 0]).state;
    state = step(state, press(A4)).state;
    expect(state.combat[dervish].action).toMatchObject({ kind: 'move', move: 'spin' });
    expect(clipFor(characters[dervish].clips, state, dervish).clip.id).toBe('spin');
  });
});

describe('air blocking in a Bishop and mannequin match', () => {
  // Enough ticks of the Bishop walking right for the pushboxes to meet from the start positions.
  const WALK_IN_TICKS = 105;
  // Longer than a jump plus the strike and its hitstun or blockstun, so the contact is recorded.
  const EXCHANGE_FRAMES = 70;
  // The frame, counted from the jump, on which the attacker presses A3 so that the strike's
  // active frames meet the jumper while it is still in the air.
  const MANNEQUIN_HEAVY_PRESS = 30;
  const BISHOP_GLAD_HAND_PRESS = 21;

  /**
   * The Bishop (player 1) walks in until the fighters touch; then `defender` jumps straight up on
   * frame 0 and holds back in the air, and the other presses its A3 strike on `press` so that it
   * reaches the jumper in the air. Returns the first contact (its event and whether the jumper
   * was then grounded), the jumper's stuns and the last state.
   *
   * The numbers follow the current mannequin and Bishop move data: a change to a jump arc, a walk
   * speed or a strike's startup can move them.
   */
  const jumpAndGuard = (defender: 0 | 1, press: number) => {
    let state = createInitialState(playground(['bishop', 'mannequin']).session);
    for (let tick = 0; tick < WALK_IN_TICKS; tick++) state = step(state, [RIGHT, 0]).state;
    let contact;
    const stuns: string[] = [];
    for (let frame = 0; frame < EXCHANGE_FRAMES; frame++) {
      const guard = frame === 0 ? UP : defender === 0 ? LEFT : RIGHT;
      const strike = frame === press ? A3 : 0;
      const result = step(state, defender === 0 ? [guard, strike] : [strike, guard]);
      state = result.state;
      const { action } = state.combat[defender];
      if (action.kind === 'stun') stuns.push(action.stun);
      const event = result.events.find(({ type }) => type === 'hit' || type === 'block');
      if (event && !contact) contact = { event, grounded: state.fighters[defender].grounded };
    }
    return { contact, stuns, state };
  };

  it('a jumping Bishop holding back is hit by the mannequin heavy: he keeps his own data', () => {
    const { contact, stuns, state } = jumpAndGuard(0, MANNEQUIN_HEAVY_PRESS);
    expect(contact?.event).toMatchObject({ type: 'hit', attacker: 1, defender: 0, move: 'heavy' });
    expect(contact?.grounded).toBe(false);
    expect(stuns).not.toContain('air-blockstun');
    expect(jumpAndGuard(0, MANNEQUIN_HEAVY_PRESS).state).toEqual(state);
  });

  it('a jumping mannequin holding back blocks the Bishop glad-hand', () => {
    const { contact, stuns, state } = jumpAndGuard(1, BISHOP_GLAD_HAND_PRESS);
    expect(contact?.event).toMatchObject({
      type: 'block',
      attacker: 0,
      defender: 1,
      move: 'glad-hand',
    });
    expect(contact?.grounded).toBe(false);
    expect(stuns).toContain('air-blockstun');
    expect(jumpAndGuard(1, BISHOP_GLAD_HAND_PRESS).state).toEqual(state);
  });
});

describe('the character labs list', () => {
  it('lists the mannequin first, then the Bishop and the Dervish, and all load valid', async () => {
    expect(CHARACTER_PACKAGES.map(({ id }) => id)).toEqual(['mannequin', 'bishop', 'dervish']);
    for (const entry of CHARACTER_PACKAGES) {
      const { character, problems } = await loadPackage(entry);
      expect(problems, entry.id).toEqual([]);
      expect(character?.id).toBe(entry.id);
      expect(character?.name).toBe(entry.name);
    }
  });
});
