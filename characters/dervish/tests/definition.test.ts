// The Dervish's definition and the universal mechanics (docs/universal-mechanics.md), asserted
// on the data.
import { loadCharacter } from '@mortal-doctrine/match-view';
import { parseCharacterDefinition } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { DERVISH } from '../src/index';
import { GAMEPLAY, moveById, MOVES } from './harness';

describe('the Dervish definition', () => {
  it('parses as a character definition and loads with its presentation', () => {
    expect(parseCharacterDefinition(DERVISH).id).toBe('dervish');
    expect(loadCharacter(DERVISH).id).toBe('dervish');
  });

  it('parses to an equal value from a JSON round trip', () => {
    const copy: unknown = JSON.parse(JSON.stringify(DERVISH));
    expect(copy).toEqual(DERVISH);
    expect(parseCharacterDefinition(copy)).toEqual(parseCharacterDefinition(DERVISH));
  });

  it("holds exactly the design's 26 moves, in its move-list order", () => {
    // dervish.md, "Move-list order".
    expect(MOVES.map(({ id }) => id)).toEqual([
      'grand-finale',
      'updraft',
      'enter-trance',
      'trance-reel',
      'reel',
      'trance-over-turn',
      'over-turn',
      'trance-under-turn',
      'under-turn',
      'trance-spin',
      'spin',
      'low-spin',
      'air-spin',
      'streamer-lash',
      'heel-sweep',
      'air-lash',
      'streamer-snap',
      'streamer-skim',
      'air-heel',
      'palm',
      'toe-tap',
      'air-knee',
      'back-throw',
      'throw',
      'guard-cancel',
      'guard-cancel-low',
    ]);
  });

  it('defines the thirteen commands of the design, with their inputs', () => {
    const qcb = ['down', 'down-back', 'back'];
    const input = ({ motion, trigger, maxFrames }: (typeof GAMEPLAY.commands)[number]) => ({
      motion,
      buttons: trigger.buttons,
      maxFrames,
    });
    expect(Object.fromEntries(GAMEPLAY.commands.map((c) => [c.id, input(c)]))).toEqual({
      light: { buttons: ['A1'], maxFrames: 1 },
      medium: { buttons: ['A2'], maxFrames: 1 },
      heavy: { buttons: ['A3'], maxFrames: 1 },
      whirl: { buttons: ['A4'], maxFrames: 1 },
      throw: { buttons: ['A5'], maxFrames: 1 },
      'back-throw': { motion: ['back'], buttons: ['A5'], maxFrames: 1 },
      'qcf-medium': { motion: ['down', 'down-forward', 'forward'], buttons: ['A2'], maxFrames: 21 },
      'qcb-light': { motion: qcb, buttons: ['A1'], maxFrames: 21 },
      'qcb-heavy': { motion: qcb, buttons: ['A3'], maxFrames: 21 },
      'qcb-whirl': { motion: qcb, buttons: ['A4'], maxFrames: 21 },
      'fdf-heavy': { motion: ['forward', 'down', 'down-forward'], buttons: ['A3'], maxFrames: 21 },
      'hcf-heavy': {
        motion: ['back', 'down-back', 'down', 'down-forward', 'forward'],
        buttons: ['A3'],
        maxFrames: 33,
      },
      'guard-cancel': { buttons: ['A3', 'A4'], maxFrames: 1 },
    });
    expect(GAMEPLAY.commands.map(({ id }) => id)).toEqual([
      'light',
      'medium',
      'heavy',
      'whirl',
      'throw',
      'back-throw',
      'qcf-medium',
      'qcb-light',
      'qcb-heavy',
      'qcb-whirl',
      'fdf-heavy',
      'hcf-heavy',
      'guard-cancel',
    ]);
  });

  it('gives every move the command and stance of its table', () => {
    expect(
      Object.fromEntries(MOVES.map(({ id, command, stance }) => [id, `${command} ${stance}`])),
    ).toEqual({
      palm: 'light standing',
      'toe-tap': 'light crouching',
      'air-knee': 'light airborne',
      'streamer-snap': 'medium standing',
      'streamer-skim': 'medium crouching',
      'air-heel': 'medium airborne',
      'streamer-lash': 'heavy standing',
      'heel-sweep': 'heavy crouching',
      'air-lash': 'heavy airborne',
      throw: 'throw standing',
      'back-throw': 'back-throw standing',
      'guard-cancel': 'guard-cancel standing',
      'guard-cancel-low': 'guard-cancel crouching',
      spin: 'whirl standing',
      'low-spin': 'whirl crouching',
      'air-spin': 'whirl airborne',
      reel: 'qcf-medium standing',
      updraft: 'fdf-heavy standing',
      'over-turn': 'qcb-heavy standing',
      'under-turn': 'qcb-light standing',
      'enter-trance': 'qcb-whirl standing',
      'grand-finale': 'hcf-heavy standing',
      'trance-spin': 'whirl standing',
      'trance-reel': 'qcf-medium standing',
      'trance-over-turn': 'qcb-heavy standing',
      'trance-under-turn': 'qcb-light standing',
    });
  });

  it('declares the Whirl: a counter 0..3 and a timed mode, off first', () => {
    expect(GAMEPLAY.combat.state).toEqual([
      { kind: 'counter', id: 'whirl', min: 0, max: 3, start: 0 },
      { kind: 'mode', id: 'trance', values: ['off', 'on'], frames: 420 },
    ]);
  });

  it("writes the mechanic's rules with the fields of the design's table", () => {
    const add = (amount: number) => [{ op: 'add', state: 'whirl', amount }];
    const off = { kind: 'mode', state: 'trance', value: 'off' };
    const on = { kind: 'mode', state: 'trance', value: 'on' };
    const one = { kind: 'counter', state: 'whirl', compare: 'gte', value: 1 };
    const rules = (id: string) => {
      const { requires, onStart, hitboxes } = moveById(id);
      return {
        ...(requires && { requires }),
        ...(onStart && { onStart }),
        // Per hit group: its `onHit`, and that nothing is authored on block.
        onHit: hitboxes.flatMap(({ boxes }) => boxes.map((box) => box.onHit ?? null)),
        onBlock: hitboxes.some(({ boxes }) => boxes.some((box) => box.onBlock)),
      };
    };
    const none = (hits: number) => ({ onHit: Array<null>(hits).fill(null), onBlock: false });
    expect(rules('spin')).toEqual({ requires: [off], onStart: add(1), ...none(1) });
    expect(rules('low-spin')).toEqual({ onStart: add(1), ...none(1) });
    // Both of its boxes (in front and behind) are one hit group.
    expect(rules('air-spin')).toEqual({ onHit: [add(1), add(1)], onBlock: false });
    expect(moveById('air-spin').hitboxes[0]?.boxes.map(({ group }) => group)).toEqual([0, 0]);
    expect(rules('reel')).toEqual({ requires: [off], onHit: [add(1), null], onBlock: false });
    expect(rules('updraft')).toEqual({ onHit: [add(1)], onBlock: false });
    for (const id of ['over-turn', 'under-turn']) {
      expect(rules(id), id).toEqual({ requires: [one], onStart: add(-1), ...none(1) });
    }
    expect(rules('enter-trance')).toEqual({
      requires: [{ kind: 'counter', state: 'whirl', compare: 'eq', value: 3 }, off],
      onStart: [
        { op: 'clear', state: 'whirl' },
        { op: 'enter', state: 'trance', value: 'on' },
      ],
      onHit: [],
      onBlock: false,
    });
    for (const [id, hits] of [
      ['trance-spin', 2],
      ['trance-reel', 3],
      ['trance-over-turn', 1],
      ['trance-under-turn', 1],
    ] as const) {
      expect(rules(id), id).toEqual({ requires: [on], ...none(hits) });
    }
    // Every other move has no condition and no state effect.
    const ruled = [
      'spin',
      'low-spin',
      'air-spin',
      'reel',
      'updraft',
      'over-turn',
      'under-turn',
      'enter-trance',
      'trance-spin',
      'trance-reel',
      'trance-over-turn',
      'trance-under-turn',
    ];
    for (const { id, hitboxes } of MOVES.filter((move) => !ruled.includes(move.id))) {
      expect(rules(id), id).toEqual(none(hitboxes.length));
    }
  });

  it('puts each trance move directly before the plain move of the same command', () => {
    const ids = MOVES.map(({ id }) => id);
    for (const plain of ['spin', 'reel', 'over-turn', 'under-turn']) {
      expect(ids[ids.indexOf(plain) - 1], plain).toBe(`trance-${plain}`);
      expect(moveById(`trance-${plain}`).command).toBe(moveById(plain).command);
    }
  });

  it('removes his upper hurtboxes on the startup frames of updraft', () => {
    const { startup, hurtboxes, motion } = moveById('updraft');
    expect(hurtboxes).toEqual([
      { from: 0, to: startup - 1, boxes: [{ x: -2000, y: 0, width: 4000, height: 6000 }] },
    ]);
    expect(motion?.every(({ vy }) => vy > 0)).toBe(true);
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

  it('gains a tenth of the damage on hit and half of that on block', () => {
    expect(strikes.length).toBeGreaterThan(20);
    for (const { move, box } of strikes) {
      // Every damage value is a multiple of 10, so the tenth is exact.
      expect(box.damage % 10, move).toBe(0);
      const hit = box.damage / 10;
      expect(box.gainOnHit, move).toEqual([{ resource: 'meter', amount: hit }]);
      expect(box.gainOnBlock, move).toEqual([
        { resource: 'meter', amount: Math.max(1, Math.floor(hit / 2)) },
      ]);
    }
  });

  it('has no projectile', () => {
    expect(MOVES.filter((move) => move.projectile).map(({ id }) => id)).toEqual([]);
  });

  it('has a proximity box on every move with a hitbox', () => {
    const striking = MOVES.filter((move) => move.hitboxes.length > 0);
    expect(striking).toHaveLength(23);
    for (const move of striking) {
      const reach = Math.max(
        ...move.hitboxes.flatMap(({ boxes }) => boxes.map((box) => box.x + box.width)),
      );
      expect(move.proximity, move.id).toBeDefined();
      expect(
        (move.proximity?.x ?? 0) + (move.proximity?.width ?? 0),
        move.id,
      ).toBeGreaterThanOrEqual(reach);
    }
  });

  it('cannot block in the air', () => {
    expect(combat).not.toHaveProperty('airBlock');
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
      // No `after` and no `limit`: the price is the limit.
      expect(move.fromStun).toEqual({ blockstun: { cost: { resource: 'meter', amount: 50 } } });
    }
    expect(MOVES.filter((move) => move.fromStun).map(({ id }) => id)).toEqual([
      'guard-cancel',
      'guard-cancel-low',
    ]);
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
    expect(moveById('throw').throw?.x).toBeGreaterThan(0);
    expect(moveById('back-throw').throw?.x).toBeLessThan(0);
  });

  it('has no motion longer than the half-circle, and no charge', () => {
    for (const command of GAMEPLAY.commands) {
      expect(command.motion?.length ?? 0, command.id).toBeLessThanOrEqual(5);
      expect(command.charge, command.id).toBeUndefined();
    }
  });

  it('has offensive uses of meter: grand-finale for 50 and six advancing cancels for 25', () => {
    expect(moveById('grand-finale').cost).toEqual({ resource: 'meter', amount: 50 });
    expect(MOVES.filter((move) => move.cost).map(({ id }) => id)).toEqual(['grand-finale']);
    const costed = MOVES.flatMap((move) =>
      move.cancels.flatMap(({ into, cost }) =>
        cost ? [`${move.id} > ${into} ${cost.resource} ${cost.amount}`] : [],
      ),
    );
    expect(costed.sort()).toEqual(
      [
        'spin > reel meter 25',
        'over-turn > reel meter 25',
        'under-turn > reel meter 25',
        'trance-spin > trance-reel meter 25',
        'trance-over-turn > trance-reel meter 25',
        'trance-under-turn > trance-reel meter 25',
      ].sort(),
    );
  });

  it("starts from the mannequin's buffer and throw protection, with damage scaling and a juggle limit of 4", () => {
    expect(combat.buffer).toBe(5);
    expect(combat.throwProtection).toBe(6);
    expect(combat.scaling).toEqual([100, 90, 80, 70, 60, 50, 40, 30]);
    expect(combat.maxAirHits).toBe(4);
  });
});
