# @mortal-doctrine/combat

**Layer:** `simulation` · **May depend on:** `@mortal-doctrine/sim-core`, `zod`
(`@mortal-doctrine/commands` only for the `./testing` fixtures: the fixture command types and its
`mirror` helper).

Deterministic move execution: a command starts a move, the move runs through startup, active and
recovery on exact frames, carries hitboxes and hurtboxes as data, and locks the fighter's
movement while it runs. The package owns the `combat` slice of simulation state (schemas, initial
value, three pure updates, events) and the box query; `@mortal-doctrine/simulation` composes it
as phases 3, 5 and 6 of `step`. A hitbox that overlaps the opponent's hurtbox hits once per hit
group and move instance and takes its damage off the opponent's health. The fighter that was hit
reacts, driven by the hitbox's data: both fighters freeze (hitstop), the defender is stunned and
pushed back, and an airborne defender is launched, falls and recovers on landing (see Hit
reactions). A grounded defender holding back blocks a hit of the right height instead: it takes
chip damage and blockstun and is pushed back (see Blocking). A command recognised while the
fighter cannot use it (in a move or stun, or no move fits its stance) waits in a short
per-fighter buffer, and a move can be cancelled into another inside a data-defined window (see
Buffer and cancels). A move can carry authored velocity on chosen frames, so it lunges, hops or
retreats; movement applies it under its own rules (see Move motion). Consecutive unblocked hits on a defender who has not recovered form a combo,
tracked per attacker: later hits can deal scaled-down damage and an airborne defender can only be
hit a limited number of times (see Combos). A hit can launch a grounded defender into the air or
knock it down: it lies down for authored frames, cannot be hit, and gets up through a fixed
wake-up (see Knockdown and launchers). A throw is an unblockable close-range move with a throw box
instead of hitboxes: it locks both fighters in a paired sequence that deals its damage, places the
defender and knocks it down, and the defender can break it with its own throw command unless it
was grabbed in its move's recovery (see Throws). A hit on a fighter in the startup or active frames of its own move is a counter-hit,
flagged on the `hit` event, and can carry authored bonuses; a hit can also make an airborne or
launched defender rebound off the arena wall or the ground, a limited number of times per combo
(see Counter-hits and bounces). A fighter's data can declare named resources (meters): hits,
blocks, whiffs and being hit fill them, and a move or a cancel can cost an amount of one, so it
starts only when the fighter has enough (see Resources). A move can be authored to start out of
`hitstun` or `blockstun`, each under its own cost and restrictions; without that declaration a
stunned fighter starts nothing (see Actions out of stun). A move can spawn a projectile on an
authored frame: an entity owned by the fighter that flies on its own, carries its own hitbox and
hit data, and is gone on hit, on block, out of the arena or after its lifetime; opposing
projectiles cancel each other (see Projectiles). A fighter's data can declare named state of its
own (flags, counters and modes) that only its moves' typed effects and a timed mode's timer
change (see Named state).

