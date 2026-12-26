// Knockdown and launching a grounded defender on the combat slice alone: the `launchGrounded` /
// `knockdown` schema, the `falling`, `down` and `wakeup` stuns, their transitions phase by phase,
// the combo ending at knockdown and the missing hurtboxes of a downed fighter. Timing, reversal,
// combos and restore through `step`: packages/simulation/tests/knockdown.test.ts.
import { InputBit } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  combatBoxes,
  combatSliceSchema,
  fighterCombatDataSchema,
  initialCombat,
  lockedFighters,
  moveSchema,
  reactionMovement,
  updateCombatActions,
  updateCombatHits,
  updateCombatLanding,
  WAKE_UP_FRAMES,
  type CombatAction,
  type CombatFighter,
  type CombatSlice,
  type FighterCombatData,
  type Move,
} from '../src/index';
import {
  JAB,
  MOVE_SET_HEAVY,
  MOVE_SET_LAUNCHER,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_SWEEP,
  moveSetFighter,
} from '../src/testing';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_HEAVY,
  MOVE_SET_SWEEP,
  MOVE_SET_LAUNCHER,
);

const { RIGHT } = InputBit;
type HitboxData = Move['hitboxes'][number]['boxes'][number];

const pathsOf = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.'));

const P0: CombatFighter = { x: 40_000, y: 0, grounded: true, crouching: false, facing: 1 };
/** 6000 in front of player 0, standing: inside the launcher's, sweep's and heavy's boxes. */
const GROUNDED: CombatFighter = { x: 46_000, y: 0, grounded: true, crouching: false, facing: -1 };
/** 6000 in front of player 0 and 2500 up: its airborne hurtbox is in the launcher's box. */
const AIRBORNE: CombatFighter = { ...GROUNDED, y: 2500, grounded: false };

const NEUTRAL: CombatAction = { kind: 'neutral' };
const inMove = (move: string, frame: number): CombatAction => ({
  kind: 'move',
  move,
  frame,
  connected: [],
  blocked: [],
});
type Stun = CombatAction & { kind: 'stun' };
const stun = (kind: Stun['stun'], frames: number, extra: Partial<Stun> = {}): CombatAction => ({
  kind: 'stun',
  stun: kind,
  frames,
  velocity: null,
  ...extra,
});
const LAUNCH_BOX = MOVE_SET_LAUNCHER.hitboxes[0]!.boxes[0]!;
const SWEEP_BOX = MOVE_SET_SWEEP.hitboxes[0]!.boxes[0]!;

/** The move set with the launcher's box changed by `patch` (`undefined` removes a field). */
function launcherWith(patch: Partial<HitboxData>): FighterCombatData {
  const box = { ...LAUNCH_BOX, ...patch };
  for (const key of Object.keys(patch) as (keyof HitboxData)[]) {
    if (patch[key] === undefined) delete box[key];
  }
  const launcher: Move = { ...MOVE_SET_LAUNCHER, hitboxes: [{ from: 6, to: 8, boxes: [box] }] };
  return {
    ...FIGHTER,
    moves: FIGHTER.moves.map((move) => (move.id === 'launcher' ? launcher : move)),
  };
}

/** Player 0 in `p0` (with `combo`), player 1 in `p1`; both use `data`. */
function slice(
  p0: CombatAction,
  p1: CombatAction,
  { data = FIGHTER, combo = null as CombatSlice[0]['combo'] } = {},
): CombatSlice {
  const [a, b] = initialCombat([data, data]);
  return combatSliceSchema.parse([
    { ...a, action: p0, combo },
    { ...b, action: p1 },
  ]);
}
const LAUNCHER = inMove('launcher', 6);
const SWEEP = inMove('sweep', 6);
const hits = (value: CombatSlice, defender: CombatFighter, input = 0) =>
  updateCombatHits(value, { frame: 9, fighters: [P0, defender], inputs: [0, input] });
const labels = (events: readonly { type: string; kind?: string }[]) =>
  events.map((event) => (event.type === 'stun-start' ? `stun-start ${event.kind}` : event.type));

