import {
  assertInt32,
  InputBit,
  int32Schema,
  scaleRatio,
  type FrameInputs,
  type SimulationEventEnvelope,
} from '@mortal-doctrine/sim-core';
import type { CommandDefinition } from '@mortal-doctrine/commands';
import { z } from 'zod';

const frameCount = int32Schema.nonnegative();

/** Frames without control after a fighter hit in the air lands. */
export const LANDING_RECOVERY = 6;
/** Ticks a knocked-down fighter takes to get up (the `wakeup` stun) before control returns. */
export const WAKE_UP_FRAMES = 12;
const positive = int32Schema.positive();

/**
 * A rectangle relative to the fighter origin (bottom centre of the pushbox, +y up), authored
 * facing right: `x`/`y` are the offsets of its left and bottom edges.
 */
const boxShape = { x: int32Schema, y: int32Schema, width: positive, height: positive };
const boxSchema = z.strictObject(boxShape).readonly();
const boxListSchema = z.array(boxSchema).readonly();

/**
 * An amount of a named resource of the fighter whose data it is in (`FighterCombatData.resources`):
 * a cost or a gain.
 */
const resourceAmountSchema = z
  .strictObject({ resource: z.string().min(1), amount: positive })
  .readonly();
/** Gains: each adds its `amount` to its resource, which stops at its `max`. */
const gainsSchema = z.array(resourceAmountSchema).min(1).readonly();

/**
 * One change to a named state of the fighter whose data it is in (`FighterCombatData.state`):
 * `set` puts a counter at `value` (inside its `min..max`); `add` adds the non-zero `amount` to a
 * counter, which stops at its bounds; `enter` puts a mode at `value` (one of its `values`), and
 * (re)starts a timed mode's timer unless `value` is its default; `clear` returns either kind to
 * its `start` or default.
 */
const stateEffectSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('set'), state: z.string().min(1), value: int32Schema }).readonly(),
  z
    .strictObject({
      op: z.literal('add'),
      state: z.string().min(1),
      amount: int32Schema.refine((amount) => amount !== 0, 'must not be 0'),
    })
    .readonly(),
  z
    .strictObject({ op: z.literal('enter'), state: z.string().min(1), value: z.string().min(1) })
    .readonly(),
  z.strictObject({ op: z.literal('clear'), state: z.string().min(1) }).readonly(),
]);
/** Effects: applied in list order. */
const effectsSchema = z.array(stateEffectSchema).min(1).readonly();

/**
 * A named state (`FighterCombatData.state`). A `counter` is an integer in `min..max` that starts
 * at `start` (a flag is a counter `0..1`). A `mode` is one of `values`, the first being its
 * default; with `frames` it is timed: `frames` unfrozen ticks after it was entered, a
 * non-default value returns to the default.
 */
const stateSchema = z.discriminatedUnion('kind', [
  z
    .strictObject({
      kind: z.literal('counter'),
      id: z.string().min(1),
      min: int32Schema,
      max: int32Schema,
      start: int32Schema,
    })
    .readonly(),
  z
    .strictObject({
      kind: z.literal('mode'),
      id: z.string().min(1),
      values: z.array(z.string().min(1)).min(2).readonly(),
      frames: positive.optional(),
    })
    .readonly(),
]);

const compareSchema = z.enum(['eq', 'gte', 'lte']);

/**
 * One condition over the fighter whose data it is in (`Move.requires`, a cancel entry's
 * `requires`): `mode` holds when the mode `state` is at `value` (one of its `values`); `counter`
 * when the counter `state` compares true with `value` (inside its `min..max`); `resource` when
 * the amount of `resource` compares true with `value` (inside `0..max`). `compare` has the current
 * value on the left: `eq`, `gte` (at least) or `lte` (at most). A flag is a counter `0..1`.
 */
const conditionSchema = z.discriminatedUnion('kind', [
  z
    .strictObject({ kind: z.literal('mode'), state: z.string().min(1), value: z.string().min(1) })
    .readonly(),
  z
    .strictObject({
      kind: z.literal('counter'),
      state: z.string().min(1),
      compare: compareSchema,
      value: int32Schema,
    })
    .readonly(),
  z
    .strictObject({
      kind: z.literal('resource'),
      resource: z.string().min(1),
      compare: compareSchema,
      value: int32Schema,
    })
    .readonly(),
]);
/** Conditions: all must hold. */
const requiresSchema = z.array(conditionSchema).min(1).readonly();

/** Sub-units/frame; `vx` is away from the attacker, `vy` > 0 is up. */
const velocitySchema = z.strictObject({ vx: int32Schema, vy: int32Schema }).readonly();

const knockdownSchema = z
  .strictObject({ on: z.enum(['hit', 'landing']), frames: frameCount })
  .readonly();

const SURFACES = ['wall', 'ground'] as const;

/**
 * A rebound (`Hitbox.bounce`): off `surface`, at most `max` times per combo of the attacker per
 * surface, leaving with `{ vx, vy }` (sub-units/frame; `vy` > 0 is up). For `wall`, `vx` > 0 is
 * away from the wall touched; for `ground`, `vx` > 0 is away from the attacker and `vy` must be
 * above 0.
 */
const bounceSchema = z
  .strictObject({ surface: z.enum(SURFACES), vx: int32Schema, vy: int32Schema, max: positive })
  .superRefine((bounce, ctx) => {
    if (bounce.surface === 'ground' && bounce.vy <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['vy'],
        message: 'must be above 0 for a ground bounce',
      });
    }
  })
  .readonly();

/** The rules of a hitbox's reaction fields, checked at `at` (the hitbox, or its counter merge). */
function checkReaction(
  hitbox: {
    readonly launch: Velocity;
    readonly launchGrounded?: boolean | undefined;
    readonly knockdown?: unknown;
    readonly bounce?: Bounce | undefined;
  },
  ctx: z.RefinementCtx,
  at: readonly PropertyKey[],
): void {
  if (hitbox.launchGrounded && hitbox.launch.vy <= 0) {
    ctx.addIssue({
      code: 'custom',
      path: [...at, 'launch', 'vy'],
      message: 'must be above 0 with launchGrounded',
    });
  }
  if (hitbox.bounce?.surface === 'wall' && hitbox.knockdown === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: [...at, 'knockdown'],
      message: 'is required with a wall bounce',
    });
  }
}

/**
 * A box that hits: `group` is its hit group, `damage` what a hit by this box deals. The rest is
 * the reaction to that hit: `hitstop` frames both fighters freeze, `hitstun` frames a grounded
 * defender is stunned, `pushback` its initial speed away from the attacker, and `launch` the
 * velocity an airborne defender gets instead. If the hit is blocked: `level` decides which guard
 * stops it, `blockstun` and `blockPushback` replace `hitstun` and `pushback`, and `chip`
 * (default 0) replaces `damage`. Optional: `launchGrounded` (an unblocked hit gives a grounded
 * defender `launch` too; needs `launch.vy` > 0), `knockdown` (the defender goes `down` for
 * `frames`: on the hit if grounded and `on` is `hit`, else when it lands), `bounce` (a defender
 * sent into `air` or `falling` stun rebounds off a wall or the ground once it touches it; a wall
 * bounce needs `knockdown`), `counter` (on a counter-hit, these reaction fields replace the
 * hitbox's own; the merged hitbox follows the same rules), and `gainOnHit` / `gainOnBlock` (the
 * attacker's resource gains when this box's group hits or is blocked; a counter-hit gains the
 * same as a hit), and `onHit` / `onBlock` (the attacker's state effects at the same points; not
 * on a projectile's hitbox).
 */
const hitboxSchema = z
  .strictObject({
    ...boxShape,
    group: int32Schema.nonnegative(),
    damage: int32Schema.nonnegative(),
    hitstop: frameCount,
    hitstun: frameCount,
    pushback: int32Schema.nonnegative(),
    launch: velocitySchema,
    level: z.enum(['high', 'mid', 'low']),
    blockstun: frameCount,
    blockPushback: int32Schema.nonnegative(),
    chip: int32Schema.nonnegative().default(0),
    launchGrounded: z.boolean().optional(),
    knockdown: knockdownSchema.optional(),
    bounce: bounceSchema.optional(),
    gainOnHit: gainsSchema.optional(),
    gainOnBlock: gainsSchema.optional(),
    onHit: effectsSchema.optional(),
    onBlock: effectsSchema.optional(),
    counter: z
      .strictObject({
        damage: int32Schema.nonnegative().exactOptional(),
        hitstop: frameCount.exactOptional(),
        hitstun: frameCount.exactOptional(),
        pushback: int32Schema.nonnegative().exactOptional(),
        launch: velocitySchema.exactOptional(),
        launchGrounded: z.boolean().exactOptional(),
        knockdown: knockdownSchema.exactOptional(),
        bounce: bounceSchema.exactOptional(),
      })
      .readonly()
      .optional(),
  })
  .superRefine((hitbox, ctx) => {
    checkReaction(hitbox, ctx, []);
    if (hitbox.counter) checkReaction({ ...hitbox, ...hitbox.counter }, ctx, ['counter']);
  })
  .readonly();

/** Boxes in effect on move frames `from..to` (0-based, inclusive). */
const frameRangesOf = <T extends z.ZodType>(box: T) =>
  z
    .array(
      z
        .strictObject({ from: frameCount, to: frameCount, boxes: z.array(box).readonly() })
        .readonly(),
    )
    .readonly();

const STUN_KINDS = [
  'hitstun',
  'blockstun',
  'air-blockstun',
  'air',
  'landing',
  'falling',
  'down',
  'wakeup',
  'thrown',
] as const;

/** The stun kinds a move can be authored to start out of (`Move.fromStun`). */
const FROM_STUN_KINDS = ['hitstun', 'blockstun'] as const;
type FromStunKind = (typeof FROM_STUN_KINDS)[number];

/**
 * One `Move.fromStun` entry, the conditions for starting the move out of that stun: `cost` is
 * spent on top of the move's own, `after` (absent = 0) is the number of unfrozen ticks of the
 * stun on which the move cannot start yet, and `limit` the number of times this fighter may start
 * this move out of this stun kind in a round.
 */
const stunEntrySchema = z
  .strictObject({
    cost: resourceAmountSchema.optional(),
    after: frameCount.optional(),
    limit: positive.optional(),
  })
  .readonly();

/**
 * A throw (`Move.throw`): `box` (authored facing right like a hitbox) is tested against the
 * defender's hurtboxes on the move's active frames. On a connect the pair is locked for `frames`
 * ticks: sequence frame `damageFrame` deals `damage`, and on the last tick the defender is put at
 * `x` from the attacker (along its facing; negative is behind it) and goes `down` for `knockdown`
 * frames. The defender's own throw command on sequence frames `1..tech.window` breaks it (not
 * when grabbed in a move's recovery: the `thrown` stun's `untechable`): both fighters enter
 * `blockstun` for `tech.recovery` frames with `tech.pushback` speed apart.
 */
const throwSchema = z
  .strictObject({
    box: boxSchema,
    frames: positive,
    damageFrame: positive,
    damage: int32Schema.nonnegative(),
    x: int32Schema,
    knockdown: frameCount,
    tech: z
      .strictObject({
        window: positive,
        recovery: frameCount,
        pushback: int32Schema.nonnegative(),
      })
      .readonly(),
  })
  .superRefine((data, ctx) => {
    if (data.damageFrame >= data.frames) {
      ctx.addIssue({
        code: 'custom',
        path: ['damageFrame'],
        message: `must be below frames (${data.frames})`,
      });
    }
    if (data.tech.window >= data.damageFrame) {
      ctx.addIssue({
        code: 'custom',
        path: ['tech', 'window'],
        message: `must be below damageFrame (${data.damageFrame})`,
      });
    }
  })
  .readonly();

/**
 * A projectile (`Move.projectile`): on move frame `frame` the move spawns one at the fighter's
 * origin plus `offset` (authored facing right, mirrored by facing). It flies at `velocity`
 * (sub-units/frame; `vx` toward the fighter's facing, `vy` > 0 up) and carries `hitbox` (a strike
 * hitbox, relative to the projectile position, mirrored by the facing it was spawned with; its
 * `group` is unused). It is removed after `lifetime` ticks, once wholly out of the arena, after
 * `hits` hits or blocks (default 1), or in a clash. A fighter has at most `limit` (default 1)
 * projectiles of this move on screen; at the limit the move runs without spawning.
 */
const projectileDataSchema = z
  .strictObject({
    frame: frameCount,
    offset: z.strictObject({ x: int32Schema, y: int32Schema }).readonly(),
    velocity: velocitySchema,
    hitbox: hitboxSchema,
    lifetime: positive,
    hits: positive.default(1),
    limit: positive.default(1),
  })
  .readonly();

const stanceSchema = z.enum(['standing', 'crouching', 'airborne']);

export const moveSchema = z
  .strictObject({
    id: z.string().min(1),
    /** Id of the command definition that starts the move. */
    command: z.string().min(1),
    /** The stance the fighter must be in at the start of the tick. */
    stance: stanceSchema,
    startup: frameCount,
    active: positive,
    recovery: frameCount,
    /** Ranges inside the active window, each with at least one box. */
    hitboxes: frameRangesOf(hitboxSchema),
    /** Ranges that replace the default hurtboxes on their frames (empty `boxes` = none). */
    hurtboxes: frameRangesOf(boxSchema),
    /**
     * Moves this one can be cancelled into: on move frames `from..to` (inclusive), when `on`
     * holds for this move instance (`hit`: a group hit unblocked; `block`: a group was blocked;
     * `either`: a group connected; `always`), a command of the move `into` starts it instead.
     */
    cancels: z
      .array(
        z
          .strictObject({
            into: z.string().min(1),
            from: frameCount,
            to: frameCount,
            on: z.enum(['hit', 'block', 'either', 'always']),
            /** Optional: taking this cancel also costs this, on top of the target move's `cost`. */
            cost: resourceAmountSchema.optional(),
            /**
             * Optional: this entry is taken only while all of these hold, on top of the target
             * move's own `requires`. Absent: no condition.
             */
            requires: requiresSchema.optional(),
          })
          .readonly(),
      )
      .readonly(),
    /**
     * Optional: on move frames `from..to` (inclusive) the move sets its fighter's velocity to
     * `{ vx, vy }` in sub-units/frame, `vx` toward the fighter's facing and `vy` > 0 up (see
     * `moveMotion`). Absent or no range covering a frame: no motion of its own on that frame.
     */
    motion: z
      .array(
        z
          .strictObject({ from: frameCount, to: frameCount, vx: int32Schema, vy: int32Schema })
          .readonly(),
      )
      .readonly()
      .optional(),
    /**
     * Optional proximity guard box, authored facing right like a hitbox: on move frames
     * `0..startup + active - 1` an opponent whose hurtbox overlaps it guards instead of walking
     * back (see `updateProximityGuard`). Absent: the move never makes the opponent guard.
     */
    proximity: boxSchema.optional(),
    /** Optional: `true` = an airborne defender cannot block this move. Absent: it can. */
    airUnblockable: z.boolean().optional(),
    /**
     * Optional: makes the move a throw (see `throwSchema`). Not on an `airborne` move, and not
     * together with hitboxes. Absent: the move never throws.
     */
    throw: throwSchema.optional(),
    /**
     * Optional: the move starts only if the fighter has this much of the resource, and spends it
     * on the tick it starts. Absent: free. Not on a throw.
     */
    cost: resourceAmountSchema.optional(),
    /**
     * Optional: gains for the fighter when the move ends `completed` or `landed` with no hit group
     * connected (a whiff). Not on a throw.
     */
    gainOnWhiff: gainsSchema.optional(),
    /**
     * Optional: the move can also start while its fighter is in `hitstun` and/or `blockstun`, each
     * under its own entry's conditions (see `stunEntrySchema`); at least one of the two. Not on
     * an `airborne` move or a throw. Absent: the move never starts out of a stun.
     */
    fromStun: z
      .strictObject({ hitstun: stunEntrySchema.optional(), blockstun: stunEntrySchema.optional() })
      .readonly()
      .optional(),
    /**
     * Optional: the move spawns a projectile on one of its frames (see `projectileDataSchema`).
     * Absent: it never does.
     */
    projectile: projectileDataSchema.optional(),
    /**
     * Optional: state effects for the fighter on the tick the move starts (its `move-start`),
     * however it starts. Absent: none.
     */
    onStart: effectsSchema.optional(),
    /**
     * Optional: the move starts (from neutral, through a cancel or out of a stun) only while all
     * of these conditions on the fighter's own state and resources hold, read on the tick it
     * would start, where `cost` is. Absent: no condition.
     */
    requires: requiresSchema.optional(),
  })
  .superRefine((move, ctx) => {
    for (const key of ['onHit', 'onBlock'] as const) {
      if (move.projectile?.hitbox[key]) {
        ctx.addIssue({
          code: 'custom',
          path: ['projectile', 'hitbox', key],
          message: "is not supported on a projectile's hitbox",
        });
      }
    }
    if (move.fromStun) {
      const issue = (message: string) =>
        ctx.addIssue({ code: 'custom', path: ['fromStun'], message });
      if (!move.fromStun.hitstun && !move.fromStun.blockstun) issue('needs hitstun or blockstun');
      if (move.stance === 'airborne') issue('is not supported on an airborne move');
      if (move.throw) issue('is not supported on a throw move');
    }
    for (const key of ['cost', 'gainOnWhiff'] as const) {
      if (move.throw && move[key]) {
        ctx.addIssue({ code: 'custom', path: [key], message: 'is not supported on a throw move' });
      }
    }
    if (move.throw && move.stance === 'airborne') {
      ctx.addIssue({ code: 'custom', path: ['throw'], message: 'air throws are not supported' });
    }
    if (move.throw && move.hitboxes.length > 0) {
      ctx.addIssue({ code: 'custom', path: ['throw'], message: 'a throw move has no hitboxes' });
    }
    const total = move.startup + move.active + move.recovery;
    if (!int32Schema.safeParse(total).success) {
      ctx.addIssue({
        code: 'custom',
        path: ['recovery'],
        message: `startup + active + recovery is ${total}, not an int32`,
      });
    }
    if (move.projectile && move.projectile.frame >= total) {
      ctx.addIssue({
        code: 'custom',
        path: ['projectile', 'frame'],
        message: `must be below the move's ${total} frames`,
      });
    }
    move.cancels.forEach((cancel, index) => {
      const issue = (message: string) =>
        ctx.addIssue({ code: 'custom', path: ['cancels', index, 'to'], message });
      if (cancel.from > cancel.to) issue(`must be at least from (${cancel.from})`);
      if (cancel.to >= total) issue(`must be below the move's ${total} frames`);
    });
    const motion = move.motion ?? [];
    motion.forEach((range, index) => {
      const issue = (field: 'from' | 'to', message: string) =>
        ctx.addIssue({ code: 'custom', path: ['motion', index, field], message });
      if (range.from > range.to) issue('to', `must be at least from (${range.from})`);
      if (range.to >= total) issue('to', `must be below the move's ${total} frames`);
      const previous = motion[index - 1];
      if (previous && range.from <= previous.to) {
        issue('from', `must be above the previous range's to (${previous.to})`);
      }
    });
    const firstActive = move.startup;
    const lastActive = move.startup + move.active - 1;
    for (const key of ['hitboxes', 'hurtboxes'] as const) {
      move[key].forEach((range, index) => {
        const issue = (field: 'from' | 'to' | 'boxes', message: string) =>
          ctx.addIssue({ code: 'custom', path: [key, index, field], message });
        if (range.from > range.to) issue('to', `must be at least from (${range.from})`);
        if (range.to >= total) issue('to', `must be below the move's ${total} frames`);
        const previous = move[key][index - 1];
        if (previous && range.from <= previous.to) {
          issue('from', `must be above the previous range's to (${previous.to})`);
        }
        if (key === 'hurtboxes') return;
        if (range.boxes.length === 0) issue('boxes', 'a hitbox range needs at least one box');
        if (range.from < firstActive) {
          issue('from', `must be inside the active window ${firstActive}..${lastActive}`);
        }
        if (range.to > lastActive) {
          issue('to', `must be inside the active window ${firstActive}..${lastActive}`);
        }
      });
    }
  })
  .readonly();