**Non-goals.** Built elsewhere, on this package's state and events: the hit and block effects,
sounds and camera shake (`match-view` fixture, M2.09 #249), the combo HUD (`match-view`, M2.10
#250), the Combat Sandbox and its training tools (`apps/studio`, M2.11 #251 and M2.12 #252).
Which resources a game has, their
sizes and their prices are M4 content decisions, and so is whether it has a burst or a guard
cancel and what one costs: this package only lets a move be authored to start out of a stun. Not
planned: moves that start out of `air`, `falling`, `air-blockstun`, `landing`, `down`, `wakeup`
or `thrown` stun, invulnerability rules for moves started out of a stun, a cancel out of a stun
into a move without `fromStun`, per-combo limits on such moves, shared or tug-of-war resources,
decay, regeneration, formula gains, resources carried over between rounds, resource-dependent
damage, gains that change on a counter-hit, gains or costs on throws, a resource event, a
counter-hit on recovery frames (a punish is not a counter), counter-hit effects, sounds or a
match-HUD banner, wall splat or stick, a rebound off the opponent or the ceiling, fighter-level
bounce limits, air throws, command grabs, throw invulnerability on moves, a
throw break by any input other than the throw command, hitting a downed fighter (OTG), ground
tech or quick rise, wake-up options other than a buffered reversal, per-fighter wake-up length, guard break,
parries, kara cancels, negative edge, plinking, per-move scaling modifiers, juggle points and
proration by starter. Projectiles: several projectiles per move, homing, gravity or arcs, swept
(tunnelling-proof) collision, reflecting or absorbing, projectile health or durability classes,
projectile-invulnerable moves, a projectile started out of a stun, and its own art, animation or
sound (the placeholder disc is `match-view`'s); per-fighter hitstop for strikes. Rounds, wins and the match are the simulation's match flow
(`simulation` README, "Match flow"): this package only knocks a fighter out (`knockOut`) and
resets its slice (`resetCombat`) when asked; left alone, health stays at 0 and nothing else
happens. No character move lists: move sets are data passed in by the caller, and the ones here
are `./testing` placeholders.

## Data (D1)

Every schema is a Zod `strictObject` (unknown keys are rejected); every number is an int32; all
durations are integer frames.

- **Box** `{ x, y, width, height }`: `x` / `y` are the offsets of the left and bottom edges from
  the fighter origin (bottom centre of the pushbox, +y up), authored facing right; `width` and
  `height` are > 0.
- **Hitbox** `{ x, y, width, height, group, damage, hitstop, hitstun, pushback, launch, level,
blockstun, blockPushback, chip }`: a box plus its hit `group` (≥ 0), the `damage` (≥ 0) a hit
  by this box deals and the reaction to that hit, all required: `hitstop` (frames ≥ 0 both
  fighters freeze, on a hit or a block), `hitstun` (frames ≥ 0 a grounded defender is stunned),
  `pushback` (sub-units/frame ≥ 0, the grounded defender's initial speed away from the attacker)
  and `launch: { vx, vy }` (sub-units/frame, any sign: the velocity an airborne defender gets;
  `vx` > 0 is away from the attacker, `vy` > 0 is up). Then what a block of it does (see
  Blocking): `level` (`high`, `mid` or `low`: which guard stops it; `high` is the overhead),
  `blockstun` (frames ≥ 0), `blockPushback` (sub-units/frame ≥ 0) and `chip` (damage ≥ 0 a block
  still deals; optional, parsing fills in 0). Optional, for knockdown (see Knockdown and
  launchers): `launchGrounded` (boolean; absent = `false`): an unblocked hit gives a grounded
  defender the `launch` too, which then needs `launch.vy` > 0; and `knockdown: { on, frames }`
  (`on` is `hit` or `landing`, `frames` ≥ 0 the length of the `down` stun). Absent, the hit
  reacts as before. Optional, for rebounds and counter-hits (see Counter-hits and bounces):
  `bounce: { surface, vx, vy, max }` (`surface` is `wall` or `ground`, `vx` / `vy` int32
  sub-units/frame, `max` > 0; a `ground` bounce needs `vy` > 0, and a `wall` bounce needs the
  hitbox to have `knockdown`), and `counter`, a partial override of the reaction fields
  `damage`, `hitstop`, `hitstun`, `pushback`, `launch`, `launchGrounded`, `knockdown` and
  `bounce` (each absent or a valid value, never `undefined`): the hitbox merged with it must
  pass the same rules. Optional, for resources (see Resources): `gainOnHit` and `gainOnBlock`,
  each a non-empty list of **amounts** `{ resource, amount }` (`resource` a resource id of this
  fighter's data, `amount` > 0): what the attacker gains when this box's group hits or is
  blocked. They are not `counter` fields: a counter-hit gains the same as a hit. Optional, for
  named state (see Named state): `onHit` and `onBlock`, each a non-empty list of **effects**,
  applied to the attacker at the same two points; not `counter` fields either, and rejected on a
  projectile's hitbox.
  Hurtboxes are plain boxes. A group may have several boxes on one frame (e.g. a sweetspot
  listed before a sourspot) and may span several ranges (one hit with a changing shape); a
  multi-hit move uses one group per hit.
- **Move** `{ id, command, stance, startup, active, recovery, hitboxes, hurtboxes, cancels,
motion?, proximity?, airUnblockable?, throw?, cost?, gainOnWhiff?, fromStun?, projectile?,
onStart?, requires? }`. `id` and
  `command` are non-empty; `command` is the id of the command definition that starts the move;
  `stance` is `standing`, `crouching` or `airborne`; `startup ≥ 0`, `active ≥ 1`, `recovery ≥ 0`
  and the total `T = startup + active + recovery` is an int32. Move frames are numbered
  `0..T−1`: startup first, then active, then recovery (`movePhase`).
- `hitboxes` and `hurtboxes` are lists of `{ from, to, boxes }` over move frames, inclusive,
  with `0 ≤ from ≤ to < T`, ascending and non-overlapping within a list. A **hitbox** range lies
  inside the active window `[startup, startup + active − 1]` and has at least one box. A
  **hurtbox** range replaces the default hurtboxes on its frames; an empty `boxes` means the
  fighter has no hurtbox there.
- `cancels` is a list of `{ into, from, to, on, cost?, requires? }`, required (`[]` for none):
  on move frames `from..to` (inclusive, `0 ≤ from ≤ to < T`) the move can be cancelled into the move whose
  id is `into` (a move of the same fighter data) when the condition `on` holds: `hit`, `block`,
  `either` or `always` (see Buffer and cancels). Entries may overlap and may name the same
  target. `cost` (optional, one amount): taking this entry also costs it, on top of the target
  move's own `cost` (see Resources). `requires` (optional): the entry is taken only while all
  of its conditions hold, on top of the target move's own `requires` (see Conditions). An entry
  between a standing and a crouching move that could never be taken is rejected: a `standing`
  move into a `crouching` one, and a `crouching` move into a `standing` one unless the
  crouching move has a `motion` range with `vy > 0` (see Buffer and cancels).
- `motion` (optional; absent = none) is a list of `{ from, to, vx, vy }` over move frames,
  inclusive, `0 ≤ from ≤ to < T`, ascending and non-overlapping, `vx` and `vy` int32 in
  sub-units/frame: `vx` > 0 is toward the fighter's own facing (authored facing right, like
  boxes), `vy` > 0 is up (see Move motion).
- `proximity` (optional; absent = none) is one **Box**, authored facing right like a hitbox: the
  move's proximity guard box, in effect on move frames `0..startup + active − 1` (see Proximity
  guard).
- `airUnblockable` (optional boolean; absent = `false`): `true` means an airborne defender
  cannot block this move (see Air blocking). It changes nothing on the ground.
- `throw` (optional; absent = the move never throws) makes the move a throw (see Throws):
  `{ box, frames, damageFrame, damage, x, knockdown, tech: { window, recovery, pushback } }`.
  `box` is one **Box**, authored facing right, the throw box of the active frames; `frames` (> 0)
  is the length of the paired sequence, `damageFrame` (> 0, below `frames`) the sequence frame
  that deals `damage` (≥ 0), `x` (any int32) where the defender lands relative to the attacker
  (along the attacker's facing; negative is behind it), `knockdown` (≥ 0) its `down` frames, and
  `tech` the throw break: `window` (> 0, below `damageFrame`) the sequence frames it may come on,
  `recovery` (≥ 0) the blockstun both fighters get and `pushback` (≥ 0) their speed apart. A
  throw move has no hitboxes (`hitboxes: []`) and is not `airborne`.
- `cost` (optional, one amount `{ resource, amount }`; absent = free): the move starts only when
  the fighter has at least `amount` of `resource`, and spends it on the tick it starts.
  `gainOnWhiff` (optional, a non-empty list of amounts): what the fighter gains when the move
  ends `completed` or `landed` with no group connected. Neither is allowed on a throw move.
- `fromStun` (optional; absent = the move never starts out of a stun):
  `{ hitstun?: entry, blockstun?: entry }` with at least one of the two keys, and no other. Each
  **entry** is `{ cost?, after?, limit? }`: `cost` one amount, spent on top of the move's own
  `cost`; `after` (frames ≥ 0; absent = 0) the number of unfrozen ticks of the stun on which the
  move cannot start yet; `limit` (> 0; absent = none) how often this fighter may start this move
  out of this stun kind in a round. `{}` is a valid entry: free and unrestricted. Not allowed on
  an `airborne` move or a throw move (see Actions out of stun).
- `onStart` (optional; absent = none): a non-empty list of **effects** applied to the fighter on
  the tick the move starts, however it starts, a throw move included (see Named state).
- `requires` (optional; absent = none): a non-empty list of **conditions** on the fighter's own
  named state and resources; the move starts only while all of them hold (see Conditions).
- **Effect**, one change to a named state of the same fighter's data, one of
  `{ op: 'set', state, value }` (a counter; `value` an int32 in its `min..max`),
  `{ op: 'add', state, amount }` (a counter; `amount` a non-zero int32),
  `{ op: 'enter', state, value }` (a mode; `value` one of its `values`) and
  `{ op: 'clear', state }` (either kind). `state` is the id of a state the fighter's data
  declares.
- **Fighter combat data** `{ maxHealth, buffer, moves, hurtboxes: { standing, crouching,
airborne }, scaling?, maxAirHits?, refillOnComboEnd?, airBlock?, throwProtection?, resources?,
gainOnBeingHit?, state? }`: the starting health (> 0), the input buffer length
  `buffer` in frames (≥ 0, required; `0` means no buffering), the move list (ids unique, order is
  priority) and the default hurtboxes per stance. Optional, for this fighter's combos (see
  Combos): `scaling`, a non-empty list of integer percentages in `0..100` (absent: 100 % for
  every hit), and `maxAirHits` (> 0; absent: no limit). Omitted from `createInitialState`, a
  fighter gets `DEFAULT_FIGHTER_COMBAT_DATA`: `maxHealth` 1000, `buffer` 0, no moves, no
  hurtboxes, no scaling, no limit. Optional, for training playgrounds: `refillOnComboEnd`
  (boolean; absent: health never rises). When it is `true` on a fighter, that fighter's health
  is `maxHealth` again after the tick on which a combo against it ends (phase 3, the tick of
  that `combo-end`; no extra event). Chip damage from blocks is not a combo, so it stays until
  the next combo against the fighter ends; a fighter chipped to 0 stays at 0. Optional, the
  air-blocking rule switch: `airBlock` (boolean; absent = off). When it is `true` on a fighter,
  that fighter can block in the air (see Air blocking); a game ships with it on or off per
  fighter data. Optional, for throws: `throwProtection` (frames ≥ 0; absent = 0), the ticks this
  fighter cannot be thrown after each of its `stun-end`s (see Throws). Optional, for resources
  (see Resources): `resources`, a non-empty list of `{ id, max, start }` in display order (`id`
  non-empty and unique, `max` > 0, `0 ≤ start ≤ max`; absent = no resources), and
  `gainOnBeingHit`, a non-empty list of amounts this fighter gains on every `hit` it takes. Every
  amount anywhere in the data (move, cancel and `fromStun` costs, the hitboxes' and the move's
  gains, `gainOnBeingHit`) must name one of these resources. Optional, for named state (see
  Named state): `state`, a non-empty list in display order of
  `{ kind: 'counter', id, min, max, start }` (int32s with `min < max` and `min ≤ start ≤ max`;
  a flag is a counter `0..1`) and `{ kind: 'mode', id, values, frames? }` (`values` at least two
  unique non-empty names, the first being the default; `frames` > 0 makes the mode timed). Ids
  are non-empty and unique across both kinds; absent = no state, and then no effect anywhere in
  the data is valid.
- **Slice** `combat: [{ data, action, health, hitstop, buffered, combo, resources?, stunUses?,
projectiles?, state?, stateTimers?, guarding?, throwProtected?, ko? }, …]`. `ko` is the
  knock-out flag: `true` from `knockOut` until `resetCombat`, absent otherwise, only allowed on
  a fighter in `falling`, `down` or `thrown` stun, and never with a live combo on it (see Knock-out
  and round reset). `state` is present
  exactly when `data.state` is: an object with one int32 per declared id and no other key, a
  counter's value in `min..max` or a mode's index in its `values` (0 is the default);
  `initialCombat` sets a counter to `start` and a mode to 0. `stateTimers` is present only while
  a timed mode is away from its default: one entry per such mode, the unfrozen ticks until it
  returns to its default, `1..frames` (see Named state). `resources` is present exactly when `data.resources` is: an
  object with one integer amount per declared id, `0 ≤ amount ≤ max`, and no other key;
  `initialCombat` sets each to its `start`. `stunUses` counts the starts out of a stun that a
  `limit` restricts: a non-empty list of `{ move, stun, uses }` in first-use order, one entry per
  move and stun kind (`stun` is `hitstun` or `blockstun`, the move's `fromStun[stun]` must have a
  `limit`, and `1 ≤ uses ≤ limit`), absent while there is none (see Actions out of stun).
  `guarding` is the proximity guard flag: `true` while it holds and
  absent otherwise (never `false`), and only allowed on a neutral fighter (see Proximity guard).
  `throwProtected` is the throw protection left, `1..data.throwProtection` unfrozen ticks with
  this one, absent when there is none (see Throws). `combo` is this fighter's live combo on the
  opponent, `{ hits, damage, airHits, bounces? }` (`hits` > 0, `damage` ≥ 0 and a safe integer
  rather than an int32, as it sums hits, `0 ≤ airHits ≤ hits`; `bounces: { wall, ground }`,
  each ≥ 0, present once the defender has rebounded in this combo), or `null`; it is only allowed while the
  opponent is in `hitstun`, `air`, `falling` or `landing` stun. `health` starts at
  `data.maxHealth` and stays in `0..maxHealth`. `hitstop` (≥ 0) is the number of frozen ticks
  still to come; it is one freeze, so both fighters' values must be equal. `buffered` is the
  input buffer, `[{ command, frames }, …]`: command ids, unique, in the order they were first
  recognised, each with the number of unfrozen ticks it can still be used on,
  `1 ≤ frames ≤ data.buffer` (so it is always `[]` with `buffer: 0`). `action` is one of:
  - `{ kind: 'neutral' }`;
  - `{ kind: 'move', move, frame, connected, blocked }`, where `move` names a move in `data`,
    `0 ≤ frame < T`, `connected` lists the hit groups that already hit or were blocked in this
    move instance (ascending, unique, each a group of the move) and `blocked` lists the ones of
    them that were blocked (ascending, unique, a subset of `connected`). A new move instance
    starts with both `[]`;
  - `{ kind: 'throw', move, frame }`: in the paired sequence of a connected throw; `move` names
    a move of `data` that has `throw`, and `0 ≤ frame < throw.frames` is the sequence frame (0 on
    the connect tick). Allowed exactly when the opponent is in `thrown` stun;
  - `{ kind: 'stun', stun, frames, velocity, down?, bounce?, elapsed?, untechable? }`: no control (but see
    Actions out of stun). `stun` is `hitstun` (hit on
    the ground), `blockstun` (blocked on the ground), `air-blockstun` (blocked in the air), `air`
    (hit in the air or launched, lasts until landing), `landing` (recovery after landing in `air`
    or `air-blockstun`), `falling` (`air` with a knockdown pending), `down` (knocked down),
    `wakeup` (getting up from `down`) or `thrown` (held in the opponent's throw; allowed exactly
    when the opponent is in a `throw` action). `untechable` (`true`; absent = techable) is
    allowed on `thrown` only: the throw connected in the recovery of this fighter's move, so it
    cannot be teched (see Throws).
    `frames` (≥ 0) counts the unfrozen stunned ticks still to come: at most `LANDING_RECOVERY`
    for `landing`, at most `WAKE_UP_FRAMES − 1` for `wakeup` and always 0 for `air`, `falling`
    and `thrown`. `velocity` is `{ vx, vy }` while the hit's pushback or launch has not been handed
    to movement yet (`vx` away from the attacker), else `null`. `down` (frames ≥ 0) is required
    on `falling` and rejected on every other kind: the `down` length it lands into. `bounce`
    (the hitbox's `bounce`) is allowed on `air` and `falling` only: the rebound not happened
    yet. `elapsed` (> 0; absent = 0) is the number of unfrozen ticks this stun has run, for
    `fromStun`'s `after`: allowed on `hitstun` and `blockstun` only, and only up to the largest
    `after` of the data's `fromStun` entries for that kind, so a fighter whose data has no such
    `after` never has it.

Invalid data is rejected with the failing path, e.g. `state.combat.0.data.moves.1.startup`,
`state.combat.0.data.moves.0.hitboxes.0.boxes.0.hitstun`,
`state.combat.0.data.moves.0.hitboxes.0.boxes.0.level`, `state.combat.1.action.frames`,
`state.combat.1.hitstop`, `state.combat.0.data.moves.0.cancels.0.into` (unknown move, or
a standing move into a crouching one or the reverse, which could never be taken),
`…cancels.0.to` (`from > to` or `to ≥ T`), `…moves.0.motion.0.to` (`from > to` or `to ≥ T`),
`…moves.0.motion.1.from` (overlapping or unordered), `…moves.0.motion.0.vx` (not an int32),
`…moves.0.proximity.width`, `…moves.0.airUnblockable`, `state.combat.0.data.airBlock`,
`…hitboxes.0.boxes.0.launch.vy` (`launchGrounded` with `vy` ≤ 0), `…boxes.0.knockdown.on`,
`…boxes.0.knockdown.frames`, `…boxes.0.bounce.surface`, `…boxes.0.bounce.max`,
`…boxes.0.bounce.vy` (a ground bounce with `vy` ≤ 0), `…boxes.0.knockdown` (a wall bounce
without one), `…boxes.0.counter.launch.vy` and `…boxes.0.counter.knockdown` (the merged counter
hitbox breaking the same rules), `…boxes.0.counter.damage`, `state.combat.1.action.bounce` (on a
stun other than `air` or `falling`), `state.combat.0.combo.bounces.wall`,
`state.combat.1.action.down` (missing on `falling`, present on another kind), `…moves.0.throw` (on an `airborne` move, or with hitboxes),
`…moves.0.throw.damageFrame` (not below `frames`), `…moves.0.throw.tech.window` (0, or not below
`damageFrame`), `state.combat.0.data.throwProtection`, `state.combat.1.action` (`thrown` without
the opponent in a `throw`) or `state.combat.0.action` (a `throw` without the opponent `thrown`),
`state.combat.0.action.frame` (a sequence frame not below `throw.frames`),
`state.combat.0.action.move` (a `throw` action on a move without `throw`),
`state.combat.1.throwProtected` (0, or above `data.throwProtection`),
`state.combat.1.action.untechable` (on a stun other than `thrown`),
`state.combat.0.guarding` (`false`, or `true` on a fighter that is not neutral),
`state.combat.0.buffered.0.frames`,
`state.combat.0.action.blocked.0`, `state.combat.0.data.scaling.1`,
`state.combat.0.data.maxAirHits`, `state.combat.0.combo` (the opponent is not in a combo stun),
`state.combat.0.combo.airHits`, `state.combat.0.data.resources.1.id` (duplicate),
`…resources.0.start` (above `max`), `…resources.0.max` (not above 0),
`…moves.0.cost.resource`, `…moves.0.cancels.0.cost.resource`, `…moves.0.gainOnWhiff.0.resource`,
`…boxes.0.gainOnHit.0.resource`, `…boxes.0.gainOnBlock.0.resource` and
`state.combat.0.data.gainOnBeingHit.0.resource` (an undeclared resource), `…moves.0.cost.amount`
(not above 0), `…moves.0.cost` and `…moves.0.gainOnWhiff` (on a throw), or
`state.combat.0.resources` (present without `data.resources` or missing with them) and
`state.combat.0.resources.meter` (missing, unknown, or outside `0..max`), `…moves.0.fromStun`
(empty, an unknown stun key, on an `airborne` move or on a throw), `…fromStun.hitstun.after`
(below 0), `…fromStun.blockstun.limit` (not above 0), `…fromStun.hitstun.cost.resource` (an
undeclared resource), `state.combat.1.action.elapsed` (0, on another stun kind, or above the
data's largest `after` for the kind), or `state.combat.1.stunUses` (empty),
`state.combat.1.stunUses.0.move` (unknown, or its entry for that kind has no `limit`),
`…stunUses.0.uses` (0, or above the `limit`) and `…stunUses.1.stun` (a second entry for the same
move and kind, or a kind that is not `hitstun` or `blockstun`). Named state:
`state.combat.0.data.state.1.id` (duplicate), `…state.0.max` (not above `min`), `…state.0.start`
(outside `min..max`), `…state.0.values.1` (a duplicate mode value), `…moves.0.onStart.0.state`,
`…hitboxes.0.boxes.0.onHit.0.state` and `…boxes.0.onBlock.0.state` (an undeclared state),
`…onStart.0.op` (`set` or `add` on a mode, `enter` on a counter), `…onStart.0.value` (a `set`
outside `min..max`, or an `enter` of a value the mode does not have), `…onStart.0.amount` (0),
`…moves.0.projectile.hitbox.onHit` and `…projectile.hitbox.onBlock` (effects on a projectile's
hitbox), `state.combat.0.state` (present without `data.state` or missing with it),
`state.combat.0.state.streak` (missing, unknown or out of range), and
`state.combat.0.stateTimers.stance` (on a counter or an untimed mode, on a mode at its default,
0 or above `frames`, missing for a timed mode away from its default, or an unknown id) and
`state.combat.0.stateTimers` (empty).

## Phases and timing (D2)

`step` runs: (1) input history, (2) commands, (3) **combat actions**, then the **proximity
guard**, (4) movement, (5) **combat landing**, then the **projectiles**, (6) **combat hits**, (7)
collect events, then `frame + 1`.

- **Phase 3, `updateCombatActions`**, per fighter in player order, reads the start-of-tick
  fighters and this tick's `command` events. First the fighter's timed modes count down, and one
  whose timer runs out returns to its default (`state-change`; see Named state). A running move's `frame` goes up by 1; if it reaches
  `T` the action becomes neutral (`move-end`, reason `completed`). A `down` stun whose `frames`
  is 0 becomes `wakeup` with `frames = WAKE_UP_FRAMES − 1` (`stun-start` `wakeup`, no
  `stun-end`). A `hitstun`, `blockstun`, `landing` or `wakeup` stun
  whose `frames` is 0 ends: the action becomes neutral (`stun-end`), and the opponent's combo
  ends with it (`combo-end`, `combo` becomes `null`, and the fighter's health returns to
  `maxHealth` if its data has `refillOnComboEnd`); otherwise `frames` goes down by 1 (an `air` or
  `falling` stun just continues) and a pending `velocity` is cleared, because movement gets it on
  this tick. A `stun-end` also starts the fighter's throw protection, which counts down by 1 on
  every unfrozen tick. A `throw` sequence advances by 1; on its last tick the attacker is neutral
  (`move-end` `completed`) and the defender goes `down` (`stun-start` `down`), and on its damage
  frame the damage is dealt (see Throws). A move that ends `completed` with no group connected
  gives its `gainOnWhiff` first (see Resources). Then move selection runs for a fighter that is
  neutral
  (also when its move or stun just ended), still in a move with an open cancel window, or still
  in `hitstun` or `blockstun` (only its `fromStun` moves, see Actions out of stun), over this
  tick's commands and the buffered ones; a move that starts applies its `onStart` effects (see
  Named state); if nothing starts, the buffer is updated (see Buffer and
  cancels). A fighter in a `throw` or `thrown` selects nothing. Last, a thrown fighter whose own
  throw command fired on this tick inside the tech window breaks the throw, unless its stun is
  `untechable` (see Throws).
- **Proximity guard, `updateProximityGuard`**, between phases 3 and 4, reads the slice after
  phase 3, the start-of-tick fighters and this tick's raw input frames, and sets or removes each
  fighter's `guarding` flag; `step` hands the flags to movement (see Proximity guard). No events.
- **Phase 5, `updateCombatLanding`**, reads the end-of-tick fighters and the wall each one's
  pushbox is at (`walls`, from `step`). First a pending rebound off a touched wall or the ground
  happens (see Counter-hits and bounces); a fighter that rebounds does not land. Then a fighter
  in a move whose
  `stance` is `airborne` and who is grounded becomes neutral (`move-end`, reason `landed`; with no
  group connected, it gains the move's `gainOnWhiff`), and
  a grounded fighter in `air` stun or `air-blockstun` enters `landing` stun (`stun-start`, kind
  `landing`), and a grounded fighter in `falling` stun goes `down` for its `down` frames
  (`stun-start` `down`, then `combo-end` for the opponent's combo; see Knockdown and launchers).
- **Projectiles, `updateProjectiles`**, between phases 5 and 6, reads the slice after phase 5,
  the end-of-tick fighters and the arena width: projectiles travel, expire or leave the arena, a
  move on its spawn frame spawns one, and opposing projectiles clash (see Projectiles).
- **Phase 6, `updateCombatHits`**, reads the slice after the projectiles, the end-of-tick fighters and
  this tick's raw input frames (for the guard only), so it sees exactly the boxes `combatBoxes`
  returns for the state after the tick (see Hits), connects throws first (see Throws), decides
  which hits are blocked (see
  Blocking), counts and scales combo hits and applies the juggle limit (see Combos), gives
  every fighter that was hit or blocked its reaction (see Hit reactions) and adds the hits' and
  blocks' resource gains (see Resources). It tests each fighter's projectiles after its strikes
  and counts the projectiles' own hitstop down (see Projectiles). Last it applies the `onHit`
  and `onBlock` effects of the groups that hit or were blocked to their attackers (see Named
  state).
- **Hitstop.** While the slice's `hitstop` is above 0 at the start of a tick, the tick is
  frozen: phase 3 only records this tick's commands in the buffers (no timed mode counts down),
  the proximity guard and
  phase 5 and the projectiles return the slice unchanged, and phase 6 tests nothing and only
  lowers `hitstop` by 1. Each function decides this from the slice it is given. A projectile's
  hitstop is not this shared counter: it holds only its defender and itself (see Projectiles).

So for a command that fires on frame F and a move of `T` frames:

| Tick    | State after the tick                 | Movement locked on the tick | Events on the tick      |
| ------- | ------------------------------------ | --------------------------- | ----------------------- |
| `F − 1` | neutral                              | no                          |                         |
| `F`     | `{ move, frame: 0 }`                 | yes                         | `command`, `move-start` |
| `F + k` | `{ move, frame: k }` (`0 < k < T`)   | yes                         |                         |
| `F + T` | neutral, or frame 0 of the next move | only if a move starts       | `move-end` `completed`  |

The jab fixture (`startup 3, active 2, recovery 4`, `T = 9`) with its command on frame 2:

| Tick (frame)    | 2       | 3       | 4       | 5      | 6      | 7        | 8        | 9        | 10       | 11      |
| --------------- | ------- | ------- | ------- | ------ | ------ | -------- | -------- | -------- | -------- | ------- |
| Move frame      | 0       | 1       | 2       | 3      | 4      | 5        | 6        | 7        | 8        | —       |
| Phase           | startup | startup | startup | active | active | recovery | recovery | recovery | recovery | neutral |
| Hitbox out      | no      | no      | no      | yes    | yes    | no       | no       | no       | no       | no      |
| Movement locked | yes     | yes     | yes     | yes    | yes    | yes      | yes      | yes      | yes      | no      |

`move-start` is on frame 2 and `move-end` `completed` on frame 11. A move with `startup: 0` is
active in the state after the tick its command fires. A new move can start on tick `F + T`, the
tick the previous one ends; that is not a cancel, and a move that is not cancelled therefore
costs exactly `T` ticks.

An airborne move cut short by landing is the one exception: it is neutral from the landing tick
on. An airborne move shorter than the rest of the jump ends in the air with `completed`.

## Move selection (D3)

The stance is taken from the **start-of-tick** fighter: not grounded is `airborne`, else the
`crouching` flag decides between `crouching` and `standing`. The first move **in move-list
order** whose `command` is among the command ids fired for that player this tick and whose
`stance` equals that stance starts. The order of the command definitions does not matter, and
the command recogniser consumes nothing. That is the whole rule for a neutral fighter with an
empty buffer; Buffer and cancels below extends the set of commands (the buffered ones count as
fired) and lets a fighter in a move select among that move's cancel targets.

Consequences worth knowing:

- Pressing down plus a button from standing starts the standing move (the fighter is not
  crouching yet), and the lock then prevents the crouch.
- **Landing tick.** A fighter who is airborne at the start of tick L and lands during tick L
  still starts the airborne move: selection never looks ahead at movement. Phase 5 ends it in
  the same tick. Frame L carries, in order, `command`, `move-start`, `land`, `move-end`
  `landed`; the state after tick L is neutral and grounded; the lock covered tick L only, and an
  airborne lock changes nothing in movement, so the fighter's position is the same as without
  the move. Presentation sees a `move-start` / `move-end` pair with nothing between.
- **Motion finished on its last direction's tick.** A standing special whose button is pressed
  on the first forward tick of down, down-forward, forward starts nothing on that tick (the
  fighter is still crouching from the down-forward). With `buffer > 0` the command is buffered
  and the special starts on the next tick, once the fighter stands (ticket 0303). This holds
  even when the button also has a crouching normal: the special's crouch-motion command holds
  the tick, so the crouching normal does not start (ticket 0633, Buffer and cancels, case 1).

## Buffer and cancels (D11)

**Candidates.** On an unfrozen tick, after phase 3 has advanced or ended the fighter's move or
stun, the candidate commands are this tick's `command` events for that player plus the commands
in its `buffered` list. Then exactly one of three things happens:

1. **Neutral** (also when the move or stun just ended): the D3 rule over the candidates. The
   first move in move-list order whose `command` is a candidate, whose `stance` is the
   start-of-tick stance, whose `requires` holds (see Conditions) and whose `cost` the fighter
   can pay starts. **The hold** (ticket 0633): a move earlier in the list than that one **holds
   the tick**, and nothing starts, when its command is a candidate and a **crouch-motion
   command** (a command definition whose `motion` has a `down`, `down-forward` or `down-back`
   step), its `stance` and the start-of-tick stance are both grounded and differ, stance is its
   only reason not to start (its `requires` holds and its cost is payable), no move in the list
   with the same `command` has the fighter's stance, and `data.buffer` is above 0. The buffer then
   ages and records this tick's commands as on any tick where nothing starts, and the special
   starts on the first tick its stance fits, inside the buffer. So a standing special finished
   on a crouching step wins over the crouching normal its button also fires. Plain presses,
   chords and one-step motions without a down step (an overhead on `['forward']`) never hold.
   Selection learns the definitions from the optional `definitions` field of
   `updateCombatActions`' context (`step` passes `state.commands.definitions`); without it
   nothing holds, and `moveAvailability` never holds.
2. **Still in a move, on new move frame `k`:** take the move's `cancels` entries with
   `from ≤ k ≤ to` whose condition holds. The D3 rule runs over the candidates, restricted to
   the moves those entries name (`into`); move-list order still decides between several, and the
   stance must match as always. A target is open only through an entry whose `cost` plus the
   target's `cost` the fighter can pay; of several entries into it, the first in list order that
   is open is used. If one starts, that is a **cancel**. A grounded fighter in a move keeps
   `crouching` as it is, so a standing move never cancels into a crouching one, and a crouching
   move cancels into a standing one only after leaving the ground (a `motion` range with
   `vy > 0`) and landing while still in the move; the data schema rejects a cancel entry that
   could therefore never be taken (ticket 0600).
3. **Still stunned:** nothing can start, with one exception. In a `hitstun` or `blockstun` that
   goes on after this tick, the D3 rule runs over the candidates, restricted to the moves whose
   `fromStun` has an entry for that stun kind that is past its `after`, under its `limit` and
   whose `cost` plus the move's `cost` the fighter can pay (see Actions out of stun). A fighter
   whose data has no such move, and one in any other stun, starts nothing.

If a move starts, by 1, 2 or 3, the fighter's buffer is emptied and this tick's other commands are
not kept: one press gives at most one move, and a mash cannot queue two. Otherwise the buffer is
updated: every entry's `frames` goes down by 1 and an entry at 0 is removed; then each of this
tick's commands is recorded with `frames = data.buffer`, a new one at the end of the list and one
already there reset in place. This holds whatever the fighter is doing: in a move or stun, or
neutral with no move for the command in its stance (a punch late in a jump with no airborne
punch, a standing special pressed while still crouching), in which case the move can start on a
later tick when the stance fits.

On a **frozen** tick (hitstop) nobody can act: phase 3 records this tick's commands in the same
way and does nothing else, so entries do not age during hitstop.

**How long a command lasts.** A command recorded on tick C has `frames = B` after it and is a
candidate on the next `B` unfrozen ticks; after the last of them it is gone. So if the fighter
can first act on tick A, with only unfrozen ticks between:

| Command recognised on | Result                                                    |
| --------------------- | --------------------------------------------------------- |
| `A − B − 1`           | expired on tick `A − 1`; starts nothing                   |
| `A − B` … `A − 1`     | buffered; its move starts on tick `A` (`move-start` on A) |
| `A`                   | starts on tick `A` by the plain D3 rule; not buffered     |

With `buffer: 0` nothing is ever recorded. The same holds in move recovery, `hitstun`,
`blockstun` and `landing` stun. The jab's hitstun (free on tick 15) with `buffer: 3` and one kick on
tick 8 gives `buffered` `kick 3`, `kick 2`, `kick 1` after ticks 8, 9, 10 and `[]` from tick 11.

**Cancel conditions**, all about the current move instance:

| `on`     | Holds when                                                    | Hit | Blocked | Whiff |
| -------- | ------------------------------------------------------------- | --- | ------- | ----- |
| `hit`    | a group of `connected` is not in `blocked` (an unblocked hit) | yes | no      | no    |
| `block`  | `blocked` is not empty                                        | no  | yes     | no    |
| `either` | `connected` is not empty                                      | yes | yes     | no    |
| `always` | always                                                        | yes | yes     | yes   |

A multi-hit move with one group hit and another blocked satisfies `hit`, `block` and `either`.
Phase 6 writes `connected` and `blocked` at the end of the hit tick H and phase 3 reads them, so
a hit or block on tick H can be cancelled no earlier than the first unfrozen tick after it,
`U = H + hitstop + 1`.

**The cancel frame.** A cancel happens on the tick the old move would have shown move frame `k`
(`k` inside the window): the state after that tick shows frame 0 of the new move instead, with
`connected: []` and `blocked: []`, and the tick's events are `move-end` (old move, reason
`cancelled`) and then `move-start` (new move). The old move never shows frame `k`. A move
cannot be cancelled on the tick it starts, so a window's frame 0 is never used.

**The chain fixture** (`CHAIN_COMBAT_DATA`, `buffer: 5`): `light` (3 / 2 / 6) cancels into
`heavy` or `special` on `hit` on move frames 4..7; `heavy` (4 / 3 / 12) cancels into `special`
on `either` on move frames 5..9. `combatChainScript` against a standing fighter that does not
guard, light on frame 30:

| Tick | Input        | P1 after the tick | `buffered` | P2 after     | Events                                                                |
| ---- | ------------ | ----------------- | ---------- | ------------ | --------------------------------------------------------------------- |
| 30   | A1           | `light` 0         |            | neutral      | `move-start` light                                                    |
| 33   |              | `light` 3         |            | `hitstun` 12 | `hit` 30, `stun-start`; hitstop 3                                     |
| 34   | A3 (frozen)  | `light` 3         | `heavy` 5  | `hitstun` 12 | `command` heavy                                                       |
| 35   | (frozen)     | `light` 3         | `heavy` 5  | `hitstun` 12 |                                                                       |
| 36   | (frozen)     | `light` 3         | `heavy` 5  | `hitstun` 12 |                                                                       |
| 37   | (U)          | `heavy` 0         |            | `hitstun` 11 | `move-end` light `cancelled`, `move-start` heavy                      |
| 41   |              | `heavy` 4         |            | `hitstun` 16 | `hit` 70, `stun-start`; hitstop 5 (ticks 42..46)                      |
| 47   | down-forward | `heavy` 5         |            | `hitstun` 15 |                                                                       |
| 48   | forward + A2 | `special` 0       |            | `hitstun` 14 | `command` special, `move-end` heavy `cancelled`, `move-start` special |
| 54   |              | `special` 6       |            | `hitstun` 20 | `hit` 120, `stun-start`; hitstop 6 (ticks 55..60)                     |
| 81   |              | `special` 27      |            | neutral      | `stun-end`                                                            |
| 83   |              | neutral           |            | neutral      | `move-end` special `completed`                                        |

On tick 37 the light would have shown move frame 4, the first frame of its window; on tick 48
the heavy would have shown move frame 6. Player 2 is stunned on every tick from 33 to 80, so the
three hits are a true combo.

**The hitstop case.** The row for tick 34 is the general rule: a command recognised on any
frozen tick of the hitstop after a hit (34, 35 or 36 here) is in the buffer with full `frames`
on tick U, the first tick the hit can be cancelled on, and starts its move there, never
earlier. Because frozen ticks do not age the buffer, that works with any `buffer ≥ 1`; with
`buffer: 0` the command is lost. A blocked light does not open its `hit` window: the heavy
then waits in the buffer and, if the light ends within 5 unfrozen ticks, starts on that tick as
a new move, not as a cancel.

## Movement lock (D4)

`lockedFighters(slice)` is `[boolean, boolean]`: the action is a move, a throw or a stun. `step` computes
it after phase 3 and passes it to movement as `MovementContext.locked`; combat never writes the
`fighters` slice and movement never reads the `combat` slice. A locked grounded fighter does not
jump or walk, keeps `crouching` as it is and only decelerates by `groundFriction`. A locked
airborne fighter moves exactly as an unlocked one. A locked fighter keeps its facing, also when
the opponent crosses over. Walls, max separation and pushbox separation are unchanged.

`reactionMovement(slice, fighters)` is the other thing combat tells movement. It reads the
**start-of-tick** slice and fighters and returns `{ frozen, velocity, pushed }`, which `step`
spreads into the same `MovementContext`:

- `frozen`: `hitstop > 0`. Movement returns the fighters unchanged on a frozen tick.
- `velocity: [v | null, v | null]`: on an unfrozen tick, a stunned fighter's pending `velocity`
  in world space: `vx` multiplied by the **opponent's facing** (the attacker faces the defender,
  so that is away from the attacker, and the rule mirrors exactly), `vy` as stored. Movement
  applies it on this tick, and phase 3 of the same tick clears it in the slice.
- `pushed: [boolean, boolean]`: on an unfrozen tick, the fighter is in `hitstun` or `blockstun`
  with `frames > 0`, that is, on exactly the ticks its stun lasts. Movement uses it for the
  corner rule below. A fighter in `air`, `falling`, `down` or `wakeup` stun or `air-blockstun` is
  never `pushed`.

`moveMotion(slice, fighters)` is the third: the velocity a fighter's own move gives it on this
tick (see Move motion). `step` passes it in the same `MovementContext.velocity`; where a stun's
reaction velocity is also set for the fighter, the reaction velocity wins.

`throwPlacement(slice, fighters)` is the fourth: on a throw's last tick, the `x` the thrown
fighter is put at, from the start-of-tick slice and fighters (see Throws). `step` passes it as
`MovementContext.place`; movement sets that `x` before its walls, separation limit and pushboxes.

## Move motion (#321)

`moveMotion(slice, fighters)` reads the slice **after phase 3** (so a move that started, advanced,
completed or was cancelled on this tick is already what it is for this tick) and the
start-of-tick fighters. For a fighter in a move whose current `frame` lies in one of the move's
`motion` ranges it returns that range's velocity in world space, `{ vx: facing × vx, vy }`;
otherwise, and for both fighters during hitstop, `null`. Movement applies it in place of its
velocity rule on that tick: no input, friction or gravity, and the fighter moves by exactly that
velocity before walls, separation limit and pushboxes apply. Combat never writes positions.

- **Outside the ranges** the locked rules govern any leftover velocity: ground friction on the
  ground, gravity in the air. A lunge therefore slides on after its last motion frame; author a
  `vx: 0` range to stop it dead.
- **Leaving the ground.** A grounded fighter given `vy > 0` leaves the ground (no `jump` event)
  and lands through movement's usual landing (`land` event). A `standing` or `crouching` move is
  not ended by that landing; an `airborne` move still ends `landed`.
- **When it stops.** During hitstop the move does not advance and movement is frozen, so the
  remaining motion frames resume after it. A fighter hit during its motion frames is stunned:
  its move is over, and it gets the hit's reaction velocity instead. A move that completes or is
  cancelled has no motion after its last frame; a cancel target's own `motion` applies from its
  frame 0.
- **Corner.** The pushed-fighter corner transfer does not apply to motion: a lunge into a pinned
  opponent stops at pushbox contact. A locked fighter keeps its facing, so a lunge never turns.

The move set's lunge (`MOVE_SET_LUNGE`, `motion: [{ from: 1, to: 6, vx: 1000, vy: 0 }]`, default
movement parameters, friction 400), command on frame F, in open space facing right:

| Tick              | `F` | `F+1` … `F+6` | `F+7` | `F+8` | `F+9` … |
| ----------------- | --- | ------------- | ----- | ----- | ------- |
| Move frame        | 0   | 1 … 6         | 7     | 8     | 9 …     |
| `vx` after        | 0   | 1000          | 600   | 200   | 0       |
| `x` moved on tick | 0   | 1000 each     | 600   | 200   | 0       |

Facing left, every `vx` and step is negated. Against a wall or an opponent's pushbox, movement's
rules (walls, separation limit, pushboxes) cut the steps short.

## Events (D5)

```ts
{ type: 'move-start', frame, player, move }
{ type: 'move-end', frame, player, move, reason: 'completed' | 'landed' | 'interrupted' | 'cancelled' }
{ type: 'hit', frame, attacker, defender, move, damage, contact: { x, y }, counter?: true, projectile?: id }
{ type: 'block', frame, attacker, defender, move, damage, contact: { x, y }, projectile?: id }
{ type: 'stun-start', frame, player, kind: 'hitstun' | 'blockstun' | 'air-blockstun' | 'air' | 'landing' | 'falling' | 'down' | 'wakeup' | 'thrown' }
{ type: 'stun-end', frame, player }
{ type: 'combo', frame, attacker, defender, hits, damage }
{ type: 'combo-end', frame, attacker, defender, hits, damage }
{ type: 'throw', frame, attacker, defender, move }
{ type: 'throw-tech', frame, player }
{ type: 'bounce', frame, player, surface: 'wall' | 'ground' }
{ type: 'projectile-spawn', frame, player, id, move, x, y }
{ type: 'projectile-remove', frame, player, id, reason: 'hit' | 'block' | 'expired' | 'off-screen' | 'clash' }
{ type: 'state-change', frame, player, state, value }
{ type: 'resource-change', frame, player, resource, amount, value, cause: 'cost' | 'cancel-cost' | 'stun-cost' | 'hit' | 'block' | 'being-hit' | 'whiff', move? }
```

Frozen, stamped with the processed frame; `move` is the move id. `hit` fields: `attacker` and
`defender` are player indices (`0 | 1`, always different); `move` is the attacker's move id;
`damage` is the chosen hitbox's `damage` scaled by the attacker's combo `scaling` (equal to the
hitbox's `damage` without `scaling`; not the health actually lost, which is less at the clamp); `contact` is the integer centre of the chosen hitbox/hurtbox intersection (frozen), for
effects; `counter` is `true` on a counter-hit and absent otherwise (never `false`). `block`
replaces `hit` for a blocked hit and has the same fields but `counter`, with `damage` holding
the hitbox's `chip`. `move-end` `interrupted` is the move of a fighter that was hit;
`move-end` `cancelled` is a move replaced by one of its cancel targets, whose `move-start`
follows directly on the same tick.
`stun-start` is on the tick a stun state begins (the hit or block tick for `hitstun`,
`blockstun`, `air-blockstun`, `air`, `falling` and a `down` on hit, the landing tick for
`landing` and a `down` on landing, the tick phase 3 finds `down` at 0 for `wakeup`);
`stun-end` is on the tick the stun ends: control returns (the fighter is neutral and may start a
move on that same tick), or the fighter starts a move out of the stun (`fromStun`), whose
`move-start` follows. A hit on a fighter that is already stunned emits a new `stun-start` only, and an
`air` stun or `air-blockstun` turning into `landing`, `falling` turning into `down` and `down`
turning into `wakeup` emit no `stun-end`. `combo` is on each tick an attacker's
combo grew, once per attacker, with the new totals; `combo-end` directly follows the defender's
`stun-end` with the final totals, or, when the defender goes down, its `stun-start` `down`
(phase 5) or the attacker's `combo` (phase 6, a knockdown on hit). A one-hit combo emits both.
`throw` is the connect tick of a throw (phase 6) and `throw-tech` the tick it is broken, once
per breaking `player` (one event for a thrown fighter's break, one per fighter for two throws on
one tick); a throw's damage is a `hit` (see Throws). `bounce` is the tick a fighter rebounds
off `surface` (phase 5, see Counter-hits and bounces); it emits no `stun-start`. A projectile's
`hit` or `block` has the owner as `attacker`, its spawning move as `move` and its `id` as
`projectile` (absent on a strike's). `projectile-spawn` is the tick a move spawns projectile
`id` of owner `player` at `x`, `y`; `projectile-remove` the tick it is gone, with the `reason`
(see Projectiles). `state-change` is the tick `player`'s named state `state` (its id) changed,
with the new stored `value` (a counter's value, or a mode's index in its `values`); it is
emitted only when the stored value really changes (see Named state). `resource-change` is one
authored amount applied to `player`'s resource (see Resources), also when the clamp absorbs all
of it.

Order within a frame: `command` events; phase 3 by player, within a player `move-end` or
`stun-end`, then `move-start` (a cancel is `move-end` `cancelled`, then `move-start`; a move started out of a stun is `stun-end`, `combo-end` if the opponent had a combo, then `move-start`); movement events (`jump`, `land`, `wall-contact`); phase 5 by
player, `bounce`, or `move-end` `landed` or `stun-start` `landing`; the projectiles by player,
within a player `projectile-remove` (`expired`, `off-screen`) in list order and then its
`projectile-spawn`, then the clash's `projectile-remove`s (player 0's first); phase 6 every `hit`
or `block` by attacker, within an attacker by the data position of each group's first box active
on this frame and then its projectiles' in list order, and then per fighter that was hit or blocked, in player order, `move-end` `interrupted`
(if it was in a move) and `stun-start`, and then per attacker whose combo grew, in player order,
`combo` (and `combo-end` directly after it if its defender went `down`), and last the
`projectile-remove` (`hit`, `block`) of each projectile at 0 hits, by owner. Phase 3 puts `combo-end`
directly after the defender's `stun-end`, phase 5 directly after its `stun-start` `down`. So `land` precedes `move-end` `landed` and `stun-start`
`landing`, `land` or `wall-contact` precedes the `bounce` it causes (a fighter already at the
wall has no new `wall-contact`), a `hit` or `block` precedes the `move-end` and `stun-start` it causes, and player 0 precedes player 1 inside each
phase. Throws (see Throws): phase 3 puts a throw's release `move-end` and `stun-start` `down`
in player order with the rest, then a tech's `throw-tech`, `move-end` `interrupted` (the
thrower) and both `stun-start` `blockstun`, or a damage tick's `hit`, `combo`, `combo-end`; a
phase 6 that connects a throw emits only `throw`, `move-end` `interrupted` (a defender in a move)
and `stun-start` `thrown`, or, for two throws, both `throw-tech`, then per player `move-end`
`interrupted` and `stun-start` `blockstun`. Named state (see Named state): in phase 3 a player's
timer expiries (`state-change`, in data order) come before that player's other phase-3 events,
and each `onStart` change directly after its `move-start`, in effect order; phase 6 changes come
after every other phase-6 event (the `projectile-remove`s included), by attacker in player order,
then in the order of that attacker's `hit` and `block` events, then in effect order.
Resources (`resource-change`, see Resources): a phase-3 whiff gain directly after its
`move-end` `completed`, a start's costs directly after its `move-start` (before its `onStart`
changes), a throw's being-hit gain directly after its damage tick's `combo-end`; phase 5's whiff
gains after every other phase-5 event, in player order; phase 6's per fighter in player order,
after every `hit` and `block` and directly before that fighter's `move-end` `interrupted` and
`stun-start`.

## Hits (D8)

Phase 6, `updateCombatHits(slice, { frame, fighters, inputs })`, per attacker in player order, when the
attacker is in a move:

1. Take the attacker's active hitboxes and the defender's current hurtboxes from `combatBoxes`
   (world space, data order). A defender without hurtboxes on this frame cannot be hit.
2. For each hit group with a box active on this frame, in order of its first box, that is not in
   `action.connected`: the group hits if any of its boxes overlaps any hurtbox. Overlap is strict
   on both axes, the pushbox rule: `a.x < b.x + b.width && b.x < a.x + a.width`, and the same on
   `y`. Boxes that only touch do not overlap. The group's hit uses the first overlapping
   (hitbox, hurtbox) pair, hitboxes first, then hurtboxes, in data order: its hitbox gives
   `damage` and the pair's intersection gives `contact`.
3. `contact = { x: ⌊(l + r) / 2⌋, y: ⌊(b + t) / 2⌋ }` for the intersection `[l, r] × [b, t]`.

All hits of the tick are found from the same snapshot before any is applied, so a **trade**
(both fighters hit on one tick) applies both and does not depend on order. Then each defender's
`health` becomes `max(0, health − Σ damage)`, and each attacker's `connected` gains the groups
that hit (kept ascending). A group therefore hits at most once per move instance, several groups
can hit on one tick (one `hit` each), and restoring a state mid-move keeps the record. In free
play nothing else happens at `health` 0 and later hits still register; under match rules the
match flow knocks the fighter out (`knockOut`) and nothing connects any more. Every fighter that
took a hit then reacts (next section); an attacker that was itself hit on the same tick loses
its move, so its `connected` record goes with it.

**Mirror rule for `contact`.** Mirroring the arena maps `x → W − x` and an intersection
`[l, r]` to `[W − r, W − l]`, whose floored centre is `W − ⌈(l + r) / 2⌉`. So the mirrored
contact x is `W − x` when `l + r` is even and `W − x − 1` when it is odd; `y` is unchanged.

`TWO_HIT` (`startup 2, active 5, recovery 3`) connecting against a standing fighter 8000
sub-units away, command on frame F:

| Move frame | 0    | 1    | 2   | 3   | 4   | 5   | 6   | 7   | 8   | 9   |
| ---------- | ---- | ---- | --- | --- | --- | --- | --- | --- | --- | --- |
| Phase      | S    | S    | A   | A   | A   | A   | A   | R   | R   | R   |
| Hit group  | —    | —    | 0   | 0   | —   | 1   | 1   | —   | —   | —   |
| `hit`      |      |      | 40  |     |     | 60  |     |     |     |     |
| Defender   | 1000 | 1000 | 960 | 960 | 960 | 900 | 900 | 900 | 900 | 900 |

Without hitstop the `hit` events would be on ticks F + 2 and F + 5; with the fixture's hitstop
(2 on group 0) move frame 5 is reached two ticks later, on tick F + 7. On move frames 3 and 6
the groups still overlap but have already hit.

## Combos (D12)

A combo is per attacker, stored as `combo` on the attacker's slice entry. It lives while the
defender is in `hitstun`, `air`, `falling` or the `landing` recovery after `air`, and ends on the
tick the defender's stun ends (phase 3: `stun-end`, then `combo-end`, and `combo` becomes `null`)
or on the tick the defender goes `down` (see Knockdown and launchers); `refillOnComboEnd`
applies on that tick in both cases.

- **Hit numbering.** Every unblocked hit counts, in phase-6 event order (two groups on one tick
  are two hits). A hit on a defender with no live combo is hit 1 of a new one. A blocked hit
  never counts: a defender can only block while neutral or in blockstun, so the combo has
  already ended, and the next unblocked hit is hit 1 again.
- **Scaling.** Hit number `n` uses entry `min(n, length) − 1` of the attacker's `scaling` (the
  last entry repeats): `max(1, scaleRatio(damage, percent, 100))`, truncating, and 0 for a
  0-damage hitbox. Without `scaling` every hit deals the hitbox's `damage`. Health loss, the
  `hit` event's `damage` and the combo total all use the scaled value (before the health clamp).
  Chip is never scaled.