describe('schema', () => {
  it('parses `launchGrounded` and `knockdown` when present and leaves them out when absent', () => {
    const launcher = moveSchema.parse(MOVE_SET_LAUNCHER).hitboxes[0]!.boxes[0]!;
    expect(launcher.launchGrounded).toBe(true);
    expect(launcher.knockdown).toEqual({ on: 'landing', frames: 12 });
    expect(moveSchema.parse(MOVE_SET_SWEEP).hitboxes[0]!.boxes[0]!.knockdown).toEqual({
      on: 'hit',
      frames: 30,
    });
    const jab = moveSchema.parse(JAB).hitboxes[0]!.boxes[0]!;
    expect('launchGrounded' in jab || 'knockdown' in jab).toBe(false);
    expect(fighterCombatDataSchema.parse(FIGHTER)).toEqual(FIGHTER);
    // `launchGrounded: false` needs no upward launch.
    const flat = { ...LAUNCH_BOX, launchGrounded: false, launch: { vx: 0, vy: 0 } };
    expect(
      moveSchema.safeParse({ ...MOVE_SET_LAUNCHER, hitboxes: [{ from: 6, to: 8, boxes: [flat] }] })
        .success,
    ).toBe(true);
  });

  it('rejects malformed fields with their path', () => {
    const paths = (patch: object) =>
      pathsOf(fighterCombatDataSchema.safeParse(launcherWith(patch)));
    const index = FIGHTER.moves.findIndex(({ id }) => id === 'launcher');
    const at = `moves.${index}.hitboxes.0.boxes.0`;
    expect(paths({ launch: { vx: 150, vy: 0 } })).toEqual([`${at}.launch.vy`]);
    expect(paths({ launch: { vx: 150, vy: -100 } })).toEqual([`${at}.launch.vy`]);
    expect(paths({ knockdown: { on: 'block', frames: 12 } })).toEqual([`${at}.knockdown.on`]);
    expect(paths({ knockdown: { on: 'hit', frames: -1 } })).toEqual([`${at}.knockdown.frames`]);
    expect(paths({ knockdown: { on: 'hit' } })).toEqual([`${at}.knockdown.frames`]);
    expect(paths({ launchGrounded: 1 })).toEqual([`${at}.launchGrounded`]);
  });

  it('checks the `down` field and the frame maxima of the new stuns', () => {
    const paths = (action: unknown) => {
      const [a, b] = slice(NEUTRAL, NEUTRAL);
      return pathsOf(combatSliceSchema.safeParse([a, { ...b, action }]));
    };
    expect(paths(stun('falling', 0, { down: 12, velocity: { vx: 150, vy: 1800 } }))).toBe(
      undefined,
    );
    expect(paths(stun('falling', 0))).toEqual(['1.action.down']);
    expect(paths(stun('falling', 1, { down: 12 }))).toEqual(['1.action.frames']);
    for (const kind of ['hitstun', 'blockstun', 'air', 'landing', 'down', 'wakeup'] as const) {
      expect(paths(stun(kind, 0, { down: 12 })), kind).toEqual(['1.action.down']);
    }
    expect(paths(stun('down', 500))).toBe(undefined);
    expect(paths(stun('wakeup', WAKE_UP_FRAMES - 1))).toBe(undefined);
    expect(paths(stun('wakeup', WAKE_UP_FRAMES))).toEqual(['1.action.frames']);
  });

  it('allows a combo while the opponent is falling, not while it is down or waking up', () => {
    const combo = { hits: 1, damage: 60, airHits: 0 };
    const withCombo = (action: CombatAction) => {
      const [a, b] = slice(NEUTRAL, NEUTRAL);
      return pathsOf(
        combatSliceSchema.safeParse([
          { ...a, combo },
          { ...b, action },
        ]),
      );
    };
    expect(withCombo(stun('falling', 0, { down: 12 }))).toBe(undefined);
    expect(withCombo(stun('down', 5))).toEqual(['0.combo']);
    expect(withCombo(stun('wakeup', 5))).toEqual(['0.combo']);
  });
});

