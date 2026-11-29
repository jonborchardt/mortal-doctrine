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
chip damage and blockstun and is pushed back (see Blocking).

**Non-goals (later M2 tickets):** air blocking, proximity guard, guard break and parries (not
planned yet); buffering and cancels
(#245: a command recognised during hitstop or stun starts nothing); combo counting, damage
scaling and juggle limits (#246); KO, rounds and match flow (M4: health stays at 0 and nothing
else happens); moves that move the fighter; launching a grounded defender, knockdown, wake-up,
counter-hit, wall bounce; throws, projectiles, meter; screen shake, hit sparks, audio and
visual-only freezes (presentation). No character move lists: move sets are data passed in by
the caller, and the ones here are `./testing` placeholders.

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
  still deals; optional, parsing fills in 0).
  Hurtboxes are plain boxes. A group may have several boxes on one frame (e.g. a sweetspot
  listed before a sourspot) and may span several ranges (one hit with a changing shape); a
  multi-hit move uses one group per hit.
- **Move** `{ id, command, stance, startup, active, recovery, hitboxes, hurtboxes }`. `id` and
  `command` are non-empty; `command` is the id of the command definition that starts the move;
  `stance` is `standing`, `crouching` or `airborne`; `startup ≥ 0`, `active ≥ 1`, `recovery ≥ 0`
  and the total `T = startup + active + recovery` is an int32. Move frames are numbered
  `0..T−1`: startup first, then active, then recovery (`movePhase`).
- `hitboxes` and `hurtboxes` are lists of `{ from, to, boxes }` over move frames, inclusive,
  with `0 ≤ from ≤ to < T`, ascending and non-overlapping within a list. A **hitbox** range lies
  inside the active window `[startup, startup + active − 1]` and has at least one box. A
  **hurtbox** range replaces the default hurtboxes on its frames; an empty `boxes` means the
  fighter has no hurtbox there.
- **Fighter combat data** `{ maxHealth, moves, hurtboxes: { standing, crouching, airborne } }`:
  the starting health (> 0), the move list (ids unique, order is priority) and the default
  hurtboxes per stance. Omitted from `createInitialState`, a fighter gets
  `DEFAULT_FIGHTER_COMBAT_DATA`: `maxHealth` 1000, no moves, no hurtboxes.
- **Slice** `combat: [{ data, action, health, hitstop }, …]`. `health` starts at
  `data.maxHealth` and stays in `0..maxHealth`. `hitstop` (≥ 0) is the number of frozen ticks
  still to come; it is one freeze, so both fighters' values must be equal. `action` is one of:
  - `{ kind: 'neutral' }`;
  - `{ kind: 'move', move, frame, connected }`, where `move` names a move in `data`,
    `0 ≤ frame < T`, and `connected` lists the hit groups that already hit in this move
    instance: ascending, unique, each a group of the move (a new move instance starts with
    `[]`);
  - `{ kind: 'stun', stun, frames, velocity }`: no control. `stun` is `hitstun` (hit on the
    ground), `blockstun` (blocked), `air` (hit in the air, lasts until landing) or `landing`
    (recovery after that).
    `frames` (≥ 0) counts the unfrozen stunned ticks still to come: at most `LANDING_RECOVERY`
    for `landing` and always 0 for `air`. `velocity` is `{ vx, vy }` while the hit's pushback
    or launch has not been handed to movement yet (`vx` away from the attacker), else `null`.

Invalid data is rejected with the failing path, e.g. `state.combat.0.data.moves.1.startup`,
`state.combat.0.data.moves.0.hitboxes.0.boxes.0.hitstun`,
`state.combat.0.data.moves.0.hitboxes.0.boxes.0.level`, `state.combat.1.action.frames` or
`state.combat.1.hitstop`.

## Phases and timing (D2)

`step` runs: (1) input history, (2) commands, (3) **combat actions**, (4) movement, (5) **combat
landing**, (6) **combat hits**, (7) collect events, then `frame + 1`.

