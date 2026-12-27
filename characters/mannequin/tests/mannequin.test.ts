/// <reference types="node" />
// The mannequin character package through public entry points: the definition loads, its clip
// table covers every move, every move starts in a scripted headless run, and the package's
// manifest covers the rig and the projectile art, and its own presentation. Node only here, to
// read the package's own assets.
import { existsSync, readFileSync } from 'node:fs';
import {
  checkCharacterTextures,
  clipCoverage,
  loadCharacter,
  ownPresentation,
} from '@mortal-doctrine/match-view';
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

  it('holds its eighteen moves in priority order, the fury-jab directly before the light', () => {
    // The first move that can start wins: a motion's move comes before the move of the button
    // it also fires, the back throw before the throw, and the two stun-only moves last.
    expect(MANNEQUIN.gameplay.combat.moves.map(({ id }) => id)).toEqual([
      'super',
      'special',
      'fireball',
      'heavy',
      'fury-jab',
      'light',
      'lunge',
      'low',
      'jump-attack',
      'overhead',
      'sweep',
      'launcher',
      'back-throw',
      'throw',
      'wall-bounce',
      'ground-bounce',
      'guard-cancel',
      'burst',
    ]);
    const { moves: clips } = MANNEQUIN.presentation.clips;
    expect(clips['fury-jab']).toBe(clips.light);
  });

  it("defines the generic commands, then its moves' commands, each once", () => {
    expect(MANNEQUIN.gameplay.commands.map(({ id }) => id)).toEqual([
      'quarter-circle',
      'dragon-punch',
      'half-circle',
      'spin',
      'charge',
      'chord',
      'release',
      'punch',
      'kick',
      'heavy',
      'special',
      'super',
      'fireball',
      'lunge',
      'launcher',
      'throw',
      'back-throw',
      'guard-cancel',
      'burst',
    ]);
  });

  it('has a clip for every move and throw', () => {
    expect(clipCoverage(LOADED.gameplay.combat.moves, LOADED.clips)).toEqual([]);
  });
});

describe('mannequin match clips (M4.04)', () => {
  it('has the intro, win, time-out loss and KO clips, loaded', () => {
    const { clips } = MANNEQUIN.presentation;
    expect([clips.intro.id, clips.win.id, clips.timeOutLoss.id, clips.ko.id]).toEqual([
      'intro',
      'win',
      'time-out-loss',
      'ko',
    ]);
    for (const key of ['intro', 'win', 'timeOutLoss', 'ko'] as const) {
      expect(LOADED.clips[key]?.id, key).toBe(clips[key].id);
    }
    expect(clipCoverage([], LOADED.clips)).toEqual([]);
    expect(LOADED.name).toBe('Mannequin');
  });
});

describe('mannequin assets', () => {
  const textures = parseTextureManifest(
    JSON.parse(readFileSync(manifestUrl, 'utf8')),
    manifestUrl.href,
  );

  it('has exactly one texture per rig attachment, and one per projectile texture', () => {
    const attachments = LOADED.rig.attachments.map(({ id }) => id);
    expect(attachments).toHaveLength(15);
    expect(Object.keys(textures).sort()).toEqual([...new Set(attachments), 'fireball'].sort());
    expect(() => checkCharacterTextures(LOADED, textures)).not.toThrow();
  });

  it("draws the fireball's projectile with a texture of the manifest", () => {
    expect(LOADED.presentation.projectiles).toEqual({ fireball: 'fireball' });
    expect(Object.hasOwn(textures, 'fireball')).toBe(true);
    const { fireball, ...rest } = textures;
    expect(fireball).toMatch(/\/textures\/fireball@2x\.png$/);
    expect(() => checkCharacterTextures(LOADED, rest)).toThrow(
      'projectile of move "fireball" has no texture "fireball"',
    );
  });

  it('names only files that exist under assets/', () => {
    for (const url of Object.values(textures)) {
      expect(url.startsWith(assetsUrl.href), url).toBe(true);
      expect(existsSync(new URL(url)), url).toBe(true);
    }
  });
});