- **Juggle limit.** An air hit is an unblocked hit on a defender airborne at the end of the tick
  (`airHits` counts them). Once the attacker's combo has `maxAirHits` air hits, its hitboxes do
  not test the airborne defender at all: no event, no damage, no hitstop, and the group stays out
  of `connected`. The check runs hit by hit in event order, so with `maxAirHits − 1` air hits and
  two groups overlapping on one tick the first hits and the second does not, which does not undo
  the first's hit, hitstop or reaction. A grounded defender (landing recovery or later) is hit
  again, and the combo continues.

The chain fixture (`CHAIN_COMBAT_DATA`, no `scaling`) through `step`, from
`packages/simulation/tests/combo.test.ts`; with `scaling: [100, 50, 10]` its hits deal 30, 35
and 12 instead (77 in total):

| Tick | Events after the tick's other events | `combo` after the tick |
| ---- | ------------------------------------ | ---------------------- |
| 33   | `combo` 1 hit, 30                    | `{ 1, 30, 0 }`         |
| 41   | `combo` 2 hits, 100                  | `{ 2, 100, 0 }`        |
| 54   | `combo` 3 hits, 220                  | `{ 3, 220, 0 }`        |
| 81   | `stun-end` P2, `combo-end` 3, 220    | `null`                 |

## Hit reactions (D9)

A fighter that takes one or more hits on tick H reacts to the **first** of them in event order;
that hit's hitbox (the one that also gives `damage`) supplies `hitstun`, `pushback` and `launch`.
Both fighters' `hitstop` becomes the **largest** `hitstop` among all hits of the tick, so a trade
freezes both for the longer one. In the state after tick H:

- the defender's action is a stun. If it was in a move (startup, active or recovery alike), the
  move ends first: `move-end` `interrupted`, then `stun-start`;
- grounded at the end of tick H: `{ stun: 'hitstun', frames: hitstun, velocity: { vx: pushback,
vy: 0 } }`; airborne: `{ stun: 'air', frames: 0, velocity: launch }` (a hitbox with
  `launchGrounded` or `knockdown` changes this: see Knockdown and launchers);
- nothing has moved yet: the velocity is pending.

A hit on a fighter that is already stunned (any kind) does the same again: the reaction restarts
from the new hitbox. A trade stuns both fighters.

### Hitstop

Ticks `H + 1 .. H + hitstop` are frozen. On a frozen tick input history and command recognition
run as usual, so `command` events still fire on the tick the button is pressed, but no action
counter advances, no move starts or ends, movement returns both fighters unchanged (`x`, `y`,
`vx`, `vy`, everything), no landing is processed and no hit is tested. A command recognised
during hitstop is recorded in the fighter's buffer if its data has one (Buffer and cancels) and
is lost otherwise. `U = H + hitstop + 1` is the first unfrozen tick.

### Hitstun and frame advantage

Stun counts unfrozen ticks only. On each unfrozen tick, phase 3 ends a `hitstun` whose `frames`
is 0, else lowers `frames` by 1. So the defender is stunned on ticks `U .. U + hitstun − 1`
(walk, jump, crouch and attack inputs do nothing; its `vx` only decays by ground friction) and
on tick `U + hitstun` it is neutral (`stun-end`), handled like a move that just ended: move
selection runs on that tick, and movement obeys its input again.

The jab fixture (`T = 9`, hit on move frame `k = 3`, `hitstop 3`, `hitstun 8`, `pushback 1000`)
against a standing fighter with ground friction 400, command on frame 0:

| Tick                | 3 (H)               | 4   | 5   | 6   | 7 (U) | 8   | 9   | 10  | 11  | 12         | 13  | 14  | 15         |
| ------------------- | ------------------- | --- | --- | --- | ----- | --- | --- | --- | --- | ---------- | --- | --- | ---------- |
| Frozen              | no                  | yes | yes | yes | no    | no  | no  | no  | no  | no         | no  | no  | no         |
| `hitstop` after     | 3                   | 2   | 1   | 0   | 0     | 0   | 0   | 0   | 0   | 0          | 0   | 0   | 0          |
| Attacker move frame | 3                   | 3   | 3   | 3   | 4     | 5   | 6   | 7   | 8   | — (free)   | —   | —   | —          |
| Defender `frames`   | 8                   | 8   | 8   | 8   | 7     | 6   | 5   | 4   | 3   | 2          | 1   | 0   | — (free)   |
| Defender `vx`       | 0                   | 0   | 0   | 0   | 1000  | 600 | 200 | 0   | 0   | 0          | 0   | 0   | 0          |
| Events              | `hit`, `stun-start` |     |     |     |       |     |     |     |     | `move-end` |     |     | `stun-end` |

From the table: the attacker's move frame is `k` until `U` and `k + 1 + j` on tick `U + j`, so
its move ends, and it can act, on tick `U + (T − 1 − k)`. The defender can act on tick
`U + hitstun`. **Frame advantage** is the first tick the defender can act minus the first tick
the attacker can act:

```
advantage = hitstun − (T − 1 − k)
```

Positive means the attacker acts first. Hitstop is not in it, because both fighters freeze for
the same ticks. Jab above: `8 − (9 − 1 − 3) = +3` (ticks 15 and 12). The fixtures give flick
hitting on its first frame `3 − (5 − 1 − 0) = −1` and two-hit's second hit
`12 − (10 − 1 − 5) = +8`. The formula counts a move that runs to its end; one cut short by
landing frees the attacker earlier.

### Pushback and the corner

On tick `U` movement gets the defender's pending velocity, `vx = pushback` away from the attacker
(the attacker's facing decides the direction), and moves the defender by the full `pushback` on
that tick. From the next tick the defender, being locked and grounded, decelerates by its own
`groundFriction` `f`, so with `v = pushback` it travels

```
distance = v + (v − f) + (v − 2f) + …   (terms above 0 only)
```

for example `1000 + 600 + 200 = 1800` for the jab and `400` for the flick at friction 400.
Mid-screen the defender's `x` changes by exactly that distance and the attacker's does not. If
the hitstun ends before the slide does, the fighter is neutral with the `vx` it has left and
movement's normal rules take over.

**Corner.** On every tick of the defender's hitstun (`pushed`), whatever part of its step the
wall clamp removes moves the attacker the same distance the other way, and the wall does not
stop the defender's `vx`, so the sequence above keeps running while it is pinned. The defender's
displacement plus the attacker's (both away from each other) therefore equals `distance`, and a
defender pinned at the wall leaves all of it to the attacker. The jab against a defender 500
from the wall: the defender moves 500, the attacker `500 + 600 + 200 = 1300`. The attacker is
moved in position only (its `vx` is untouched), is itself stopped by its own wall, and the
transfer happens inside movement's wall rule, before max separation and pushbox separation,
which then apply as usual (a `maxSeparation` limit can therefore take the transfer back). The
exact rule is in the `movement` README.

### Air hits and landing recovery

An airborne defender enters `air` stun. On tick `U` movement sets its velocity to `launch`
(`vx` away from the attacker) and moves it by that, without gravity on that tick; from the next
tick it falls under its normal gravity with `vx` kept. It keeps its airborne default hurtboxes,
so it can be hit again while falling, which restarts the reaction (new hitstop, new launch). On
the tick it lands (`land`), phase 5 puts it in `landing` stun for `LANDING_RECOVERY = 6` frames
(`stun-start` `landing`): the six ticks after the landing tick are without control, and on the
seventh it is neutral (`stun-end`). A fighter hit during landing recovery is grounded, so that
is a new `hitstun`.

The jab hitting a fighter that jumped on the same frame (default movement parameters: jump
velocity 1950, gravity 100; launch `{ vx: 300, vy: 800 }`), defender's values after each tick:

| Tick   | 3 (H)                     | 4–6   | 7 (U) | 8     | …   | 14, 15 | …   | 29    | 30                             | 31–36 | 37         |
| ------ | ------------------------- | ----- | ----- | ----- | --- | ------ | --- | ----- | ------------------------------ | ----- | ---------- |
| `y`    | 7200                      | 7200  | 8000  | 8700  |     | 10800  |     | 300   | 0                              | 0     | 0          |
| `vy`   | 1650                      | 1650  | 800   | 700   |     | 100, 0 |     | −1400 | 0                              | 0     | 0          |
| Action | `air`                     | `air` | `air` | `air` |     | `air`  |     | `air` | `landing` 6                    | 5 … 0 | neutral    |
| Events | `hit`, `stun-start` `air` |       |       |       |     |        |     |       | `land`, `stun-start` `landing` |       | `stun-end` |

## Blocking (D10)

A hit found as above is **blocked** when, on the hit tick, the defender

1. is **grounded** (end-of-tick fighter; for an airborne defender see Air blocking),
2. is **neutral or in `blockstun`** (the slice after phase 5; in a move, in any phase, or in
   `hitstun`, `air` or `landing` stun it cannot block), and
3. **holds back**: this tick's raw input frame of the defender has the back bit set and the
   forward bit clear. **Back is away from the attacker**: the direction from the attacker's `x`
   towards the defender's `x` (end of tick), not away from the defender's facing. If both `x`
   are equal, back is away from the defender's facing.

and its **guard height**, the defender's end-of-tick `crouching` flag (the same flag that picks
its hurtboxes), stops the hitbox's `level`:

