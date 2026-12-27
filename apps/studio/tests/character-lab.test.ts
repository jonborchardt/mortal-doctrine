// The Character Lab's derived tables (ticket 0547) against the mannequin definition and the
// production functions they show: validation, move list, cancel graph, availability at rest and
// the preview snapshot.
import { MANNEQUIN } from '@mortal-doctrine/character-mannequin';
import { moveAvailability, moveFrames, movePhase, projectileBoxes } from '@mortal-doctrine/combat';
import { simulationStateSchema } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  availabilityRows,
  cancelRows,
  keyPoses,
  moveRows,
  presentedEvents,
  reasonText,
  snapshot,
  startValues,
  validate,
  type MoveRow,
} from '../src/labs/character/review';

const loaded = validate(MANNEQUIN).character;
if (!loaded) throw new Error('the mannequin does not load');
const character = loaded;
const { moves } = character.gameplay.combat;
const REST = startValues(character);
const moveAt = (index: number) => {
  const move = moves[index];
  if (!move) throw new Error(`no move ${index}`);
  return move;
};

describe('validation', () => {
  it('finds no problem in the mannequin', () => {
    expect(validate(MANNEQUIN).problems).toEqual([]);
  });

  it('reports each problem of an invalid definition with its path', () => {
    const broken = structuredClone(MANNEQUIN) as unknown as {
      gameplay: { combat: { moves: { command: string }[] } };
    };
    const [first, , third] = broken.gameplay.combat.moves;
    if (!first || !third) throw new Error('the mannequin has fewer than three moves');
    first.command = 'nope';
    third.command = 'neither';
    const result = validate(broken);
    expect(result.character).toBeUndefined();
    expect(result.problems).toEqual([
      { path: 'character.gameplay.combat.moves.0.command', message: 'unknown command "nope"' },
      { path: 'character.gameplay.combat.moves.2.command', message: 'unknown command "neither"' },
    ]);
  });

  it('reports an invalid clip at its definition path, one item per problem', () => {
    const broken = structuredClone(MANNEQUIN) as unknown as {
      presentation: { clips: { moves: Record<string, { duration: number }> } };
    };
    // `fury-jab` shares the light's clip, and `structuredClone` keeps the sharing.
    broken.presentation.clips.moves.light!.duration = 10;
    const beyond =
      'Invalid clip "light": bone "upper-arm-right" rotation key frame 11 is beyond duration 10; ' +
      'bone "hand-right" rotation key frame 11 is beyond duration 10';
    const result = validate(broken);
    expect(result.character).toBeUndefined();
    expect(result.problems).toEqual([
      { path: 'character.presentation.clips.moves.light', message: beyond },
      { path: 'character.presentation.clips.moves.fury-jab', message: beyond },
      // The coverage checks run in the move list's order, where the fury-jab comes first.
      {
        path: 'character.presentation.clips.moves.fury-jab',
        message: 'Clip for move "fury-jab" is 10 frames long; the move is 11',
      },
      {
        path: 'character.presentation.clips.moves.light',
        message: 'Clip for move "light" is 10 frames long; the move is 11',
      },
    ]);
  });

  it('reports a problem without a path at the definition', () => {
    const { problems } = validate({ schemaVersion: 99 });
    expect(problems.map(({ path }) => path)).toEqual(['character']);
    expect(problems[0]?.message).toContain('schemaVersion 99');
  });
});

it('lists every move with its frame data', () => {
  const frameData = ({
    id,
    startup,
    active,
    recovery,
  }: Pick<MoveRow, 'id' | 'startup' | 'active' | 'recovery'>) => ({
    id,
    startup,
    active,
    recovery,
  });
  const rows = moveRows(character);
  expect(rows.map(frameData)).toEqual(moves.map(frameData));
  expect(rows.map(({ total }) => total)).toEqual(
    moves.map(({ startup, active, recovery }) => startup + active + recovery),
  );
  expect(rows.find(({ id }) => id === 'super')).toMatchObject({ cost: '50 meter' });
  expect(rows.find(({ id }) => id === 'fury-jab')).toMatchObject({ requires: 'stance = fury' });
});