describe('mannequin presentation', () => {
  const { effects, cues } = LOADED.presentation;

  it('declares its own effects and cues, under its id', () => {
    expect(effects.map(({ id }) => id)).toEqual([
      'mannequin/fireball-flash',
      'mannequin/fireball-burst',
      'mannequin/fireball-charge',
      'mannequin/special-rush',
      'mannequin/special-crash',
      'mannequin/super-flare',
      'mannequin/super-crash',
    ]);
    expect(cues.map(({ id }) => id)).toEqual([
      'mannequin/fireball-cast',
      'mannequin/fireball-charge',
      'mannequin/fireball-burst',
      'mannequin/special-rush',
      'mannequin/special-crash',
      'mannequin/super-flare',
      'mannequin/super-crash',
    ]);
  });

  it("maps the start and the hit of its three specials, the fireball's spawn, and nothing else", () => {
    const chest = { x: 0, y: 11_000 };
    expect(ownPresentation(LOADED, 'projectile-spawn', 'fireball')).toEqual({
      effect: { effect: 'mannequin/fireball-flash' },
      cue: 'mannequin/fireball-cast',
    });
    // The hit has its own cue, off the core thump (Specials and normals, ticket 0684).
    expect(ownPresentation(LOADED, 'hit', 'fireball')).toEqual({
      effect: { effect: 'mannequin/fireball-burst' },
      cue: 'mannequin/fireball-burst',
    });
    expect(ownPresentation(LOADED, 'move-start', 'fireball')).toEqual({
      effect: { effect: 'mannequin/fireball-charge', offset: chest },
      cue: 'mannequin/fireball-charge',
    });
    expect(ownPresentation(LOADED, 'move-start', 'special')).toEqual({
      effect: { effect: 'mannequin/special-rush', offset: chest },
      cue: 'mannequin/special-rush',
    });
    expect(ownPresentation(LOADED, 'hit', 'special')).toEqual({
      effect: { effect: 'mannequin/special-crash' },
      cue: 'mannequin/special-crash',
    });
    expect(ownPresentation(LOADED, 'move-start', 'super')).toEqual({
      effect: { effect: 'mannequin/super-flare', offset: chest },
      cue: 'mannequin/super-flare',
    });
    expect(ownPresentation(LOADED, 'hit', 'super')).toEqual({
      effect: { effect: 'mannequin/super-crash' },
      cue: 'mannequin/super-crash',
    });
    expect(Object.keys(LOADED.presentation.mapping.moves).sort()).toEqual([
      'fireball',
      'special',
      'super',
    ]);
    expect(LOADED.presentation.mapping.events).toEqual({});
    expect(ownPresentation(LOADED, 'block', 'fireball')).toEqual({});
    expect(ownPresentation(LOADED, 'hit', 'light')).toEqual({});
    expect(ownPresentation(LOADED, 'move-start', 'light')).toEqual({});
  });

  // docs/content-conventions.md, "Specials and normals" (ticket 0671): a normal (a move whose
  // command has no motion of two or more steps) starts with the core command flash and tone only.
  it('starts no normal with an effect or a cue of its own', () => {
    const { commands, combat } = LOADED.gameplay;
    const special = (command: string) =>
      (commands.find(({ id }) => id === command)?.motion?.length ?? 0) >= 2;
    const normals = combat.moves.filter((move) => !special(move.command));
    expect(normals.length).toBeGreaterThan(0);
    for (const { id } of normals) {
      expect(LOADED.presentation.mapping.moves[id]?.['move-start'], id).toBeUndefined();
    }
  });
});

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3, A4, A5, A6 } = InputBit;
const { gameplay } = parseCharacterDefinition(MANNEQUIN);
/** The `stance` mode's declared duration, in frames. */
const STANCE_FRAMES = (() => {
  const frames = gameplay.combat.state?.flatMap((entry) =>
    entry.kind === 'mode' && entry.id === 'stance' ? [entry.frames] : [],
  )[0];
  if (frames === undefined)
    throw new Error('The mannequin stance mode declares no duration (`frames`)');
  return frames;
})();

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

/** `state` with `player`'s named state set (mode values by index) and the timed `stance` timer. */
function named(
  state: SimulationState,
  player: 0 | 1,
  values: Readonly<Record<string, number>>,
): SimulationState {
  const combat: [SimulationState['combat'][0], SimulationState['combat'][1]] = [...state.combat];
  const fighter = combat[player];
  const next = { ...fighter.state, ...values };
  combat[player] = {
    ...fighter,
    state: next,
    ...(next.stance ? { stateTimers: { stance: STANCE_FRAMES } } : {}),
  };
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
 * costs 50 meter; the fury-jab needs the `fury` stance. The input patterns are those of the
 * simulation's move-set, stun-actions and projectiles tests.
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
  {
    id: 'fury-jab',
    player: 0,
    state: () => named(session(), 0, { stance: 1 }),
    inputs: at({ 0: A1 }),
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
    expect(SCRIPTS).toHaveLength(18);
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

describe('the fury-jab', () => {
  /** Move starts of player 0 over 10 ticks (the fury-jab is 11 frames): A1 on 0, A3 on 5. */
  function starts(state: SimulationState): string[] {
    const inputs = at({ 0: A1, 5: A3 });
    let current = state;
    const started: string[] = [];
    for (let i = 0; i < 10; i++) {
      const result = step(current, inputs(current.frame));
      current = result.state;
      for (const event of result.events) {
        if (event.type === 'move-start' && event.player === 0) started.push(event.move);
      }
    }
    return started;
  }

  it('starts in the fury stance only; otherwise the light does', () => {
    expect(starts(session())).toEqual(['light']);
    expect(starts(named(session(), 0, { stance: 1 }))[0]).toBe('fury-jab');
  });

  it('cancels into the heavy only while marked is set', () => {
    expect(starts(named(session(), 0, { stance: 1 }))).toEqual(['fury-jab']);
    expect(starts(named(session(), 0, { stance: 1, marked: 1 }))).toEqual(['fury-jab', 'heavy']);
  });
});