| `level`         | Standing guard (back) | Crouching guard (down-back) | Not holding back |
| --------------- | --------------------- | --------------------------- | ---------------- |
| `high` overhead | block                 | **hit**                     | hit              |
| `mid`           | block                 | block                       | hit              |
| `low`           | **hit**               | block                       | hit              |

**Cross-up.** A grounded neutral fighter turns to face its opponent in movement on the same
tick, but a fighter in blockstun is locked and keeps its facing, so an attacker that crosses
over then is behind it. Because back is measured from the attacker's position, the defender
blocks a cross-up by holding away from the attacker, which is towards its own facing; holding
its usual back (away from its facing) gets hit.

A blocked hit emits `block` instead of `hit` (same fields, `damage` = `chip`), takes `chip` off
the defender's health (clamped at 0), still enters the attacker's `connected` record and still
sets both fighters' `hitstop`. The defender cannot have been in a move, so there is no
`move-end`; its action becomes

```
{ kind: 'stun', stun: 'blockstun', frames: blockstun, velocity: { vx: blockPushback, vy: 0 } }
```

with `stun-start` `blockstun`. Blockstun counts unfrozen ticks, locks movement, applies its
velocity on tick `U` and is `pushed` (the corner rule) exactly like `hitstun`, so `stun-end` is
on tick `U + blockstun`. A defender in blockstun that still holds back blocks the next hit too
(a multi-hit move is blocked group by group); the new block restarts the blockstun.

**Several hits on one tick.** Each is blocked or not on its own `level` against the same
guard. If any is unblocked, the defender takes the hit reaction (Hit reactions) of the first
unblocked one; otherwise the blockstun of the first block. Health loses Σ `damage` of the hits
plus Σ `chip` of the blocks; the hitstop is the largest of all of them.

**Block advantage** is, as for hits, the first tick the defender can act minus the first tick
the attacker can, for a move of `T` frames blocked on move frame `k`:

```
block advantage = blockstun − (T − 1 − k)
```

Measured in `packages/simulation/tests/blocking.test.ts` for the fixtures:

| Move              | `blockstun` | `T` | `k` | Block advantage |
| ----------------- | ----------- | --- | --- | --------------- |
| jab               | 4           | 9   | 3   | −1              |
| flick             | 2           | 5   | 0   | −2              |
| two-hit (group 1) | 6           | 10  | 5   | +2              |
| sweep             | 6           | 16  | 5   | −4              |

**Block pushback** works as pushback: `distance = v + (v − f) + …` for `v = blockPushback`, all
of it the defender's mid-screen (the sweep's 1000 at friction 400: `1000 + 600 + 200`), while in
the corner the wall's share moves the attacker instead (a defender pinned at the wall leaves all
of the jab's `800 + 400` to the attacker).

**Limits.** A defender that holds back while neutral walks backwards on that tick, as movement
always does, unless the attacker's move has a `proximity` box that reaches it (see Proximity
guard): against a move without one, a standing guard in open space can walk out of range.
Crouching fighters do not walk. Guard height cannot change during blockstun (a locked fighter
keeps `crouching`). A fighter blocks in the air only with `airBlock` in its data (see Air
blocking). Guard break and parries do not exist.

## Proximity guard (#325)

A fighter holding back near an attack that is starting or active guards instead of walking away.
`updateProximityGuard(slice, { fighters, inputs })` runs in `step` between phase 3 and phase 4,
on the slice **after phase 3** (a move that started on this tick counts, at its frame 0) and the
**start-of-tick** fighters. A fighter is **guarding** on a tick when all of these hold:

1. it is **grounded** and **neutral** (not in a move, not stunned);
2. the opponent is in a move with a `proximity` box and that move's frame is in
   `0..startup + active − 1` (startup and active; never recovery);
3. the box, placed like a hitbox (from the opponent's origin, mirrored by its facing), **strictly
   overlaps** one of the fighter's hurtboxes (the `combatBoxes` rectangles: boxes that only
   touch do not overlap);
4. this tick's raw input **holds back** by the Blocking rule (the bit away from the opponent's
   `x`, away from the fighter's own facing on equal `x`, and not the forward bit);
5. the **up** bit is not held.

The result is the `guarding` flag in the slice (`true`, or absent), which presentation reads for
the guard pose. `step` passes it to movement as `MovementContext.guarding`: a guarding fighter
does not walk, so its `vx` only decelerates by `groundFriction`, exactly as with no horizontal
input. Nothing is zeroed: a fighter that was walking back slides until friction stops it.
Everything else is unchanged. Up-back fails rule 5, so the fighter jumps back as always and is
not flagged on that tick; down-back crouches (and is flagged); forward walks forward; without
back there is no guard. The guard itself blocks nothing: a hit that arrives is blocked or not by
the Blocking rules, which a fighter standing still and holding back satisfies. A fighter that
enters a stun loses the flag, and during hitstop the flags stay as they are.

The move set's overhead (`proximity: { x: 0, y: 0, width: 16000, height: 17500 }`, 12 startup,
3 active), command on frame F, against a standing fighter 15000 in front of it (hurtbox 2000
either side of its origin, so inside the box below 18000 and outside the hitbox) holding back,
default movement parameters:

| Tick               | `F` … `F+14`    | `F+15`   | `F+16`   |
| ------------------ | --------------- | -------- | -------- |
| Move frame         | 0 … 14          | 15       | 16       |
| Phase              | startup, active | recovery | recovery |
| Box projects       | yes             | no       | no       |
| `guarding`         | `true`          | absent   | absent   |
| Defender `x` moved | 0               | 400      | 400      |

At 17999 apart the fighter guards on tick `F`; at 18000 the boxes only touch and it walks back 400. With `groundFriction` 150 and a `vx` of 400 from walking back, guarding gives `vx` 250, 100,
0 on the first three ticks (moving 350 in all).

## Air blocking (#325)

Air blocking is a rule switch in the **defender's** data: `airBlock: true`. Without it (the
default) an airborne fighter is always hit. With it, a hit is **blocked** when, on the hit tick,
the defender

1. is **airborne** (end-of-tick fighter),
2. is **neutral or in `air-blockstun`** (in a move, or in `air` stun, it cannot block),
3. **holds back** by the Blocking rule, and
4. the attacker's move is not flagged `airUnblockable`.

There is no guard height in the air: every `level` is blocked. The block is the block of
Blocking (`block` event with `damage` = `chip`, chip off the health, `connected` and `blocked`
on the attacker, hitstop for both, no combo), and the defender's action becomes

```
{ kind: 'stun', stun: 'air-blockstun', frames: blockstun, velocity: { vx: blockPushback, vy: 0 } }
```

with `stun-start` `air-blockstun`. It counts unfrozen ticks and locks like `blockstun`. On tick
`U` movement sets the fighter's velocity to the block pushback away from the attacker with `vy`
0; from the next tick gravity acts again, and `vx` is kept until landing (there is no friction
in the air). Like `air` stun and unlike grounded `blockstun`, it is **not `pushed`**: at a wall
the defender is clamped and loses its `vx`, and the attacker does not move. A defender that
still holds back blocks the next hit too, which restarts the air blockstun.

It ends in one of two ways. Still airborne when it runs out, the fighter is neutral on tick
`U + blockstun` (`stun-end`) and falls with control. Landing first, phase 5 of the landing tick
puts it in `landing` stun for `LANDING_RECOVERY` frames (`stun-start` `landing`, no `stun-end`
in between), exactly as after an air hit: air-blocking low to the ground costs the landing
recovery.

The move set's heavy (hitstop 5, blockstun 10, block pushback 600, chip 5) pressed on frame 0
against a fighter with `airBlock` falling from 8000 with no velocity and holding back, defender's
values after each tick (default movement parameters, gravity 100):

| Tick   | 4 (H)                                 | 5–9  | 10 (U) | 11   | …   | 19   | 20         | 21      |
| ------ | ------------------------------------- | ---- | ------ | ---- | --- | ---- | ---------- | ------- |
| `y`    | 6500                                  | 6500 | 6500   | 6400 |     | 2000 | 1000       | 0       |
| `vx`   | 0                                     | 0    | 600    | 600  |     | 600  | 600        | 600     |
| Health | 995                                   | 995  | 995    | 995  |     | 995  | 995        | 995     |
| Action | `air-blockstun` 10                    | 10   | 9      | 8    |     | 0    | neutral    | neutral |
| Events | `block`, `stun-start` `air-blockstun` |      |        |      |     |      | `stun-end` | `land`  |

The same from 4000 up, so it lands inside the blockstun:

| Tick   | 4 (H)                                 | 10 (U) | …   | 16  | 17                             | 18–23 | 24         |
| ------ | ------------------------------------- | ------ | --- | --- | ------------------------------ | ----- | ---------- |
| `y`    | 2500                                  | 2500   |     | 400 | 0                              | 0     | 0          |
| Action | `air-blockstun` 10                    | 9      |     | 3   | `landing` 6                    | 5 … 0 | neutral    |
| Events | `block`, `stun-start` `air-blockstun` |        |     |     | `land`, `stun-start` `landing` |       | `stun-end` |

The move set's overhead is `airUnblockable`: against the same fighter in the air it is a `hit`
(`air` stun), while on the ground it is blocked as any `high`.

## Knockdown and launchers (#322)

Two optional hitbox fields take a defender off its feet; without them every hit reacts as in Hit
reactions.

**Launching a grounded defender.** A hitbox with `launchGrounded: true` gives an unblocked,
grounded defender its `launch` (which must have `vy` > 0) instead of `hitstun` and `pushback`:
the defender enters `air` stun (or `falling`, below) exactly as if it had been hit in the air,
and on tick `U` movement's usual rule lifts it off the ground (no `jump` event). The launching
hit is a **ground hit**: it does not count in the combo's `airHits`; later hits on the airborne
defender are air hits and the juggle limit applies to them.

**Knockdown.** `knockdown: { on, frames }` gives the length of the `down` stun:

| Unblocked hit on                           | `on: 'hit'`                               | `on: 'landing'`                           |
| ------------------------------------------ | ----------------------------------------- | ----------------------------------------- |
| a grounded defender                        | `down` for `frames` on the hit tick       | plain `hitstun`                           |
| a grounded defender, with `launchGrounded` | `falling`: `down` for `frames` on landing | `falling`: `down` for `frames` on landing |
| an airborne defender                       | `falling`: `down` for `frames` on landing | `falling`: `down` for `frames` on landing |

Soft and hard knockdowns are a short and a long `frames`. A blocked hit never launches or knocks
down: it is the block of Blocking.

**The three stuns.** All three lock the fighter, keep a buffer, and start with `stun-start`:

- `falling` is the `air` stun with a knockdown pending (`down` holds the length): same airborne
  hurtboxes, so it can be juggled, `frames` 0, ends only by landing. On the landing tick phase 5
  puts it in `down` with `frames = down` (`land`, `stun-start` `down`, no `landing` recovery,
  no `stun-end`). A re-hit restarts the reaction from the new hitbox, as always: a hitbox with
  a `knockdown` keeps it `falling` (with the new length), one without turns it into plain `air`,
  which lands into `landing` recovery.
- `down`: grounded, `frames` counts unfrozen ticks like `hitstun`. Entered on the hit tick (a
  knockdown `on: 'hit'`: `frames = knockdown.frames`, pending velocity `{ vx: pushback, vy: 0 }`,
  `hitstun` unused) or on the landing tick of `falling` (no pending velocity). It is not `pushed`
  (no corner transfer). The tick phase 3 finds it at 0 is the first tick of `wakeup`.
- `wakeup`: exactly `WAKE_UP_FRAMES = 12` ticks, entered with `frames = WAKE_UP_FRAMES − 1`
  (`stun-start` `wakeup`, no `stun-end` before it). Control returns `WAKE_UP_FRAMES` ticks later,
  with `stun-end`, the tick it counts as free in frame advantage.

**Nothing hits a downed fighter.** In `down` and `wakeup` the fighter has no hurtboxes
(`combatBoxes` returns none), so no hit, block or throw can reach it from the tick it goes down
until the tick control returns. It keeps its pushbox, so an attacker cannot walk through it. A
multi-hit move whose first group knocks down therefore whiffs its later groups. There is no
"hits a downed fighter" (OTG) flag.

**Reversal.** On the `stun-end` tick the fighter is neutral with its normal hurtboxes: it can
block (holding back), and move selection runs on that tick by the usual buffer rule. With first
actionable tick `A` and `buffer` `B`, a command recognised on `A − B − 1` starts nothing, one on
`A − B … A − 1` or on `A` starts its move on `A` (hitstop does not age the buffer), and
move-list order picks among several. The stance is the start-of-tick stance: a fighter knocked
down while crouching keeps its locked `crouching` flag and reverses with a crouching move.

**Combos.** The combo stays live through `air`, `falling` and the juggle and ends on the tick the
defender goes `down`: `combo-end` with the final totals directly after `stun-start` `down` (phase
5, on landing) or directly after that tick's `combo` (phase 6, a knockdown on hit, so a sweep
emits `combo` and `combo-end` on its hit tick). `combo` is `null` after that tick and a defender
with `refillOnComboEnd` is back at `maxHealth` on it. The later wake-up `stun-end` has no
`combo-end`. Scaling and `maxAirHits` are unchanged.

**Timing.** For a knockdown on hit on tick `H` (move frame `k` of a `T`-frame move, first
unfrozen tick `U = H + hitstop + 1`) with `K = knockdown.frames` and `W = WAKE_UP_FRAMES`: down
on `H .. U + K − 1` (`frames` 0 on `U + K − 1`), wake-up on `U + K .. U + K + W − 1`, control on
`U + K + W`. The attacker can act on `U + (T − 1 − k)`, so

```
knockdown advantage = K + W − (T − 1 − k)
```

For a `falling` fighter that lands on tick `L`: down on `L .. L + K`, wake-up from `L + K + 1`,
control on `L + K + 1 + W`.