- **Phase 3, `updateCombatActions`**, per fighter in player order, reads the start-of-tick
  fighters and this tick's `command` events. A running move's `frame` goes up by 1; if it reaches
  `T` the action becomes neutral (`move-end`, reason `completed`). A `hitstun`, `blockstun` or
  `landing` stun
  whose `frames` is 0 ends: the action becomes neutral (`stun-end`); otherwise `frames` goes
  down by 1 (an `air` stun just continues) and a pending `velocity` is cleared, because movement
  gets it on this tick. Then, if the fighter is neutral (also when its move or stun just ended),
  move selection runs.
- **Phase 5, `updateCombatLanding`**, reads the end-of-tick fighters: a fighter in a move whose
  `stance` is `airborne` and who is grounded becomes neutral (`move-end`, reason `landed`), and
  a grounded fighter in `air` stun enters `landing` stun (`stun-start`, kind `landing`).
- **Phase 6, `updateCombatHits`**, reads the slice after phase 5, the end-of-tick fighters and
  this tick's raw input frames (for the guard only), so it sees exactly the boxes `combatBoxes`
  returns for the state after the tick (see Hits), decides which hits are blocked (see
  Blocking) and gives every fighter that was hit or blocked its reaction (see Hit reactions).
- **Hitstop.** While the slice's `hitstop` is above 0 at the start of a tick, the tick is
  frozen: phases 3 and 5 return the slice unchanged, and phase 6 tests nothing and only lowers
  `hitstop` by 1. Each function decides this from the slice it is given.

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
tick the previous one ends; that is not a cancel (cancels are #245), and a move therefore costs
exactly `T` ticks.

An airborne move cut short by landing is the one exception: it is neutral from the landing tick
on. An airborne move shorter than the rest of the jump ends in the air with `completed`.

## Move selection (D3)

The stance is taken from the **start-of-tick** fighter: not grounded is `airborne`, else the
`crouching` flag decides between `crouching` and `standing`. The first move **in move-list
order** whose `command` is among the command ids fired for that player this tick and whose
`stance` equals that stance starts. The order of the command definitions does not matter, and
nothing is consumed. Moves start only from neutral: a command that fires during a move starts
nothing.

Consequences worth knowing:

- Pressing down plus a button from standing starts the standing move (the fighter is not
  crouching yet), and the lock then prevents the crouch.
- **Landing tick.** A fighter who is airborne at the start of tick L and lands during tick L
  still starts the airborne move: selection never looks ahead at movement. Phase 5 ends it in
  the same tick. Frame L carries, in order, `command`, `move-start`, `land`, `move-end`
  `landed`; the state after tick L is neutral and grounded; the lock covered tick L only, and an
  airborne lock changes nothing in movement, so the fighter's position is the same as without
  the move. Presentation sees a `move-start` / `move-end` pair with nothing between.

## Movement lock (D4)

`lockedFighters(slice)` is `[boolean, boolean]`: the action is a move or a stun. `step` computes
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
  corner rule below.

## Events (D5)

```ts
{ type: 'move-start', frame, player, move }
{ type: 'move-end', frame, player, move, reason: 'completed' | 'landed' | 'interrupted' }
{ type: 'hit', frame, attacker, defender, move, damage, contact: { x, y } }
{ type: 'block', frame, attacker, defender, move, damage, contact: { x, y } }
{ type: 'stun-start', frame, player, kind: 'hitstun' | 'blockstun' | 'air' | 'landing' }
{ type: 'stun-end', frame, player }
```

Frozen, stamped with the processed frame; `move` is the move id. `hit` fields: `attacker` and
`defender` are player indices (`0 | 1`, always different); `move` is the attacker's move id;
`damage` is the chosen hitbox's `damage` (not the health actually lost, which is less at the
clamp); `contact` is the integer centre of the chosen hitbox/hurtbox intersection (frozen), for
effects. `block` replaces `hit` for a blocked hit and has the same fields, with `damage` holding
the hitbox's `chip`. `move-end` `interrupted` is the move of a fighter that was hit.
`stun-start` is on the tick a stun state begins (the hit or block tick for `hitstun`,
`blockstun` and `air`, the landing tick for `landing`);
`stun-end` is on the tick control returns (the fighter is neutral and may start a move on that
same tick). A hit on a fighter that is already stunned emits a new `stun-start` only, and an
`air` stun turning into `landing` emits no `stun-end`.