export const fighterCombatDataSchema = z
  .strictObject({
    /** The health a fighter starts with; positive. */
    maxHealth: positive,
    /** Unfrozen ticks a command recognised but used by no move this tick is kept; 0 = none. */
    buffer: frameCount,
    /** In priority order: the first matching move starts. Ids are unique. */
    moves: z.array(moveSchema).readonly(),
    /** Default hurtboxes per stance. */
    hurtboxes: z
      .strictObject({
        standing: boxListSchema,
        crouching: boxListSchema,
        airborne: boxListSchema,
      })
      .readonly(),
    /**
     * Damage scaling in a combo, in percent (0..100): entry `i` for hit number `i + 1`, the last
     * entry repeating for later hits. Absent: 100 % for every hit.
     */
    scaling: z.array(int32Schema.min(0).max(100)).min(1).readonly().optional(),
    /** Air hits a combo of this fighter may have; later hits miss the airborne defender. */
    maxAirHits: positive.optional(),
    /**
     * Training playgrounds: this fighter's health returns to `maxHealth` on the tick a combo
     * against it ends (the tick of that `combo-end`). Absent: health never rises.
     */
    refillOnComboEnd: z.boolean().optional(),
    /**
     * The air-blocking rule switch: `true` = this fighter blocks in the air by holding back (any
     * `level`; not a move flagged `airUnblockable`). Absent: it cannot block in the air.
     */
    airBlock: z.boolean().optional(),
    /**
     * Ticks this fighter cannot be thrown after each of its `stun-end`s, that tick included.
     * Absent: 0.
     */
    throwProtection: frameCount.optional(),
    /**
     * This fighter's named resources (meters), in display order: each amount starts at `start`
     * and stays in `0..max`. Ids are unique. Absent: no resources, and no costs or gains.
     */
    resources: z
      .array(z.strictObject({ id: z.string().min(1), max: positive, start: frameCount }).readonly())
      .min(1)
      .readonly()
      .optional(),
    /** Gains for this fighter on every `hit` it takes (a throw's damage included). */
    gainOnBeingHit: gainsSchema.optional(),
    /**
     * This fighter's named state (counters and modes), in display order; changed only by the
     * moves' effects (`onStart`, `onHit`, `onBlock`) and a timed mode's timer. Ids are unique.
     * Absent: no state, and no effects.
     */
    state: z.array(stateSchema).min(1).readonly().optional(),
  })
  .superRefine((data, ctx) => {
    /** An issue at `<list>.<index>.id` when an earlier entry of `entries` has the same id. */
    const duplicateId = (
      list: 'resources' | 'state',
      entries: readonly { readonly id: string }[],
      index: number,
    ) => {
      const id = entries[index]?.id;
      if (entries.findIndex((other) => other.id === id) === index) return;
      ctx.addIssue({ code: 'custom', path: [list, index, 'id'], message: `duplicate id "${id}"` });
    };
    const states = data.state ?? [];
    states.forEach((entry, index) => {
      const issue = (field: PropertyKey[], message: string) =>
        ctx.addIssue({ code: 'custom', path: ['state', index, ...field], message });
      duplicateId('state', states, index);
      if (entry.kind === 'counter') {
        if (entry.max <= entry.min) issue(['max'], `must be above min (${entry.min})`);
        else if (entry.start < entry.min || entry.start > entry.max) {
          issue(['start'], `must be in min..max (${entry.min}..${entry.max})`);
        }
        return;
      }
      entry.values.forEach((value, valueIndex) => {
        if (entry.values.indexOf(value) !== valueIndex) {
          issue(['values', valueIndex], `duplicate value "${value}"`);
        }
      });
    });
    // Every effect names a state of this fighter, with an op and a value of its kind.
    const effects = (path: readonly PropertyKey[], list: readonly StateEffect[] = []) =>
      list.forEach((effect, index) => {
        const issue = (field: string, message: string) =>
          ctx.addIssue({ code: 'custom', path: [...path, index, field], message });
        const entry = states.find(({ id }) => id === effect.state);
        if (!entry) {
          issue('state', `undeclared state "${effect.state}"`);
        } else if (effect.op !== 'clear' && (effect.op === 'enter') !== (entry.kind === 'mode')) {
          issue('op', `"${effect.op}" does not apply to the ${entry.kind} "${entry.id}"`);
        } else if (effect.op === 'enter' && entry.kind === 'mode') {
          if (!entry.values.includes(effect.value)) {
            issue('value', `"${effect.value}" is not a value of "${entry.id}"`);
          }
        } else if (effect.op === 'set' && entry.kind === 'counter') {
          if (effect.value < entry.min || effect.value > entry.max) {
            issue('value', `must be in min..max (${entry.min}..${entry.max})`);
          }
        }
      });
    const declared = data.resources ?? [];
    declared.forEach(({ max, start }, index) => {
      duplicateId('resources', declared, index);
      if (start > max) {
        ctx.addIssue({
          code: 'custom',
          path: ['resources', index, 'start'],
          message: `must be at most max (${max})`,
        });
      }
    });
    // Every cost and gain names a resource of this fighter.
    const named = (path: readonly PropertyKey[], amount: ResourceAmount | undefined) => {
      if (!amount || declared.some(({ id }) => id === amount.resource)) return;
      ctx.addIssue({
        code: 'custom',
        path: [...path, 'resource'],
        message: `undeclared resource "${amount.resource}"`,
      });
    };
    const gains = (path: readonly PropertyKey[], list: readonly ResourceAmount[] = []) =>
      list.forEach((gain, index) => named([...path, index], gain));
    // Every condition names a state or resource of this fighter, with a value in its range.
    const conditions = (path: readonly PropertyKey[], list: readonly Condition[] = []) =>
      list.forEach((condition, index) => {
        const issue = (field: string, message: string) =>
          ctx.addIssue({ code: 'custom', path: [...path, index, field], message });
        const range = (min: number, max: number) => {
          if (condition.kind === 'mode' || (condition.value >= min && condition.value <= max)) {
            return;
          }
          issue('value', `must be in ${min}..${max}`);
        };
        if (condition.kind === 'resource') {
          const resource = declared.find(({ id }) => id === condition.resource);
          if (resource) range(0, resource.max);
          else issue('resource', `undeclared resource "${condition.resource}"`);
          return;
        }
        const entry = states.find(({ id }) => id === condition.state);
        if (!entry) {
          issue('state', `undeclared state "${condition.state}"`);
        } else if (entry.kind !== condition.kind) {
          issue('state', `"${entry.id}" is a ${entry.kind}, not a ${condition.kind}`);
        } else if (entry.kind === 'counter') {
          range(entry.min, entry.max);
        } else if (condition.kind === 'mode' && !entry.values.includes(condition.value)) {
          issue('value', `"${condition.value}" is not a value of "${entry.id}"`);
        }
      });
    gains(['gainOnBeingHit'], data.gainOnBeingHit);
    data.moves.forEach((move, index) => {
      const at = ['moves', index];
      named([...at, 'cost'], move.cost);
      effects([...at, 'onStart'], move.onStart);
      conditions([...at, 'requires'], move.requires);
      gains([...at, 'gainOnWhiff'], move.gainOnWhiff);
      for (const kind of FROM_STUN_KINDS) {
        named([...at, 'fromStun', kind, 'cost'], move.fromStun?.[kind]?.cost);
      }
      move.cancels.forEach((cancel, cancelIndex) => {
        named([...at, 'cancels', cancelIndex, 'cost'], cancel.cost);
        conditions([...at, 'cancels', cancelIndex, 'requires'], cancel.requires);
      });
      move.hitboxes.forEach((range, rangeIndex) => {
        range.boxes.forEach((box, boxIndex) => {
          const boxAt = [...at, 'hitboxes', rangeIndex, 'boxes', boxIndex];
          gains([...boxAt, 'gainOnHit'], box.gainOnHit);
          gains([...boxAt, 'gainOnBlock'], box.gainOnBlock);
          effects([...boxAt, 'onHit'], box.onHit);
          effects([...boxAt, 'onBlock'], box.onBlock);
        });
      });
      const projectile = move.projectile?.hitbox;
      gains([...at, 'projectile', 'hitbox', 'gainOnHit'], projectile?.gainOnHit);
      gains([...at, 'projectile', 'hitbox', 'gainOnBlock'], projectile?.gainOnBlock);
    });
    data.moves.forEach((move, index) => {
      if (data.moves.findIndex((other) => other.id === move.id) !== index) {
        ctx.addIssue({
          code: 'custom',
          path: ['moves', index, 'id'],
          message: `duplicate id "${move.id}"`,
        });
      }
      move.cancels.forEach((cancel, cancelIndex) => {
        const path = ['moves', index, 'cancels', cancelIndex, 'into'];
        const target = data.moves.find((other) => other.id === cancel.into);
        if (!target) {
          ctx.addIssue({ code: 'custom', path, message: `unknown move "${cancel.into}"` });
          return;
        }
        // A cancel target's stance must be the locked fighter's, and a grounded fighter in a move
        // keeps `crouching` as it is: a standing move never reaches a crouching target, and a
        // crouching move reaches a standing one only by leaving the ground (upward `motion`).
        const dead =
          (move.stance === 'standing' && target.stance === 'crouching') ||
          (move.stance === 'crouching' &&
            target.stance === 'standing' &&
            !move.motion?.some((range) => range.vy > 0));
        if (!dead) return;
        ctx.addIssue({
          code: 'custom',
          path,
          message: `${move.stance} move "${move.id}" can never cancel into ${target.stance} move "${target.id}"`,
        });
      });
    });
  })
  .readonly();

const actionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('neutral') }).readonly(),
  z
    .strictObject({
      kind: z.literal('move'),
      move: z.string(),
      frame: frameCount,
      /**
       * Hit groups of this move instance that have already hit or been blocked, ascending and
       * unique.
       */
      connected: z.array(int32Schema.nonnegative()).readonly(),
      /** The groups of `connected` that were blocked, ascending and unique. */
      blocked: z.array(int32Schema.nonnegative()).readonly(),
    })
    .readonly(),
  /** In the paired sequence of a connected throw `move`, on sequence `frame` (0 = connect tick). */
  z.strictObject({ kind: z.literal('throw'), move: z.string(), frame: frameCount }).readonly(),
  z
    .strictObject({
      kind: z.literal('stun'),
      /**
       * `hitstun`: hit on the ground; `blockstun`: blocked on the ground; `air-blockstun`:
       * blocked in the air; `air`: falling until it lands; `landing`: recovery after landing in
       * `air` or `air-blockstun`; `falling`: `air` with a knockdown pending; `down`: knocked
       * down; `wakeup`: getting up from `down`; `thrown`: held in the opponent's throw.
       */
      stun: z.enum(STUN_KINDS),
      /**
       * Unfrozen ticks of stun still to come (always 0 for `air` and `falling`, which end by
       * landing, and for `thrown`, which the opponent's throw ends).
       */
      frames: frameCount,
      /** Not applied yet: goes to movement on the first unfrozen tick, away from the attacker. */
      velocity: velocitySchema.nullable(),
      /** `falling` only (and required there): the `down` frames it lands into. */
      down: frameCount.optional(),
      /**
       * `air` and `falling` only: the rebound of the hit that caused the stun, not happened yet
       * (`updateCombatLanding`).
       */
      bounce: bounceSchema.optional(),
      /**
       * Present (`true`) when a projectile caused the stun: the defender is never `pushed`
       * (`reactionMovement`), so at a wall the projectile's owner does not move.
       */
      projectile: z.literal(true).optional(),
      /**
       * `thrown` only: present (`true`) when the throw connected while this fighter was in the
       * recovery frames of a move (`movePhase`), so its throw command cannot break it.
       */
      untechable: z.literal(true).optional(),
      /**
       * A projectile's hitstop on its defender: the unfrozen ticks still to come on which this
       * fighter is held (its position, stun countdown, `elapsed` and pending velocity wait; its
       * commands only enter its buffer). Counted down in phase 6. Absent: not held.
       */
      hold: positive.optional(),
      /**
       * `hitstun` and `blockstun` only, and only for a fighter whose data has a `fromStun` entry
       * of that kind with `after` above 0: the unfrozen ticks this stun has run, counted up to
       * the largest such `after`. Absent: 0.
       */
      elapsed: positive.optional(),
    })
    .superRefine((action, ctx) => {
      if (action.untechable && action.stun !== 'thrown') {
        ctx.addIssue({ code: 'custom', path: ['untechable'], message: 'is only for thrown stun' });
      }
      if (action.elapsed !== undefined && fromStunKind(action) === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['elapsed'],
          message: 'is only for hitstun and blockstun',
        });
      }
      const max =
        action.stun === 'air' || action.stun === 'falling' || action.stun === 'thrown'
          ? 0
          : action.stun === 'landing'
            ? LANDING_RECOVERY
            : action.stun === 'wakeup'
              ? WAKE_UP_FRAMES - 1
              : null;
      if (max !== null && action.frames > max) {
        ctx.addIssue({
          code: 'custom',
          path: ['frames'],
          message: `must be at most ${max} for ${action.stun} stun`,
        });
      }
      if ((action.stun === 'falling') !== (action.down !== undefined)) {
        ctx.addIssue({
          code: 'custom',
          path: ['down'],
          message:
            action.stun === 'falling' ? 'is required for falling stun' : 'is only for falling stun',
        });
      }
      if (action.bounce && action.stun !== 'air' && action.stun !== 'falling') {
        ctx.addIssue({
          code: 'custom',
          path: ['bounce'],
          message: 'is only for air and falling stun',
        });
      }
    })
    .readonly(),
]);

/**
 * A live combo: unblocked `hits` (scaled `damage` in total), `airHits` of them in the air, and,
 * once the defender has rebounded in it, the rebounds per surface (`bounces`).
 */
const comboSchema = z
  .strictObject({
    hits: positive,
    damage: z.int().nonnegative(),
    airHits: frameCount,
    bounces: z.strictObject({ wall: frameCount, ground: frameCount }).readonly().optional(),
  })
  .superRefine((combo, ctx) => {
    if (combo.airHits > combo.hits) {
      ctx.addIssue({
        code: 'custom',
        path: ['airHits'],
        message: `must be at most hits (${combo.hits})`,
      });
    }
  })
  .readonly();

/**
 * A projectile in flight, owned by the fighter whose entry lists it: `id` (the tick it was
 * spawned on, unique per owner), the spawning `move` (its `projectile` data is looked up in the
 * owner's `data.moves`), its position `x`/`y`, world velocity `vx`/`vy`, the `facing` its hitbox
 * is mirrored by, its `age` in unfrozen ticks since the spawn tick, the `hits` it has left and,
 * after a hit or block it survives, `hold`: the unfrozen ticks still to come on which it neither
 * moves, ages nor hits.
 */
const projectileSchema = z
  .strictObject({
    id: frameCount,
    move: z.string().min(1),
    x: int32Schema,
    y: int32Schema,
    vx: int32Schema,
    vy: int32Schema,
    facing: z.union([z.literal(1), z.literal(-1)]),
    age: frameCount,
    hits: positive,
    hold: positive.optional(),
  })
  .readonly();