describe('launching a grounded defender', () => {
  it('a `launchGrounded` hit gives the grounded defender the launch, `falling` with a knockdown', () => {
    const result = hits(slice(LAUNCHER, NEUTRAL), GROUNDED);
    expect(labels(result.events)).toEqual([
      'hit',
      'resource-change',
      'stun-start falling',
      'combo',
    ]);
    expect(result.slice[1].action).toEqual(
      stun('falling', 0, { velocity: LAUNCH_BOX.launch, down: 12 }),
    );
    // The launching hit is a ground hit.
    expect(result.slice[0].combo).toEqual({ hits: 1, damage: 60, airHits: 0 });
    // Without a knockdown: plain `air` stun with the launch.
    const plain = hits(
      slice(LAUNCHER, NEUTRAL, { data: launcherWith({ knockdown: undefined }) }),
      GROUNDED,
    );
    expect(labels(plain.events)).toEqual(['hit', 'resource-change', 'stun-start air', 'combo']);
    expect(plain.slice[1].action).toEqual(stun('air', 0, { velocity: LAUNCH_BOX.launch }));
  });

  it('counts the next hit on the launched defender as an air hit', () => {
    const combo = { hits: 1, damage: 60, airHits: 0 };
    const falling = stun('falling', 0, { down: 12 });
    const result = hits(slice(inMove('heavy', 4), falling, { combo }), AIRBORNE);
    expect(result.slice[0].combo).toEqual({ hits: 2, damage: 130, airHits: 1 });
  });

  it('without the flag the same hit is plain hitstun, and blocked it is plain blockstun', () => {
    const data = launcherWith({ launchGrounded: undefined, knockdown: undefined });
    const plain = hits(slice(LAUNCHER, NEUTRAL, { data }), GROUNDED);
    expect(plain.slice[1].action).toEqual(
      stun('hitstun', LAUNCH_BOX.hitstun, { velocity: { vx: LAUNCH_BOX.pushback, vy: 0 } }),
    );
    const blocked = hits(slice(LAUNCHER, NEUTRAL), GROUNDED, RIGHT);
    expect(labels(blocked.events)).toEqual(['block', 'stun-start blockstun']);
    expect(blocked.slice[1].action).toEqual(
      stun('blockstun', LAUNCH_BOX.blockstun, {
        velocity: { vx: LAUNCH_BOX.blockPushback, vy: 0 },
      }),
    );
  });
});