The move set's sweep (`MOVE_SET_SWEEP`: 6 / 3 / 18, `T` 27, hitstop 4, `knockdown: { on: 'hit',
frames: 30 }`) pressed on frame 1 after crouching on 0, hitting a standing defender on its move
frame `k = 6` (`packages/simulation/tests/knockdown.test.ts`):

| Tick                | 7 (H)                                            | 8–11 | 12 (U) | …   | 32         | …   | 41  | 42                    | …   | 53  | 54         |
| ------------------- | ------------------------------------------------ | ---- | ------ | --- | ---------- | --- | --- | --------------------- | --- | --- | ---------- |
| Attacker move frame | 6                                                | 6    | 7      |     | neutral    |     |     |                       |     |     |            |
| Defender            | `down` 30                                        | 30   | 29     |     | 9          |     | 0   | `wakeup` 11           |     | 0   | neutral    |
| Events              | `hit`, `stun-start` `down`, `combo`, `combo-end` |      |        |     | `move-end` |     |     | `stun-start` `wakeup` |     |     | `stun-end` |

Knockdown advantage `30 + 12 − (27 − 1 − 6) = +22` (ticks 54 and 32).

The move set's launcher (`MOVE_SET_LAUNCHER`: 6 / 3 / 14, `T` 23, hitstop 5, `launchGrounded`,
`launch: { vx: 150, vy: 1800 }`, `knockdown: { on: 'landing', frames: 12 }`) pressed on frame 0
against a standing defender 7000 away with its back to the right wall (default movement
parameters):

| Tick     | 6 (H)                                  | 7–11      | 12 (U)    | …   | 28         | …   | 48 (L)                                   | 60  | 61                    | 73         |
| -------- | -------------------------------------- | --------- | --------- | --- | ---------- | --- | ---------------------------------------- | --- | --------------------- | ---------- |
| Defender | `falling` (down 12)                    | `falling` | `falling` |     | `falling`  |     | `down` 12                                | 0   | `wakeup` 11           | neutral    |
| `y`      | 0                                      | 0         | 1800      |     | 17000      |     | 0                                        | 0   | 0                     | 0          |
| Events   | `hit`, `stun-start` `falling`, `combo` |           |           |     | `move-end` |     | `land`, `stun-start` `down`, `combo-end` |     | `stun-start` `wakeup` | `stun-end` |

Control on `L + 12 + 1 + 12 = 73`; the attacker was free on 28, so the advantage is +45.

## Throws (#323)

A move with `throw` data (see Data) is a throw: an unblockable close-range attack that beats
blocking. It runs like any move (startup, active, recovery, the lock, `move-start`), but instead
of hitboxes it has one **throw box**, exposed on its active frames (`combatBoxes` `throw`) and,
when it connects, on the connect tick (sequence frame 0 of the `throw` action: the box that
connected, which overlaps no hurtbox any more because the defender is `thrown`). If
the box connects, both fighters are locked in a paired sequence; if not, the move whiffs and ends
`completed` after its `T` frames like any other.

**Throwable.** Phase 6, on the end-of-tick fighters, before any hit is applied: a throw connects
when its move is on an active frame, its throw box strictly overlaps one of the defender's
hurtboxes (the hitbox overlap rule), and the defender is all of

- grounded (no air throws);
- neutral or in a move, in any phase (a move it is in ends `move-end` `interrupted`);
- not stunned, in any kind (`hitstun`, `blockstun`, `landing`, …; `down`, `wakeup` and `thrown`
  also have no hurtboxes);
- without throw protection (`throwProtected` absent).

Holding back does not matter: there is no `block` of a throw and no guard level. A move whose
hurtbox override removes every hurtbox is therefore throw-invulnerable on those frames too.

**Throw protection.** Every `stun-end` of a fighter (the end of `hitstun`, `blockstun`,
`landing`, a tech's recovery, and the wake-up's `stun-end`) gives it `data.throwProtection`
ticks of protection: it cannot be thrown on the `stun-end` tick `E` through `E +
throwProtection − 1` and can again on `E + throwProtection`. The counter counts unfrozen ticks
(phase 3) and is absent at 0. One length covers every case; a separate wake-up length is not
built.

**Strike versus throw.** The strike wins: a throw does not connect if its thrower takes a hit on
the same tick; the thrower reacts to the hit as usual (`hit`, `move-end` `interrupted`,
`stun-start`). A throw move has no hitboxes, so a throw and a hit never both land on one tick.
**Two throws** that connect on the same tick tech each other (below), and the result is the
player-swapped mirror of itself.

**The paired sequence.** On the connect tick `H`: `throw`, then (a defender in a move) `move-end`
`interrupted` and `stun-start` `thrown`. The attacker's action becomes `{ kind: 'throw', move,
frame: 0 }`, the defender's `{ kind: 'stun', stun: 'thrown', frames: 0, velocity: null }` (no
hurtboxes, its `guarding` flag cleared), with `untechable: true` when the defender's action as
phase 6 sees it is a move on a recovery frame (`movePhase`, the reading the counter-hit rule
uses: a blocked, hit or whiffed move, a whiffed throw move included; a move cancelled into on
this tick counts as that move). There is no hitstop. Each later tick phase 3 advances the
sequence frame; both fighters stay locked and only decelerate, and neither selects a move (their
commands are buffered as for any stunned fighter).

- On `H + damageFrame` the throw deals `damage` as a `hit` (`attacker`, `defender`, `move`,
  `damage` scaled as hit 1 of the attacker's `scaling`, `contact` the defender's origin at the
  start of the tick) and counts as a **one-hit combo that ends on that tick**: `combo` then
  `combo-end` with `hits: 1`; `combo` stays `null` and a defender with `refillOnComboEnd` is back
  at `maxHealth` on that tick. This matches the sweep. There is no combo continuation after a
  throw (no OTG) and no per-throw scaling option; throws are not blockable and scale like any
  first hit.
- On the release tick `H + frames` the attacker is neutral (`move-end` `completed`; it may start
  a move on that tick) and the defender goes `down` for `knockdown` frames (`stun-start` `down`,
  no pending velocity), then wakes up as in Knockdown and launchers. Movement puts the defender
  at `attacker.x + facing × x` (start-of-tick attacker, `throwPlacement`) before the walls, the
  separation limit and pushboxes, so a forward throw (`x` > 0) lands it in front and a back throw
  (`x` < 0) behind. In a corner movement's rules decide: a back throw with the attacker's back to
  the wall places the defender past the wall, the clamp puts it on the attacker's `x`, and the
  pushbox rule (left by start-of-tick `x` on a tie) pushes it out in front again. The attacker,
  neutral again, turns to face a defender behind it; the downed defender keeps its old facing
  until control returns (a locked fighter does not turn), which is cosmetic.

**Tech.** A throw is broken on tick `T` in one of two ways:

- the thrown fighter's command for one of its own throw moves fires (this tick's `command`
  events only, not the buffer) on a tick `H + 1 .. H + tech.window`, which is phase 3 of that
  tick; several of its throw commands on one tick (back + A5 fires both `throw` and
  `back-throw`) are one tech. Not when its stun is `untechable` (#692, ADR 0010): a fighter
  grabbed in its move's recovery cannot tech, so a throw is a real punish of a blocked or whiffed
  move. Grabbed in its move's startup or active frames, or while not in a move (neutral; the
  tick its move ends counts as neutral), it techs;
- two throws connect on the same tick (phase 6).

The result on `T`: `throw-tech` (the breaker's `player`; one per fighter for two throws), then per
fighter in player order `move-end` `interrupted` (for the thrower, or both connecting moves) and
`stun-start` `blockstun`: each fighter gets the grounded blockstun `{ stun: 'blockstun', frames:
tech.recovery, velocity: { vx: tech.pushback, vy: 0 } }` with `tech` from the opponent's throw
(for a thrown fighter's break, the thrower's for the breaker and the breaker's first fired throw
move in move-list order for the thrower). Nothing new in movement: `reactionMovement` hands the
velocity over on `T + 1` (away from the opponent) and sets `pushed` while the blockstun lasts, so
the corner transfer applies; from `T + 2` the fighters decelerate by ground friction. With no
hitstop the `stun-end`s are on `T + 1 + tech.recovery` (the blockstun rule), and they grant throw
protection. No damage is dealt. Presentation tells a tech from a block by the `throw-tech` event.

The tech command still enters the defender's buffer (a stunned fighter buffers its commands), and
the buffer is not changed for throws. Keep `tech.recovery` above `data.buffer` (the move set: 12
and 5) so that entry expires before the `stun-end` and cannot start a throw; with a shorter
recovery it can.

**Back throw input.** The move set's back throw is its own command, `BACK_THROW` (`motion:
['back']`, A5 press, `maxFrames: 1`): it reads only the press frame, so it fires iff the
facing-relative direction on that frame is exactly `back` (down-back + A5 is a forward throw).
A5 also fires `throw`, so `MOVE_SET_BACK_THROW` comes before `MOVE_SET_THROW` in the move list
and wins (Move selection).

**Timing.** The move set's throws (`MOVE_SET_THROW` and `MOVE_SET_BACK_THROW`: 3 / 2 / 20, `T`
25, `frames` 40, `damageFrame` 20, `damage` 90, `x` ±8000, `knockdown` 30, `tech: { window: 8,
recovery: 12, pushback: 800 }`, `throwProtection` 6) pressed on frame 0 against a standing
defender 7000 away (`packages/simulation/tests/throw.test.ts`):

| Tick     | 3 (H)                          | 4 … 22   | 23 (H + 20)                 | 24 … 42  | 43 (H + 40)                     | 74                    | 86         |
| -------- | ------------------------------ | -------- | --------------------------- | -------- | ------------------------------- | --------------------- | ---------- |
| Attacker | `throw` 0                      | 1 … 19   | 20                          | 21 … 39  | neutral                         |                       |            |
| Defender | `thrown`                       | `thrown` | `thrown`, health 910        | `thrown` | `down` 30, at `x` ± 8000        | `wakeup` 11           | neutral    |
| Events   | `throw`, `stun-start` `thrown` |          | `hit`, `combo`, `combo-end` |          | `move-end`, `stun-start` `down` | `stun-start` `wakeup` | `stun-end` |

The attacker is free on 43 and the defender on 86: +43. A whiff (the defender 8000 or more away)
ends `completed` on 25. A tech on `H + 1 .. H + 8` (ticks 4 … 11) gives blockstun 12 to both:
`stun-end` on `T + 13`. Mid-screen, from 7000 apart, each fighter's `vx` is ±800 on `T + 1` (the
gap grows by 1600), ±400 on `T + 2` and 0 from `T + 3`; with the defender's back to the wall it
stays put and the attacker moves 1600 on `T + 1` (its own step plus the transferred one) and 800
on `T + 2`.

## Counter-hits and bounces (#324)

**Counter-hit.** An unblocked hit is a counter-hit when the defender's action, in the slice
phase 6 reads, is a move on a `startup` or `active` frame (`movePhase`). Recovery frames are a
punish, not a counter, and there is no data switch for them. So a neutral, stunned, guarding or
blocking defender is never counter-hit; a defender in a move cannot block, so a blocked hit is
never one. In a trade each fighter reads the other in the same snapshot, so two hits in active
frames are both counter-hits. A throw move is a move: a strike that beats its startup or active
frames is a counter-hit. A throw's own damage `hit` and its connect (`throw`) never are, and a
fighter in a `throw` action or `thrown` stun is not in a move.

A counter-hit sets `counter: true` on its `hit` event. With no `counter` field on the hitbox that
is all it changes: state, damage, hitstop and the reaction are those of the same hit on a
non-counter defender. A hitbox's `counter` is a partial override of its reaction fields
(`damage`, `hitstop`, `hitstun`, `pushback`, `launch`, `launchGrounded`, `knockdown`, `bounce`):
on a counter-hit the hit is resolved with the hitbox merged with it (values replace, they do not
add) for everything that follows: the scaled damage (health, the `hit` event and the combo
total), both fighters' hitstop and the reaction, so a counter bonus can launch a grounded
defender or add a rebound. Not on a counter-hit, `counter` is ignored. The merged hitbox must
pass the hitbox's own rules (`launchGrounded` needs `launch.vy` > 0; a wall `bounce` needs
`knockdown`), reported under `…counter`.

**Rebound.** A hitbox's `bounce: { surface, vx, vy, max }` applies only when its unblocked hit
sends the defender into `air` or `falling` stun (an airborne defender, or a grounded one with
`launchGrounded`); on a plain grounded reaction (`hitstun`, a `down` on hit) it is ignored. The
stun carries it as a pending `bounce`; a re-hit replaces it with the new hitbox's, or with none.
In phase 5, on an unfrozen tick, the fighter touches the surface when, at the end of the tick,

- `ground`: it is grounded;
- `wall`: its pushbox is at an arena wall (`walls`, which `step` takes from movement's
  `wallAt`), so a defender hit while already in the corner touches on the first unfrozen tick
  after the hitstop.

On contact, if the opponent's combo has fewer than `max` rebounds off that surface
(`combo.bounces`, absent = 0 each), the fighter rebounds: the stun kind and its `down` stay,
the pending `bounce` is consumed, the combo's count for that surface goes up by 1 (`bounces`
appears with both counts), the rebound's `{ vx, vy }` becomes the stun's pending `velocity`
(movement applies it on the next unfrozen tick, as for a launch) and a `bounce` event is
emitted. A rebounding fighter does not land on that tick: no `landing`, no `down`, no
`combo-end`. At the limit the pending `bounce` is dropped and the usual rule runs: at a wall
nothing happens, on the ground the fighter lands (`landing`, or `down` with `combo-end`). A
pending rebound that never touches its surface goes with the stun (landing first drops a wall
bounce into the usual landing).

A rebound is not a hit: `hits` and `airHits` do not change. The rebounding fighter is airborne,
so later hits on it are air hits under `maxAirHits`; a fighter past the juggle limit still
rebounds, is not hit again and lands into `down`. Hitstop ticks never rebound, and a consumed
rebound cannot repeat, so a fighter that rebounds with `vx` 0 at a wall stays there without
rebounding again.

Where the two surfaces differ:

|              | `wall`                                                       | `ground`                                       |
| ------------ | ------------------------------------------------------------ | ---------------------------------------------- |
| Contact      | pushbox at an arena wall at the end of the tick              | grounded at the end of the tick                |
| `vx` > 0     | away from the wall touched, whichever way the attacker faces | away from the attacker                         |
| `vy`         | any                                                          | > 0 (it must leave the ground)                 |
| Hitbox rule  | needs `knockdown` (it ends in a knockdown)                   | none                                           |
| At the limit | nothing: the fighter falls on                                | it lands: `landing`, or `down` and `combo-end` |
| Count        | `combo.bounces.wall`                                         | `combo.bounces.ground`                         |

The counts are independent: a combo may rebound off the wall and then off the ground. The
pending `velocity` is stored like every stun velocity, relative to the attacker's facing on the
next tick, which is its facing at the end of this one; a wall rebound's `vx` is turned so that it
points away from the wall either way (a `vx` of 0 stays +0).

**Timing.** The move set's wall bounce (`MOVE_SET_WALL_BOUNCE`, crouching `lunge`, 7 / 3 / 20,
hitstop 6, `launch: { vx: 1000, vy: 700 }`, `knockdown: { on: 'landing', frames: 20 }`, `bounce:
{ surface: 'wall', vx: 700, vy: 1300, max: 1 }`) from 7000 away with player 2 12000 from the right
wall (75000 and 82000), down on 0 and down + A4 on 1; player 0 holds down from 31 and presses
down + A6 on 41, the ground bounce (`MOVE_SET_GROUND_BOUNCE`, crouching `launcher`, 8 / 3 / 16,
hitstop 5, `launch: { vx: 150, vy: 1000 }`, `knockdown: { on: 'landing', frames: 16 }`, `bounce:
{ surface: 'ground', vx: 100, vy: 1200, max: 1 }`), from `packages/simulation/tests/bounce.test.ts`:

| Tick | Player 2                                   | `x`, `y`    | Events                                   | `combo` after the tick            |
| ---- | ------------------------------------------ | ----------- | ---------------------------------------- | --------------------------------- |
| 8    | `falling` (down 20, wall bounce pending)   | 82000, 0    | `hit`, `stun-start` `falling`, `combo`   | `{ 1, 50, 0 }`                    |
| 9–14 | frozen                                     | 82000, 0    |                                          |                                   |
| 15   | `falling`                                  | 83000, 700  |                                          |                                   |
| 26   | `falling` (rebound pending as velocity)    | 94000, 1800 | `wall-contact`, `bounce` `wall`          | `{ 1, 50, 0, wall 1 }`            |
| 27   | `falling`                                  | 93300, 3100 |                                          |                                   |
| 49   | `falling` (down 16, ground bounce pending) | in the air  | `hit`, `stun-start` `falling`, `combo`   | `{ 2, 105, 1, wall 1 }`           |
| 80   | `falling`                                  | 0 up        | `land`, `bounce` `ground`                | `{ 2, 105, 1, wall 1, ground 1 }` |
| 105  | `down` 16                                  | 0 up        | `land`, `stun-start` `down`, `combo-end` | `null`                            |
| 122  | `wakeup` 11                                |             | `stun-start` `wakeup`                    |                                   |

Without the ground bounce player 2 lands on 55 (`down` 20, `combo-end`) and wakes on 76. At the
corner (86000 and 93000, player 2 against the wall) the same wall bounce rebounds on 15, the
first unfrozen tick, lands on 43 and wakes on 64. On a counter-hit (player 2 in its overhead's
startup) the wall bounce's `counter: { damage: 80, hitstop: 10 }` applies: 80 damage and 10
frozen ticks.

## Resources (#326)

A fighter's data may declare **resources**: named integer meters, `{ id, max, start }` each, in
display order. Without `resources` a fighter has none, its data can name none, and its slice
entry has no `resources` key, so data and state from before resources keep their shape. With
them, `slice[p].resources` holds one amount per id, starting at `start` and always in `0..max`.
Each fighter's resources are its own: costs and gains always name the fighter's own data's
resources, so the schema checks every name against the data that declares it.

**Gains** add their amount; a gain that would pass `max` leaves exactly `max` (several gains on
one tick are summed, then clamped, which is the same). Four sources:

| Source       | Authored on                        | Who gains | When                                                                         | Phase |
| ------------ | ---------------------------------- | --------- | ---------------------------------------------------------------------------- | ----- |
| On hit       | the hitbox, `gainOnHit`            | attacker  | once per group that hits (a counter-hit included, with the same gain)        | 6     |
| On block     | the hitbox, `gainOnBlock`          | attacker  | once per group that is blocked                                               | 6     |
| On whiff     | the move, `gainOnWhiff`            | the mover | the move ends `completed` (phase 3) or `landed` (phase 5), `connected` empty | 3, 5  |
| On being hit | the fighter data, `gainOnBeingHit` | defender  | every `hit` event on it (a throw's damage `hit` included)                    | 6, 3  |

The hitbox of a hit is the one that decides its damage (the first overlapping box of the group),
merged with its `counter` fields on a counter-hit; `counter` has no gain fields. A blocked group
is in `connected`, so a blocked move is no whiff; a move that ends `cancelled` or `interrupted`
is no whiff either. In a trade each fighter gains for its own groups and for each hit it took.
A defender gains nothing for a block. Throws have no costs or whiff gains (the schema rejects
both on a throw move); the throw's damage is a `hit`, so it gives the defender its
`gainOnBeingHit` on the damage tick.

**Costs.** A move's `cost` is one amount. Selection (phase 3, D3 and D11) skips a move the
fighter cannot pay for, as if its command were not a candidate: with two moves on one command
(a motion and the button it also fires), an unaffordable first one lets the next one in list
order start (a move whose `requires` fails is skipped by the same rule, see Conditions). A
cancel entry may carry its own `cost`; taking it costs the entry's cost plus the
target move's, summed per resource, and of several open entries into the same target the first
in list order whose total the fighter can pay is used. A cost is spent on the tick the move
starts: the state after its `move-start` tick no longer has it. A command that cannot be paid
for is not consumed: when nothing starts it stays in the buffer and ages as usual, so a resource
that arrives while it is buffered lets the move start on the first tick the fighter can act and
pay (a whiff gain in phase 3 comes before selection on the same tick; a phase 6 gain counts from
the next tick).

**Events (#635).** Each authored amount the engine applies is one `resource-change`:
`{ type: 'resource-change', frame, player, resource, amount, value, cause, move? }`, with
`amount` signed as authored (a gain positive, a spend negative), `value` the amount held after
it (`0..max`; a gain the clamp absorbs, in part or whole, still has its event) and `cause` its
source: `cost` (the move's own), `cancel-cost` (the cancel entry's), `stun-cost` (the `fromStun`
entry's), `hit` (`gainOnHit`), `block` (`gainOnBlock`), `being-hit` (`gainOnBeingHit`) or `whiff`
(`gainOnWhiff`). `move` is the player's own move it came from (the move that starts for a cost,
the spawning move for a projectile's gain); it is absent for `being-hit`. Events follow the order
the amounts are applied: a cancel's entry cost before the target's own cost, a `fromStun` entry's
cost before the move's, a move's `gainOnWhiff` in list order, and in phase 6 a fighter's own
groups' gains in its `hit` / `block` order, then its `gainOnBeingHit` once per `hit` it took.
Positions in the tick are listed under Events (D5). State is unchanged by them; the match-view
HUD still reads amounts from the snapshot, and `@mortal-doctrine/analysis` folds them into a
match's statistics.

**Setting from outside.** `setResource(slice, player, id, amount)` returns the slice with that
fighter's resource at `amount`, clamped to `0..max`; it throws for an id the fighter's data does
not declare or an amount that is not an integer. It is the training tool behind the simulation
runner's `setResource` and the Combat Sandbox's Refill, Empty and Set controls; a set is not an
input, so a session with one no longer replays from its inputs alone.

The move set's resources, worked through `step` (`packages/simulation/tests/resources.test.ts`):
`meter` (0 of 100) and `focus` (1 of 3). The lunge hit gains the attacker 20 meter (10 on block)
and the defender 5 for being hit, on the hit tick; a whiffed overhead gains 1 focus on its
`move-end` tick. The super (quarter-circle forward + A1, 50 meter) pressed with 49 starts the
light instead; with 50 it starts and leaves 0. From the corner with 100 meter, the heavy (A3 on
0, hits on 4) takes its costed cancel into the special with A2 on 16 (heavy frame 11, past the
free window 5..9: 100 → 70), and the special (hits on 22) cancels into the super with A1 on 33
(70 → 20). With 50 the costed cancel leaves 20 and the super's input is refused; a super first
(50 → 0) leaves the heavy's costed window closed.

## Named state (#542)

A fighter's data may declare **named state**: values of its own that its moves change and that
moves and cancels read through `requires` (see Conditions, #543). It follows
resources: declared in the data, stored per fighter in the slice, changed at authored points of a
move. Without `state` a fighter has none, its data can carry no effect, and its slice entry has
no `state` key, so data and state without it keep their shape.

**Kinds.** Two, in `data.state`, in display order:

| Kind      | Data                                       | Stored in `slice[p].state[id]`     | Initial value  |
| --------- | ------------------------------------------ | ---------------------------------- | -------------- |
| `counter` | `{ kind: 'counter', id, min, max, start }` | its value, an int32 in `min..max`  | `start`        |
| `mode`    | `{ kind: 'mode', id, values, frames? }`    | the index of its value in `values` | 0, the default |

A **flag** is a counter `0..1`. A mode's first value is its **default**; with `frames` it is
**timed**. Every stored value is an int32, so the state is one flat record.

**Effects.** A closed set of four, each naming one of the fighter's own states (`state`); the
schema checks the name, the kind and the value against the data that declares it. Effects in a
list apply in list order, each on the value the one before it left.

| Effect                          | On      | Does                                                                                                                       |
| ------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------- |
| `{ op: 'set', state, value }`   | counter | the value becomes `value` (in `min..max`)                                                                                  |
| `{ op: 'add', state, amount }`  | counter | adds `amount` (non-zero, either sign); the result stops at `min` or `max`                                                  |
| `{ op: 'enter', state, value }` | mode    | the mode becomes `value`; on a timed mode a non-default value (re)starts the timer at `frames`, and the default removes it |
| `{ op: 'clear', state }`        | either  | back to `start` or the default; removes the timer                                                                          |

**Points.** Three, the smallest set that mirrors the resource gains. Each field is an optional
non-empty list of effects, and each applies to the fighter whose move it is.

| Point     | Authored on | When                                                                                                      | Phase |
| --------- | ----------- | --------------------------------------------------------------------------------------------------------- | ----- |
| `onStart` | the move    | the tick of its `move-start`, however it starts (neutral, a cancel, out of a stun), a throw move included | 3     |
| `onHit`   | the hitbox  | once per group that hits; a counter-hit counts as a hit                                                   | 6     |
| `onBlock` | the hitbox  | once per group that is blocked                                                                            | 6     |

The hitbox is the one that decides the hit (as for `gainOnHit`); `counter` has no effect fields.
A projectile's hitbox cannot carry effects (the schema rejects them), and there is no effect on
the opponent, on a whiff, on being hit or at the end of a move: a temporary state is a timed
mode. A change is in the snapshot of the tick it happens on: an `onStart` change in the state
after the `move-start` tick, an `onHit` or `onBlock` change in the state after the `hit` or
`block` tick.

**Timed modes and hitstop.** A timed mode away from its default has a timer in
`slice[p].stateTimers[id]`: the unfrozen ticks until it returns to its default. The timer counts
**unfrozen ticks only**, like a stun: it stands still while the shared `hitstop` is above 0. A
projectile's hitstop on its defender (the stun's `hold`) does not stop it. Counting happens at
the start of phase 3 on each unfrozen tick, before anything else of that fighter; a timer that
reaches 0 returns the mode to its default on that tick. So a mode entered on tick `E` with no
freeze shows its value in the snapshots after ticks `E..E + frames − 1` and is back at its
default after tick `E + frames`; each frozen tick in between pushes that end back by one tick.
Entering the same value again restarts the timer at `frames` (no event); `stateTimers` is absent
while no timer runs.

**No implicit reset.** Nothing else changes the state: not a move ending, being interrupted or
cancelled, a stun, a knockdown, a throw or a combo ending. Only effects, a timer running out, the
round reset (`resetCombat`, which returns every state to its start) and a new initial state do.

**Events.** `{ type: 'state-change', frame, player, state, value }` whenever a stored value
really changes; `value` is the new stored int32. A `set` to the value it has, an `add` at its
bound, a `clear` at the start value and a timer restart emit nothing. Order within a frame: see
Events.

The move set's state, worked through `step` (`packages/simulation/tests/state.test.ts`):
`marked` (a flag), `streak` (0..3) and `stance` (`neutral` or `fury`, 90 frames). The low
started on tick 1 has `marked` at 1 in the state after tick 1 (`move-start`, then
`state-change`), and a later sweep clears it on its start tick. A lunge started on tick 0 hits on
tick 4: `streak` is 1 after tick 4, its `state-change` last among that tick's events; blocked,
it takes 1 instead, and at 3 a hit (or at 0 a block) changes nothing and emits nothing. The
overhead started on tick 0 enters `fury`: whiffed, the state after ticks 0..89 has `stance` at 1
with the timer going 90, 89, … 1, and after tick 90 it is 0 again; when it hits on tick 12
(hitstop 5), ticks 13..17 are frozen and the fury ends after tick 95, exactly 5 ticks later.

## Conditions (#543)

A move and a cancel entry may declare `requires`: a non-empty list of **conditions** over the
fighter's own named state and resources. All of them must hold (a conjunction; there is no `or`,
`not` or nesting: an alternative is a second move or a second cancel entry). Data without
`requires` behaves exactly as before, and the slice has no new field.

**Format.** Each condition is a strict object discriminated on `kind`. A state is named by
`state`, a resource by `resource`, as in effects and costs, so the two id spaces never mix.

| `kind`     | Fields                                               | Holds when                              |
| ---------- | ---------------------------------------------------- | --------------------------------------- |
| `mode`     | `state: <mode id>`, `value: <one of its values>`     | the mode is at `value`                  |
| `counter`  | `state: <counter id>`, `compare`, `value: <int>`     | the counter compares true with `value`  |
| `resource` | `resource: <resource id>`, `compare`, `value: <int>` | the resource compares true with `value` |

`compare` is one of `'eq'`, `'gte'`, `'lte'`, with the current value on the left (`gte` is "at
least"); integers make `<` and `>` redundant. A flag is a counter `0..1`: "set" is
`{ kind: 'counter', state, compare: 'eq', value: 1 }`, "unset" the same with `0`; there is no
flag kind. `value` must be inside the counter's `min..max` or the resource's `0..max`.
`fighterCombatDataSchema` rejects, under `moves.<i>.requires.<j>` and
`moves.<i>.cancels.<k>.requires.<j>`: an undeclared state (`.state`) or resource (`.resource`),
a `mode` condition naming a counter or a `counter` condition naming a mode (`.state`), a value
the mode does not have or a constant out of range (`.value`), an unknown comparison
(`.compare`), an unknown `kind` or an extra key, and an empty list (the path ends at `requires`).

**Where.** On a **move**, `requires` applies however the move starts: from neutral, through a
cancel, or out of a stun (`fromStun`). On a **cancel entry** it applies to that entry, on top of
the target move's own. A `fromStun` entry has none of its own. Conditions never read the
opponent, distance, health or anything but the fighter's own state and resources.

**When.** Conditions are read in phase 3 on the tick the move would start, at the same point as
`cost` and against the same fighter: after its timed modes' timers have counted on this tick (a
mode whose timer runs out on the tick is at its default) and after the whiff gain of a move that
completes on the tick, and before the starting move's cost is spent and before its `onStart`
effects. So a move that requires a resource `gte` 2 and costs 1 of it starts at 2 and leaves 1;
and a command buffered during a whiffing move starts a move whose condition the whiff gain makes
true on the tick that move completes. (An airborne move that lands gains its whiff in phase 5,
after selection: the gain counts from the next tick.)

**Skip to the next move.** A move whose `requires` fails is skipped exactly as a move whose cost
cannot be paid is (see Resources): the two rules are one. It is as if its command were not a
candidate for it; the next move in move-list order whose command is a candidate and that can
start does, on the same tick. In a cancel, the first entry into the target whose window, `on`,
`requires` and cost all hold is the one taken. A command that starts nothing stays in the buffer
as always, so a buffered command starts its move on the first tick inside the buffer on which
its condition holds.

**The availability query.** `moveAvailability(slice, fighters, player)` (`fighters` are the
start-of-tick movement fighters) is pure and returns plain data:

```ts
interface MoveAvailability {
  moves: { move: string; reasons: AvailabilityReason[] }[]; // every move, in move-list order
  cancels: { index: number; into: string; reasons: AvailabilityReason[] }[];
}
```

It describes selection on the fighter's **next unfrozen tick**, whatever the commands and the
buffer: an entry with no `reasons` is available, meaning its move starts on that tick if its
command is a candidate and no available move before it in the list has a candidate command too.
`cancels` has one entry per cancel entry of the running move, in list order (`index` in its
`cancels`), while the fighter is still in that move on that tick, and is empty otherwise. The
query describes the tick, not the stored frame, because selection reads the move frame after it
advanced, the timers after they counted and a whiff gain after it landed: on the last frame of a
move the answer is the neutral one. During hitstop or a projectile's hold it describes the
first tick after. `step` and the query share one implementation of the predicate (`moveStart`).

| Reason `kind` | Fields                              | Meaning                                                                   |
| ------------- | ----------------------------------- | ------------------------------------------------------------------------- |
| `requires`    | `list: 'move' \| 'cancel'`, `index` | condition `index` of the move's or the cancel entry's `requires` fails    |
| `cost`        | `resource`                          | too little of `resource` for the costs together                           |
| `stance`      |                                     | the move's `stance` is not the fighter's                                  |
| `no-cancel`   |                                     | the running move has no cancel entry into the move                        |
| `window`      |                                     | the cancel entry's `from..to` does not cover the move frame               |
| `on`          |                                     | the cancel entry's `on` does not hold                                     |
| `from-stun`   |                                     | the move has no `fromStun` entry for the fighter's stun                   |
| `after`       |                                     | the stun has not run the entry's `after` ticks                            |
| `limit`       |                                     | the entry's `limit` is used up                                            |
| `action`      |                                     | the fighter's action selects nothing (a throw, a stun other than the two) |

Every failing condition and every unaffordable resource is named. In a move, a move's entry
carries the reasons of the first cancel entry into it that can be taken (none), else of the
first entry into it, else `no-cancel`.

The fixture fighter (`CONDITION_COMBAT_DATA`), worked through `step`
(`packages/simulation/tests/conditions.test.ts`): the overhead started on tick 0 enters `fury`
for 90 ticks, and a crouching kick starts the `fury-kick` on ticks 40, 88 and 89 and the
`calm-kick` on 90 and 91. Each calm kick adds 1 to `streak`: the `release` is refused at 1 and
starts at 2. At 1 `focus` a punch starts the light, not the `focus-jab` (which needs 2 and costs
1); a punch on tick 27 of a whiffing overhead waits in the buffer and starts the focus jab on
tick 30, when the overhead completes and gains 1, leaving 1. A calm kick started on tick 20 with
`marked` set cancels into the sweep for a heavy on ticks 22..26 (move frames 2..6), and with it
unset on none.

## Actions out of stun (#339)

A move with `fromStun` can start while its fighter is still stunned: `fromStun.hitstun` lets it
start in `hitstun`, `fromStun.blockstun` in `blockstun`, each under its own entry
`{ cost?, after?, limit? }`. This is the capability a burst (out of hitstun) or a guard cancel
(out of blockstun) is authored with; whether a game has one, and its price, is content (M4). A
move without `fromStun` behaves exactly as before, and data without any `fromStun` gives states
of exactly the earlier shape.

**Which stuns.** Only `hitstun` and `blockstun`. Never, and not authorable (the schema knows no
other key):

| Stun kind                         | Why no move starts out of it                                              |
| --------------------------------- | ------------------------------------------------------------------------- |
| `air`, `falling`, `air-blockstun` | It would need airborne moves out of a stun and rules for their landing    |
| `landing`                         | It is the short fixed recovery (`LANDING_RECOVERY`) that ends an air stun |
| `down`, `wakeup`                  | They already have an answer: the buffered reversal (see Knockdown)        |
| `thrown`                          | It already has an answer: the throw tech (see Throws)                     |

`fromStun` is rejected on an `airborne` move (a fighter in `hitstun` or `blockstun` is on the
ground) and on a throw move.

**When a move starts.** In phase 3, on an unfrozen tick, for a fighter whose `hitstun` or
`blockstun` goes on after this tick's countdown (case 3 of Buffer and cancels). A stun that ends
on this tick makes the fighter neutral first: the plain rule applies, any move can start, and no
`fromStun` cost is paid. The first move in move-list order starts for which all of these hold:

- its `command` is a candidate (fired on this tick or buffered);
- its `stance` is the start-of-tick stance, as always: a fighter that blocked crouching needs a
  `crouching` move, and a `standing` one does not start for it;
- it has a `fromStun` entry for the current stun kind;
- the fighter can pay the entry's `cost` plus the move's own `cost`, summed per resource (as for
  a costed cancel);
- the entry's `after` has passed;
- the entry's `limit` is not used up.

**Restrictions.** Two are structural and two are data:

- **Never during hitstop.** A frozen tick starts nothing, as always.
- **Never while thrown.** `thrown` is not a kind a move starts out of; the throw tech is the way
  out and is not affected.
- **`after: n`.** With `U` the stun's first unfrozen tick (the tick after the hit's or block's
  hitstop), the move starts no earlier than tick `U + n`; `n` 0 or absent allows `U` itself. The
  attacker so has `n` ticks in which the move is known not to come. The count is the stun
  action's `elapsed`: unfrozen ticks since this stun began, so a new hit or block, which begins a
  new stun, starts it again at 0. It is kept only for a fighter whose data has an entry of that
  kind with `after` above 0, and only up to the largest such `after`.
- **`limit: n`.** The fighter may start this move out of this stun kind `n` times a round: the
  round reset (`resetCombat`) clears the count, and a free-play session is one round. It is kept per fighter,
  per move and per stun kind in the slice's `stunUses`, and only entries with a `limit` are
  counted. A start from neutral is not a use. A per-combo limit would mean nothing: the move ends
  the combo (below).

**The start tick.** The fighter's events in phase 3 are `stun-end`, then `combo-end` if the
opponent had a combo on it, then `move-start`. The move **always ends the opponent's combo**: a
combo is live only while its defender is in a combo stun, and the defender is now in a move
(`combo` becomes `null`; `refillOnComboEnd` applies). The `stun-end` starts the fighter's throw
protection like every other. The cost is spent and the use counted on this tick. A pushback the
stun had not handed to movement yet still applies on this tick (movement reads the start-of-tick
slice).

**A hit on the start tick.** The opponent's hitbox can hit the fighter on the very tick its move
starts. Phase 3 emits the three events above; phase 6 then emits `hit` (a counter-hit,
`counter: true`, since move frame 0 is startup or active), `move-end` `interrupted`,
`stun-start` and a new `combo` of 1 hit. The cost and the use are not refunded.

**The buffer.** Buffered commands are candidates in a stun too. A command pressed during the
hitstop of the hit or block is in the buffer with its full life on `U` and starts its move there
when `after` allows. A command that is refused (no entry for the kind, the cost, `after` or
`limit`) is not consumed: it ages and is recorded as always, so it starts the move on a later
tick of the stun if it is still buffered (with `after: 2` and `buffer: 5`, a press on `U` starts
the move on `U + 2`), or another move once the stun ends. A start empties the buffer. Mind the
other direction: a command still in the buffer when the fighter is hit (pressed up to `buffer`
ticks earlier, while it could not act) starts its `fromStun` move on `U`. A game that prices
such a move should give it a command no other move shares.

**Counterplay**, with the move set's two fixtures through `step`
(`packages/simulation/tests/stun-actions.test.ts`; player 1 at the right wall, player 0 7000
away). The **burst** (A4 + A6, out of `hitstun` for 1 focus): player 0's light hits on tick 3
(`U` = 7). Pressed in the hitstop, the burst starts on 7 and is active on 10: if player 0 keeps
attacking (the light cancelled into the heavy on 7), the heavy is counter-hit in its startup and
player 0 knocked down. If player 0 stops instead, its light ends on tick 14; a burst started on
12 is active on 15, player 0 holding back blocks it, is free on tick 30 and its heavy hits the
burst's recovery on 34. The **guard cancel** (A3 + A4, out of `blockstun` for 25 meter): player
0's heavy is blocked on tick 4 (`U` = 10). Pressed in the hitstop, the guard cancel starts on 10
and is active on 14: if player 0 keeps attacking (the heavy cancelled into the special on 10),
the special is counter-hit in its startup. Against a blocked light (tick 3, ended on 14), a
guard cancel started on 11 is active on 15, player 0 holding back blocks it, is free on 29 and
its heavy hits the recovery on 33.

## Projectiles (#327)

A move with `projectile` spawns one projectile on an authored frame: a second kind of attacking
entity, owned by the fighter, that flies on its own and hits with its own hitbox. It lives in the
owner's entry of the slice, `projectiles` (spawn order; absent while there is none), so the
slice stays the two-fighter tuple and the owner is the entry's player index.

**Data.** `projectile: { frame, offset: { x, y }, velocity: { vx, vy }, hitbox, lifetime, hits?,
limit? }`. `frame` is a move frame (below the move's total); `offset` is from the fighter origin,
authored facing right and mirrored by facing; `velocity` is in sub-units a tick, `vx` toward the
fighter's facing and `vy` > 0 up (constant: no gravity); `hitbox` has every field and rule of a
strike hitbox (its `group` is unused), relative to the projectile position and mirrored by the
facing it was spawned with; `lifetime` (positive) is the ticks it lives; `hits` (positive,
default 1) the hits and blocks it has; `limit` (positive, default 1) how many projectiles of this
move the fighter may have on screen. One projectile per move. A projectile's `gainOnHit` and
`gainOnBlock` name declared resources like a strike's.

**State.** Each projectile is `{ id, move, x, y, vx, vy, facing, age, hits, hold? }`: `id` is the
tick it was spawned on (unique per owner: a fighter spawns at most one a tick), `move` the
spawning move (its data is looked up in the owner's `data.moves`, not copied), `x`/`y` its
position, `vx`/`vy` its world velocity, `facing` the facing its hitbox is mirrored by, `age` its
unfrozen ticks since the spawn tick, `hits` what it has left, `hold` its own hitstop (below). The
schema rejects duplicate ids of one owner, a `move` without `projectile` data and an `age` at or
past the lifetime.

**The projectile step** (`updateProjectiles`), between phases 5 and 6 on every unfrozen tick,
from the end-of-tick fighters:

1. **Travel.** Each projectile not held moves by its velocity and ages one tick. It is removed
   when its age reaches `lifetime` (`expired`: spawned on tick `S`, it is alive after tick
   `S + lifetime − 1` and gone on `S + lifetime`) or when its hitbox is wholly outside the arena
   `0..width`, its right edge at or below 0 or its left edge at or above `width` (`off-screen`).
   The simulation has no camera: off screen means out of the arena.
2. **Spawn.** A fighter whose move shows its `projectile.frame` (after phase 3) spawns one at its
   end-of-tick position plus the mirrored offset, with the mirrored velocity, age 0 and the
   data's `hits`, appended to its list (`projectile-spawn`). If it already has `limit`
   projectiles of that move, the move runs without spawning and there is no event. A move that
   ends or is interrupted before its spawn frame spawns nothing.
3. **Clash.** Each of player 0's projectiles, in list order, against each of player 1's whose
   hitbox it strictly overlaps: both lose the smaller of their two `hits`, and those at 0 are
   removed (`clash`). One hit against one removes both; two against one leaves the two-hit one
   flying with 1. No hitstop and no other event.

**Hits** (phase 6). After an attacker's strikes, each of its projectiles not held at the start of
the tick is tested against the opponent's hurtboxes (the first overlapping hurtbox, as for a
strike). A projectile's hit or block is an ordinary `hit` or `block`: the owner is the attacker,
the spawning move the move, and every strike rule applies with the owner as the attacker — the
guard (held back from the owner's position, the `level` table, `airUnblockable` of the spawning
move, chip and blockstun), the counter-hit (a defender in the startup or active frames of its own
move), the owner's combo, its `scaling` and `maxAirHits`, and the resource gains (to the owner
for the hitbox's `gainOnHit` / `gainOnBlock`, to the defender for `gainOnBeingHit`). A
projectile never hits its owner, and it passes through a fighter in a `throw` action or `thrown`
stun; one that hits a thrower on the tick its throw would connect is the strike that beats the
throw. It does not touch its owner's action: no `connected` group, no cancel condition. Each hit
or block costs it one of `hits`; at 0 it is removed (`hit` or `block`).

**Hitstop.** A projectile's hit or block does not set the shared `hitstop`. Instead, for its
hitbox's `hitstop` `h` unfrozen ticks after the hit:

- the defender is **held** (its stun's `hold`): it keeps its position and velocity (movement's
  `held`, `heldFighters`), its stun does not count down, its pending velocity waits, its
  `elapsed` (#339) and its throw protection do not count, phase 5 leaves it alone, and its
  commands are only recorded in its buffer: no move starts, a `fromStun` move (a burst, a guard
  cancel) included. The first tick after the hold is the stun's first unfrozen tick, so the stun
  lasts its authored length after it; a burst pressed during the hold starts on that tick at the
  earliest;
- a projectile that survives the hit (hits left) is held too (its `hold`): it neither moves, ages
  nor hits, and it hits again on the first tick after if it still overlaps;
- the owner and everything else run on every tick.

Phase 6 counts both holds down on unfrozen ticks only, so a strike's shared hitstop on the same
ticks pauses them. A new hit on a held defender restarts its reaction (a projectile's with a new
hold, a strike's with the shared hitstop). With a strike and a projectile on one defender on the
same tick, the reaction is the first hit's in event order, the strike's. The frame advantage of a
projectile hit therefore includes `h`, and depends on the distance it flew.

**The corner.** A stun a projectile caused (hit or block; the stun's `projectile` flag) is never
`pushed`: at a wall the defender is clamped and the owner, not in contact, stays where it is. A
blocked strike at the wall still pushes the attacker back (see Pushback and the corner).

**The owner.** A released projectile is independent of its owner: the owner being hit, thrown or
knocked down does not remove it, and it still hits. Guard and pushback use the owner's position
and facing, like a strike's: if the owner crosses over the defender while the projectile flies,
the defender blocks and is pushed away from the owner, not along the projectile's travel.

**Limits.** Overlap is tested once a tick, so two projectiles or a thin hurtbox can be skipped at
high speed (no swept collision): keep a projectile's speed below its hitbox's width plus the
narrowest hurtbox's (the fixture fireball: 600 a tick against 3000 + 4000).

## Knock-out and round reset (#578)

Two operations for the simulation's match flow; this package does not decide when a round ends.

**`knockOut(slice, { frame, player, grounded })`** knocks `player` out (the match flow calls it
for a fighter at 0 health, after phase 6, with `grounded` from the end-of-tick fighter). The
fighter gets `ko: true` and is put down:

| The fighter is                                              | It becomes                                                                   |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------- |
| in `air` or `air-blockstun` stun, or not grounded           | `falling` with `down: 0`, keeping its pending velocity, rebound and `hold`   |
| in `falling`, `down` or `thrown` stun                       | unchanged: the throw's last tick puts a thrown fighter `down` as usual       |
| anything else (grounded: `hitstun`, `blockstun`, `landing`) | `down` with 0 frames, keeping its pending velocity (the pushback) and `hold` |

The opponent's combo on it ends (`combo` becomes `null`). Events, in order: `stun-start` with the
new kind if the stun kind changed, then `combo-end` with the combo's totals if one was live. Pure.

While a fighter has `ko`:

- its `down` stun never becomes `wakeup` and never ends (phase 3), so it stays down; a `falling`
  one lands into `down` (phase 5) and a thrown one is released into `down` (phase 3);
- it cannot break a throw (no tech);
- `refillOnComboEnd` does not refill it;
- phase 6 finds nothing for **either** fighter: no strike, throw or projectile connects (holds
  still count down, hitstop still counts down, projectiles still fly and expire). A projectile
  that reaches a fighter after the knock-out does nothing.

**The `decided` flag** (#613). `updateCombatHits` and `updateCombatActions` take an optional
`decided` in their context (default `false`: everything as described elsewhere). The caller sets
it once the round is decided, whoever decides it (the match flow: after a KO or a time-out); this
package does not decide when a round ends. With it set:

- phase 6 finds nothing for either fighter, exactly as while a fighter has `ko` (holds and
  hitstop still count down);
- phase 3 skips a throw's damage tick: no `hit`, `combo` or `combo-end`, no health change and no
  `gainOnBeingHit`. The sequence still advances and its last tick still releases the defender
  into `down`.

Fighters are not frozen: moves, stuns, movement and projectiles run as usual.

**`resetCombat(slice)`** is the slice for a new round: `initialCombat` of the same data with each
fighter's `resources` carried over. Everything else is as at the start of a session: action,
health, hitstop, buffer, combo, `stunUses`, projectiles, named state and its timers, throw
protection, `guarding` and `ko`. Pure.

## Box query (D6)

`combatBoxes(combat, fighters)` returns per fighter `{ hurtboxes, hitboxes, proximity?, throw? }` as world
rectangles `{ x, y, width, height }` with `x` the left and `y` the bottom edge; hitboxes
(`WorldHitbox`) also carry the rest of their data unchanged (`group`, `damage`, `hitstop`,
`hitstun`, `pushback`, `launch`, `level`, `blockstun`, `blockPushback`, `chip` and the optional
fields), and both lists
keep data order:

- facing `1`: `x = fighter.x + box.x`; facing `-1`: `x = fighter.x − box.x − box.width`;
  `y = fighter.y + box.y`.
- In a move: the hitboxes of the range covering the move frame (none otherwise), and the
  override hurtboxes if a hurtbox range covers the frame, otherwise the default hurtboxes of the
  fighter's current stance.
- Neutral, stunned or in a throw sequence: the default hurtboxes of the current stance and no
  hitboxes; in `down`, `wakeup` or `thrown` stun no hurtboxes at all.
- `proximity`: the move's proximity box, placed the same way, while the fighter is in a move
  that has one and the move frame is in `0..startup + active − 1`; the key is absent otherwise.
- `throw`: the move's throw box, placed the same way, while the fighter is in a throw move on
  an active frame or in the `throw` action on sequence frame 0 (the connect tick: the box that
  connected); the key is absent otherwise (also on sequence frames 1 and later).

`projectileBoxes(slice)` returns per fighter its projectiles' hitboxes in list order, as
`WorldHitbox`es placed the same way around each projectile's position with the facing it was
spawned with.

The result is exact: coordinates are sums of int32 values, so they are safe integers but may lie
outside int32. Nothing stores them. Pushboxes are not part of this query: use
`pushboxOf(fighter)` from `@mortal-doctrine/movement`. `fighters` is `state.fighters` (only
`x`, `y`, `grounded`, `crouching` and `facing` are read).

## Move/command cross-check (D7)

`unknownMoveCommands([p0, p1], commandIds)` returns, in player then move-list order,
`{ player, move, command }` (the move's index and the unknown id) for every move whose `command`
is not among `commandIds`.
It is the only implementation of that rule and has two reporters:

- `simulation`'s state schema, with the ids of `state.commands.definitions`: path
  `state.combat.<player>.data.moves.<move>.command` from `createInitialState` and
  `deserializeState`.
- `replay`'s schema, with the ids of `options.commands`: path
  `replay.options.combat.<player>.moves.<move>.command` from `deserializeReplay`.

Both messages contain the unknown command id.

## API

| Export                                                                                     | Purpose                                                          |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| `moveSchema`, `fighterCombatDataSchema`                                                    | Zod schemas of the data (D1)                                     |
| `combatSliceSchema`, `CombatSlice`, `CombatAction`                                         | The two-fighter slice and the action                             |
| `LANDING_RECOVERY`                                                                         | 6: frames without control after an air-hit fighter lands         |
| `WAKE_UP_FRAMES`                                                                           | 12: ticks of the `wakeup` stun after `down` (#322)               |
| `reactionMovement(slice, fighters)`                                                        | `{ frozen, velocity, pushed }` for `MovementContext` (D4)        |
| `moveMotion(slice, fighters)`                                                              | Per fighter, its move's velocity this tick, or `null` (#321)     |
| `throwPlacement(slice, fighters)`                                                          | Per fighter, the `x` a throw puts it at this tick, or `null`     |
| `Move`, `FighterCombatData`, `MovePhase`                                                   | Data types                                                       |
| `DEFAULT_FIGHTER_COMBAT_DATA`                                                              | `maxHealth` 1000, no moves, no hurtboxes                         |
| `initialCombat(data?)`                                                                     | Both fighters neutral at `maxHealth`, no hitstop, no combo       |
| `knockOut(slice, { frame, player, grounded })`                                             | The fighter gets `ko` and is put down (#578). Pure               |
| `resetCombat(slice)`                                                                       | `initialCombat` of the same data, resources carried (#578). Pure |
| `updateCombatActions(slice, { frame, fighters, commands, decided?, definitions? })`        | Phase 3: advance, count stun, buffer, select, cancel (D11). Pure |
| `updateProximityGuard(slice, { fighters, inputs })`                                        | Between phases 3 and 4: the `guarding` flags (#325). Pure        |
| `updateCombatLanding(slice, { frame, fighters, walls })`                                   | Phase 5: rebounds, end airborne moves, landing recovery. Pure    |
| `updateProjectiles(slice, { frame, fighters, width })`                                     | Between phases 5 and 6: travel, spawn, clash (#327). Pure        |
| `updateCombatHits(slice, { frame, fighters, inputs, decided? })`                           | Phase 6: hits, blocks, damage, reactions, hitstop (D8–D10). Pure |
| `heldFighters(slice)`                                                                      | `[boolean, boolean]` for `MovementContext.held` (#327)           |
| `projectileBoxes(slice)`, `Projectile`                                                     | Each fighter's projectile hitboxes (D6); the state type (#327)   |
| `ProjectileSpawnEvent`, `ProjectileRemoveEvent`                                            | Event types (D5, #327)                                           |
| `StateChangeEvent`                                                                         | Event type (D5, #542)                                            |
| `ResourceChangeEvent`                                                                      | Event type (D5, #635)                                            |
| `moveAvailability(slice, fighters, player)`, `MoveAvailability`, `AvailabilityReason`      | What selection allows on the next unfrozen tick, and why not     |
| `lockedFighters(slice)`                                                                    | `[boolean, boolean]` for `MovementContext.locked`: move or stun  |
| `moveFrames(move)`, `movePhase(move, frame)`                                               | `T`; `startup`, `active` or `recovery` for a move frame          |
| `combatBoxes(slice, fighters)`, `WorldBox`, `WorldHitbox`, `FighterBoxes`, `CombatFighter` | The box query (D6)                                               |
| `unknownMoveCommands(data, commandIds)`                                                    | The cross-check (D7)                                             |
| `CombatEvent`, `MoveStartEvent`, `MoveEndEvent`, `HitEvent`, `BlockEvent`                  | Event types (D5)                                                 |
| `StunStartEvent`, `StunEndEvent`, `ComboEvent`, `ComboEndEvent`                            | Event types (D5)                                                 |
| `ThrowEvent`, `ThrowTechEvent`                                                             | Event types (D5, #323)                                           |
| `BounceEvent`, `WallSide`                                                                  | The rebound event and `'left' \| 'right'` for `walls` (#324)     |
| `Combo`                                                                                    | A live combo `{ hits, damage, airHits, bounces? }` (D12, #324)   |
| `setResource(slice, player, id, amount)`                                                   | One fighter's resource set, clamped to `0..max` (#326). Pure     |

`@mortal-doctrine/combat/testing` (tests and labs only): the one-button commands `PUNCH` (A1),
`KICK` (A2), `HEAVY` (A3) and `FIXTURE_COMMANDS`; the moves `JAB` (standing punch, 3 / 2 / 4),
`FLICK` (standing kick, 0 / 3 / 2), `TWO_HIT` (standing heavy, 2 / 5 / 3, two hit groups of 40 and
60 damage in two ranges, two hurtbox overrides), `SWEEP` (crouching punch, 5 / 3 / 8), `AIR_KICK` (airborne kick,
4 / 6 / 50, always ends by landing), `AIR_JAB` (airborne punch, 2 / 2 / 2) and
`FIXTURE_COMBAT_DATA` holding all six (`maxHealth` 1000; jab 50, flick 30, sweep 70, air kick
80, air jab 40 damage); `COMBAT_SCENARIOS` (one scripted start per move that whiffs, then
`jab-close`, `two-hit-close` and `sweep-close` (a low), which walk in and connect, and
`jab-corner`, which first pushes player 2 against the right wall, each with the frame its
command fires on) and
`COMBAT_LAB_ARENA` for the Combat Lab; `combatCycleScript` (a 240-frame loop per player that
starts every move and never connects, for long runs); `combatBrawlScript` (a 120-frame loop in
which both fighters keep walking in: player 0's flick and two-hit, a trade of jabs, player 1's
two-hit, with hitstop, hitstun, pushback, interrupts and re-hits); `combatBlockScript` (the brawl
with player 2 holding a crouching guard, then a standing guard, then brawling, in a 360-frame
loop: blocks, chip and hits); `mirrorBoxes(boxes, width)`. Every one of these moves has
`cancels: []` and `FIXTURE_COMBAT_DATA` has `buffer: 0`.

Motion fixtures: `LUNGE` (the A4 `lunge` command) and `MOVE_SET_LUNGE` (a move-set piece, below);
`HOP` (the A5 `hop` command) and `MOTION_HOP` (standing, 0 / 1 / 39, no hitbox; move frame 0
moves 300 forward and 1500 up, so it leaves the ground and lands 30 ticks later, inside the
move), which is not a move-set piece; `MOTION_COMBAT_DATA` (`moveSetFighter` with `MOTION_HOP`
first, so A5, which also fires `throw`, hops there, then the light with its cancel targets (the
heavy, the special and the super), the lunge, the jump attack and the throw: the moves the
motion tests reach) and `MOTION_COMMANDS` (the commands those moves name).

Proximity guard and air blocking fixtures (#325): `MOVE_SET_OVERHEAD` carries the one
`proximity` box (`{ x: 0, y: 0, width: 16000, height: 17500 }`) and is the one `airUnblockable`
move. No fixture data has `airBlock`; tests add it (`{ ...moveSetFighter(...), airBlock: true }`).

Knockdown fixtures (#322): `MOVE_SET_SWEEP` (crouching `heavy`, A3, a `low` with `knockdown: { on:
'hit', frames: 30 }`), `LAUNCHER` (the A6 `launcher` command) and `MOVE_SET_LAUNCHER` (standing
`launcher`, `launchGrounded` with `knockdown: { on: 'landing', frames: 12 }`), both move-set
pieces. The older `SWEEP` fixture (crouching punch) has no knockdown and stays as it was.

Counter-hit and bounce fixtures (#324): `MOVE_SET_WALL_BOUNCE` (`wall-bounce`, crouching
`lunge`, down + A4: `launchGrounded`, `knockdown: { on: 'landing', frames: 20 }`, a wall `bounce`
and the one `counter` bonus, `{ damage: 80, hitstop: 10 }`) and `MOVE_SET_GROUND_BOUNCE`
(`ground-bounce`, crouching `launcher`, down + A6: `launchGrounded`, `knockdown: { on: 'landing',
frames: 16 }`, a ground `bounce`), both move-set pieces. No new commands or input bits.

Named state fixtures (#542): `MOVE_SET_STATE` (the flag `marked`, the counter `streak` 0..3 and
the timed mode `stance`, `neutral` or `fury` for 90 frames) on every `moveSetFighter`;
`MOVE_SET_LOW` sets `marked` and `MOVE_SET_SWEEP` clears it (`onStart`), the lunge's hitbox adds
1 to `streak` on hit and takes 1 on block (`onHit`, `onBlock`), and `MOVE_SET_OVERHEAD` enters
`fury` (`onStart`): every op and every point once. No new moves, commands or input bits.

Condition fixtures (#543): `CONDITION_COMBAT_DATA`, a fixture fighter for tests built with
`moveSetFighter` (as `MOTION_COMBAT_DATA` is) from the move-set pieces the condition tests'
inputs reach (every piece but the fireball and the back throw), with `CONDITION_COMMANDS` (the
commands its moves name), and four more moves, none with a
hitbox (3 / 2 / 7, 12 frames). (a) `CONDITION_FURY_KICK` and `CONDITION_CALM_KICK`, both the
crouching `kick` (down + A2): the first requires the `stance` mode at `fury`, the second at
`neutral`, so one command starts a different move per mode value; the calm kick adds 1 to
`streak` on start. (b) The calm kick's one cancel entry, into the `sweep` on move frames 2..6
(`always`), requires the `marked` flag set (the low sets it; the sweep clears it as it starts).
(c) `CONDITION_RELEASE`, the crouching `throw` command (down + A5; not a throw), requires
`streak` `gte` 2 and clears it on start. (d) `CONDITION_FOCUS_JAB`, a standing `punch` listed
directly before the light, requires `focus` `gte` 2 and costs 1 `focus` (`focus` starts at 1 of
3; the overhead gains 1 on whiff): with less, the punch starts the light. The first three come
first in the list. `conditionScript(frame)` is a 420-frame session for it from the default start
positions in which both players start and are refused each of (a) to (d), then walk in and trade
a hit, a block and a counter-hit. No new commands or input bits.

Resource fixtures (#326): `MOVE_SET_RESOURCES` (`meter`, max 100, start 0; `focus`, max 3,
start 1) and `gainOnBeingHit` 5 meter on every `moveSetFighter`; the lunge's hitbox gains 20
meter on hit and 10 on block, and the overhead 1 focus on whiff; `SUPER` (the `super` command:
quarter-circle forward + A1) and `MOVE_SET_SUPER` (standing `super`, 8 / 4 / 24, 200 damage,
costs 50 meter); `MOVE_SET_SPECIAL` (`CHAIN_SPECIAL` that cancels into the super on hit or block
on move frames 7..14) and `MOVE_SET_HEAVY` (`CHAIN_HEAVY` with a costed entry into the special
on hit or block on move frames 10..16 for 30 meter).

Out-of-stun fixtures (#339): the chord commands `BURST` (`burst`: A4 + A6 within 3 frames) and
`GUARD_CANCEL` (`guard-cancel`: A3 + A4 within 3 frames);
`MOVE_SET_BURST` (standing `burst`, 3 / 3 / 24, a box all around the fighter, knockdown on hit,
`fromStun: { hitstun: { cost: 1 focus } }`) and `MOVE_SET_GUARD_CANCEL` (standing
`guard-cancel`, 4 / 3 / 20, `fromStun: { blockstun: { cost: 25 meter } }`), listed last in a
fixture fighter. Neither has `after` or `limit`, so move-set states have no `elapsed` and no
`stunUses`; tests add them to copies of the data.

Projectile fixtures (#327): `FIREBALL` (the `fireball` command: quarter-circle forward + A3,
which also fires `heavy`); `MOVE_SET_FIREBALL` (standing `fireball`,
12 / 2 / 28, no hitbox of its own; on move frame 12 a projectile from 6000 in front and 10000 up,
600 a tick forward, a 3000 × 3000 `mid` around it, 60 damage, `lifetime` 160, 1 hit, 1 on
screen), listed ahead of `heavy`; `TWO_HIT_FIREBALL` (the same with `hits: 2`, for tests); and
`FIREBALL_SCENARIO`, the Combat Lab scenario in which player 1 throws it across
`COMBAT_LAB_ARENA` at a standing player 2. The scenario's fighter has the fireball, the heavy its
input also fires, and the heavy's cancel targets (the special and the super).

Throw fixtures (#323): `THROW` (the A5 `throw` command) and `BACK_THROW` (`back-throw`: back on
the A5 press frame, `maxFrames: 1`); `MOVE_SET_THROW` and
`MOVE_SET_BACK_THROW` (standing, 3 / 2 / 20, the throw box `{ x: 1000, y: 5000, width: 5000,
height: 6000 }`, `x` 8000 and −8000; `MOVE_SET_THROW_DATA` is the forward throw's `throw` data),
listed with the back throw first, and
`throwProtection: 6` on every `moveSetFighter` (see Throws); and `THROW_SCENARIO` (id `throw`),
the Combat Lab scenario in which player 1 presses A5 on frame 2 from the starting positions and
the throw whiffs, so its throw box shows on move frames 3 and 4. The scenario's fighter has the
two throws.

The chain fixture is a separate data set: the motion command `SPECIAL` (quarter-circle forward +
A2) and `CHAIN_COMMANDS` (`PUNCH`, `HEAVY`, `SPECIAL`); the moves `CHAIN_LIGHT` (`light`,
standing punch, 3 / 2 / 6, 30 damage), `CHAIN_HEAVY` (`heavy`, 4 / 3 / 12, 70 damage) and
`CHAIN_SPECIAL` (`special`, 6 / 3 / 20, 120 damage) with the cancels listed under Buffer and
cancels; `CHAIN_COMBAT_DATA` (those three, `buffer: 5`); `combatChainScript` (a 120-frame loop
for `COMBAT_LAB_ARENA`: player 0 walks in and plays the chain against a standing player 1); and
`CHAIN_SCENARIO`, the Combat Lab scenario that plays its first loop (a `CombatScenario` may
carry its own `commands` and `data`), and `CHAIN_STUN_SCENARIO`, in which player 1 hits player 0
and player 0 buffers its light during the hitstun (pressed on frame 46, out on 49).

Reaction data of the fixture hitboxes:

| Hitbox            | `hitstop` | `hitstun` | `pushback` | `launch` (`vx`, `vy`) | `level` | `blockstun` | `blockPushback` | `chip` |
| ----------------- | --------- | --------- | ---------- | --------------------- | ------- | ----------- | --------------- | ------ |
| jab               | 3         | 8         | 1000       | 300, 800              | mid     | 4           | 800             | 5      |
| flick             | 2         | 3         | 400        | 200, 500              | mid     | 2           | 300             | 0      |
| two-hit, group 0  | 2         | 5         | 800        | 200, 600              | mid     | 4           | 600             | 4      |
| two-hit, group 1  | 4         | 12        | 1600       | 500, 1000             | mid     | 6           | 1200            | 6      |
| two-hit, sourspot | 4         | 9         | 1000       | 300, 700              | high    | 5           | 800             | 3      |
| sweep             | 4         | 14        | 1200       | 400, 1200             | low     | 6           | 1000            | 7      |
| air kick          | 3         | 10        | 800        | 400, 600              | high    | 8           | 600             | 8      |
| air jab           | 2         | 7         | 600        | 300, 900              | high    | 5           | 400             | 4      |
| chain light       | 3         | 12        | 400        | 300, 800              | mid     | 8           | 400             | 2      |
| chain heavy       | 5         | 16        | 600        | 400, 900              | mid     | 10          | 600             | 5      |
| chain special     | 6         | 20        | 1500       | 600, 1200             | mid     | 12          | 1000            | 15     |
| lunge             | 4         | 14        | 800        | 300, 800              | mid     | 8           | 800             | 5      |
| low               | 4         | 14        | 600        | 300, 800              | low     | 8           | 600             | 3      |
| jump-attack       | 4         | 16        | 500        | 300, 600              | high    | 10          | 500             | 4      |
| overhead          | 5         | 18        | 800        | 400, 900              | high    | 10          | 800             | 6      |
| move-set sweep    | 4         | 16        | 600        | 300, 800              | low     | 10          | 600             | 5      |
| launcher          | 5         | 16        | 600        | 150, 1800             | mid     | 10          | 800             | 5      |
| wall-bounce       | 6         | 18        | 800        | 1000, 700             | mid     | 10          | 800             | 4      |
| ground-bounce     | 5         | 16        | 600        | 150, 1000             | mid     | 10          | 800             | 4      |
| super             | 10        | 30        | 1800       | 600, 1400             | mid     | 16          | 1200            | 20     |
| guard-cancel      | 5         | 24        | 1200       | 400, 900              | mid     | 8           | 400             | 2      |
| burst             | 6         | 20        | 1200       | 500, 900              | mid     | 8           | 300             | 0      |
| fireball          | 10        | 18        | 900        | 400, 1000             | mid     | 14          | 700             | 6      |

### The move-set pieces

Seventeen placeholder moves (`CHAIN_LIGHT` and the `MOVE_SET_*` moves) and their commands, one
per engine feature, are exported one by one. No export holds them all: a test or a scenario
builds the fighter it needs with `moveSetFighter(...moves)` and takes its commands from
`moveSetCommands(fighter)`:

- `moveSetFighter(...moves)`: a fighter with only those moves, in that order, and the shared
  parameters: `buffer: 5`, `maxHealth` 1000, `throwProtection` 6, the two resources (see Resource
  fixtures above), `gainOnBeingHit` 5 meter, the three named states (`MOVE_SET_STATE`, #542; see
  Named state fixtures above) and the hurtboxes below.
- `moveSetCommands(...fighters)`: the commands the fighters' moves name, of `FIXTURE_COMMANDS`,
  `SPECIAL`, `SUPER`, `FIREBALL`, `LUNGE`, `LAUNCHER`, `THROW`, `BACK_THROW`, `GUARD_CANCEL`,
  `BURST` and `HOP`, in that order.

A fixture fighter holds the moves its test's inputs reach, plus the moves their cancels name
(the schema rejects a cancel into an unknown move: the light brings the heavy and the special,
the heavy the special, the special the super) and every move that competes for the same input,
in the order given below. The pieces are engine test data. They began as the placeholder
fighter's move set, which is now the mannequin's own data
(`characters/mannequin/src/moves.ts`, authoritative for the character); the two are independent
and may diverge, and no test compares them.

`light` is `CHAIN_LIGHT` unchanged and `heavy` and `special` are
`MOVE_SET_HEAVY` and `MOVE_SET_SPECIAL`, the chain fixture's with one more cancel each, so the
chain is the cancel route light → heavy → special; `MOVE_SET_SUPER` is the
one move with a `cost` and the heavy's entry into the special out of its recovery the one costed
cancel (#326); `MOVE_SET_LOW`, `MOVE_SET_JUMP_ATTACK` and
`MOVE_SET_OVERHEAD` are new, `MOVE_SET_LUNGE` (#321) is the one move with `motion`, and the overhead
is the one move with a `proximity` box and the one flagged `airUnblockable` (#325), and
`MOVE_SET_SWEEP` and `MOVE_SET_LAUNCHER` are the two moves with a `knockdown` (#322), and
`MOVE_SET_BACK_THROW` and `MOVE_SET_THROW` the two throws (#323), and `MOVE_SET_WALL_BOUNCE`
and `MOVE_SET_GROUND_BOUNCE` the two moves with a `bounce` (#324), and `MOVE_SET_GUARD_CANCEL`
and `MOVE_SET_BURST` the two moves with `fromStun` (#339), and `MOVE_SET_FIREBALL` the one
move with a `projectile` (#327). The order to list them in is super,
special, fireball, heavy, light, lunge, low, jump-attack, overhead, sweep, launcher, back-throw, throw,
wall-bounce, ground-bounce, guard-cancel, burst: the super's command also fires `punch`, the special's `kick`, the
fireball's `heavy`, back +
A5 also fires `throw`, and the earlier move wins (the super only with 50 meter; without it the
light starts); the two bounce moves are the only crouching moves of the `lunge` and
`launcher` commands, so their place decides nothing. The guard cancel's chord (A3 + A4) also
fires `heavy` and `lunge`, and the burst's (A4 + A6) `lunge` and `launcher`: a neutral standing
fighter always starts the heavy or the lunge with them (a crouching one the sweep or the wall
bounce), which come first and are free, so listed after them the two `fromStun` moves start only
out of their stun, where no other move can. The sweep is on
crouching `heavy` and the launcher on its own A6 command on purpose: before ticket 0633 a
crouching `kick` move would have taken the special's quarter-circle input pressed on the first
forward tick; the hold (Buffer and cancels, case 1) now keeps the special, but a crouching `kick`
would still change what a held crouch plus A2 does. All
values are authored placeholders, chosen so each move has one job:

| Move (`id`)     | Command, stance                    | S / A / R (total) | Damage | Level | On hit | On block | Hitbox (x, y, width, height)        | Why                                                                                                                                                       |
| --------------- | ---------------------------------- | ----------------- | ------ | ----- | ------ | -------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `light`         | `punch` (A1), standing             | 3 / 2 / 6 (11)    | 30     | mid   | +5     | +1       | 3000, 8000, 5000, 2000              | Fastest move and the chain starter: safe, low damage, cancels on hit into heavy and special.                                                              |
| `heavy`         | `heavy` (A3), standing             | 4 / 3 / 12 (19)   | 70     | mid   | +2     | −4       | 3000, 6000, 7000, 3000              | More reach and damage, punishable on block unless cancelled into special (hit or block).                                                                  |
| `low`           | `punch` (A1), crouching            | 5 / 3 / 8 (16)    | 40     | low   | +4     | −2       | 3000, 500, 6000, 2500               | Beats a standing guard; slower and weaker than the light, so guarding low is not free.                                                                    |
| `jump-attack`   | `kick` (A2), airborne              | 5 / 10 / 10 (25)  | 60     | high  | —      | —        | 3000, 3500, 3500, 6500              | Beats a crouching guard from the air; long active window, reaches below the feet.                                                                         |
| `overhead`      | `kick` (A2), standing              | 12 / 3 / 15 (30)  | 80     | high  | +1     | −7       | 5500, 7500, 5000, 5000              | Beats a crouching guard from the ground; the slowest startup, so it can be seen coming. Proximity box 16000 ahead; air-unblockable.                       |
| `special`       | `special` (↓ ↘ → + A2), standing   | 6 / 3 / 20 (29)   | 120    | mid   | −2     | −10      | 3000, 5000, 9000, 4000              | The chain ender: most reach and damage, never safe on its own; cancels into the super on hit or block (frames 7..14).                                     |
| `super`         | `super` (↓ ↘ → + A1), standing     | 8 / 4 / 24 (36)   | 200    | mid   | +3     | −11      | 2000, 4000, 11000, 7000             | Costs 50 meter: the biggest hit, and the special's cancel target.                                                                                         |
| `lunge`         | `lunge` (A4), standing             | 4 / 3 / 12 (19)   | 60     | mid   | 0      | −6       | 3000, 7000, 6000, 3000              | Closes distance: 6000 forward on frames 1..6 (see Move motion); punishable on block.                                                                      |
| `sweep`         | `heavy` (A3), crouching            | 6 / 3 / 18 (27)   | 70     | low   | +22    | −10      | 3000, 0, 7000, 2000                 | Knocks down for 30 on hit (knockdown advantage); badly punishable on block.                                                                               |
| `launcher`      | `launcher` (A6), standing          | 6 / 3 / 14 (23)   | 60     | mid   | —      | −6       | 2500, 5000, 5000, 6000              | Launches a grounded defender for a juggle; it goes down for 12 on landing.                                                                                |
| `back-throw`    | `back-throw` (back + A5), standing | 3 / 2 / 20 (25)   | 90     | —     | +43    | —        | throw box 1000, 5000, 5000, 6000    | Beats a guard at close range; puts the defender 8000 behind, down for 30.                                                                                 |
| `throw`         | `throw` (A5), standing             | 3 / 2 / 20 (25)   | 90     | —     | +43    | —        | throw box 1000, 5000, 5000, 6000    | Beats a guard at close range; puts the defender 8000 in front, down for 30.                                                                               |
| `wall-bounce`   | `lunge` (↓ + A4), crouching        | 7 / 3 / 20 (30)   | 50     | mid   | —      | −12      | 3000, 2000, 6500, 5000              | Launches low toward the wall behind the defender, which rebounds once per combo for a follow-up and goes down for 20; 80 and hitstop 10 on a counter-hit. |
| `ground-bounce` | `launcher` (↓ + A6), crouching     | 8 / 3 / 16 (27)   | 55     | mid   | —      | −8       | 2500, 3000, 5000, 6000              | Launches; the defender rebounds off the ground once per combo, still juggleable, and goes down for 16 on the next landing.                                |
| `guard-cancel`  | `guard-cancel` (A3 + A4), standing | 4 / 3 / 20 (27)   | 40     | mid   | +2     | −14      | 2000, 5000, 9000, 6000              | Starts out of blockstun for 25 meter: beats an attacker who keeps attacking into a guard; blocked, it is punished.                                        |
| `burst`         | `burst` (A4 + A6), standing        | 3 / 3 / 24 (30)   | 20     | mid   | +16    | −18      | −6000, 2000, 17000, 12000           | Starts out of hitstun for 1 focus: hits all around and knocks down for 30, ending the attacker's combo; blocked, it is punished.                          |
| `fireball`      | `fireball` (↓ ↘ → + A3), standing  | 12 / 2 / 28 (42)  | 60     | mid   | —      | —        | projectile −1500, −1500, 3000, 3000 | Throws a projectile from move frame 12 (6000 ahead, 10000 up, 600 a tick, 160 ticks): zoning at range; slow to throw, one on screen.                      |

On hit and on block are the frame advantage of a hit on the first active frame:
`hitstun − (T − 1 − k)` and `blockstun − (T − 1 − k)` with `T` the total and `k` the startup
(see Hitstun and frame advantage); the sweep's on hit is its knockdown advantage, and a throw's
is release to wake-up (see Throws; a throw cannot be blocked). The fireball's depends on how far its projectile flew,
and includes its 10 ticks of hold. The jumping
attack's depends on when it lands, the launcher's on hit on when the defender lands (+45
against a standing defender at the wall, see Knockdown and launchers), and the bounce moves' on
when the defender lands after its rebound (see Counter-hits and bounces). Boxes are in
sub-units from the fighter origin, facing right; each one lies over the staff in the move's
clip on its first active frame (the mannequin's clips, `characters/mannequin/src/clips.ts`,
checked by eye with the combat boxes overlay of the Integration Lab). The hurtboxes fit
`MANNEQUIN_RIG`:
standing 4000 × 17500, crouching 4000 × 10500, both centred on the origin, airborne 2400 ×
15500 from 2000 up.

## Usage

```ts
import { combatBoxes, type FighterCombatData } from '@mortal-doctrine/combat';
import { FIXTURE_COMBAT_DATA, FIXTURE_COMMANDS } from '@mortal-doctrine/combat/testing';
import { InputBit } from '@mortal-doctrine/sim-core';
import { createInitialState, step } from '@mortal-doctrine/simulation';