const fighterCombatSchema = z
  .strictObject({
    data: fighterCombatDataSchema,
    action: actionSchema,
    health: int32Schema.nonnegative(),
    /** Frozen ticks still to come; the same for both fighters. */
    hitstop: frameCount,
    /**
     * Commands recognised while the fighter could not act, in recognition order, each with the
     * unfrozen ticks it can still be used on (`1..data.buffer`). Command ids are unique.
     */
    buffered: z
      .array(z.strictObject({ command: z.string().min(1), frames: positive }).readonly())
      .readonly(),
    /** This fighter's combo on the opponent, or `null`. */
    combo: comboSchema.nullable(),
    /**
     * Each resource's amount by id (`0..max`), present exactly when `data.resources` is: one entry
     * per declared resource. Declared before the optional flags below so that a fighter copied
     * by spreading keeps the key order a parse gives: serialized state (and so the replay hash)
     * must be the same text after a deserialize round trip.
     */
    resources: z.record(z.string(), int32Schema.nonnegative()).readonly().optional(),
    /**
     * The moves this fighter has started out of a stun under a `limit`, in first-use order: `uses`
     * times `move` out of `stun` in this round (`resetCombat` clears it; a free-play session is
     * one round). One entry per move and stun kind; absent while there is none. Declared
     * before the optional flags below for the same reason as `resources`.
     */
    stunUses: z
      .array(
        z
          .strictObject({ move: z.string().min(1), stun: z.enum(FROM_STUN_KINDS), uses: positive })
          .readonly(),
      )
      .min(1)
      .readonly()
      .optional(),
    /**
     * This fighter's projectiles in flight, in spawn order; absent while there is none. Declared
     * before the optional flags below for the same reason as `resources`.
     */
    projectiles: z.array(projectileSchema).min(1).readonly().optional(),
    /**
     * Each named state's value by id, present exactly when `data.state` is: one entry per declared
     * state. A counter's value (`min..max`); a mode's index in its `values` (0 = the default).
     * Declared before the optional flags below for the same reason as `resources`.
     */
    state: z.record(z.string(), int32Schema).readonly().optional(),
    /**
     * The timed modes' timers by id, present only while some timed mode is away from its
     * default, with one entry per such mode, in data order: the unfrozen ticks until it returns
     * to its default (`1..frames`). Declared before the optional flags below for the same reason
     * as `resources`.
     */
    stateTimers: z.record(z.string(), positive).readonly().optional(),
    /**
     * The proximity guard, present (`true`) only while it holds: this neutral fighter held back
     * inside the opponent's proximity box on the last unfrozen tick (`updateProximityGuard`), so
     * it did not walk. For presentation.
     */
    guarding: z.literal(true).optional(),
    /**
     * Throw protection, present only while it lasts: the unfrozen ticks, this one included, on
     * which this fighter cannot be thrown (`1..data.throwProtection`).
     */
    throwProtected: positive.optional(),
    /**
     * Knocked out (`knockOut`), present (`true`) until the slice is reset (`resetCombat`): the
     * fighter is `falling`, `down` or still `thrown`, its `down` never becomes `wakeup`, and
     * nothing connects for either fighter. Declared last: `knockOut` adds it by spreading, and the
     * helpers that rebuild a fighter in key order (`withStunUse` and its like) write it last.
     */
    ko: z.literal(true).optional(),
  })
  .superRefine((fighter, ctx) => {
    const { data, action, health, buffered, guarding, throwProtected, resources } = fighter;
    if (
      fighter.ko &&
      !(action.kind === 'stun' && ['falling', 'down', 'thrown'].includes(action.stun))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['ko'],
        message: 'needs falling, down or thrown stun',
      });
    }
    const { stunUses = [] } = fighter;
    const { projectiles = [] } = fighter;
    const { state, stateTimers } = fighter;
    if ((data.state === undefined) !== (state === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['state'],
        message: data.state ? 'is required with data.state' : 'needs data.state',
      });
    }
    if (state) {
      for (const entry of data.state ?? []) {
        const value = ownValue(state, entry.id);
        const [min, max] =
          entry.kind === 'counter' ? [entry.min, entry.max] : [0, entry.values.length - 1];
        if (value === undefined || value < min || value > max) {
          ctx.addIssue({
            code: 'custom',
            path: ['state', entry.id],
            message: value === undefined ? 'is missing' : `must be in ${min}..${max}`,
          });
        }
      }
      for (const id of Object.keys(state)) {
        if (data.state?.some((entry) => entry.id === id)) continue;
        ctx.addIssue({ code: 'custom', path: ['state', id], message: `unknown state "${id}"` });
      }
    }
    if (stateTimers && Object.keys(stateTimers).length === 0) {
      ctx.addIssue({ code: 'custom', path: ['stateTimers'], message: 'must not be empty' });
    }
    // Exactly the timed modes away from their default have a timer.
    for (const entry of data.state ?? []) {
      const timer = (stateTimers && ownValue(stateTimers, entry.id)) ?? 0;
      const frames = entry.kind === 'mode' ? entry.frames : undefined;
      const stored = (state && ownValue(state, entry.id)) ?? 0;
      const away = frames !== undefined && stored !== 0;
      let message: string | undefined;
      if (timer && frames === undefined) message = `"${entry.id}" is not a timed mode`;
      else if (timer && !away) message = `"${entry.id}" is at its default`;
      else if (timer && frames !== undefined && timer > frames) {
        message = `must be at most frames (${frames})`;
      } else if (!timer && away) message = 'is missing';
      if (message) ctx.addIssue({ code: 'custom', path: ['stateTimers', entry.id], message });
    }
    for (const id of Object.keys(stateTimers ?? {})) {
      if (data.state?.some((entry) => entry.id === id)) continue;
      ctx.addIssue({ code: 'custom', path: ['stateTimers', id], message: `unknown state "${id}"` });
    }
    projectiles.forEach((projectile, index) => {
      const issue = (field: 'id' | 'move' | 'age', message: string) =>
        ctx.addIssue({ code: 'custom', path: ['projectiles', index, field], message });
      const spawned = data.moves.find((move) => move.id === projectile.move)?.projectile;
      if (!spawned) {
        issue('move', `"${projectile.move}" has no projectile`);
      } else if (projectile.age >= spawned.lifetime) {
        issue('age', `must be below the lifetime (${spawned.lifetime})`);
      }
      if (projectiles.findIndex((other) => other.id === projectile.id) !== index) {
        issue('id', `duplicate id ${projectile.id}`);
      }
    });
    const stunKind = fromStunKind(action);
    if (action.kind === 'stun' && action.elapsed !== undefined && stunKind) {
      const longest = longestAfter(data, stunKind);
      if (action.elapsed > longest) {
        ctx.addIssue({
          code: 'custom',
          path: ['action', 'elapsed'],
          message: `must be at most the longest fromStun.${stunKind}.after in data (${longest})`,
        });
      }
    }
    stunUses.forEach((entry, index) => {
      const issue = (field: 'move' | 'stun' | 'uses', message: string) =>
        ctx.addIssue({ code: 'custom', path: ['stunUses', index, field], message });
      const limit = data.moves.find((move) => move.id === entry.move)?.fromStun?.[entry.stun]
        ?.limit;
      if (limit === undefined) {
        issue('move', `"${entry.move}" has no fromStun.${entry.stun}.limit`);
      } else if (entry.uses > limit) {
        issue('uses', `must be at most the limit (${limit})`);
      }
      const first = stunUses.findIndex(
        (other) => other.move === entry.move && other.stun === entry.stun,
      );
      if (first !== index) {
        issue('stun', `duplicate entry for "${entry.move}" out of ${entry.stun}`);
      }
    });
    const declared = data.resources;
    if ((declared === undefined) !== (resources === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['resources'],
        message: declared ? 'is required with data.resources' : 'needs data.resources',
      });
    }
    if (declared && resources) {
      for (const { id, max } of declared) {
        const amount = Object.hasOwn(resources, id) ? resources[id] : undefined;
        if (amount === undefined || amount > max) {
          ctx.addIssue({
            code: 'custom',
            path: ['resources', id],
            message: amount === undefined ? 'is missing' : `must be at most max (${max})`,
          });
        }
      }
      for (const id of Object.keys(resources)) {
        if (declared.some((resource) => resource.id === id)) continue;
        ctx.addIssue({
          code: 'custom',
          path: ['resources', id],
          message: `unknown resource "${id}"`,
        });
      }
    }
    if (guarding && action.kind !== 'neutral') {
      ctx.addIssue({ code: 'custom', path: ['guarding'], message: 'needs a neutral action' });
    }
    if (throwProtected !== undefined && throwProtected > (data.throwProtection ?? 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['throwProtected'],
        message: `must be at most data.throwProtection (${data.throwProtection ?? 0})`,
      });
    }
    if (action.kind === 'throw') {
      const thrown = data.moves.find((candidate) => candidate.id === action.move)?.throw;
      if (!thrown) {
        ctx.addIssue({
          code: 'custom',
          path: ['action', 'move'],
          message: `"${action.move}" is not a throw move`,
        });
      } else if (action.frame >= thrown.frames) {
        ctx.addIssue({
          code: 'custom',
          path: ['action', 'frame'],
          message: `must be below the throw's ${thrown.frames} frames`,
        });
      }
    }
    buffered.forEach((entry, index) => {
      if (entry.frames > data.buffer) {
        ctx.addIssue({
          code: 'custom',
          path: ['buffered', index, 'frames'],
          message: `must be at most the buffer (${data.buffer})`,
        });
      }
      if (buffered.findIndex((other) => other.command === entry.command) !== index) {
        ctx.addIssue({
          code: 'custom',
          path: ['buffered', index, 'command'],
          message: `duplicate command "${entry.command}"`,
        });
      }
    });
    if (health > data.maxHealth) {
      ctx.addIssue({
        code: 'custom',
        path: ['health'],
        message: `must be at most maxHealth (${data.maxHealth})`,
      });
    }
    if (action.kind !== 'move') return;
    const move = data.moves.find((candidate) => candidate.id === action.move);
    if (!move) {
      ctx.addIssue({
        code: 'custom',
        path: ['action', 'move'],
        message: `unknown move "${action.move}"`,
      });
    } else if (action.frame >= moveFrames(move)) {
      ctx.addIssue({
        code: 'custom',
        path: ['action', 'frame'],
        message: `must be below the move's ${moveFrames(move)} frames`,
      });
    }
    action.connected.forEach((group, index) => {
      const issue = (message: string) =>
        ctx.addIssue({ code: 'custom', path: ['action', 'connected', index], message });
      const previous = action.connected[index - 1];
      if (previous !== undefined && group <= previous) {
        issue(`must be above the previous group (${previous})`);
      }
      if (move && !move.hitboxes.some((range) => range.boxes.some((box) => box.group === group))) {
        issue(`move "${move.id}" has no hit group ${group}`);
      }
    });
    action.blocked.forEach((group, index) => {
      const issue = (message: string) =>
        ctx.addIssue({ code: 'custom', path: ['action', 'blocked', index], message });
      const previous = action.blocked[index - 1];
      if (previous !== undefined && group <= previous) {
        issue(`must be above the previous group (${previous})`);
      }
      if (!action.connected.includes(group)) issue(`group ${group} is not in connected`);
    });
  })
  .readonly();

export const combatSliceSchema = z
  .tuple([fighterCombatSchema, fighterCombatSchema])
  .superRefine(([p0, p1], ctx) => {
    if (p0.hitstop !== p1.hitstop) {
      ctx.addIssue({
        code: 'custom',
        path: [1, 'hitstop'],
        message: `must equal player 0's hitstop (${p0.hitstop})`,
      });
    }
    for (const [player, attacker, defender] of [
      [0, p0, p1],
      [1, p1, p0],
    ] as const) {
      const { action } = defender;
      const thrown = action.kind === 'stun' && action.stun === 'thrown';
      if (thrown !== (attacker.action.kind === 'throw')) {
        ctx.addIssue({
          code: 'custom',
          path: [thrown ? (player === 0 ? 1 : 0) : player, 'action'],
          message: thrown
            ? 'thrown stun needs the opponent in a throw'
            : 'a throw needs the opponent in thrown stun',
        });
      }
      if (attacker.combo && defender.ko) {
        ctx.addIssue({
          code: 'custom',
          path: [player, 'combo'],
          message: 'a combo needs the opponent not knocked out',
        });
      }
      if (
        attacker.combo &&
        !(action.kind === 'stun' && ['hitstun', 'air', 'landing', 'falling'].includes(action.stun))
      ) {
        ctx.addIssue({
          code: 'custom',
          path: [player, 'combo'],
          message: 'a combo needs the opponent in hitstun, air, falling or landing stun',
        });
      }
    }
  })
  .readonly();

type Box = z.infer<typeof boxSchema>;
type Hitbox = z.infer<typeof hitboxSchema>;
type Stance = z.infer<typeof stanceSchema>;
type Velocity = z.infer<typeof velocitySchema>;
type Bounce = z.infer<typeof bounceSchema>;
type ResourceAmount = z.infer<typeof resourceAmountSchema>;
type StateEffect = z.infer<typeof stateEffectSchema>;
type Condition = z.infer<typeof conditionSchema>;
type ThrowData = z.infer<typeof throwSchema>;
export type Move = z.infer<typeof moveSchema>;
export type FighterCombatData = z.infer<typeof fighterCombatDataSchema>;
export type CombatAction = z.infer<typeof actionSchema>;
export type CombatSlice = z.infer<typeof combatSliceSchema>;
export type Combo = z.infer<typeof comboSchema>;
export type Projectile = z.infer<typeof projectileSchema>;
type ProjectileData = z.infer<typeof projectileDataSchema>;
export type MovePhase = 'startup' | 'active' | 'recovery';

/** No moves and no hurtboxes: what a fighter gets when the `combat` option is omitted. */
export const DEFAULT_FIGHTER_COMBAT_DATA: FighterCombatData = {
  maxHealth: 1000,
  buffer: 0,
  moves: [],
  hurtboxes: { standing: [], crouching: [], airborne: [] },
};

export interface MoveStartEvent extends SimulationEventEnvelope<'move-start'> {
  readonly player: 0 | 1;
  /** The move's `id`. */
  readonly move: string;
}
export interface MoveEndEvent extends SimulationEventEnvelope<'move-end'> {
  readonly player: 0 | 1;
  readonly move: string;
  /**
   * `completed`: the last frame ran. `landed`: an airborne move's fighter touched the ground.
   * `interrupted`: the fighter was hit. `cancelled`: another move started inside a cancel window
   * (its `move-start` follows on the same tick).
   */
  readonly reason: 'completed' | 'landed' | 'interrupted' | 'cancelled';
}
/** An active hitbox of `attacker`'s move overlapped a hurtbox of `defender` (phase 6). */
export interface HitEvent extends SimulationEventEnvelope<'hit'> {
  readonly attacker: 0 | 1;
  readonly defender: 0 | 1;
  /** The attacker's move id. */
  readonly move: string;
  /**
   * The chosen hitbox's `damage` scaled by the attacker's combo `scaling` (not the health
   * actually lost).
   */
  readonly damage: number;
  /** Centre of the chosen hitbox/hurtbox intersection, floored on both axes. */
  readonly contact: { readonly x: number; readonly y: number };
  /**
   * Present (`true`) only on a counter-hit: `defender` was in the startup or active frames of a
   * move of its own.
   */
  readonly counter?: true;
  /** Present only for a projectile's hit: the projectile's `id` (`move` is its spawning move). */
  readonly projectile?: number;
}
/** A hit that `defender` blocked: the fields of `hit`, with `damage` holding the hitbox's `chip`. */
export interface BlockEvent
  extends Omit<HitEvent, 'type' | 'counter'>, SimulationEventEnvelope<'block'> {}
/**
 * A stun state began: `hitstun` (hit on the ground), `blockstun` (blocked on the ground),
 * `air-blockstun` (blocked in the air), `air` (hit in the air or launched), `landing`,
 * `falling` (`air` with a knockdown pending), `down` (knocked down), `wakeup` (getting up) or
 * `thrown` (held in the opponent's throw).
 */
export interface StunStartEvent extends SimulationEventEnvelope<'stun-start'> {
  readonly player: 0 | 1;
  readonly kind: (typeof STUN_KINDS)[number];
}
/**
 * The stun ended. Control returned: the fighter is neutral again and may start a move on this
 * tick; or the fighter started a move out of the stun (`Move.fromStun`), whose `move-start`
 * follows on this tick.
 */
export interface StunEndEvent extends SimulationEventEnvelope<'stun-end'> {
  readonly player: 0 | 1;
}
/** `attacker`'s combo grew on this tick (phase 6): the new totals. */
export interface ComboEvent extends SimulationEventEnvelope<'combo'> {
  readonly attacker: 0 | 1;
  readonly defender: 0 | 1;
  readonly hits: number;
  /** Scaled damage in total, before the health clamp. */
  readonly damage: number;
}
/**
 * `attacker`'s combo ended: with the defender's stun (phase 3, after its `stun-end`) or when the
 * defender went `down` (phase 5 after its `stun-start`, or phase 6 after the `combo`).
 */
export interface ComboEndEvent
  extends Omit<ComboEvent, 'type'>, SimulationEventEnvelope<'combo-end'> {}
/** `attacker`'s throw `move` connected on `defender` (phase 6): the paired sequence begins. */
export interface ThrowEvent extends SimulationEventEnvelope<'throw'> {
  readonly attacker: 0 | 1;
  readonly defender: 0 | 1;
  readonly move: string;
}
/**
 * A throw was broken by `player`: the thrown fighter whose throw command broke it (phase 3), or,
 * when both fighters' throws connected on the same tick, each of them (phase 6, one event per
 * player).
 */
export interface ThrowTechEvent extends SimulationEventEnvelope<'throw-tech'> {
  readonly player: 0 | 1;
}
/**
 * `player`, in `air` or `falling` stun with a pending rebound, touched `surface` and rebounded
 * (phase 5): its stun goes on and it leaves with the rebound's velocity on the next unfrozen tick.
 */
export interface BounceEvent extends SimulationEventEnvelope<'bounce'> {
  readonly player: 0 | 1;
  readonly surface: (typeof SURFACES)[number];
}
/** `player`'s move spawned projectile `id` at `x`/`y` (the projectile step, after phase 5). */
export interface ProjectileSpawnEvent extends SimulationEventEnvelope<'projectile-spawn'> {
  /** The owner. */
  readonly player: 0 | 1;
  readonly id: number;
  /** The spawning move's id. */
  readonly move: string;
  readonly x: number;
  readonly y: number;
}
/**
 * `player`'s projectile `id` is gone: its last hit (`hit`) or block (`block`), its lifetime ran out
 * (`expired`), its hitbox left the arena (`off-screen`) or an opposing projectile cancelled it
 * (`clash`).
 */
export interface ProjectileRemoveEvent extends SimulationEventEnvelope<'projectile-remove'> {
  /** The owner. */
  readonly player: 0 | 1;
  readonly id: number;
  readonly reason: 'hit' | 'block' | 'expired' | 'off-screen' | 'clash';
}
/**
 * `player`'s named state `state` changed to `value` (a counter's value, or a mode's index in its
 * `values`): by an effect or a timed mode's timer running out. Only real changes are events.
 */
