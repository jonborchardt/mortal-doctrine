// The Bishop's definition and the universal mechanics (docs/universal-mechanics.md), asserted on
// the data.
import { loadCharacter } from '@mortal-doctrine/match-view';
import { parseCharacterDefinition } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { BISHOP } from '../src/index';
import { GAMEPLAY, moveById, MOVES } from './harness';

describe('the Bishop definition', () => {
  it('parses as a character definition and loads with its presentation', () => {
    expect(parseCharacterDefinition(BISHOP).id).toBe('bishop');
    expect(loadCharacter(BISHOP).id).toBe('bishop');
  });

  it('parses to an equal value from a JSON round trip', () => {
    const copy: unknown = JSON.parse(JSON.stringify(BISHOP));
    expect(copy).toEqual(BISHOP);
    expect(parseCharacterDefinition(copy)).toEqual(parseCharacterDefinition(BISHOP));
  });

  it("holds exactly the design's 27 moves, in its move-list order", () => {
    // bishop.md, "Move-list order": the specials, the overheads, the switches, the heavies, the
    // mediums, the lights, the throws, the guard cancels; within a group New, Old, then Both.
    expect(MOVES.map(({ id }) => id)).toEqual([
      'final-appeal',
      'collection',
      'chain-swing',
      'outreach',
      'finger-wag',
      'box-drop',
      'turn-old',
      'turn-new',
      'glad-hand',
      'leg-sweep',
      'hoist',
      'box-drag',
      'air-stomp',
      'usher',
      'shin-kick',
      'banner-swing',
      'pole-prod',
      'air-kick',
      'open-hand',
      'knuckle-rap',
      'pole-jab',
      'pole-skim',
      'air-knee',
      'back-throw',
      'throw',
      'guard-cancel',
      'guard-cancel-low',
    ]);
  });

  it('puts each move in the Testament of its table', () => {
    const of = (value: string | undefined) =>
      MOVES.filter(({ requires }) => {
        const [condition, ...rest] = requires ?? [];
        const mode = condition?.kind === 'mode' && condition.state === 'testament';
        return rest.length === 0 && (mode ? condition.value : undefined) === value;
      })
        .map(({ id }) => id)
        .sort();
    expect(of('new')).toEqual(
      [
        'open-hand',
        'knuckle-rap',
        'usher',
        'shin-kick',
        'glad-hand',
        'leg-sweep',
        'finger-wag',
        'outreach',
        'turn-old',
      ].sort(),
    );
    expect(of('old')).toEqual(
      [
        'pole-jab',
        'pole-skim',
        'banner-swing',
        'pole-prod',
        'hoist',
        'box-drag',
        'box-drop',
        'collection',
        'chain-swing',
        'final-appeal',
        'turn-new',
      ].sort(),
    );
    expect(of(undefined)).toEqual(
      [
        'air-knee',
        'air-kick',
        'air-stomp',
        'throw',
        'back-throw',
        'guard-cancel',
        'guard-cancel-low',
      ].sort(),
    );
  });

  it('defines the twelve commands', () => {
    expect(GAMEPLAY.commands.map(({ id }) => id)).toEqual([
      'light',
      'medium',
      'heavy',
      'testament',
      'throw',
      'back-throw',
      'overhead',
      'qcf-light',
      'qcf-medium',
      'qcb-heavy',
      'hcf-heavy',
      'guard-cancel',
    ]);
  });

  it('declares the Testament: one untimed mode, New first', () => {
    expect(GAMEPLAY.combat.state).toEqual([
      { kind: 'mode', id: 'testament', values: ['new', 'old'] },
    ]);
    for (const [id, to] of [
      ['turn-old', 'old'],
      ['turn-new', 'new'],
    ] as const) {
      const move = moveById(id);
      expect(move.command).toBe('testament');
      expect(move.hitboxes).toEqual([]);
      expect(move.onStart).toEqual([{ op: 'enter', state: 'testament', value: to }]);
    }
  });
});