it('lists every cancel entry of every move, one row each', () => {
  const row = (
    source: string,
    into: string,
    window: string,
    on: string,
    requires = '',
    cost = '',
  ) => ({ source, into, window, on, requires, cost });
  expect(cancelRows(character)).toEqual([
    row('special', 'super', '7..14', 'either'),
    row('heavy', 'special', '5..9', 'either'),
    row('heavy', 'special', '10..16', 'either', '', '30 meter'),
    row('fury-jab', 'heavy', '4..7', 'always', 'marked = 1'),
    row('light', 'heavy', '4..7', 'hit'),
    row('light', 'special', '4..7', 'hit'),
  ]);
});

describe('availability at rest', () => {
  it('is moveAvailability in move-list order, each reason as text', () => {
    const state = snapshot(character, REST);
    const { moves: entries } = moveAvailability(state.combat, state.fighters, 0);
    const rows = availabilityRows(character, REST);
    expect(rows.map(({ move }) => move)).toEqual(moves.map(({ id }) => id));
    expect(rows).toEqual(
      entries.map(({ move, reasons }, index) => ({
        move,
        available: reasons.length === 0,
        reasons: reasons.map((reason) => reasonText(reason, moveAt(index))),
      })),
    );
    const byMove = Object.fromEntries(rows.map((row) => [row.move, row]));
    expect(byMove.super).toEqual({
      move: 'super',
      available: false,
      reasons: ['cost: not enough meter'],
    });
    expect(byMove['fury-jab']).toEqual({
      move: 'fury-jab',
      available: false,
      reasons: ['requires stance = fury'],
    });
    expect(byMove.light).toEqual({ move: 'light', available: true, reasons: [] });
  });

  it('follows the chosen resources and named state', () => {
    const rows = availabilityRows(character, {
      state: { ...REST.state, stance: 1 },
      resources: { ...REST.resources, meter: 50 },
    });
    const byMove = Object.fromEntries(rows.map((row) => [row.move, row]));
    expect(byMove.super?.available).toBe(true);
    expect(byMove['fury-jab']).toEqual({ move: 'fury-jab', available: true, reasons: [] });
  });
});

describe('preview snapshot', () => {
  it('is a valid state with player 0 in the move on the frame and the chosen values', () => {
    const state = snapshot(
      character,
      {
        state: { ...REST.state, stance: 1, marked: 1 },
        resources: { ...REST.resources, meter: 70 },
      },
      { move: 'low', frame: 5 },
    );
    expect(simulationStateSchema.parse(state)).toEqual(state);
    expect(state.combat[0].action).toEqual({
      kind: 'move',
      move: 'low',
      frame: 5,
      connected: [],
      blocked: [],
    });
    expect(state.combat[0].resources).toEqual({ meter: 70, focus: 1 });
    expect(state.combat[0].state).toEqual({ marked: 1, streak: 0, stance: 1 });
    expect(state.combat[0].stateTimers).toEqual({ stance: 90 });
    expect(state.fighters[0].crouching).toBe(true);
    expect(state.frame).toBe(0);
  });

  it('rejects a frame outside the move', () => {
    expect(() => snapshot(character, REST, { move: 'light', frame: 99 })).toThrow();
  });
});

it('takes the key poses on the first frame of each phase', () => {
  for (const move of moves) {
    const [startup, active, recovery] = keyPoses(move);
    if (startup.frame !== null) expect(movePhase(move, startup.frame)).toBe('startup');
    expect(movePhase(move, active.frame ?? -1)).toBe('active');
    if (recovery.frame !== null) expect(movePhase(move, recovery.frame)).toBe('recovery');
  }
  const [first] = moves;
  if (!first) throw new Error('no move');
  expect(keyPoses({ ...first, startup: 0, recovery: 0 })).toEqual([
    { phase: 'startup', frame: null },
    { phase: 'active', frame: 0 },
    { phase: 'recovery', frame: null },
  ]);
});