export interface StateChangeEvent extends SimulationEventEnvelope<'state-change'> {
  readonly player: 0 | 1;
  /** The state's `id`. */
  readonly state: string;
  readonly value: number;
}
/**
 * One authored amount the engine applied to `player`'s resource `resource` (also when the clamp
 * to `0..max` absorbed all of it): `amount` as authored, signed (a gain positive, a spend
 * negative), and `value`, the amount held after it. `cause`: a move's own `cost`, a cancel
 * entry's `cancel-cost`, a `fromStun` entry's `stun-cost`, a hit group's (or projectile's)
 * `gainOnHit` (`hit`) or `gainOnBlock` (`block`), the fighter's `gainOnBeingHit` (`being-hit`)
 * or a move's `gainOnWhiff` (`whiff`). `move` is the player's own move it came from (the
 * spawning move for a projectile's gain); absent for `being-hit`. Position in each phase's
 * events: `updateCombatActions`, `updateCombatLanding`, `updateCombatHits`.
 */
export interface ResourceChangeEvent extends SimulationEventEnvelope<'resource-change'> {
  readonly player: 0 | 1;
  readonly resource: string;
  readonly amount: number;
  readonly value: number;
  readonly cause: 'cost' | 'cancel-cost' | 'stun-cost' | 'hit' | 'block' | 'being-hit' | 'whiff';
  readonly move?: string;
}
export type CombatEvent =
  | MoveStartEvent
  | MoveEndEvent
  | HitEvent
  | BlockEvent
  | StunStartEvent
  | StunEndEvent
  | ComboEvent
  | ComboEndEvent
  | ThrowEvent
  | ThrowTechEvent
  | BounceEvent
  | ProjectileSpawnEvent
  | ProjectileRemoveEvent
  | StateChangeEvent
  | ResourceChangeEvent;

/** What combat reads of a fighter (a structural subset of movement's `FighterState`). */
export interface CombatFighter {
  readonly x: number;
  readonly y: number;
  readonly grounded: boolean;
  readonly crouching: boolean;
  readonly facing: 1 | -1;
}
type Fighters = readonly [CombatFighter, CombatFighter];
/** An arena wall: the one at `x` 0 or the one at the arena width. */
export type WallSide = 'left' | 'right';

interface CombatUpdate<E extends CombatEvent = CombatEvent> {
  readonly slice: CombatSlice;
  readonly events: readonly E[];
}

const PLAYERS = [0, 1] as const;
const NEUTRAL: CombatAction = { kind: 'neutral' };

/** Total frames of a move: `startup + active + recovery`. */
export function moveFrames(move: Move): number {
  return move.startup + move.active + move.recovery;
}

/** The phase of 0-based move frame `frame`. */
export function movePhase(move: Move, frame: number): MovePhase {
  if (frame < move.startup) return 'startup';
  return frame < move.startup + move.active ? 'active' : 'recovery';
}

function stanceOf(fighter: CombatFighter): Stance {
  if (!fighter.grounded) return 'airborne';
  return fighter.crouching ? 'crouching' : 'standing';
}

/** Both fighters neutral with their combat data. */
export function initialCombat(
  data: readonly [FighterCombatData, FighterCombatData] = [
    DEFAULT_FIGHTER_COMBAT_DATA,
    DEFAULT_FIGHTER_COMBAT_DATA,
  ],
): CombatSlice {
  const fighter = (own: FighterCombatData): CombatSlice[number] => ({
    data: own,
    action: NEUTRAL,
    health: own.maxHealth,
    hitstop: 0,
    buffered: [],
    combo: null,
    ...(own.resources && {
      resources: Object.fromEntries(own.resources.map(({ id, start }) => [id, start])),
    }),
    ...(own.state && {
      state: Object.fromEntries(
        own.state.map((entry) => [entry.id, entry.kind === 'counter' ? entry.start : 0]),
      ),
    }),
  });
  return [fighter(data[0]), fighter(data[1])];
}

/**
 * The slice for a new round: `initialCombat` of the same data, with each fighter's `resources`
 * carried over. Everything else is as at the start of a session: action, health, hitstop,
 * buffer, combo, `stunUses`, projectiles, named state and its timers, throw protection,
 * `guarding` and `ko`. Pure.
 */
export function resetCombat(slice: CombatSlice): CombatSlice {
  const fresh = initialCombat([slice[0].data, slice[1].data]);
  const carried = (player: 0 | 1): CombatSlice[number] => {
    const { resources } = slice[player];
    return resources ? { ...fresh[player], resources } : fresh[player];
  };
  return [carried(0), carried(1)];
}

/**
 * Knocks `player` out (the match flow calls it for a fighter at 0 health): it gets `ko` and is
 * put down. A fighter in an air stun (`air`, `air-blockstun`, `falling`) or not `grounded` goes
 * `falling` (keeping its pending velocity, rebound and projectile hold) and lands into `down`;
 * one in `thrown` stays in it and the throw's release puts it down; any other goes `down` (a
 * stun's pending velocity kept); one already `falling` or `down` keeps its stun unchanged. The
 * opponent's combo on it ends. Events: `stun-start` if the
 * stun kind changed, then `combo-end` if a combo was live. While `ko` is set the `down` stun
 * never becomes `wakeup`, `refillOnComboEnd` does not refill and nothing connects for either
 * fighter (`updateCombatHits`). Pure.
 */
export function knockOut(
  slice: CombatSlice,
  context: {
    readonly frame: number;
    readonly player: 0 | 1;
    /** Whether `player` is grounded at the end of the tick. */
    readonly grounded: boolean;
  },
): CombatUpdate<StunStartEvent | ComboEndEvent> {
  const { frame, player, grounded } = context;
  const attacker = player === 0 ? 1 : 0;
  const { action } = slice[player];
  const stun = action.kind === 'stun' ? action : undefined;
  let next: CombatAction & { kind: 'stun' };
  if (stun?.stun === 'thrown' || stun?.stun === 'down' || stun?.stun === 'falling') {
    next = stun;
  } else if (stun?.stun === 'air' || stun?.stun === 'air-blockstun' || !grounded) {
    next = {
      kind: 'stun',
      stun: 'falling',
      frames: 0,
      velocity: stun?.velocity ?? null,
      down: 0,
      ...(stun?.bounce ? { bounce: stun.bounce } : {}),
      ...(stun?.projectile ? { projectile: true } : {}),
      ...(stun?.hold === undefined ? {} : { hold: stun.hold }),
    };
  } else {
    next = {
      kind: 'stun',
      stun: 'down',
      frames: 0,
      velocity: stun?.velocity ?? null,
      ...(stun?.projectile ? { projectile: true } : {}),
      ...(stun?.hold === undefined ? {} : { hold: stun.hold }),
    };
  }
  const events: (StunStartEvent | ComboEndEvent)[] = [];
  if (next.stun !== stun?.stun) {
    events.push(Object.freeze({ type: 'stun-start', frame, player, kind: next.stun }));
  }
  events.push(...comboEndEvents(slice, frame, player));
  const fighters: [CombatSlice[number], CombatSlice[number]] = [slice[0], slice[1]];
  fighters[player] = { ...withGuarding(slice[player], false), action: next, ko: true };
  if (fighters[attacker].combo) fighters[attacker] = { ...fighters[attacker], combo: null };
  return { slice: fighters, events };
}

/** An authored amount with what it is for: the `cause` and `move` of its `resource-change`. */
type Charge = ResourceAmount & {
  readonly cause: ResourceChangeEvent['cause'];
  readonly move?: string;
};

/** `amounts` tagged with `cause` and `move` (the absent ones dropped). */
const charges = (
  amounts: readonly (ResourceAmount | undefined)[] | undefined,
  cause: Charge['cause'],
  move?: string,
): Charge[] =>
  (amounts ?? []).flatMap((amount) =>
    amount ? [{ ...amount, cause, ...(move === undefined ? {} : { move }) }] : [],
  );

/**
 * `fighter` (player `player`) with each of `amounts` added (`sign` 1, a gain) or taken (`sign`
 * -1, a spend), in order, each resource kept in `0..max`, pushing one `resource-change` per
 * amount onto `events`. The schema guarantees every amount names a declared resource.
 */
function adjustResources(
  fighter: CombatSlice[number],
  amounts: readonly (Charge | undefined)[],
  sign: 1 | -1,
  frame: number,
  player: 0 | 1,
  events: CombatEvent[],
): CombatSlice[number] {
  const { data, resources } = fighter;
  if (!resources || !amounts.some(Boolean)) return fighter;
  const next = { ...resources };
  for (const amount of amounts) {
    if (!amount) continue;
    const { resource, cause, move } = amount;
    const max = data.resources?.find(({ id }) => id === resource)?.max ?? 0;
    const value = Math.min(max, Math.max(0, (next[resource] ?? 0) + sign * amount.amount));
    next[resource] = value;
    events.push(
      Object.freeze({
        type: 'resource-change',
        frame,
        player,
        resource,
        amount: sign * amount.amount,
        value,
        cause,
        ...(move === undefined ? {} : { move }),
      }),
    );
  }
  return { ...fighter, resources: next };
}

/** `record[key]` when it is an own key, not an inherited one such as `constructor`. */
function ownValue(record: Readonly<Record<string, number>>, key: string): number | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/**
 * `fighter` with `state` and `timers` (absent when empty; kept in data order), its keys in the
 * order a parse gives, as in `withStunUse`.
 */
function withState(
  fighter: CombatSlice[number],
  state: Readonly<Record<string, number>>,
  timers: Readonly<Record<string, number>>,
): CombatSlice[number] {
  const { guarding, throwProtected, ko, ...rest } = fighter;
  const kept: { -readonly [K in keyof typeof rest]: (typeof rest)[K] } = { ...rest, state };
  delete kept.stateTimers;
  const ordered = (fighter.data.state ?? []).flatMap(({ id }): [string, number][] => {
    const timer = ownValue(timers, id);
    return timer === undefined ? [] : [[id, timer]];
  });
  return {
    ...kept,
    ...(ordered.length > 0 ? { stateTimers: Object.fromEntries(ordered) } : {}),
    ...(guarding ? { guarding } : {}),
    ...(throwProtected === undefined ? {} : { throwProtected }),
    ...(ko ? { ko } : {}),
  };
}

/**
 * `fighter` after `effects`, in list order, pushing a `state-change` onto `events` for each one
 * that changes a stored value. A counter `add` stops at the counter's bounds: the schema does not
 * range-check its amount, so that `Math.min` / `Math.max` clamp runs on parsed data too. The
 * `!entry || before === undefined` guard and the `Math.max(0, ...)` on `enter` are fallbacks for
 * the unparsed path only: `initialCombat` and typed callers take typed data that no parse has
 * checked, where an effect may name an undeclared state or an unknown mode value. On parsed data
 * the schema guarantees every effect names a declared state and a known mode value, so neither
 * fires.
 */
function applyEffects(
  fighter: CombatSlice[number],
  effects: readonly StateEffect[] | undefined,
  frame: number,
  player: 0 | 1,
  events: CombatEvent[],
): CombatSlice[number] {
  if (!effects || !fighter.state) return fighter;
  const state = { ...fighter.state };
  const timers = { ...fighter.stateTimers };
  for (const effect of effects) {
    const entry = fighter.data.state?.find(({ id }) => id === effect.state);
    const before = state[effect.state];
    if (!entry || before === undefined) continue;
    let value: number;
    if (entry.kind === 'counter') {
      value =
        effect.op === 'set'
          ? effect.value
          : effect.op === 'add'
            ? Math.min(entry.max, Math.max(entry.min, before + effect.amount))
            : entry.start;
    } else {
      value = effect.op === 'enter' ? Math.max(0, entry.values.indexOf(effect.value)) : 0;
      if (entry.frames !== undefined && value !== 0) timers[entry.id] = entry.frames;
      else delete timers[entry.id];
    }
    if (value === before) continue;
    state[entry.id] = value;
    events.push(Object.freeze({ type: 'state-change', frame, player, state: entry.id, value }));
  }
  return withState(fighter, state, timers);
}

/**
 * `fighter` with its timed modes' timers one unfrozen tick shorter: a mode whose timer runs out
 * returns to its default (a `state-change` pushed onto `events`, in data order).
 */
function tickStateTimers(
  fighter: CombatSlice[number],
  frame: number,
  player: 0 | 1,
  events: CombatEvent[],
): CombatSlice[number] {
  if (!fighter.state || !fighter.stateTimers) return fighter;
  const state = { ...fighter.state };
  const timers: Record<string, number> = {};
  // In data order, whatever the key order of a restored `stateTimers`.
  for (const { id } of fighter.data.state ?? []) {
    const timer = ownValue(fighter.stateTimers, id);
    if (timer === undefined) continue;
    if (timer > 1) {
      timers[id] = timer - 1;
      continue;
    }
    state[id] = 0;
    events.push(Object.freeze({ type: 'state-change', frame, player, state: id, value: 0 }));
  }
  return withState(fighter, state, timers);
}

/** The resources `fighter` has too little of for all of `costs` together (summed per resource). */
function unaffordable(
  fighter: CombatSlice[number],
  costs: readonly (ResourceAmount | undefined)[],
): string[] {
  const needed = new Map<string, number>();
  for (const cost of costs) {
    if (cost) needed.set(cost.resource, (needed.get(cost.resource) ?? 0) + cost.amount);
  }
  return [...needed].flatMap(([id, amount]) =>
    (fighter.resources?.[id] ?? 0) >= amount ? [] : [id],
  );
}

/** Does `condition` hold for `fighter`? The schema guarantees it fits a state or resource. */
function conditionHolds(fighter: CombatSlice[number], condition: Condition): boolean {
  const current =
    condition.kind === 'resource'
      ? ownValue(fighter.resources ?? {}, condition.resource)
      : ownValue(fighter.state ?? {}, condition.state);
  if (current === undefined) return false;
  if (condition.kind === 'mode') {
    const entry = fighter.data.state?.find(({ id }) => id === condition.state);
    return entry?.kind === 'mode' && entry.values[current] === condition.value;
  }
  if (condition.compare === 'eq') return current === condition.value;
  return condition.compare === 'gte' ? current >= condition.value : current <= condition.value;
}

/**
 * Why a move or a cancel entry is not available (`moveAvailability`):
 * `action`: the fighter is in an action that selects nothing (a throw, or a stun other than
 * `hitstun` and `blockstun`); `stance`: the move's `stance` is not the fighter's; `requires`:
 * condition `index` of the move's (`list` `move`) or the cancel entry's (`cancel`) `requires`
 * does not hold; `cost`: the fighter has too little of `resource` for the costs together;
 * `no-cancel`: the running move has no cancel entry into the move; `window`: the cancel entry's
 * `from..to` does not cover the move frame; `on`: its `on` does not hold; `from-stun`: the move
 * has no `fromStun` entry for the stun; `after`: the stun has not run its `after` ticks; `limit`:
 * the entry's `limit` is used up.
 */
export type AvailabilityReason =
  | {
      readonly kind:
        'action' | 'stance' | 'no-cancel' | 'window' | 'on' | 'from-stun' | 'after' | 'limit';
    }
  | { readonly kind: 'requires'; readonly list: 'move' | 'cancel'; readonly index: number }
  | { readonly kind: 'cost'; readonly resource: string };

/** What selection reads of a fighter on a tick (`updateCombatActions`). */
interface Selection {
  /** The fighter after its timers, and its whiff gain if its move completed, of this tick. */
  readonly self: CombatSlice[number];
  /** Its action after this tick's advance. */
  readonly action: CombatAction;
  /** Its start-of-tick stance. */
  readonly stance: Stance;
  /** The move it was in at the start of the tick. */
  readonly running: Move | undefined;
  /** Its stun's unfrozen ticks before this one (see `after`). */
  readonly elapsed: number;
}
interface Start {
  /** Empty: the move can start. */
  readonly reasons: readonly AvailabilityReason[];
  /** What starting it costs. */
  readonly costs: readonly Charge[];
}

const failing = (
  self: CombatSlice[number],
  list: 'move' | 'cancel',
  requires: readonly Condition[] = [],
): AvailabilityReason[] =>
  requires.flatMap((condition, index) =>
    conditionHolds(self, condition) ? [] : [{ kind: 'requires', list, index }],
  );

const withCosts = (
  self: CombatSlice[number],
  reasons: readonly AvailabilityReason[],
  costs: readonly Charge[],
): Start => ({
  reasons: [
    ...reasons,
    ...unaffordable(self, costs).map((resource): AvailabilityReason => ({
      kind: 'cost',
      resource,
    })),
  ],
  costs,
});

/** Taking `cancel` of the running move into `move` (its target), were its command a candidate. */
function cancelStart(
  selection: Selection,
  move: Move,
  cancel: Move['cancels'][number],
  /** The target's own reasons (`stance`, `requires`). */
  own: readonly AvailabilityReason[],
): Start {
  const { self, action } = selection;
  if (action.kind !== 'move') return { reasons: [{ kind: 'action' }], costs: [] };
  const reasons: AvailabilityReason[] = [...own];
  if (action.frame < cancel.from || action.frame > cancel.to) reasons.push({ kind: 'window' });
  if (!cancelHolds(cancel.on, action)) reasons.push({ kind: 'on' });
  reasons.push(...failing(self, 'cancel', cancel.requires));
  return withCosts(self, reasons, [
    ...charges([cancel.cost], 'cancel-cost', move.id),
    ...charges([move.cost], 'cost', move.id),
  ]);
}

/** The target's own reasons, whatever it starts from. */
function ownReasons(selection: Selection, move: Move): AvailabilityReason[] {
  const reasons = failing(selection.self, 'move', move.requires);
  if (move.stance !== selection.stance) reasons.unshift({ kind: 'stance' });
  return reasons;
}

/**
 * Starting `move`, were its command a candidate: the one predicate of selection, which `step`
 * (`updateCombatActions`) and `moveAvailability` share. Neutral: the move's own `cost`. In a
 * move: the first cancel entry into it that can be taken (else the reasons of the first entry
 * into it), with that entry's cost on top. In `hitstun` or `blockstun`: the move's `fromStun`
 * entry for it, with its cost on top.
 */