describe('the universal mechanics, on the data', () => {
  const { combat } = GAMEPLAY;
  const strikes = MOVES.flatMap((move) =>
    move.hitboxes.flatMap(({ boxes }) => boxes.map((box) => ({ move: move.id, box }))),
  );

  it('has one resource, meter, 0 of 100 at the start', () => {
    expect(combat.resources).toEqual([{ id: 'meter', max: 100, start: 0 }]);
  });

  it('gains 3 meter on being hit and nothing on a whiff', () => {
    expect(combat.gainOnBeingHit).toEqual([{ resource: 'meter', amount: 3 }]);
    expect(MOVES.filter((move) => move.gainOnWhiff).map(({ id }) => id)).toEqual([]);
  });

  it('gains about a tenth of the damage on hit and half of that on block', () => {
    expect(strikes.length).toBeGreaterThan(20);
    for (const { move, box } of strikes) {
      const hit = Math.round(box.damage / 10);
      expect(box.gainOnHit, move).toEqual([{ resource: 'meter', amount: hit }]);
      expect(box.gainOnBlock, move).toEqual([
        { resource: 'meter', amount: Math.max(1, Math.floor(hit / 2)) },
      ]);
    }
    const purse = moveById('collection').projectile;
    expect(purse?.limit).toBe(1);
    expect(purse?.hitbox.gainOnHit).toEqual([{ resource: 'meter', amount: 5 }]);
    expect(purse?.hitbox.gainOnBlock).toEqual([{ resource: 'meter', amount: 2 }]);
  });

  it('has a proximity box on every strike and on the projectile move', () => {
    const striking = MOVES.filter((move) => move.hitboxes.length > 0 || move.projectile);
    expect(striking).toHaveLength(23);
    for (const move of striking) {
      const reach = Math.max(
        ...move.hitboxes.flatMap(({ boxes }) => boxes.map((box) => box.x + box.width)),
        0,
      );
      expect(move.proximity, move.id).toBeDefined();
      expect(
        (move.proximity?.x ?? 0) + (move.proximity?.width ?? 0),
        move.id,
      ).toBeGreaterThanOrEqual(reach);
    }
  });

  it('cannot block in the air', () => {
    expect(combat.airBlock).not.toBe(true);
  });

  it('has the guard cancel on A3 + A4 out of blockstun for 50, standing and crouching', () => {
    expect(GAMEPLAY.commands.find(({ id }) => id === 'guard-cancel')).toEqual({
      id: 'guard-cancel',
      trigger: { buttons: ['A3', 'A4'], edge: 'press', chordWindow: 3 },
      maxFrames: 1,
    });
    for (const [id, stance] of [
      ['guard-cancel', 'standing'],
      ['guard-cancel-low', 'crouching'],
    ] as const) {
      const move = moveById(id);
      expect(move.command).toBe('guard-cancel');
      expect(move.stance).toBe(stance);
      expect(move.fromStun).toEqual({ blockstun: { cost: { resource: 'meter', amount: 50 } } });
    }
  });

  it('throws on A5 with a tech window of 8', () => {
    expect(GAMEPLAY.commands.find(({ id }) => id === 'throw')?.trigger.buttons).toEqual(['A5']);
    expect(GAMEPLAY.commands.find(({ id }) => id === 'back-throw')?.trigger.buttons).toEqual([
      'A5',
    ]);
    for (const id of ['throw', 'back-throw']) {
      expect(moveById(id).throw?.tech.window, id).toBe(8);
      expect(moveById(id).cost, id).toBeUndefined();
    }
    expect(moveById('back-throw').throw?.x).toBeLessThan(0);
  });

  it('has offensive uses of meter: final-appeal for 50 and three Testament cancels for 25', () => {
    expect(moveById('final-appeal').cost).toEqual({ resource: 'meter', amount: 50 });
    const costed = MOVES.flatMap((move) =>
      move.cancels.flatMap(({ into, cost }) =>
        cost ? [`${move.id} > ${into} ${cost.amount}`] : [],
      ),
    );
    expect(costed).toEqual([
      'collection > turn-new 25',
      'chain-swing > turn-new 25',
      'outreach > turn-old 25',
    ]);
  });

  it("starts from the mannequin's buffer and throw protection, with damage scaling and a juggle limit of 4", () => {
    expect(combat.buffer).toBe(5);
    expect(combat.throwProtection).toBe(6);
    expect(combat.scaling).toEqual([100, 90, 80, 70, 60, 50, 40, 30]);
    expect(combat.maxAirHits).toBe(4);
  });
});
