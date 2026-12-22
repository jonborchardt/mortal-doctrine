/// <reference types="node" />
// The mannequin character package through public entry points: the definition loads, its clip
// table covers every move, every move starts in a scripted headless run, and the package's
// manifest covers the rig. Node only here, to read the package's own assets.
import { existsSync, readFileSync } from 'node:fs';
import { checkCharacterTextures, clipCoverage, loadCharacter } from '@mortal-doctrine/match-view';
import { MANNEQUIN_CHARACTER } from '@mortal-doctrine/match-view/testing';
import { parseTextureManifest } from '@mortal-doctrine/renderer';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  parseCharacterDefinition,
  step,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { MANNEQUIN } from '../src/index';

const LOADED = loadCharacter(MANNEQUIN);
const assetsUrl = new URL('../assets/', import.meta.url);
const manifestUrl = new URL('manifest.json', assetsUrl);

describe('mannequin definition', () => {
  it('loads, with the manifest URL derived from its id', () => {
    expect(LOADED.manifestUrl).toBe('/content/character-mannequin/manifest.json');
    expect(parseCharacterDefinition(MANNEQUIN).id).toBe('mannequin');
  });

  it('loads to an equal value from a JSON round trip', () => {
    expect(loadCharacter(JSON.parse(JSON.stringify(MANNEQUIN)))).toEqual(LOADED);
  });

  it('is the match-view fixture itself, not a copy', () => {
    expect(MANNEQUIN).toBe(MANNEQUIN_CHARACTER);
  });

  it('has a clip for every move and throw', () => {
    expect(clipCoverage(LOADED.gameplay.combat.moves, LOADED.clips)).toEqual([]);
  });
});

describe('mannequin assets', () => {
  const textures = parseTextureManifest(
    JSON.parse(readFileSync(manifestUrl, 'utf8')),
    manifestUrl.href,
  );

  it('has exactly one texture per rig attachment', () => {
    const attachments = LOADED.rig.attachments.map(({ id }) => id);
    expect(attachments).toHaveLength(15);
    expect(Object.keys(textures).sort()).toEqual([...new Set(attachments)].sort());
    expect(() => checkCharacterTextures(LOADED, textures)).not.toThrow();
  });

  it('names only files that exist under assets/', () => {
    for (const url of Object.values(textures)) {
      expect(url.startsWith(assetsUrl.href), url).toBe(true);
      expect(existsSync(new URL(url)), url).toBe(true);
    }
  });
});

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3, A4, A5, A6 } = InputBit;
const { gameplay } = parseCharacterDefinition(MANNEQUIN);

function session(): SimulationState {
  return createInitialState({
    commands: gameplay.commands,
    combat: [gameplay.combat, gameplay.combat],
    movement: [gameplay.movement, gameplay.movement],
  });
}

/** `state` with `player` holding `amount` of `resource`. */
function holding(
  state: SimulationState,
  player: 0 | 1,
  resource: string,
  amount: number,
): SimulationState {
  const combat: [SimulationState['combat'][0], SimulationState['combat'][1]] = [...state.combat];
  const fighter = combat[player];
  combat[player] = { ...fighter, resources: { ...fighter.resources, [resource]: amount } };
  return { ...state, combat };
}

/** Player 1 against the right wall and player 0 7000 away: in reach of the light and the heavy. */
function close(): SimulationState {
  const initial = session();
  const [p0, p1] = initial.fighters;
  return {
    ...initial,
    fighters: [
      { ...p0, x: 86_000 },
      { ...p1, x: 93_000 },
    ],
  };
}

/** Inputs by frame for each player (0 where none is given). */
const at =
  (p0: Record<number, InputFrame>, p1: Record<number, InputFrame> = {}) =>
  (frame: number): [InputFrame, InputFrame] => [p0[frame] ?? 0, p1[frame] ?? 0];
/** `input` held on frames `from..to`. */
const held = (from: number, to: number, input: InputFrame): Record<number, InputFrame> =>
  Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [from + i, input]));
const qcf = (button: InputFrame) => ({ 0: DOWN, 1: DOWN | RIGHT, 2: RIGHT, 3: RIGHT | button });

/**
 * One scripted run per move: who performs it, the state it starts from and the inputs. Player 0
 * faces right. The two stun moves are player 1's answer to player 0's light (the burst, out of
 * hitstun for 1 focus) and heavy (the guard cancel, out of blockstun for 25 meter); the super
 * costs 50 meter. The input patterns are those of the simulation's move-set, stun-actions and
 * projectiles tests.
 */
const SCRIPTS: readonly {
  id: string;
  player: 0 | 1;
  state: () => SimulationState;
  inputs: (frame: number) => [InputFrame, InputFrame];
}[] = [
  { id: 'light', player: 0, state: session, inputs: at({ 0: A1 }) },
  { id: 'heavy', player: 0, state: session, inputs: at({ 0: A3 }) },
  { id: 'low', player: 0, state: session, inputs: at({ ...held(0, 19, DOWN), 1: DOWN | A1 }) },
  { id: 'jump-attack', player: 0, state: session, inputs: at({ 0: UP, 1: A2 }) },
  { id: 'overhead', player: 0, state: session, inputs: at({ 0: A2 }) },
  { id: 'lunge', player: 0, state: session, inputs: at({ 0: A4 }) },
  { id: 'sweep', player: 0, state: session, inputs: at({ ...held(0, 29, DOWN), 1: DOWN | A3 }) },
  { id: 'launcher', player: 0, state: session, inputs: at({ 0: A6 }) },
  { id: 'special', player: 0, state: session, inputs: at(qcf(A2)) },
  {
    id: 'super',
    player: 0,
    state: () => holding(session(), 0, 'meter', 50),
    inputs: at(qcf(A1)),
  },
  { id: 'fireball', player: 0, state: session, inputs: at(qcf(A3)) },
  {
    id: 'wall-bounce',
    player: 0,
    state: session,
    inputs: at({ ...held(0, 39, DOWN), 1: DOWN | A4 }),
  },
  {
    id: 'ground-bounce',
    player: 0,
    state: session,
    inputs: at({ ...held(0, 39, DOWN), 1: DOWN | A6 }),
  },
  { id: 'throw', player: 0, state: session, inputs: at({ 0: A5 }) },
  { id: 'back-throw', player: 0, state: session, inputs: at({ 0: LEFT | A5 }) },
  { id: 'burst', player: 1, state: close, inputs: at({ 0: A1 }, { 5: A4 | A6 }) },
  {
    id: 'guard-cancel',
    player: 1,
    state: () => holding(close(), 1, 'meter', 25),
    inputs: at({ 0: A3 }, { ...held(0, 4, RIGHT), 8: A3 | A4 }),
  },
];

describe('mannequin moves', () => {
  it('has a script for exactly the definition moves', () => {
    expect(SCRIPTS.map(({ id }) => id).sort()).toEqual(
      MANNEQUIN.gameplay.combat.moves.map(({ id }) => id).sort(),
    );
    expect(SCRIPTS).toHaveLength(17);
  });

  it.each(SCRIPTS)('$id starts from its scripted inputs', ({ id, player, state, inputs }) => {
    let current = state();
    const events: SimulationEvent[] = [];
    for (let i = 0; i < 20; i++) {
      const result = step(current, inputs(current.frame));
      current = result.state;
      events.push(...result.events);
    }
    expect(events.filter((event) => event.type === 'move-start')).toContainEqual(
      expect.objectContaining({ player, move: id }),
    );
  });
});