function moveStart(selection: Selection, move: Move): Start {
  const { self, action, running, elapsed } = selection;
  const stunKind = fromStunKind(action);
  const own = ownReasons(selection, move);
  if (action.kind === 'neutral') return withCosts(self, own, charges([move.cost], 'cost', move.id));
  if (stunKind) {
    const out = move.fromStun?.[stunKind];
    if (!out) return { reasons: [...own, { kind: 'from-stun' }], costs: [] };
    if (elapsed < (out.after ?? 0)) own.push({ kind: 'after' });
    if (out.limit !== undefined && stunUsesOf(self, move.id, stunKind) >= out.limit) {
      own.push({ kind: 'limit' });
    }
    return withCosts(self, own, [
      ...charges([out.cost], 'stun-cost', move.id),
      ...charges([move.cost], 'cost', move.id),
    ]);
  }
  if (action.kind !== 'move') return { reasons: [{ kind: 'action' }], costs: [] };
  const entries = (running?.cancels ?? [])
    .filter((cancel) => cancel.into === move.id)
    .map((cancel) => cancelStart(selection, move, cancel, own));
  return (
    entries.find((entry) => entry.reasons.length === 0) ??
    entries[0] ?? { reasons: [...own, { kind: 'no-cancel' }], costs: [] }
  );
}

const CROUCH_STEPS: readonly string[] = ['down', 'down-forward', 'down-back'];

/**
 * Does `move`, a candidate that cannot start (`reasons`), hold the tick (#633)? It does when the
 * fighter is neutral with a buffer (`data.buffer` above 0, so the command is kept), the move's
 * command is a crouch-motion command (its definition's `motion` has a `down`, `down-forward` or
 * `down-back` step), the move's stance and the fighter's
 * start-of-tick stance are both grounded and differ, stance is its only reason, and no move with
 * the same command has the fighter's stance. Without `definitions` nothing holds.
 */
function holdsTick(
  selection: Selection,
  move: Move,
  reasons: readonly AvailabilityReason[],
  definitions: readonly CommandDefinition[] | undefined,
): boolean {
  const { action, stance, self } = selection;
  if (action.kind !== 'neutral' || self.data.buffer === 0) return false;
  if (reasons.length !== 1 || reasons[0]?.kind !== 'stance') return false;
  if (move.stance === 'airborne' || stance === 'airborne') return false;
  const definition = definitions?.find((candidate) => candidate.id === move.command);
  if (!definition?.motion?.some((step) => CROUCH_STEPS.includes(step))) return false;
  return !self.data.moves.some(
    (other) => other.command === move.command && other.stance === stance,
  );
}

/**
 * `slice` with `player`'s resource `id` set to `amount`, clamped to `0..max`: the training tool
 * for setting or refilling a resource outside the inputs (a session with such a set no longer
 * replays from its inputs alone). Throws for a resource that fighter's data does not declare or
 * an amount that is not an integer. Pure.
 */
export function setResource(
  slice: CombatSlice,
  player: 0 | 1,
  id: string,
  amount: number,
): CombatSlice {
  const fighter = slice[player];
  const declared = fighter.data.resources?.find((resource) => resource.id === id);
  if (!declared || !fighter.resources) {
    throw new Error(`Player ${player} has no resource "${id}"`);
  }
  if (!Number.isInteger(amount)) throw new Error(`Resource amount ${amount} is not an integer`);
  const value = Math.min(declared.max, Math.max(0, amount));
  const next: [CombatSlice[number], CombatSlice[number]] = [slice[0], slice[1]];
  next[player] = { ...fighter, resources: { ...fighter.resources, [id]: value } };
  return next;
}

/** The stun kind of `action` if a move can be authored to start out of it, else `undefined`. */
function fromStunKind(action: CombatAction): FromStunKind | undefined {
  if (action.kind !== 'stun') return undefined;
  // An identity `find`: it narrows `action.stun` to the eligible kinds without a cast.
  return FROM_STUN_KINDS.find((kind) => kind === action.stun);
}

/**
 * The largest `after` among `data`'s `fromStun` entries for `kind`: how far the `elapsed` of a
 * stun of that kind counts (0: it is not counted).
 */
function longestAfter(data: FighterCombatData, kind: FromStunKind): number {
  return Math.max(0, ...data.moves.map((move) => move.fromStun?.[kind]?.after ?? 0));
}

/** How often `fighter` has started `move` out of `kind` stun under a `limit` (`stunUses`). */
function stunUsesOf(fighter: CombatSlice[number], move: string, kind: FromStunKind): number {
  const entry = fighter.stunUses?.find((used) => used.move === move && used.stun === kind);
  return entry?.uses ?? 0;
}

/**
 * `fighter` with one more use of `move` out of `kind` stun counted, its keys in the order a parse
 * gives (`stunUses` before the optional flags, `ko` last), so serialized state is the same text
 * after a round trip.
 */
function withStunUse(
  fighter: CombatSlice[number],
  move: string,
  kind: FromStunKind,
): CombatSlice[number] {
  const {
    stunUses = [],
    projectiles,
    state,
    stateTimers,
    guarding,
    throwProtected,
    ko,
    ...rest
  } = fighter;
  const counted = stunUses.some((used) => used.move === move && used.stun === kind)
    ? stunUses.map((used) =>
        used.move === move && used.stun === kind ? { ...used, uses: used.uses + 1 } : used,
      )
    : [...stunUses, { move, stun: kind, uses: 1 }];
  return {
    ...rest,
    stunUses: counted,
    ...(projectiles ? { projectiles } : {}),
    ...(state ? { state } : {}),
    ...(stateTimers ? { stateTimers } : {}),
    ...(guarding ? { guarding } : {}),
    ...(throwProtected === undefined ? {} : { throwProtected }),
    ...(ko ? { ko } : {}),
  };
}

/**
 * `fighter` with `projectiles` as its list (absent when empty), its keys in the order a parse
 * gives, as in `withStunUse`.
 */
function withProjectiles(
  fighter: CombatSlice[number],
  projectiles: readonly Projectile[],
): CombatSlice[number] {
  const {
    projectiles: current,
    state,
    stateTimers,
    guarding,
    throwProtected,
    ko,
    ...rest
  } = fighter;
  if (current === projectiles) return fighter;
  return {
    ...rest,
    ...(projectiles.length > 0 ? { projectiles } : {}),
    ...(state ? { state } : {}),
    ...(stateTimers ? { stateTimers } : {}),
    ...(guarding ? { guarding } : {}),
    ...(throwProtected === undefined ? {} : { throwProtected }),
    ...(ko ? { ko } : {}),
  };
}

/** Is `action` a stun held by a projectile's hitstop (`hold`)? */
function isHeld(action: CombatAction): boolean {
  return action.kind === 'stun' && action.hold !== undefined;
}

/** The move a fighter is in, or `undefined` when neutral. */
function currentMove(fighter: CombatSlice[number]): Move | undefined {
  const { action } = fighter;
  if (action.kind !== 'move') return undefined;
  return fighter.data.moves.find((move) => move.id === action.move);
}

type Buffered = CombatSlice[number]['buffered'];

/** `buffered` with each of `commands` at the full `buffer` frames (new ones appended in order). */
function record(buffered: Buffered, commands: readonly string[], buffer: number): Buffered {
  if (buffer === 0 || commands.length === 0) return buffered;
  const fresh = [...new Set(commands)].filter(
    (command) => !buffered.some((entry) => entry.command === command),
  );
  return [
    ...buffered.map((entry) =>
      commands.includes(entry.command) ? { ...entry, frames: buffer } : entry,
    ),
    ...fresh.map((command) => ({ command, frames: buffer })),
  ];
}

/** Does the cancel condition `on` hold for this move instance? */
function cancelHolds(
  on: Move['cancels'][number]['on'],
  action: CombatAction & { kind: 'move' },
): boolean {
  if (on === 'always') return true;
  if (on === 'either') return action.connected.length > 0;
  if (on === 'block') return action.blocked.length > 0;
  return action.connected.length > action.blocked.length;
}

/**
 * Phase "combat actions", before movement. During hitstop the only thing that happens is that
 * this tick's commands enter each fighter's buffer. Otherwise, per player: a running move
 * advances one frame and ends (`move-end` `completed`; with no group connected, a whiff, the
 * fighter gains the move's `gainOnWhiff`, a `resource-change` per amount after the `move-end`)
 * when it runs out; a `down` stun that has
 * run out becomes `wakeup` for `WAKE_UP_FRAMES` ticks (`stun-start` `wakeup`); any other stun
 * but `air` and `falling` counts down and ends (`stun-end`) when it has run out, which also
 * ends the opponent's combo (`combo-end` directly after, and its `combo` becomes `null`; a
 * defender with `data.refillOnComboEnd` is back at `maxHealth` after this tick) and starts the
 * fighter's throw protection (`throwProtected` = `data.throwProtection`, counting down one per
 * unfrozen tick). A throw sequence advances one frame; on its last tick (`frames`) the attacker
 * is neutral (`move-end` `completed`) and the defender goes `down` for the throw's `knockdown`
 * (`stun-start` `down`, in player order). Then
 * selection runs over the candidates, this tick's commands plus the buffered ones: a neutral
 * fighter (also one whose move or stun just ended) starts the first move in move-list order
 * whose `command` is a candidate and whose `stance` is the fighter's start-of-tick stance, unless
 * an earlier candidate move holds the tick (`holdsTick`, ticket 0633: a standing special of a
 * crouch-motion command while he still crouches, or the reverse), when nothing starts; a
 * fighter still in a move does the same among the targets of that move's cancels whose window
 * covers the new move frame and whose condition holds (`move-end` `cancelled`, then
 * `move-start`); a fighter still in `hitstun` or `blockstun` does the same among the moves whose
 * `fromStun` has an entry for that stun kind, past its `after` (the stun's `elapsed`, which this
 * phase counts) and under its `limit` (`stun-end`, `combo-end` for the opponent's combo, which
 * ends, then `move-start`; throw protection starts and a limited use is counted in `stunUses`).
 * A move whose cost (in a cancel or out of a stun, the entry's cost plus the move's) the
 * fighter cannot pay, or one of whose `requires` conditions (the move's, and in a cancel the
 * entry's too) does not hold, is skipped; the one that starts spends its cost (a
 * `resource-change` per amount, the entry's before the move's, after its `move-start` and
 * before its `onStart` events). Conditions read
 * the fighter after this tick's timers and whiff gain, before the cost is spent and before
 * `onStart`. Starting a move empties the
 * buffer. Otherwise the buffered commands age by one tick and this tick's commands enter the
 * buffer, whatever the fighter is doing (a neutral fighter's command that fits no move in its
 * stance can start one on a later tick). A fighter in a throw or `thrown` selects nothing.
 * Last, the throws: a thrown fighter one of whose own throw moves' commands fired on this tick
 * (not a buffered one), on sequence frame `1..tech.window`, breaks the throw unless it was
 * grabbed in a move's recovery (its stun's `untechable`) (`techApart`:
 * `throw-tech`, `move-end` `interrupted` for the thrower and `stun-start` `blockstun` for both);
 * otherwise a throw on its `damageFrame` deals its damage (`throwDamage`: `hit`, `combo`,
 * `combo-end`; the defender gains its `gainOnBeingHit`, `resource-change` after them), unless
 * `decided` is set: the round is
 * already decided, so the damage tick deals nothing (the sequence and the release still run).
 * A fighter held by a projectile's
 * hitstop (its stun's `hold`) has a frozen tick of its own: its commands only enter its buffer,
 * and its stun, `elapsed` and throw protection do not count. Named state (#542): before anything
 * else of a fighter on an unfrozen tick (a held fighter included), its timed modes' timers count
 * down and one that runs out returns its mode to the default (`state-change`); a move that
 * starts applies its `onStart` effects (`state-change` per changed value, after its
 * `move-start`). Pure.
 */
export function updateCombatActions(
  slice: CombatSlice,
  context: {
    readonly frame: number;
    /** Start-of-tick fighters. */
    readonly fighters: Fighters;
    /** This tick's `command` events. */
    readonly commands: readonly { readonly player: 0 | 1; readonly command: string }[];
    /** The round is already decided: a throw's damage tick deals nothing. Default `false`. */
    readonly decided?: boolean;
    /**
     * The command definitions the `commands` come from, for the hold of a crouch-motion command
     * (`holdsTick`). Absent: no move holds the tick.
     */
    readonly definitions?: readonly CommandDefinition[];
  },
): CombatUpdate {
  const { frame, fighters, commands, decided = false, definitions } = context;
  const firedBy = (player: 0 | 1) =>
    commands.filter((fired) => fired.player === player).map((fired) => fired.command);
  if (slice[0].hitstop > 0) {
    const frozen = (player: 0 | 1): CombatSlice[number] => {
      const fighter = slice[player];
      return {
        ...fighter,
        buffered: record(fighter.buffered, firedBy(player), fighter.data.buffer),
      };
    };
    return { slice: [frozen(0), frozen(1)], events: [] };
  }
  const events: CombatEvent[] = [];
  const advance = (player: 0 | 1): CombatSlice[number] => {
    const { data, buffered } = slice[player];
    // The timed modes count first; a projectile's hold does not stop them.
    let self = tickStateTimers(slice[player], frame, player, events);
    // Held by a projectile's hitstop: a frozen tick for this fighter only.
    if (isHeld(slice[player].action)) {
      return { ...self, buffered: record(buffered, firedBy(player), data.buffer) };
    }
    let action = self.action;
    const running = currentMove(slice[player]);
    let protection = Math.max(0, (slice[player].throwProtected ?? 0) - 1);
    if (action.kind === 'stun' && action.stun === 'thrown') {
      const opponent = slice[player === 0 ? 1 : 0];
      const held = throwOf(opponent);
      if (opponent.action.kind === 'throw' && held && opponent.action.frame + 1 >= held.frames) {
        events.push(Object.freeze({ type: 'stun-start', frame, player, kind: 'down' }));
        action = { kind: 'stun', stun: 'down', frames: held.knockdown, velocity: null };
      }
    } else if (action.kind === 'move' || action.kind === 'throw') {
      // A move or a throw sequence advances; on its last tick the fighter is free (a thrown
      // defender goes down in its own branch).
      const next = action.frame + 1;
      const length =
        action.kind === 'move'
          ? running
            ? moveFrames(running)
            : 0
          : (throwOf(slice[player])?.frames ?? 0);
      if (next < length) {
        action = { ...action, frame: next };
      } else {
        events.push(
          Object.freeze({
            type: 'move-end',
            frame,
            player,
            move: action.move,
            reason: 'completed',
          }),
        );
        if (action.kind === 'move' && action.connected.length === 0) {
          const gains = charges(running?.gainOnWhiff, 'whiff', action.move);
          self = adjustResources(self, gains, 1, frame, player, events);
        }
        action = NEUTRAL;
      }
    } else if (action.kind === 'stun') {
      if (action.stun === 'down' && action.frames === 0 && !self.ko) {
        // Getting up: no control yet, and the combo already ended when it went down.
        events.push(Object.freeze({ type: 'stun-start', frame, player, kind: 'wakeup' }));
        action = { kind: 'stun', stun: 'wakeup', frames: WAKE_UP_FRAMES - 1, velocity: null };
      } else if (
        action.stun !== 'air' &&
        action.stun !== 'falling' &&
        action.frames === 0 &&
        !self.ko
      ) {
        events.push(Object.freeze({ type: 'stun-end', frame, player }));
        events.push(...comboEndEvents(slice, frame, player));
        action = NEUTRAL;
        protection = data.throwProtection ?? 0;
      } else {
        // The pending velocity goes to movement on this tick (`reactionMovement`).
        const frames = Math.max(0, action.frames - 1);
        action = { ...action, frames, velocity: null };
        const kind = fromStunKind(action);
        const longest = kind ? longestAfter(data, kind) : 0;
        if (longest > 0) {
          action = { ...action, elapsed: Math.min(longest, (action.elapsed ?? 0) + 1) };
        }
      }
    }
    const fired = firedBy(player);
    // A hitstun or blockstun that goes on after this tick: `fromStun` moves can start out of it.
    const stunKind = fromStunKind(action);
    if (action.kind === 'neutral' || action.kind === 'move' || stunKind) {
      const current = action;
      const selection: Selection = {
        self,
        action,
        stance: stanceOf(fighters[player]),
        running,
        elapsed: slice[player].action.kind === 'stun' ? (slice[player].action.elapsed ?? 0) : 0,
      };
      // The first move in move-list order whose command is a candidate and that can start
      // (`moveStart`: stance, `requires`, cost, and the cancel or `fromStun` entry's conditions),
      // unless a move that holds the tick (`holdsTick`) comes first: then nothing starts.
      let start: Move | undefined;
      for (const move of data.moves) {
        if (!fired.includes(move.command) && !buffered.some((e) => e.command === move.command)) {
          continue;
        }
        const { reasons } = moveStart(selection, move);
        if (reasons.length === 0) {
          start = move;
          break;
        }
        if (holdsTick(selection, move, reasons, definitions)) break;
      }
      if (start) {
        if (current.kind === 'move') {
          events.push(
            Object.freeze({
              type: 'move-end',
              frame,
              player,
              move: current.move,
              reason: 'cancelled',
            }),
          );
        }
        if (stunKind) {
          // Starting a move ends the stun, and with it the opponent's combo (`comboEnds` below).
          events.push(Object.freeze({ type: 'stun-end', frame, player }));
          events.push(...comboEndEvents(slice, frame, player));
          protection = data.throwProtection ?? 0;
        }
        events.push(Object.freeze({ type: 'move-start', frame, player, move: start.id }));
        const started = adjustResources(
          {
            ...self,
            action: { kind: 'move', move: start.id, frame: 0, connected: [], blocked: [] },
            buffered: [],
          },
          moveStart(selection, start).costs,
          -1,
          frame,
          player,
          events,
        );
        const limited = stunKind && start.fromStun?.[stunKind]?.limit !== undefined;
        return applyEffects(
          withProtection(limited ? withStunUse(started, start.id, stunKind) : started, protection),
          start.onStart,
          frame,
          player,
          events,
        );
      }
    }
    // Nothing started: the buffered commands age, and this tick's commands enter the buffer.
    const aged = buffered.flatMap((entry) =>
      entry.frames > 1 ? [{ ...entry, frames: entry.frames - 1 }] : [],
    );
    return withProtection(
      { ...self, action, buffered: record(aged, fired, data.buffer) },
      protection,
    );
  };
  /**
   * The thrown fighter that breaks its throw on this tick: one of its own throw moves' commands
   * fired on sequence frame `1..tech.window`, unless it was grabbed in a move's recovery
   * (`untechable`). With the tech each fighter takes from the
   * opponent's throw: the thrower's for the breaker, the breaker's first fired throw move (in
   * move-list order) for the thrower.
   */
  const breaker = PLAYERS.flatMap((player) => {
    const { action, data } = slice[player];
    const opponent = slice[player === 0 ? 1 : 0];
    const held = throwOf(opponent);
    if (action.kind !== 'stun' || action.stun !== 'thrown' || opponent.action.kind !== 'throw') {
      return [];
    }
    if (slice[player].ko || action.untechable) return [];
    if (!held || opponent.action.frame + 1 > held.tech.window) return [];
    const own = data.moves.find((move) => move.throw && firedBy(player).includes(move.command));
    if (!own?.throw) return [];
    const techs: [ThrowData, ThrowData] = player === 0 ? [held, own.throw] : [own.throw, held];
    return [{ player, techs }];
  })[0];
  const stepped = [advance(0), advance(1)] as const;
  const advanced = breaker
    ? techApart(stepped, frame, [breaker.player], breaker.techs, events)
    : decided
      ? stepped
      : throwDamage(stepped, frame, fighters, events);
  /** Whether `attacker`'s combo ends on this tick: its opponent's stun did. */
  const comboEnds = (attacker: 0 | 1) =>
    advanced[attacker].combo !== null && advanced[attacker === 0 ? 1 : 0].action.kind !== 'stun';
  const ended = (player: 0 | 1): CombatSlice[number] => {
    const fighter = advanced[player];
    const refilled =
      fighter.data.refillOnComboEnd && !fighter.ko && comboEnds(player === 0 ? 1 : 0)
        ? { ...fighter, health: fighter.data.maxHealth }
        : fighter;
    return comboEnds(player) ? { ...refilled, combo: null } : refilled;
  };
  return { slice: [ended(0), ended(1)], events };
}