Order within a frame: `command` events; phase 3 by player, within a player `move-end` or
`stun-end`, then `move-start`; movement events (`jump`, `land`, `wall-contact`); phase 5 by
player, `move-end` `landed` or `stun-start` `landing`; phase 6 every `hit` or `block` by
attacker, within an attacker by the data position of each group's first box active on this
frame, and then per fighter that was hit or blocked, in player order, `move-end` `interrupted`
(if it was in a move) and `stun-start`. So `land` precedes `move-end` `landed` and `stun-start`
`landing`, a `hit` or `block` precedes the `move-end` and `stun-start` it causes, and player 0 precedes player 1 inside each
phase.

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
can hit on one tick (one `hit` each), and restoring a state mid-move keeps the record. At
`health` 0 nothing else happens and later hits still register. Every fighter that took a hit
then reacts (next section); an attacker that was itself hit on the same tick loses its move, so
its `connected` record goes with it.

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

## Hit reactions (D9)

A fighter that takes one or more hits on tick H reacts to the **first** of them in event order;
that hit's hitbox (the one that also gives `damage`) supplies `hitstun`, `pushback` and `launch`.
Both fighters' `hitstop` becomes the **largest** `hitstop` among all hits of the tick, so a trade
freezes both for the longer one. In the state after tick H:

- the defender's action is a stun. If it was in a move (startup, active or recovery alike), the
  move ends first: `move-end` `interrupted`, then `stun-start`;
- grounded at the end of tick H: `{ stun: 'hitstun', frames: hitstun, velocity: { vx: pushback,
vy: 0 } }`; airborne: `{ stun: 'air', frames: 0, velocity: launch }`;
- nothing has moved yet: the velocity is pending.

A hit on a fighter that is already stunned (any kind) does the same again: the reaction restarts
from the new hitbox. A trade stuns both fighters.

### Hitstop