describe('knockdown', () => {
  it('`on: hit` puts a grounded defender down and ends the combo on the hit', () => {
    const result = hits(slice(SWEEP, NEUTRAL), GROUNDED);
    expect(labels(result.events)).toEqual([
      'hit',
      'resource-change',
      'stun-start down',
      'combo',
      'combo-end',
    ]);
    expect(result.events.at(-1)).toEqual({
      type: 'combo-end',
      frame: 9,
      attacker: 0,
      defender: 1,
      hits: 1,
      damage: 70,
    });
    expect(result.slice[1].action).toEqual(
      stun('down', 30, { velocity: { vx: SWEEP_BOX.pushback, vy: 0 } }),
    );
    expect(result.slice[0].combo).toBeNull();
    expect(result.slice[1].health).toBe(1000 - 70);
    // Down is locked and not `pushed`.
    expect(lockedFighters(result.slice)).toEqual([true, true]);
    const after = { ...result.slice[1], hitstop: 0 };
    expect(
      reactionMovement([{ ...result.slice[0], hitstop: 0 }, after], [P0, GROUNDED]).pushed,
    ).toEqual([false, false]);
    // A training dummy is refilled on that tick.
    const refill = { ...FIGHTER, refillOnComboEnd: true };
    expect(hits(slice(SWEEP, NEUTRAL, { data: refill }), GROUNDED).slice[1].health).toBe(1000);
  });

  it('`on: landing` takes a grounded, unlaunched defender into plain hitstun', () => {
    const data = launcherWith({ launchGrounded: undefined });
    const result = hits(slice(LAUNCHER, NEUTRAL, { data }), GROUNDED);
    expect(labels(result.events)).toEqual([
      'hit',
      'resource-change',
      'stun-start hitstun',
      'combo',
    ]);
    expect(result.slice[1].action).toMatchObject({ stun: 'hitstun', frames: LAUNCH_BOX.hitstun });
  });

  it.each(['hit', 'landing'] as const)(
    'an airborne or launched defender hit by `on: %s` is falling',
    (on) => {
      const knockdown = { on, frames: 7 };
      for (const [defender, data] of [
        [AIRBORNE, launcherWith({ launchGrounded: undefined, knockdown })],
        [GROUNDED, launcherWith({ knockdown })],
      ] as const) {
        const result = hits(slice(LAUNCHER, NEUTRAL, { data }), defender);
        expect(result.slice[1].action).toEqual(
          stun('falling', 0, { velocity: LAUNCH_BOX.launch, down: 7 }),
        );
        expect(result.slice[0].combo).not.toBeNull();
      }
    },
  );

  it('a falling fighter that lands goes down and the combo ends', () => {
    const combo = { hits: 3, damage: 150, airHits: 2 };
    const value = slice(NEUTRAL, stun('falling', 0, { down: 12 }), { combo });
    const result = updateCombatLanding(value, {
      frame: 20,
      fighters: [P0, GROUNDED],
      walls: [null, null],
    });
    expect(result.events).toEqual([
      { type: 'stun-start', frame: 20, player: 1, kind: 'down' },
      { type: 'combo-end', frame: 20, attacker: 0, defender: 1, hits: 3, damage: 150 },
    ]);
    expect(result.slice[1].action).toEqual(stun('down', 12));
    expect(result.slice[0].combo).toBeNull();
    // Still airborne: nothing happens.
    expect(
      updateCombatLanding(value, { frame: 20, fighters: [P0, AIRBORNE], walls: [null, null] })
        .slice,
    ).toEqual(value);
  });

  it('a re-hit without a knockdown turns `falling` into `air`', () => {
    const combo = { hits: 1, damage: 60, airHits: 0 };
    const result = hits(
      slice(inMove('heavy', 4), stun('falling', 0, { down: 12 }), { combo }),
      AIRBORNE,
    );
    expect(result.slice[1].action).toMatchObject({ stun: 'air' });
    expect(result.slice[1].action).not.toHaveProperty('down');
  });

  it('`down` at 0 becomes `wakeup` without `stun-end`, and `wakeup` ends with `stun-end` only', () => {
    const actions = (value: CombatSlice) =>
      updateCombatActions(value, { frame: 30, fighters: [P0, GROUNDED], commands: [] });
    const down = actions(slice(NEUTRAL, stun('down', 0)));
    expect(down.events).toEqual([{ type: 'stun-start', frame: 30, player: 1, kind: 'wakeup' }]);
    expect(down.slice[1].action).toEqual(stun('wakeup', WAKE_UP_FRAMES - 1));
    expect(actions(slice(NEUTRAL, stun('down', 4))).slice[1].action).toEqual(stun('down', 3));
    const woke = actions(slice(NEUTRAL, stun('wakeup', 0)));
    expect(woke.events).toEqual([{ type: 'stun-end', frame: 30, player: 1 }]);
    expect(woke.slice[1].action).toEqual(NEUTRAL);
    // `falling` ends only by landing.
    const falling = stun('falling', 0, { down: 12, velocity: { vx: 150, vy: 1800 } });
    const air = actions(slice(NEUTRAL, falling));
    expect(air.events).toEqual([]);
    expect(air.slice[1].action).toEqual({ ...falling, velocity: null });
  });

  it('gives a fighter in `down` or `wakeup` no hurtboxes, so nothing hits it', () => {
    for (const action of [stun('down', 5), stun('wakeup', 5)]) {
      const value = slice(SWEEP, action);
      expect(combatBoxes(value, [P0, GROUNDED])[1].hurtboxes).toEqual([]);
      expect(hits(value, GROUNDED).events).toEqual([]);
    }
    // Falling keeps its airborne hurtboxes.
    const falling = slice(LAUNCHER, stun('falling', 0, { down: 12 }), {
      combo: { hits: 1, damage: 60, airHits: 0 },
    });
    expect(combatBoxes(falling, [P0, AIRBORNE])[1].hurtboxes).toHaveLength(1);
  });
});