/** `moveAvailability`'s answer; an entry with no `reasons` is available. */
export interface MoveAvailability {
  /** One entry per move of the fighter's data, in move-list order. */
  readonly moves: readonly {
    readonly move: string;
    readonly reasons: readonly AvailabilityReason[];
  }[];
  /**
   * While the fighter is in a move on that tick: one entry per cancel entry of that move, in list
   * order (`index` in its `cancels`). Else empty.
   */
  readonly cancels: readonly {
    readonly index: number;
    readonly into: string;
    readonly reasons: readonly AvailabilityReason[];
  }[];
}

/**
 * What selection (`updateCombatActions`) allows `player` on its next unfrozen tick, whatever the
 * commands and the buffer: per move, whether it would start if its command were a candidate and
 * no move before it in the list started, and if not, why (`AvailabilityReason`: every failing
 * condition and every unaffordable resource is named). It describes the tick, not the stored
 * frame: the timers have counted, the move or stun has advanced (a move that completes on that
 * tick leaves the fighter neutral, with its whiff gain) and nothing is spent yet. During hitstop
 * or a projectile's hold it describes the first tick after. `fighters` are the start-of-tick
 * fighters. Pure.
 */
export function moveAvailability(
  slice: CombatSlice,
  fighters: Fighters,
  player: 0 | 1,
): MoveAvailability {
  const before = slice[player];
  // The timers count on the held ticks too.
  let waiting: CombatSlice[number] = { ...before, hitstop: 0, buffered: [] };
  let { action } = before;
  if (action.kind === 'stun' && action.hold !== undefined) {
    const { hold, ...stun } = action;
    for (let tick = 0; tick < hold; tick++) waiting = tickStateTimers(waiting, 0, player, []);
    action = stun;
  }
  // With no command and no buffer nothing starts, so the tick's own advance is what is left: the
  // fighter it returns is the one selection reads.
  const other = { ...slice[player === 0 ? 1 : 0], hitstop: 0 };
  const unfrozen = { ...waiting, action };
  const { slice: advanced } = updateCombatActions(
    player === 0 ? [unfrozen, other] : [other, unfrozen],
    { frame: 0, fighters, commands: [] },
  );
  const self = advanced[player];
  const selection: Selection = {
    self,
    action: self.action,
    stance: stanceOf(fighters[player]),
    running: currentMove(before),
    elapsed: action.kind === 'stun' ? (action.elapsed ?? 0) : 0,
  };
  const { moves } = self.data;
  const cancels = self.action.kind === 'move' ? (selection.running?.cancels ?? []) : [];
  return {
    moves: moves.map((move) => ({ move: move.id, reasons: moveStart(selection, move).reasons })),
    cancels: cancels.flatMap((cancel, index) => {
      const target = moves.find((move) => move.id === cancel.into);
      if (!target) return [];
      const { reasons } = cancelStart(selection, target, cancel, ownReasons(selection, target));
      return [{ index, into: cancel.into, reasons }];
    }),
  };
}

/**
 * Phase "combat landing", after movement. First the rebounds: a fighter in `air` or `falling`
 * stun with a pending `bounce` that touches its surface at the end of the tick (`ground`: it is
 * grounded; `wall`: its pushbox is at a wall, `walls`) rebounds if the opponent's combo has fewer
 * than `max` rebounds off that surface: the pending rebound is consumed, the combo's count for the
 * surface goes up by 1, the stun (and its `down`) goes on with the rebound as its pending
 * `velocity` (a wall rebound's `vx` turned away from that wall), and a `bounce` event is emitted.
 * At the limit the pending rebound is dropped. Then the landings: a fighter in an `airborne` move
 * who is grounded at the end of the tick becomes neutral (`move-end` `landed`; with no group
 * connected it gains the move's `gainOnWhiff`), one in `air` stun or `air-blockstun` enters
 * `landing` stun for `LANDING_RECOVERY` frames (`stun-start` `landing`), and one in `falling`
 * stun goes `down` for its `down` frames (`stun-start` `down`), which ends the opponent's combo
 * (`combo-end` directly after; `refillOnComboEnd` applies). A fighter that rebounded does not
 * land. Events in player order; the whiff gains' `resource-change` events come last, in player
 * order. Nothing happens during hitstop, nor to a fighter held by a
 * projectile's hitstop. Pure.
 */
export function updateCombatLanding(
  slice: CombatSlice,
  context: {
    readonly frame: number;
    /** End-of-tick fighters. */
    readonly fighters: Fighters;
    /** Per fighter: the arena wall its pushbox is at at the end of the tick, or `null`. */
    readonly walls: readonly [WallSide | null, WallSide | null];
  },
): CombatUpdate {
  const { frame, fighters, walls } = context;
  if (slice[0].hitstop > 0) return { slice, events: [] };
  const events: CombatEvent[] = [];
  const combos: [Combo | null, Combo | null] = [slice[0].combo, slice[1].combo];
  /** Per fighter: the whiff gains of an airborne move that landed with no group connected. */
  const whiffs: [readonly Charge[], readonly Charge[]] = [[], []];
  /**
   * The rebound of `player`'s pending `bounce` on its surface: the stun going on (`bounced`), or
   * the action without the pending rebound when it was at the limit; `null` without contact.
   */
  const rebound = (player: 0 | 1): { action: CombatAction; bounced: boolean } | null => {
    const { action } = slice[player];
    if (action.kind !== 'stun' || !action.bounce) return null;
    const { bounce, ...stun } = action;
    const wall = walls[player];
    const touched = bounce.surface === 'ground' ? fighters[player].grounded : wall !== null;
    if (!touched) return null;
    const attacker = player === 0 ? 1 : 0;
    const combo = combos[attacker];
    const bounces = { wall: 0, ground: 0, ...combo?.bounces };
    if (!combo || bounces[bounce.surface] >= bounce.max) return { action: stun, bounced: false };
    bounces[bounce.surface] += 1;
    combos[attacker] = { ...combo, bounces };
    events.push(Object.freeze({ type: 'bounce', frame, player, surface: bounce.surface }));
    // Stored like every pending stun velocity, relative to the attacker's facing on the next
    // tick (`reactionMovement`), which is its facing now; `0 - vx` keeps a 0 at +0.
    const away = wall === 'right' ? -1 : 1;
    const turned = bounce.surface === 'wall' && away !== fighters[attacker].facing;
    const velocity = { vx: turned ? 0 - bounce.vx : bounce.vx, vy: bounce.vy };
    return { action: { ...stun, velocity }, bounced: true };
  };
  const land = (player: 0 | 1): CombatAction => {
    // Held by a projectile's hitstop: nothing happens to this fighter on this tick.
    if (isHeld(slice[player].action)) return slice[player].action;
    const rebounded = rebound(player);
    if (rebounded?.bounced) return rebounded.action;
    const action = rebounded?.action ?? slice[player].action;
    const move = currentMove(slice[player]);
    if (action.kind === 'stun' && action.stun === 'falling' && fighters[player].grounded) {
      events.push(Object.freeze({ type: 'stun-start', frame, player, kind: 'down' }));
      events.push(...comboEndEvents(slice, frame, player));
      // The schema requires `down` on a `falling` stun; `?? 0` only satisfies the type.
      return { kind: 'stun', stun: 'down', frames: action.down ?? 0, velocity: null };
    }
    const falling =
      action.kind === 'stun' && (action.stun === 'air' || action.stun === 'air-blockstun');
    if (falling && fighters[player].grounded) {
      events.push(Object.freeze({ type: 'stun-start', frame, player, kind: 'landing' }));
      return { kind: 'stun', stun: 'landing', frames: LANDING_RECOVERY, velocity: null };
    }
    if (action.kind !== 'move' || move?.stance !== 'airborne' || !fighters[player].grounded) {
      return action;
    }
    events.push(
      Object.freeze({ type: 'move-end', frame, player, move: action.move, reason: 'landed' }),
    );
    if (action.connected.length === 0) {
      whiffs[player] = charges(move.gainOnWhiff, 'whiff', action.move);
    }
    return NEUTRAL;
  };
  const actions = [land(0), land(1)] as const;
  const landed: CombatSlice = [
    adjustResources(
      { ...slice[0], action: actions[0], combo: combos[0] },
      whiffs[0],
      1,
      frame,
      0,
      events,
    ),
    adjustResources(
      { ...slice[1], action: actions[1], combo: combos[1] },
      whiffs[1],
      1,
      frame,
      1,
      events,
    ),
  ];
  return { slice: endCombosOnDown(landed), events };
}

/** The throw data of the move a fighter is throwing with (in a `throw` action). */
function throwOf(fighter: CombatSlice[number]): ThrowData | undefined {
  const { action } = fighter;
  if (action.kind !== 'throw') return undefined;
  return fighter.data.moves.find((move) => move.id === action.move)?.throw;
}

/** `fighter` with `throwProtected` at `ticks`, or without it when `ticks` is 0. */
function withProtection(fighter: CombatSlice[number], ticks: number): CombatSlice[number] {
  if (ticks > 0) return { ...fighter, throwProtected: ticks };
  if (fighter.throwProtected === undefined) return fighter;
  const next: { -readonly [K in keyof CombatSlice[number]]: CombatSlice[number][K] } = {
    ...fighter,
  };
  delete next.throwProtected;
  return next;
}

/**
 * The throw tech outcome, pushing its events onto `events`: `throw-tech` per breaker in
 * `breakers`, then per fighter in player order `move-end` `interrupted` if it was in a move or a
 * throw, and `stun-start` `blockstun`: `techs[p].recovery` frames with `techs[p].pushback` speed
 * away from the opponent (`techs[p]` is the throw whose tech applies to fighter `p`).
 */
function techApart(
  slice: CombatSlice,
  frame: number,
  breakers: readonly (0 | 1)[],
  techs: readonly [ThrowData, ThrowData],
  events: CombatEvent[],
): CombatSlice {
  for (const player of breakers) events.push(Object.freeze({ type: 'throw-tech', frame, player }));
  const apart = (p: 0 | 1): CombatSlice[number] => {
    const { action } = slice[p];
    if (action.kind === 'move' || action.kind === 'throw') {
      events.push(
        Object.freeze({
          type: 'move-end',
          frame,
          player: p,
          move: action.move,
          reason: 'interrupted',
        }),
      );
    }
    events.push(Object.freeze({ type: 'stun-start', frame, player: p, kind: 'blockstun' }));
    const { recovery, pushback } = techs[p].tech;
    return {
      ...withGuarding(slice[p], false),
      action: {
        kind: 'stun',
        stun: 'blockstun',
        frames: recovery,
        velocity: { vx: pushback, vy: 0 },
      },
    };
  };
  return [apart(0), apart(1)];
}

/**
 * The damage tick of a throw (an attacker on sequence frame `damageFrame` after phase 3): the
 * defender loses `damage` (scaled as hit 1 of a combo), as a `hit` with `contact` at the
 * defender's origin, then `combo` and `combo-end` for that one-hit combo, which ends on this
 * tick (`refillOnComboEnd` applies). Pushes the events onto `events`. At most one fighter is in a
 * throw at a time (its opponent is `thrown`), so the first attacker found is the only one.
 */
function throwDamage(
  slice: CombatSlice,
  frame: number,
  fighters: Fighters,
  events: CombatEvent[],
): CombatSlice {
  for (const attacker of PLAYERS) {
    const { action, data } = slice[attacker];
    const held = throwOf(slice[attacker]);
    if (action.kind !== 'throw' || !held || action.frame !== held.damageFrame) continue;
    const defender = attacker === 0 ? 1 : 0;
    const damage = scaledDamage(held.damage, data.scaling, 1);
    const { x, y } = fighters[defender];
    const totals = { attacker, defender, hits: 1, damage } as const;
    events.push(
      Object.freeze({
        type: 'hit',
        frame,
        attacker,
        defender,
        move: action.move,
        damage,
        contact: Object.freeze({ x, y }),
      }),
      Object.freeze({ type: 'combo', frame, ...totals }),
      Object.freeze({ type: 'combo-end', frame, ...totals }),
    );
    const target = slice[defender];
    const health = target.data.refillOnComboEnd
      ? target.data.maxHealth
      : Math.max(0, target.health - damage);
    const next: [CombatSlice[number], CombatSlice[number]] = [slice[0], slice[1]];
    next[defender] = adjustResources(
      { ...target, health },
      charges(target.data.gainOnBeingHit, 'being-hit'),
      1,
      frame,
      defender,
      events,
    );
    return next;
  }
  return slice;
}

/** A `combo-end` for the opponent's combo on `defender` with its totals, if it has one. */
function comboEndEvents(slice: CombatSlice, frame: number, defender: 0 | 1): ComboEndEvent[] {
  const attacker = defender === 0 ? 1 : 0;
  const combo = slice[attacker].combo;
  if (!combo) return [];
  return [
    Object.freeze({
      type: 'combo-end',
      frame,
      attacker,
      defender,
      hits: combo.hits,
      damage: combo.damage,
    }),
  ];
}

/**
 * Ends every combo whose defender is `down`: `combo` becomes `null`, and a defender with
 * `refillOnComboEnd` is back at `maxHealth`.
 */
function endCombosOnDown(slice: CombatSlice): CombatSlice {
  const isDown = (player: 0 | 1) => {
    const { action } = slice[player];
    return action.kind === 'stun' && action.stun === 'down';
  };
  const ended = (player: 0 | 1): CombatSlice[number] => {
    const fighter = slice[player];
    const opponent = slice[player === 0 ? 1 : 0];
    const refillsHealth =
      isDown(player) && opponent.combo !== null && fighter.data.refillOnComboEnd && !fighter.ko;
    const endsCombo = isDown(player === 0 ? 1 : 0) && fighter.combo !== null;
    if (!refillsHealth && !endsCombo) return fighter;
    return {
      ...fighter,
      ...(refillsHealth ? { health: fighter.data.maxHealth } : {}),
      ...(endsCombo ? { combo: null } : {}),
    };
  };
  return [ended(0), ended(1)];
}

/** Per fighter: is it in a move or stunned (and so not controllable by movement input)? */
export function lockedFighters(slice: CombatSlice): readonly [boolean, boolean] {
  return [slice[0].action.kind !== 'neutral', slice[1].action.kind !== 'neutral'];
}

/**
 * What the hit reactions in the start-of-tick `slice` ask of movement on this tick: `frozen`
 * during hitstop; otherwise per fighter the pending stun `velocity` in world space (`vx` points
 * the way the opponent faces) and `pushed` for a fighter in `hitstun` or `blockstun` that lasts
 * through this tick (never one in `air` stun or `air-blockstun`, nor a stun a projectile caused).
 * A fighter held by a projectile's hitstop (`heldFighters`) has no velocity and is not pushed.
 */
export function reactionMovement(
  slice: CombatSlice,
  fighters: Fighters,
): {
  readonly frozen: boolean;
  readonly velocity: readonly [Velocity | null, Velocity | null];
  readonly pushed: readonly [boolean, boolean];
} {
  const frozen = slice[0].hitstop > 0;
  const stunOf = (player: 0 | 1) => {
    const { action } = slice[player];
    return !frozen && !isHeld(action) && action.kind === 'stun' ? action : undefined;
  };
  const velocityOf = (player: 0 | 1): Velocity | null => {
    const velocity = stunOf(player)?.velocity;
    if (!velocity) return null;
    return { vx: fighters[player === 0 ? 1 : 0].facing * velocity.vx, vy: velocity.vy };
  };
  const pushedOf = (player: 0 | 1) => {
    const stun = stunOf(player);
    const ground = stun?.stun === 'hitstun' || stun?.stun === 'blockstun';
    return ground && stun.frames > 0 && !stun.projectile;
  };
  return { frozen, velocity: [velocityOf(0), velocityOf(1)], pushed: [pushedOf(0), pushedOf(1)] };
}

/**
 * Per fighter in the start-of-tick `slice`: is it held by a projectile's hitstop on this tick (its
 * stun has a `hold`, and the tick is not frozen)? `step` passes it to movement as
 * `MovementContext.held`.
 */
export function heldFighters(slice: CombatSlice): readonly [boolean, boolean] {
  const held = (player: 0 | 1) => slice[0].hitstop === 0 && isHeld(slice[player].action);
  return [held(0), held(1)];
}