Ticks `H + 1 .. H + hitstop` are frozen. On a frozen tick input history and command recognition
run as usual, so `command` events still fire on the tick the button is pressed, but no action
counter advances, no move starts or ends, movement returns both fighters unchanged (`x`, `y`,
`vx`, `vy`, everything), no landing is processed and no hit is tested. A command recognised
during hitstop starts nothing later either (buffering is #245). `U = H + hitstop + 1` is the
first unfrozen tick.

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

1. is **grounded** (end-of-tick fighter),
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
always does: there is no proximity guard, so a standing guard in open space can walk out of
range. Crouching fighters do not walk. Guard height cannot change during blockstun (a locked
fighter keeps `crouching`). Air blocking, guard break and parries do not exist.

## Box query (D6)

`combatBoxes(combat, fighters)` returns per fighter `{ hurtboxes, hitboxes }` as world
rectangles `{ x, y, width, height }` with `x` the left and `y` the bottom edge; hitboxes
(`WorldHitbox`) also carry the rest of their data unchanged (`group`, `damage`, `hitstop`,
`hitstun`, `pushback`, `launch`, `level`, `blockstun`, `blockPushback`, `chip`), and both lists
keep data order:

- facing `1`: `x = fighter.x + box.x`; facing `-1`: `x = fighter.x − box.x − box.width`;
  `y = fighter.y + box.y`.
- In a move: the hitboxes of the range covering the move frame (none otherwise), and the
  override hurtboxes if a hurtbox range covers the frame, otherwise the default hurtboxes of the
  fighter's current stance.
- Neutral or stunned: the default hurtboxes of the current stance and no hitboxes.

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
| `reactionMovement(slice, fighters)`                                                        | `{ frozen, velocity, pushed }` for `MovementContext` (D4)        |
| `Move`, `FighterCombatData`, `MovePhase`                                                   | Data types                                                       |
| `DEFAULT_FIGHTER_COMBAT_DATA`                                                              | `maxHealth` 1000, no moves, no hurtboxes                         |
| `initialCombat(data?)`                                                                     | Both fighters neutral at `maxHealth`, no hitstop                 |
| `updateCombatActions(slice, { frame, fighters, commands })`                                | Phase 3: advance, complete, count stun, select. Pure             |
| `updateCombatLanding(slice, { frame, fighters })`                                          | Phase 5: end airborne moves, start landing recovery. Pure        |
| `updateCombatHits(slice, { frame, fighters, inputs })`                                     | Phase 6: hits, blocks, damage, reactions, hitstop (D8–D10). Pure |
| `lockedFighters(slice)`                                                                    | `[boolean, boolean]` for `MovementContext.locked`: move or stun  |
| `moveFrames(move)`, `movePhase(move, frame)`                                               | `T`; `startup`, `active` or `recovery` for a move frame          |
| `combatBoxes(slice, fighters)`, `WorldBox`, `WorldHitbox`, `FighterBoxes`, `CombatFighter` | The box query (D6)                                               |
| `unknownMoveCommands(data, commandIds)`                                                    | The cross-check (D7)                                             |
| `CombatEvent`, `MoveStartEvent`, `MoveEndEvent`, `HitEvent`, `BlockEvent`                  | Event types (D5)                                                 |
| `StunStartEvent`, `StunEndEvent`                                                           | Event types (D5)                                                 |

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
loop: blocks, chip and hits); `mirrorBoxes(boxes, width)`.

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
// next.combat[0].action: { kind: 'move', move: 'jab', frame: 0, connected: [] }
const [p0] = combatBoxes(next.combat, next.fighters); // hurtboxes and (from frame 3) hitboxes
```

Who calls it: `simulation` (`step`, the state schema), `replay` (the options schema), and the
Studio Combat Lab (`/labs/combat`), which draws `combatBoxes` and `pushboxOf` for the fixture
moves, shows both fighters' health and marks the frame a hit registers (readout and contact
cross), and shows player 2's stun state, the hitstop left and the frame advantage measured from
the events of the latest hit or block. Its P2 guard setting (`none`, `stand`, `crouch`) makes
player 2 hold back or down-back on every tick, and a Last block readout names each block.

## Tests

`pnpm --filter @mortal-doctrine/combat test`: frame tables of `movePhase`, the three updates,
literal `combatBoxes` rectangles for every frame of `TWO_HIT` in both facings, the cross-check
and schema rejections; `tests/hits.test.ts`: the overlap boundary table (±1 sub-unit on all four
edges), groups, sweetspot choice, whiffs, trades, the health clamp and the `hit` event shape;
`tests/reactions.test.ts`: the reaction to a hit (grounded, airborne, interrupts, trades, two
groups on one tick, re-hits), the hitstop table, the stun counters and landing recovery, and
`reactionMovement`; `tests/blocking.test.ts`: the guard table (all nine cells), who cannot
block, the cross-up rule, chip and the `block` event, several hits on one tick, blockstun and
the block fields' schema.
Integration through `step` (frame tables, the lock, stance and priority, event order, symmetry,
3,600-frame determinism with mid-move restore, validation) is in
`packages/simulation/tests/combat.test.ts`, and for hits (first hit tick at the boundary,
hit-once and multi-hit tables, trade mirror symmetry, restore between two hits) in
`packages/simulation/tests/hits.test.ts`, and for reactions (hitstop and hitstun frame tables,
measured frame advantage, pushback mid-screen and in both corners, the air-hit trajectory,
interrupts, mirror symmetry, determinism, restore mid-hitstop and mid-stun, validation) in
`packages/simulation/tests/reactions.test.ts`, and for blocking (blockstun table, block
advantage, a blocked two-hit, block pushback, mirror symmetry, determinism, restore
mid-blockstun, validation) in `packages/simulation/tests/blocking.test.ts`; replay coverage, including a hitting session, in
`packages/replay/tests`.