// Ticket 0581: what the stepped frame shows and plays.
describe('presented events', () => {
  const byId = (id: string) => {
    const move = moves.find((entry) => entry.id === id);
    if (!move) throw new Error(`no move ${id}`);
    return move;
  };
  const at = (id: string, frame: number) =>
    presentedEvents(character, byId(id), frame, snapshot(character, REST, { move: id, frame }));

  it("gives the fireball's spawn frame the mannequin's own effect and cue, where it spawns", () => {
    const fireball = byId('fireball');
    const spawn = fireball.projectile!;
    const state = snapshot(character, REST, { move: 'fireball', frame: spawn.frame });
    const { x, y } = state.fighters[0];
    expect(presentedEvents(character, fireball, spawn.frame, state)).toEqual([
      {
        event: {
          type: 'projectile-spawn',
          frame: state.frame,
          player: 0,
          id: state.frame,
          move: 'fireball',
          x: x + spawn.offset.x,
          y: y + spawn.offset.y,
        },
        effect: 'mannequin/fireball-flash',
        cues: ['mannequin/fireball-cast'],
      },
    ]);
  });

  it("gives a first frame its move-start: a special's own, a normal's unmapped; other frames nothing", () => {
    expect(at('fireball', 0)).toEqual([
      {
        event: { type: 'move-start', frame: 0, player: 0, move: 'fireball' },
        effect: 'mannequin/fireball-charge',
        cues: ['mannequin/fireball-charge'],
      },
    ]);
    expect(at('light', 0)).toEqual([
      {
        event: { type: 'move-start', frame: 0, player: 0, move: 'light' },
        effect: null,
        cues: [],
      },
    ]);
    expect(at('fireball', 1)).toEqual([]);
    expect(at('light', 3)).toEqual([]);
  });
});

// Ticket 0607: the stepped frame's projectile, from its spawn frame on.
describe('preview projectile', () => {
  const fireball = moves.find((entry) => entry.id === 'fireball');
  if (!fireball?.projectile) throw new Error('the mannequin has no fireball projectile');
  const spawn = fireball.projectile;
  const at = (frame: number) => snapshot(character, REST, { move: 'fireball', frame });
  const spawned = at(spawn.frame);
  const [event] = presentedEvents(character, fireball, spawn.frame, spawned);
  if (event?.event.type !== 'projectile-spawn') throw new Error('no projectile-spawn event');
  const { x, y } = event.event;

  it('has none before the spawn frame and one at the spawn event on it', () => {
    expect(spawn.frame).toBe(12);
    expect('projectiles' in at(11).combat[0]).toBe(false);
    expect(spawned.combat[0].projectiles).toEqual([
      {
        id: spawned.frame,
        move: 'fireball',
        x,
        y,
        vx: spawn.velocity.vx,
        vy: spawn.velocity.vy,
        facing: 1,
        age: 0,
        hits: spawn.hits,
      },
    ]);
  });

  it('flies at its velocity to the last frame, for player 0 only', () => {
    const last = moveFrames(fireball) - 1;
    for (const n of [1, last - spawn.frame]) {
      const state = at(spawn.frame + n);
      expect(simulationStateSchema.parse(state)).toEqual(state);
      expect(state.combat[0].projectiles).toMatchObject([
        { age: n, x: x + n * spawn.velocity.vx, y: y + n * spawn.velocity.vy },
      ]);
    }
    for (let frame = 0; frame <= last; frame++) {
      expect(at(frame).combat[1].projectiles).toBeUndefined();
    }
  });

  it('is absent for a move without projectile data', () => {
    for (const move of moves.filter((entry) => !entry.projectile)) {
      for (let frame = 0; frame < moveFrames(move); frame++) {
        const state = snapshot(character, REST, { move: move.id, frame });
        expect(state.combat[0].projectiles).toBeUndefined();
      }
    }
  });

  it("gives the overlay the fireball's hitbox centred on its spawn position", () => {
    expect(projectileBoxes(spawned.combat)[0]).toEqual([
      expect.objectContaining({ x: x - 1500, y: y - 1500, width: 3000, height: 3000 }),
    ]);
  });
});