/**
 * The velocity each fighter's own move gives it on this tick, from the slice after phase 3
 * (`updateCombatActions`) and the start-of-tick fighters: for a fighter in a move whose current
 * frame lies in one of its `motion` ranges, that range's `{ vx, vy }` in world space (`vx`
 * multiplied by the fighter's facing), else `null`. Both `null` during hitstop. `step` passes it
 * to movement as `MovementContext.velocity`; a stun's `reactionMovement` velocity wins.
 */
export function moveMotion(
  slice: CombatSlice,
  fighters: Fighters,
): readonly [Velocity | null, Velocity | null] {
  const motionOf = (player: 0 | 1): Velocity | null => {
    const { action } = slice[player];
    if (slice[0].hitstop > 0 || action.kind !== 'move') return null;
    const range = currentMove(slice[player])?.motion?.find(
      ({ from, to }) => from <= action.frame && action.frame <= to,
    );
    if (!range) return null;
    // `0 - vx`, not `-vx`: a `vx` of 0 stays +0 (state must compare equal after a round trip).
    return { vx: fighters[player].facing === 1 ? range.vx : 0 - range.vx, vy: range.vy };
  };
  return [motionOf(0), motionOf(1)];
}

/**
 * Where a throw puts its defender on this tick, from the start-of-tick `slice` and fighters: on
 * the throw's last tick (the attacker on sequence frame `frames - 1`), the thrown fighter's `x`
 * is the attacker's `x + facing × throw.x`; otherwise `null`. Both `null` during hitstop. `step`
 * passes it to movement as `MovementContext.place`, so walls, the separation limit and pushboxes
 * still apply after it.
 */
export function throwPlacement(
  slice: CombatSlice,
  fighters: Fighters,
): readonly [number | null, number | null] {
  const placeOf = (player: 0 | 1): number | null => {
    const attacker = player === 0 ? 1 : 0;
    const { action } = slice[attacker];
    const held = throwOf(slice[attacker]);
    if (slice[0].hitstop > 0 || action.kind !== 'throw' || !held) return null;
    if (action.frame + 1 < held.frames) return null;
    return fighters[attacker].x + fighters[attacker].facing * held.x;
  };
  return [placeOf(0), placeOf(1)];
}

/** A world-space rectangle: `x` is the left edge, `y` the bottom edge (+y up). */
export interface WorldBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/** A world-space hitbox with the rest of its move data (`group`, `damage`, the reaction). */
export type WorldHitbox = WorldBox & Omit<Hitbox, keyof WorldBox>;
export interface FighterBoxes {
  readonly hurtboxes: readonly WorldBox[];
  /** In data order. */
  readonly hitboxes: readonly WorldHitbox[];
  /** The move's proximity guard box, only on the move frames it projects on. */
  readonly proximity?: WorldBox;
  /**
   * The move's throw box, on its active frames and on the connect tick (sequence frame 0 of the
   * `throw` action) only.
   */
  readonly throw?: WorldBox;
}

/**
 * Each fighter's current hurtboxes and active hitboxes in world space, mirrored by facing.
 * A fighter in `down`, `wakeup` or `thrown` stun has no hurtboxes. In a move: the frame's
 * hitboxes, and the override hurtboxes if a range covers the frame;
 * otherwise the default hurtboxes of the fighter's stance and no hitboxes. `proximity` is the
 * move's proximity box on move frames `0..startup + active - 1`, absent otherwise, and `throw` the
 * move's throw box on its active frames and on sequence frame 0 of the `throw` action (the
 * connect tick: the box that connected), absent otherwise. Exact: coordinates
 * are sums of int32 values (safe integers, possibly outside int32).
 */
export function combatBoxes(
  slice: CombatSlice,
  fighters: Fighters,
): readonly [FighterBoxes, FighterBoxes] {
  const boxesOf = (player: 0 | 1): FighterBoxes => {
    const fighter = fighters[player];
    const { data, action } = slice[player];
    const toWorld = <B extends Box | Hitbox>(box: B): B => placeBox(fighter, box);
    const move = currentMove(slice[player]);
    /** The boxes of the range covering the current move frame, if the fighter is in a move. */
    const boxesAt = <B>(ranges: readonly { from: number; to: number; boxes: readonly B[] }[]) =>
      action.kind === 'move'
        ? ranges.find((range) => range.from <= action.frame && action.frame <= range.to)?.boxes
        : undefined;
    const downed =
      action.kind === 'stun' &&
      (action.stun === 'down' || action.stun === 'wakeup' || action.stun === 'thrown');
    const hurtboxes = downed
      ? []
      : ((move && boxesAt(move.hurtboxes)) ?? data.hurtboxes[stanceOf(fighter)]);
    const hitboxes = (move && boxesAt(move.hitboxes)) ?? [];
    const proximity =
      move?.proximity && action.kind === 'move' && action.frame < move.startup + move.active
        ? { proximity: toWorld(move.proximity) }
        : {};
    /** The throw box that is active, or that connected on this tick (sequence frame 0). */
    const activeThrow =
      move?.throw && action.kind === 'move' && movePhase(move, action.frame) === 'active'
        ? move.throw
        : undefined;
    const connecting =
      action.kind === 'throw' && action.frame === 0 ? throwOf(slice[player]) : undefined;
    const throwData = activeThrow ?? connecting;
    const throwBox = throwData ? { throw: toWorld(throwData.box) } : {};
    return {
      hurtboxes: hurtboxes.map(toWorld),
      hitboxes: hitboxes.map(toWorld),
      ...proximity,
      ...throwBox,
    };
  };
  return [boxesOf(0), boxesOf(1)];
}

/** `box`, authored facing right relative to `origin`, in world space. */
function placeBox<B extends Box | Hitbox>(
  origin: { readonly x: number; readonly y: number; readonly facing: 1 | -1 },
  box: B,
): B {
  return {
    ...box,
    x: origin.facing === 1 ? origin.x + box.x : origin.x - box.x - box.width,
    y: origin.y + box.y,
  };
}

/** The projectile data of `fighter`'s move `move` (the schema guarantees it exists). */
function projectileDataOf(fighter: CombatSlice[number], move: string): ProjectileData {
  const data = fighter.data.moves.find((candidate) => candidate.id === move)?.projectile;
  if (!data) throw new Error(`Move "${move}" has no projectile data`);
  return data;
}

/** `projectile`'s hitbox in world space. */
function projectileHitbox(fighter: CombatSlice[number], projectile: Projectile): WorldHitbox {
  return placeBox(projectile, projectileDataOf(fighter, projectile.move).hitbox);
}

/**
 * Each fighter's projectiles' hitboxes in world space, in list order: the box relative to the
 * projectile's position, mirrored by the facing it was spawned with.
 */
export function projectileBoxes(
  slice: CombatSlice,
): readonly [readonly WorldHitbox[], readonly WorldHitbox[]] {
  const boxesOf = (player: 0 | 1) =>
    (slice[player].projectiles ?? []).map((projectile) =>
      projectileHitbox(slice[player], projectile),
    );
  return [boxesOf(0), boxesOf(1)];
}

/** Strict overlap on both axes, the pushbox rule: boxes that only touch do not overlap. */
function overlaps(a: WorldBox, b: WorldBox): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Floored centre of the intersection of two overlapping boxes. */
function contactOf(a: WorldBox, b: WorldBox): HitEvent['contact'] {
  const centre = (low: number, high: number) => Math.floor((low + high) / 2);
  return Object.freeze({
    x: centre(Math.max(a.x, b.x), Math.min(a.x + a.width, b.x + b.width)),
    y: centre(Math.max(a.y, b.y), Math.min(a.y + a.height, b.y + b.height)),
  });
}

/**
 * Does `player` hold back on this tick? Its input has the bit pointing away from the opponent
 * (away from its own facing when both stand on the same `x`) and not the opposite one.
 */
function holdsBack(fighters: Fighters, inputs: FrameInputs, player: 0 | 1): boolean {
  const self = fighters[player];
  const away = Math.sign(self.x - fighters[player === 0 ? 1 : 0].x) || -self.facing;
  const [back, forward] =
    away === 1 ? [InputBit.RIGHT, InputBit.LEFT] : [InputBit.LEFT, InputBit.RIGHT];
  const input = inputs[player];
  return (input & back) !== 0 && (input & forward) === 0;
}

/**
 * Does `defender` block a hit of `level` by `move` on this tick? It must hold back (`holdsBack`).
 * On the ground it must be neutral or in `blockstun`, and its `crouching` flag is the guard
 * height: standing guard stops `high` and `mid`, crouching guard `mid` and `low`. In the air it
 * must be neutral or in `air-blockstun`, its own data must have `airBlock` on and `move` must not
 * be `airUnblockable`; then it blocks every `level`.
 */
function blocks(
  slice: CombatSlice,
  fighters: Fighters,
  inputs: FrameInputs,
  defender: 0 | 1,
  level: Hitbox['level'],
  move: Move | undefined,
): boolean {
  const self = fighters[defender];
  const { action, data } = slice[defender];
  if (action.kind === 'move' || action.kind === 'throw') return false;
  if (action.kind === 'stun' && action.stun !== (self.grounded ? 'blockstun' : 'air-blockstun')) {
    return false;
  }
  if (!holdsBack(fighters, inputs, defender)) return false;
  if (!self.grounded) return data.airBlock === true && move?.airUnblockable !== true;
  return self.crouching ? level !== 'high' : level !== 'low';
}

/**
 * Phase "proximity guard", between combat actions and movement, on the slice after phase 3 and
 * the start-of-tick fighters: sets or removes each fighter's `guarding` flag. A fighter guards when it is
 * grounded and neutral, the opponent's move projects its `proximity` box on its current frame
 * (`combatBoxes`), that box strictly overlaps one of the fighter's hurtboxes, and this tick's
 * input holds back (`holdsBack`) without up. `step` passes the flags to movement, where a
 * guarding fighter does not walk. During hitstop the slice is returned as it is. Pure.
 */
export function updateProximityGuard(
  slice: CombatSlice,
  context: {
    /** Start-of-tick fighters. */
    readonly fighters: Fighters;
    /** This tick's raw input frames. */
    readonly inputs: FrameInputs;
  },
): CombatSlice {
  const { fighters, inputs } = context;
  if (slice[0].hitstop > 0) return slice;
  const boxes = combatBoxes(slice, fighters);
  const guards = (player: 0 | 1): boolean => {
    const { proximity } = boxes[player === 0 ? 1 : 0];
    return (
      proximity !== undefined &&
      fighters[player].grounded &&
      slice[player].action.kind === 'neutral' &&
      (inputs[player] & InputBit.UP) === 0 &&
      holdsBack(fighters, inputs, player) &&
      boxes[player].hurtboxes.some((hurtbox) => overlaps(proximity, hurtbox))
    );
  };
  return [withGuarding(slice[0], guards(0)), withGuarding(slice[1], guards(1))];
}

/** `fighter` with the `guarding` flag present (`true`) or absent. */
function withGuarding(fighter: CombatSlice[number], guarding: boolean): CombatSlice[number] {
  if (guarding) return { ...fighter, guarding: true };
  if (!fighter.guarding) return fighter;
  const next: { -readonly [K in keyof CombatSlice[number]]: CombatSlice[number][K] } = {
    ...fighter,
  };
  delete next.guarding;
  return next;
}

/**
 * Phase "combat hits", after combat landing, on the end-of-tick fighters. Per attacker in player
 * order, each hit group with a box active on the move frame that has not hit yet in this move
 * instance hits if one of its boxes overlaps one of the defender's hurtboxes; the first
 * overlapping pair (hitboxes, then hurtboxes, in data order) gives `damage` and `contact`. A hit
 * the defender guards against (`blocks`, decided per hit on its own `level`) is a block instead:
 * a `block` event with `chip` as its `damage`. An unblocked hit on a defender in the startup or
 * active frames of a move of its own (in this slice) is a counter-hit: its `hit` event has
 * `counter: true`, and the hitbox's `counter` fields, if any, replace its own for everything
 * that follows (damage, hitstop, the reaction). An unblocked hit is the next hit of the
 * attacker's combo (hit 1 without one): its `damage` is scaled by the attacker's `scaling`, and it
 * is an air hit when the defender is airborne. Once the combo has `maxAirHits` air hits, the
 * attacker's groups do not test the airborne defender at all (checked hit by hit in event
 * order). All hits are found before any is applied, so trades do not depend on order. Each
 * attacker gains its hit groups' `gainOnHit` and its blocked groups' `gainOnBlock` (in event
 * order), and each fighter then its own `gainOnBeingHit` per `hit` it took. Each defender's `health` then drops by the
 * damage and chip, clamped at 0, and each attacker's action records the groups that hit or were
 * blocked (`connected`) and which of those were blocked (`blocked`). A fighter that was hit
 * reacts to the first unblocked hit it took (event order): its move ends
 * (`move-end` `interrupted`) and it enters the hit's stun (`stun-start`): airborne or launched off the ground
 * (`launchGrounded`), `falling` when the hit knocks down and `air` otherwise; grounded, `down`
 * for a knockdown on hit and `hitstun` otherwise; a fighter
 * that blocked every hit enters `blockstun`, or `air-blockstun` when
 * airborne, from the first block. A fighter entering a stun stops `guarding`. Both
 * fighters get the largest `hitstop` of the tick's hits and blocks. During hitstop nothing is
 * tested and the hitstop counts down instead. Events: `hit` and `block` by attacker, then by the
 * data position of each group's first active box; then per fighter in player order a
 * `resource-change` per gain (the order above) and, for a hit fighter, `move-end`,
 * `stun-start`; then per attacker whose combo grew `combo` with the new totals,
 * followed by `combo-end` when its defender went `down` (that combo then ends on this tick).
 * Throws are tested first (`connectThrows`): a connecting throw replaces this tick's outcome,
 * which then has no hits. Projectiles (#327): first every held stun's and projectile's `hold`
 * counts down. After an attacker's groups, each of its projectiles not held at the start of the
 * tick hits or is blocked under the same rules (the owner is the attacker; the event carries the
 * projectile `id`), never a defender in a `throw` or `thrown`; its hit does not touch the owner's
 * action and does not raise the shared `hitstop`. A defender whose reaction comes from a
 * projectile gets a stun flagged `projectile` with a `hold` of the largest projectile `hitstop`
 * it took; a projectile with hits left loses one and is held for its hitbox's `hitstop`, one at 0
 * is removed (`projectile-remove` `hit` or `block`, after the other events, by owner). Named
 * state (#542): last, each attacker's groups that hit or were blocked apply their `onHit` or
 * `onBlock` effects to it, in event order (`state-change` per changed value, after every other
 * event, by attacker). Once the round is decided (`decided` is set, or either fighter is `ko`)
 * nothing is tested: only the holds count down. Pure.
 */