const data: FighterCombatData = FIXTURE_COMBAT_DATA;
let state = createInitialState({ commands: FIXTURE_COMMANDS, combat: [data, data] });
const { state: next, events } = step(state, [InputBit.A1, 0]);
// events: command "punch", then { type: 'move-start', frame: 0, player: 0, move: 'jab' }
// next.combat[0].action: { kind: 'move', move: 'jab', frame: 0, connected: [], blocked: [] }
const [p0] = combatBoxes(next.combat, next.fighters); // hurtboxes and (from frame 3) hitboxes
```

Who calls it: `simulation` (`step`, the state schema), `replay` (the options schema), and the
Studio Combat Lab (`/labs/combat`), which draws `combatBoxes` and `pushboxOf` for the fixture
moves, shows both fighters' health and marks the frame a hit registers (readout and contact
cross), and shows player 2's stun state, the hitstop left and the frame advantage measured from
the events of the latest hit or block. Its P2 guard setting (`none`, `stand`, `crouch`) makes
player 2 hold back or down-back on every tick, and a Last block readout names each block. Its
chain scenario plays `CHAIN_SCENARIO`: a P1 sequence readout lists the moves player 1 started
with how each ended, a P1 buffer readout shows the buffered commands and their frames left, and
the timeline has one row per move, with cancel windows labelled by condition and the cancelled
frame and the frame a command was buffered on marked; a command buffered while player 1 is
stunned (`CHAIN_STUN_SCENARIO`) is marked in a last row by its frame number. P1 and P2 combo
readouts show each fighter's live combo (`3 hits, 220 damage`), or `-` without one. Its
fireball scenario (`FIREBALL_SCENARIO`) draws the projectile's hitbox as player 1's hitbox while
it flies. Its throw scenario (`THROW_SCENARIO`) draws player 1's throw box (`combatBoxes`'
`throw`) on the whiffing throw's active frames, labelled `P1 grab`.

## Tests

`pnpm --filter @mortal-doctrine/combat test`: frame tables of `movePhase`, the three updates,
literal `combatBoxes` rectangles for every frame of `TWO_HIT` in both facings, the cross-check
and schema rejections; `tests/hits.test.ts`: the overlap boundary table (±1 sub-unit on all four
edges), groups, sweetspot choice, whiffs, trades, the health clamp and the `hit` event shape;
`tests/reactions.test.ts`: the reaction to a hit (grounded, airborne, interrupts, trades, two
groups on one tick, re-hits), the hitstop table, the stun counters and landing recovery, and
`reactionMovement`; `tests/blocking.test.ts`: the guard table (all nine cells), who cannot
block, the cross-up rule, chip and the `block` event, several hits on one tick, blockstun and
the block fields' schema; `tests/buffer.test.ts`: the buffer boundary table (recovery, hitstun,
blockstun, landing recovery; `buffer` 0, 1 and 4), ageing, reset, single use, frozen ticks and
the buffer schema; `tests/cancels.test.ts`: the window (`from − 1`, `from`, `to`, `to + 1`) by
outcome (hit, block, whiff) table for each `on`, the mixed hit-and-block move, the cancel's
events, target selection and the cancel and `blocked` schema; `tests/combo.test.ts`: the
scaling table (one named row per hit number 1..7, the minimum of 1, 0-damage rows), damage
without scaling, the total before the clamp and unscaled chip, hit numbering, the end of a combo
in phase 3 and through landing, blocks, the juggle limit (at the limit, after landing, no limit,
two groups on one tick) and the combo schema rules; `tests/motion.test.ts`: the `motion` schema
(valid, absent, each rejection with its path) and `moveMotion` (every lunge frame in both
facings, neutral, stun, a move without motion, hitstop, +0 for a mirrored 0);
`tests/proximity.test.ts`: the `proximity` schema, the projected box in `combatBoxes` (frames,
mirroring), every condition of `updateProximityGuard`, the flag's removal (also by a block) and
the `guarding` schema; `tests/air-block.test.ts`: the `airBlock` / `airUnblockable` schema, who
blocks in the air (the switch, back, levels, stuns, the unblockable move), and `air-blockstun`
(start, lock, not `pushed`, countdown, landing recovery); `tests/knockdown.test.ts`: the
`launchGrounded` / `knockdown` schema and the stun `down` field and maxima, the combo rule for
`falling`, `down` and `wakeup`, the launch of a grounded defender (`falling` or `air`, a ground
hit, the next one an air hit; without the flag `hitstun`, blocked `blockstun`), each knockdown
cell, `falling` → `down` on landing with `combo-end`, re-hit of `falling`, `down` → `wakeup` →
neutral and no hurtboxes in `down` and `wakeup`; `tests/throw.test.ts`: the `throw` and
`throwProtection` data round trip and each rejection with its path (air throw, throw with
hitboxes, tech window, damage frame, negative protection, `thrown` without a `throw` and the
reverse, a sequence frame at or above `frames`, the protection counter's range), the throw box
on active frames and the connect tick only, `throwPlacement`, a buffered command that does not
tech, the protection countdown across hitstop, and a protected or stunned defender that is not
thrown;
`tests/counter-hit.test.ts`: which hits are counter-hits (startup and active, also a throw's, not
recovery, neutral, stunned, or a throw's damage `hit`), the same state but the flag without a
bonus, the bonus overrides (damage scaled in health, event and combo; hitstun; a grounded
defender launched; hitstop) and the merged hitbox's rejections with their paths, and a trade
with both bonuses and its mirror; `tests/bounce.test.ts`: the `bounce` schema (each rejection
with its path, the wall rule, the pending rebound only on `air` / `falling`, the counts), the
pending rebound of a hit (launched, airborne, ignored on a grounded reaction, replaced by a
re-hit, kept by a later hit's combo, kept through phase 3), the wall rebound (event, stun and
count, the direction for both walls and both facings, +0, once only, at the limit, away from
the wall, grounded at the limit, hitstop), the ground rebound (no landing, at the limit, counts
apart from the wall's, no contact for the other surface), the juggle limit and the event order;
`tests/resources.test.ts`: the `resources` schema (each rejection with its path: duplicate id,
`start` above `max`, `max` not above 0, an empty list, an amount of 0, every kind of undeclared
name, a cost or whiff gain on a throw, a gain in `counter`), no fixture resource id in the engine
source, the slice (`start`, data order, absent without data, each rejection with its path), each
gain source (hit, block, counter-hit, trade, whiff completed and landed, none when cancelled or
interrupted, a throw's damage), the clamp, costs (refused and kept in the buffer, ageing, spent
on start, a buffered command starting on the tick its whiff gain arrives, the next move on an
unaffordable command), free and costed cancel entries with list order, and `setResource`;
`tests/stun-actions.test.ts`: the `fromStun` schema (each rejection with its path: empty, an
unknown stun key, `after` below 0, `limit` not above 0, an undeclared resource, an airborne or
throw move), the stun's `elapsed` and the slice's `stunUses` (the round trip with its key order,
each rejection with its path), a hitstun entry out of hitstun only and a blockstun entry out of
blockstun only, no start in any other stun kind, the stance, move-list order, a stun ending on
the tick, the cost (refused and kept in the buffer, spent on start, summed with the move's), a
press during hitstop, `thrown` with the tech still working, `after` (the boundary, a buffered
command, frozen ticks, the cap, a new hit), `limit` (per move and kind, not counted without
one), the start tick's events with and without a combo, and a hit on the start tick.
Integration through `step` (frame tables, the lock, stance and priority, event order, symmetry,
3,600-frame determinism with mid-move restore, validation) is in
`packages/simulation/tests/combat.test.ts`, and for hits (first hit tick at the boundary,
hit-once and multi-hit tables, trade mirror symmetry, restore between two hits) in
`packages/simulation/tests/hits.test.ts`, and for reactions (hitstop and hitstun frame tables,
measured frame advantage, pushback mid-screen and in both corners, the air-hit trajectory,
interrupts, mirror symmetry, determinism, restore mid-hitstop and mid-stun, validation) in
`packages/simulation/tests/reactions.test.ts`, and for blocking (blockstun table, block
advantage, a blocked two-hit, block pushback, mirror symmetry, determinism, restore
mid-blockstun, validation) in `packages/simulation/tests/blocking.test.ts`, and for buffering
and cancels (the buffer boundary in all four situations, the chain as a true combo with its
frame tables, a command during hitstop, a cancel on block, mirror symmetry, 3,600-frame
determinism, restore with a buffered command, inside a cancel window and with a `blocked`
record, validation) in `packages/simulation/tests/buffer-cancels.test.ts`; replay coverage,
including a hitting session and the chain, in `packages/replay/tests`. The move set through
`step` (each move's frame table, hit and block results, the chain as one combo, the guard levels)
is in `packages/simulation/tests/move-set.test.ts`. Combos through `step` (the chain and the
two-hit as one combo, a new combo after `stun-end`, exact event frame tables, scaling, the
juggle limit through air and landing, mirror symmetry, 3,600-frame determinism, restore
mid-combo, validation) are in `packages/simulation/tests/combo.test.ts`, and a replay of a
scaled combo session with a juggle limit in `packages/replay/tests`.
Motion through `step` (the lunge's steps in open space for both players and mirrored, into a
pinned opponent, into its own wall, against the separation limit; across hitstop, interrupted,
completed and cancelled; the hop's take-off and landing; an airborne move with motion ending
`landed`; restore on every tick) is in `packages/simulation/tests/motion.test.ts`.
Knockdown through `step` (one named test per transition with exact ticks and events, none
advancing during hitstop, invulnerability on every tick of `down` and `wakeup`, the reversal
table with `buffer` 5 and 0, a launcher juggle with scaling and the juggle limit, the sweep's
`combo` and `combo-end`, both frame tables above, mirror symmetry, determinism and restore on
every tick) is in `packages/simulation/tests/knockdown.test.ts`, and its replay in
`packages/replay/tests/knockdown.test.ts`.
Throws through `step` (connect, a guarding defender, a defender in a move, a whiff; one named
test per protection rule with both sides of each boundary; the forward and back throw frame
tables and the back throw in the corner; the tech window edges, back + A5 as one tech, the tech
tick's events and the pushback tables mid-screen and against the wall; two throws on one tick
and their mirror; strike versus throw; a session with a connect, a whiff, a back throw and a
tech under restore on every tick and mirroring; the version-3 rejection) are in
`packages/simulation/tests/throw.test.ts`, the move set's two throws in `move-set.test.ts`, and
that session's replay in `packages/replay/tests/throw.test.ts`.
Counter-hits through `step` (the wall bounce's bonus on an overhead's startup, the same hit on a
neutral defender, a light beating a throw's startup, a trade, mirror symmetry, restore on every
tick) are in `packages/simulation/tests/counter-hit.test.ts`; bounces through `step` (the wall
bounce away from the corner and at it with exact ticks, a follow-up air hit, a ground bounce
after a wall bounce in one combo, the ground bounce alone and with a follow-up, the juggle
limit, the phase-5 event order, the state round trip, the version-4 rejection, mirror symmetry,
restore on every tick) in `packages/simulation/tests/bounce.test.ts`, and a session with a
counter-hit wall bounce and a ground bounce, restored with a rebound pending and after one, and
replayed, in `packages/replay/tests/bounce.test.ts`.
Resources through `step` (each gain on its tick, the clamp, focus apart from meter, the super
refused and paid, a buffered super, the super and costed cancels with 100, 50 and 29 meter, the
state round trip and the version-5 rejection, a session that gains, spends and cancels under
restore on every tick, the runner's `setResource`) are in
`packages/simulation/tests/resources.test.ts`, and that session restored mid-sequence and
replayed in `packages/replay/tests/resources.test.ts`.
The knock-out and the round reset (`tests/knockout.test.ts`: `knockOut` per stance and stun, the
`ko` schema rules, no wake-up, no refill, no contact for either fighter, the `decided` flag: no
strike, throw or projectile, holds and hitstop counting, a throw's damage tick skipped and its
release kept, the same results without it, `resetCombat`); rounds
and the match through `step` are in `packages/simulation/tests/match.test.ts`, and a recorded
match replayed in `packages/replay/tests/match.test.ts`.
Actions out of stun through `step` (the burst and the guard cancel from a press during hitstop,
each refused without its resource and out of the other stun, neither from neutral, a hit on the
start tick, the counterplay of each with exact ticks, a session with `after` and `limit` under
restore on every tick, the state round trip and the version-6 rejection) are in
`packages/simulation/tests/stun-actions.test.ts`, and that session restored mid-stun and
replayed in `packages/replay/tests/stun-actions.test.ts`.
Projectiles: `tests/projectiles.test.ts` (the schema rejections with their paths, the step's
travel, the `expired` and `off-screen` boundaries in both directions, the spawn and its limit,
the clash, `projectileBoxes`, the hold in phases 3, 5 and 6 and in `reactionMovement`); through
`step` (spawn in both facings, flight, each removal reason, the limit, combo scaling, the guard
table per level, the counter-hit, `maxAirHits`, never the owner, the hold with the burst and
`elapsed`, the corner against a strike, the owner hit or thrown after the release and hit before
the spawn, the state round trip and the version-7 rejection, restore on every tick) in
`packages/simulation/tests/projectiles.test.ts`, and a session with fireballs from both players
restored mid-flight and replayed in `packages/replay/tests/projectiles.test.ts`.
Named state: `tests/state.test.ts` (the schema rejections with their paths for the data, the
effects and the slice, the initial values, each op at each point, the events and their order,
the timer under hitstop and under a projectile's hold, the parse key order); through `step`
(each point's change in the snapshot of its tick, the timed mode's exact end, the clamps, the
hitstop rule, the phase-3 and phase-6 event order, no reset through an interrupted move, a
knockdown and a hitstun, mirror symmetry, the state round trip and the version-8 rejection,
restore on every tick and mid-timer) in `packages/simulation/tests/state.test.ts`, and a session
restored mid-timer and replayed, with a version-8 recording reporting a desync, in
`packages/replay/tests/state.test.ts`.
Conditions: `tests/conditions.test.ts` (the `requires` schema with each failing path on a move
and on a cancel entry, the mode-switched command and the exact tick a timed mode returns, each
comparison, the resource read before the cost and after the whiff gain, the conditional cancel
per window frame and flag, skip-to-next for a failing condition and for an unaffordable cost,
the buffer from neutral and through a cancel, `fromStun` with cost and `limit`, and the query:
purity, each reason, the next-tick rule, hitstop and a hold); through `step` (the same frame
tables, the query against what `step` starts on every unfrozen tick of a 3,600-tick run for
both players, mirror symmetry, determinism, restore on every tick, mid timed mode and inside the
conditional cancel window) in `packages/simulation/tests/conditions.test.ts`, and the session
restored and replayed in `packages/replay/tests/conditions.test.ts`.
The whole system with the move set (M2.13 #253): `apps/studio/tests/integration-soak.test.ts`
(every move of the move set starts in ten simulated minutes, under seeded restores and replay),
`integration-mirror.test.ts` (a 7,800-frame scripted fight with hits, blocks and combos equals
its player-swapped mirror on every tick), `integration-replay.test.ts` (equal HUD views, effects,
cues and camera in playback) and `e2e/studio-sandbox.spec.ts` (a recorded player 2 fight plays
back to the same health and combo readouts). Throughput: `pnpm bench`
(`packages/simulation/tests/step.bench.ts`).