export function updateCombatHits(
  start: CombatSlice,
  context: {
    readonly frame: number;
    /** End-of-tick fighters. */
    readonly fighters: Fighters;
    /** This tick's raw input frames, for the guard. */
    readonly inputs: FrameInputs;
    /** The round is already decided: nothing connects. Default `false`. */
    readonly decided?: boolean;
  },
): CombatUpdate {
  const { frame, fighters, inputs, decided = false } = context;
  if (start[0].hitstop > 0) {
    const hitstop = start[0].hitstop - 1;
    return {
      slice: [
        { ...start[0], hitstop },
        { ...start[1], hitstop },
      ],
      events: [],
    };
  }
  // The projectiles' hitstop counts down; a projectile held at the start of the tick does not hit.
  const slice: CombatSlice = [releaseHolds(start[0]), releaseHolds(start[1])];
  // Once the round is decided (the caller's `decided`, or a knocked-out fighter) nothing connects
  // for either fighter any more.
  if (decided || slice[0].ko || slice[1].ko) return { slice, events: [] };
  const boxes = combatBoxes(slice, fighters);
  /**
   * The groups that hit or were blocked, then the projectiles that hit or were blocked, their
   * hitboxes and their events, in event order, and the attacker's combo after them.
   */
  const hitsBy = (attacker: 0 | 1): { list: Connect[]; combo: Combo | null } => {
    const { action, data } = slice[attacker];
    let combo = slice[attacker].combo;
    const defender = attacker === 0 ? 1 : 0;
    const airborne = !fighters[defender].grounded;
    // A counter-hit: the defender is in the startup or active frames of a move of its own.
    const target = slice[defender].action;
    const targetMove = currentMove(slice[defender]);
    const counterable =
      target.kind === 'move' &&
      targetMove !== undefined &&
      movePhase(targetMove, target.frame) !== 'recovery';
    // The juggle limit: no more air hits in this combo.
    const juggled = () =>
      airborne && data.maxAirHits !== undefined && (combo?.airHits ?? 0) >= data.maxAirHits;
    const { hurtboxes } = boxes[defender];
    /** The hit or block of `box` (of move `id`) on `hurtbox`, the combo grown by a hit. */
    const connect = (
      box: WorldHitbox,
      hurtbox: WorldBox,
      id: string,
      projectile?: number,
    ): { hitbox: WorldHitbox; event: HitEvent | BlockEvent } => {
      const spawning = data.moves.find((candidate) => candidate.id === id);
      const blocked = blocks(slice, fighters, inputs, defender, box.level, spawning);
      const counter = !blocked && counterable;
      // On a counter-hit the authored `counter` fields replace the hitbox's own.
      const hitbox = counter && box.counter ? { ...box, ...box.counter } : box;
      let damage = hitbox.chip;
      if (!blocked) {
        const count = (combo?.hits ?? 0) + 1;
        damage = scaledDamage(hitbox.damage, data.scaling, count);
        // The rebound counts carry over: the limit is per combo.
        combo = {
          ...combo,
          hits: count,
          damage: (combo?.damage ?? 0) + damage,
          airHits: (combo?.airHits ?? 0) + (airborne ? 1 : 0),
        };
      }
      const event: HitEvent | BlockEvent = Object.freeze({
        type: blocked ? 'block' : 'hit',
        frame,
        attacker,
        defender,
        move: id,
        damage,
        contact: contactOf(hitbox, hurtbox),
        ...(counter ? { counter: true } : {}),
        ...(projectile === undefined ? {} : { projectile }),
      });
      return { hitbox, event };
    };
    const { hitboxes } = boxes[attacker];
    const groups = action.kind === 'move' ? [...new Set(hitboxes.map((box) => box.group))] : [];
    const list = groups.flatMap((group): Connect[] => {
      if (action.kind !== 'move' || action.connected.includes(group) || juggled()) return [];
      for (const box of hitboxes) {
        if (box.group !== group) continue;
        const hurtbox = hurtboxes.find((candidate) => overlaps(box, candidate));
        if (!hurtbox) continue;
        return [{ group, ...connect(box, hurtbox, action.move) }];
      }
      return [];
    });
    // Projectiles pass through a fighter in a throw or held in one. One held at the start of the
    // tick (in `start`) does not hit.
    const locked = target.kind === 'throw' || (target.kind === 'stun' && target.stun === 'thrown');
    for (const projectile of locked ? [] : (start[attacker].projectiles ?? [])) {
      const box = projectileHitbox(slice[attacker], projectile);
      if (projectile.hold !== undefined || juggled()) continue;
      const hurtbox = hurtboxes.find((candidate) => overlaps(box, candidate));
      if (!hurtbox) continue;
      list.push({ projectile, ...connect(box, hurtbox, projectile.move, projectile.id) });
    }
    return { list, combo };
  };
  const results = [hitsBy(0), hitsBy(1)] as const;
  const hits = [results[0].list, results[1].list] as const;
  /**
   * A throw connects: its box is active and overlaps a hurtbox of a throwable defender (grounded,
   * neutral or in a move, without throw protection), and the thrower takes no hit on this tick
   * (the strike wins). A throw move has no hitboxes, so a throw and a hit never both land.
   */
  const throwers = PLAYERS.flatMap((attacker): Thrower[] => {
    const defender = attacker === 0 ? 1 : 0;
    const box = boxes[attacker].throw;
    const move = currentMove(slice[attacker]);
    const target = slice[defender];
    const connects =
      box !== undefined &&
      move?.throw !== undefined &&
      hits[defender].length === 0 &&
      fighters[defender].grounded &&
      (target.action.kind === 'neutral' || target.action.kind === 'move') &&
      target.throwProtected === undefined &&
      boxes[defender].hurtboxes.some((hurtbox) => overlaps(box, hurtbox));
    return connects ? [{ attacker, move: move.id, data: move.throw }] : [];
  });
  if (throwers[0]) return connectThrows(slice, frame, throwers[0], throwers[1]);
  if (hits[0].length === 0 && hits[1].length === 0) return { slice, events: [] };
  const all = [...hits[0], ...hits[1]];
  const events: CombatEvent[] = all.map(({ event }) => event);
  // A projectile's hitstop holds only its defender and itself (`hold`), not the shared counter.
  const strikes = all.filter(({ projectile }) => projectile === undefined);
  const hitstop = Math.max(0, ...strikes.map(({ hitbox }) => hitbox.hitstop));
  const apply = (player: 0 | 1): CombatSlice[number] => {
    const taken = hits[player === 0 ? 1 : 0];
    const damage = taken.reduce((sum, { event }) => sum + event.damage, 0);
    // Its own groups' gains (on hit, on block) and its gains for each hit it took.
    const gains = [
      ...hits[player].flatMap(({ hitbox, event }) =>
        event.type === 'hit'
          ? charges(hitbox.gainOnHit, 'hit', event.move)
          : charges(hitbox.gainOnBlock, 'block', event.move),
      ),
      ...taken.flatMap(({ event }) =>
        event.type === 'hit' ? charges(slice[player].data.gainOnBeingHit, 'being-hit') : [],
      ),
    ];
    const fighter = adjustResources(
      {
        ...slice[player],
        health: Math.max(0, slice[player].health - damage),
        hitstop,
        combo: results[player].combo,
      },
      gains,
      1,
      frame,
      player,
      events,
    );
    const { action } = fighter;
    const first = taken[0]?.hitbox;
    const hitTaken = taken.find(({ event }) => event.type === 'hit');
    if (first) {
      if (action.kind === 'move') {
        events.push(
          Object.freeze({
            type: 'move-end',
            frame,
            player,
            move: action.move,
            reason: 'interrupted',
          }),
        );
      }
      const hit = hitTaken?.hitbox;
      const reaction: CombatAction & { kind: 'stun' } = !hit
        ? {
            kind: 'stun',
            stun: fighters[player].grounded ? 'blockstun' : 'air-blockstun',
            frames: first.blockstun,
            velocity: { vx: first.blockPushback, vy: 0 },
          }
        : hitReaction(hit, fighters[player].grounded);
      // A stun a projectile caused: never pushed, and held for the projectiles' hitstop.
      const hold = Math.max(
        0,
        ...taken.flatMap(({ projectile, hitbox }) => (projectile ? [hitbox.hitstop] : [])),
      );
      const lead = hitTaken ?? taken[0];
      const stun: CombatAction & { kind: 'stun' } = lead?.projectile
        ? { ...reaction, projectile: true, ...(hold > 0 ? { hold } : {}) }
        : reaction;
      events.push(Object.freeze({ type: 'stun-start', frame, player, kind: stun.stun }));
      return { ...withGuarding(fighter, false), action: stun };
    }
    // A projectile's hit or block does not touch its owner's action.
    const struck = hits[player].flatMap(({ group }) => (group === undefined ? [] : [group]));
    if (action.kind !== 'move' || struck.length === 0) return fighter;
    const sortGroups = (groups: number[]) => groups.sort((a, b) => a - b);
    const connected = [...action.connected, ...struck];
    const blocked = [
      ...action.blocked,
      ...hits[player].flatMap(({ group, event }) =>
        group !== undefined && event.type === 'block' ? [group] : [],
      ),
    ];
    return {
      ...fighter,
      action: { ...action, connected: sortGroups(connected), blocked: sortGroups(blocked) },
    };
  };
  /**
   * Each projectile that hit or was blocked loses one of its `hits`: at 0 it is removed
   * (`projectile-remove`, pushed onto `removals`), else it is held for its hitbox's `hitstop`.
   */
  const removals: ProjectileRemoveEvent[] = [];
  const spend = (player: 0 | 1, fighter: CombatSlice[number]): CombatSlice[number] => {
    const shots = hits[player].filter(({ projectile }) => projectile !== undefined);
    if (shots.length === 0) return fighter;
    const left = (fighter.projectiles ?? []).flatMap((projectile): Projectile[] => {
      const shot = shots.find((candidate) => candidate.projectile?.id === projectile.id);
      if (!shot) return [projectile];
      if (projectile.hits > 1) {
        const { hitstop: hold } = shot.hitbox;
        return [{ ...projectile, hits: projectile.hits - 1, ...(hold > 0 ? { hold } : {}) }];
      }
      const { id } = projectile;
      const reason = shot.event.type;
      removals.push(Object.freeze({ type: 'projectile-remove', frame, player, id, reason }));
      return [];
    });
    return withProjectiles(fighter, left);
  };
  const next = [spend(0, apply(0)), spend(1, apply(1))] as const;
  for (const attacker of PLAYERS) {
    const { combo } = results[attacker];
    if (!combo || combo === slice[attacker].combo) continue;
    const defender = attacker === 0 ? 1 : 0;
    events.push(
      Object.freeze({
        type: 'combo',
        frame,
        attacker,
        defender,
        hits: combo.hits,
        damage: combo.damage,
      }),
    );
    // A knockdown on hit ends the combo on this tick.
    const { action } = next[defender];
    if (action.kind === 'stun' && action.stun === 'down') {
      events.push(...comboEndEvents(next, frame, defender));
    }
  }
  events.push(...removals);
  // The attackers' state effects, after every other event: per hit or block, in event order.
  const affected = (player: 0 | 1): CombatSlice[number] =>
    hits[player].reduce(
      (fighter, { hitbox, event }) =>
        applyEffects(
          fighter,
          event.type === 'hit' ? hitbox.onHit : hitbox.onBlock,
          frame,
          player,
          events,
        ),
      next[player],
    );
  return { slice: endCombosOnDown([affected(0), affected(1)]), events };
}

/**
 * A hit or block found in phase 6: a strike's hit `group`, or the `projectile` that hit (as it
 * was at the start of the tick), with the hitbox in effect and the event.
 */
interface Connect {
  readonly group?: number;
  readonly projectile?: Projectile;
  readonly hitbox: WorldHitbox;
  readonly event: HitEvent | BlockEvent;
}

/** `fighter` with its stun's `hold` and its projectiles' `hold`s one unfrozen tick shorter. */
function releaseHolds(fighter: CombatSlice[number]): CombatSlice[number] {
  const { action, projectiles = [] } = fighter;
  let next = fighter;
  if (action.kind === 'stun' && action.hold !== undefined) {
    const { hold, ...stun } = action;
    next = { ...next, action: hold > 1 ? { ...action, hold: hold - 1 } : stun };
  }
  if (projectiles.some(({ hold }) => hold !== undefined)) {
    const released = projectiles.map((projectile): Projectile => {
      const { hold, ...flying } = projectile;
      if (hold === undefined) return projectile;
      return hold > 1 ? { ...projectile, hold: hold - 1 } : flying;
    });
    next = withProjectiles(next, released);
  }
  return next;
}

/**
 * Phase "projectiles", between combat landing and combat hits, on the end-of-tick fighters. First
 * each fighter's projectiles travel, in list order: one not held (`hold`) moves by its velocity
 * and ages one tick; it is removed (`projectile-remove`) when its age reaches its `lifetime`
 * (`expired`) or when its hitbox is wholly outside the arena, `0..width` (`off-screen`). Then a
 * fighter whose move is on its `projectile.frame` spawns one (`projectile-spawn`), with `id` the
 * tick (`frame`), at its position plus the mirrored `offset`, with the mirrored `velocity`, age 0
 * and the data's `hits`, appended to its list, unless it already has `limit` of that move's
 * projectiles (the move then runs without spawning, no event). Last the clash: each of player 0's
 * projectiles, in list order, against each of player 1's whose hitbox it strictly overlaps: both
 * lose the smaller of their `hits`, and those at 0 are removed (`clash`; player 0's first). Events
 * per player in player order (removals, then the spawn), then the clash's. Nothing happens during
 * hitstop. Pure.
 */
export function updateProjectiles(
  slice: CombatSlice,
  context: {
    readonly frame: number;
    /** End-of-tick fighters. */
    readonly fighters: Fighters;
    /** The arena width: the arena is `0..width`. */
    readonly width: number;
  },
): CombatUpdate<ProjectileSpawnEvent | ProjectileRemoveEvent> {
  const { frame, fighters, width } = context;
  if (slice[0].hitstop > 0) return { slice, events: [] };
  const events: (ProjectileSpawnEvent | ProjectileRemoveEvent)[] = [];
  const remove = (player: 0 | 1, id: number, reason: ProjectileRemoveEvent['reason']) =>
    events.push(Object.freeze({ type: 'projectile-remove', frame, player, id, reason }));
  const fly = (player: 0 | 1): Projectile[] => {
    const fighter = slice[player];
    const flying = (fighter.projectiles ?? []).flatMap((projectile): Projectile[] => {
      if (projectile.hold !== undefined) return [projectile];
      const moved = {
        ...projectile,
        x: projectile.x + projectile.vx,
        y: projectile.y + projectile.vy,
        age: projectile.age + 1,
      };
      assertInt32(moved.x, 'projectile x');
      assertInt32(moved.y, 'projectile y');
      const { lifetime, hitbox } = projectileDataOf(fighter, moved.move);
      if (moved.age >= lifetime) {
        remove(player, moved.id, 'expired');
        return [];
      }
      const box = placeBox(moved, hitbox);
      if (box.x + box.width <= 0 || box.x >= width) {
        remove(player, moved.id, 'off-screen');
        return [];
      }
      return [moved];
    });
    const { action } = fighter;
    const spawn = currentMove(fighter)?.projectile;
    if (action.kind !== 'move' || !spawn || action.frame !== spawn.frame) return flying;
    if (flying.filter(({ move }) => move === action.move).length >= spawn.limit) return flying;
    const { x, y, facing } = fighters[player];
    const projectile: Projectile = {
      id: frame,
      move: action.move,
      x: x + facing * spawn.offset.x,
      y: y + spawn.offset.y,
      // `0 - vx`, not `-vx`: a 0 stays +0 (state must compare equal after a round trip).
      vx: facing === 1 ? spawn.velocity.vx : 0 - spawn.velocity.vx,
      vy: spawn.velocity.vy,
      facing,
      age: 0,
      hits: spawn.hits,
    };
    assertInt32(projectile.x, 'projectile x');
    assertInt32(projectile.y, 'projectile y');
    const { id, move } = projectile;
    events.push(
      Object.freeze({
        type: 'projectile-spawn',
        frame,
        player,
        id,
        move,
        x: projectile.x,
        y: projectile.y,
      }),
    );
    return [...flying, projectile];
  };
  const lists = [fly(0), fly(1)] as const;
  // The clash: hits are traded pair by pair, in list order.
  for (let i = 0; i < lists[0].length; i++) {
    for (let j = 0; j < lists[1].length; j++) {
      const a = lists[0][i];
      const b = lists[1][j];
      if (!a || !b || a.hits === 0 || b.hits === 0) continue;
      const boxA = projectileHitbox(slice[0], a);
      const boxB = projectileHitbox(slice[1], b);
      if (!overlaps(boxA, boxB)) continue;
      const traded = Math.min(a.hits, b.hits);
      lists[0][i] = { ...a, hits: a.hits - traded };
      lists[1][j] = { ...b, hits: b.hits - traded };
    }
  }
  const survivors = (player: 0 | 1) =>
    lists[player].filter((projectile) => {
      if (projectile.hits > 0) return true;
      remove(player, projectile.id, 'clash');
      return false;
    });
  return {
    slice: [withProjectiles(slice[0], survivors(0)), withProjectiles(slice[1], survivors(1))],
    events,
  };
}

/** A throw that connects on this tick: its attacker, its move id and its throw data. */
interface Thrower {
  readonly attacker: 0 | 1;
  readonly move: string;
  readonly data: ThrowData;
}

/**
 * Phase 6 for the tick's connecting throws (`first`, and `second` when both players' connect).
 * One: `throw`, then for the defender `move-end` `interrupted` if it was in a move and
 * `stun-start` `thrown`; the attacker enters the `throw` action on sequence frame 0 and the
 * defender `thrown` stun (its `guarding` flag cleared), `untechable` when the defender's action
 * here is a move in its recovery frames (a move cancelled into on this tick counts as that move).
 * Two: they tech each other (`techApart`, a
 * `throw-tech` for each player), each fighter taking the opponent's throw's tech. No hitstop.
 */
function connectThrows(
  slice: CombatSlice,
  frame: number,
  first: Thrower,
  second: Thrower | undefined,
): CombatUpdate {
  const events: CombatEvent[] = [];
  if (second) {
    return { slice: techApart(slice, frame, [0, 1], [second.data, first.data], events), events };
  }
  const { attacker, move } = first;
  const defender = attacker === 0 ? 1 : 0;
  events.push(Object.freeze({ type: 'throw', frame, attacker, defender, move }));
  const target = slice[defender];
  if (target.action.kind === 'move') {
    events.push(
      Object.freeze({
        type: 'move-end',
        frame,
        player: defender,
        move: target.action.move,
        reason: 'interrupted',
      }),
    );
  }
  events.push(Object.freeze({ type: 'stun-start', frame, player: defender, kind: 'thrown' }));
  const running = currentMove(target);
  const recovering =
    target.action.kind === 'move' &&
    running !== undefined &&
    movePhase(running, target.action.frame) === 'recovery';
  const next: [CombatSlice[number], CombatSlice[number]] = [slice[0], slice[1]];
  next[attacker] = { ...slice[attacker], action: { kind: 'throw', move, frame: 0 } };
  next[defender] = {
    ...withGuarding(target, false),
    action: {
      kind: 'stun',
      stun: 'thrown',
      frames: 0,
      velocity: null,
      ...(recovering ? { untechable: true as const } : {}),
    },
  };
  return { slice: next, events };
}

/**
 * The stun an unblocked hit by `hit` gives a defender that is `grounded` at the end of the tick:
 * `launch` for an airborne one or a grounded one with `launchGrounded` (`falling` with a
 * `knockdown`, else `air`; with the hit's `bounce` pending), `down` for a grounded one with a
 * `knockdown` `on: 'hit'`, else `hitstun`.
 */
function hitReaction(hit: Hitbox, grounded: boolean): CombatAction & { kind: 'stun' } {
  if (!grounded || hit.launchGrounded) {
    const bounce = hit.bounce ? { bounce: hit.bounce } : {};
    return hit.knockdown
      ? {
          kind: 'stun',
          stun: 'falling',
          frames: 0,
          velocity: hit.launch,
          down: hit.knockdown.frames,
          ...bounce,
        }
      : { kind: 'stun', stun: 'air', frames: 0, velocity: hit.launch, ...bounce };
  }
  if (hit.knockdown?.on === 'hit') {
    return {
      kind: 'stun',
      stun: 'down',
      frames: hit.knockdown.frames,
      velocity: { vx: hit.pushback, vy: 0 },
    };
  }
  return {
    kind: 'stun',
    stun: 'hitstun',
    frames: hit.hitstun,
    velocity: { vx: hit.pushback, vy: 0 },
  };
}

/**
 * `damage` scaled for hit number `hit` of a combo: `max(1, damage × percent / 100)`, truncated,
 * with 0 staying 0.
 */
function scaledDamage(damage: number, scaling: readonly number[] | undefined, hit: number): number {
  if (!scaling || damage === 0) return damage;
  const percent = scaling[Math.min(hit, scaling.length) - 1] ?? 100;
  return Math.max(1, scaleRatio(damage, percent, 100));
}

/**
 * The one move/command cross-check: every move whose `command` is not among `commandIds`, as
 * `{ player, move, command }` (move-list index and the unknown command id), in player then
 * move-list order.
 */
export function unknownMoveCommands(
  data: readonly [FighterCombatData, FighterCombatData],
  commandIds: readonly string[],
): { readonly player: 0 | 1; readonly move: number; readonly command: string }[] {
  return PLAYERS.flatMap((player) =>
    data[player].moves.flatMap((move, index) =>
      commandIds.includes(move.command) ? [] : [{ player, move: index, command: move.command }],
    ),
  );
}
