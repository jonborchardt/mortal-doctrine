# The Dervish

Design of the Muslim fighter of M4 (M4.01, #577). It is the input of the fighter tickets M4.11
to M4.13 (#587 to #589). It is built: the gameplay (M4.11), the rig, part art and blocked-in
clips (M4.12) and the move animation, effects and sounds (M4.13; no projectile, so no projectile
art): the data, the measured frame data and the authoring notes are in
[`characters/dervish`](../../characters/dervish/README.md). Its counterpart is
[the Bishop](bishop.md); the two were designed together so that their matchup and the parity of
their satire can be judged side by side.

This is a design, not data. Frame numbers are ranges to tune inside (M4.11 and playtesting);
every rule is written with the fields of `fighterCombatDataSchema`
(`packages/combat/src/combat.ts`, summarised in
[Moves and boxes](../content-conventions.md#moves-and-boxes)) so that M4.11 can author it without
an engine change. The universal rules are those of
[universal-mechanics.md](../universal-mechanics.md); the content rules are
[Content rules](../content-conventions.md#content-rules).

## Identity

- **Id:** `dervish` (package `@mortal-doctrine/character-dervish` in `characters/dervish/`).
  Stable once shipped.
- **Display name:** The Dervish.
- **Who he is:** an invented archetype, the star of a touring troupe who has turned whirling into
  a stage act. He is nobody in particular: no named, historical or living person, and no saint
  or founder of an order.
- **Visual description:** a slim, upright man. A tall plain felt hat, a short jacket, a wide
  skirt that flares into a bell when he turns, soft boots. Plain colours; no lettering,
  calligraphy or symbol anywhere on him. In his right hand he carries the **streamer**: a
  performer's long ribbon on a short wand, a stage prop. He bows to an audience that is not
  there.
- **What the satire is about:** showmanship. He performs for applause, is absorbed in his own
  act, and gets carried away by it. The target is the show business around a practice and a human
  foible (vanity, love of applause). It is not the faith, its believers, the practice of whirling
  or anything it holds sacred.

## Home arena

The **mosque** (`arena-mosque`, #593), which follows M4 and is not part of its acceptance. In M4
he fights in the church (M4.14, #590), the Bishop's home. The pairing is the app's knowledge; see
[Content rules](../content-conventions.md#content-rules).

## Mechanic (A4): Whirl

One counter and one timed mode. Spins build `whirl`; follow-ups spend it; at 3 one move spends it
all for a `trance`, a few seconds in which enhanced moves replace the plain ones.

```ts
state: [
  { kind: 'counter', id: 'whirl', min: 0, max: 3, start: 0 },
  { kind: 'mode', id: 'trance', values: ['off', 'on'], frames: 420 }, // range 360–480
];
```

`off` is the default (the first value). `frames` makes `trance` timed: it returns to `off` that
many unfrozen ticks after it was entered (hitstop does not count), with no move involved.

| Rule                                  | Fields                                                                                                                                                                                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A ground spin builds whirl            | Moves `spin` and `low-spin` (A4): `onStart: [{ op: 'add', state: 'whirl', amount: 1 }]`. `add` stops at `max`.                                                                                                                                 |
| A spinning move builds whirl on a hit | `air-spin`, `reel` (its first hit group) and `updraft`: `onHit: [{ op: 'add', state: 'whirl', amount: 1 }]` on the hitbox. Nothing at `onBlock`.                                                                                               |
| A follow-up needs whirl and spends it | `over-turn`, `under-turn`: `requires: [{ kind: 'counter', state: 'whirl', compare: 'gte', value: 1 }]`, `onStart: [{ op: 'add', state: 'whirl', amount: -1 }]`.                                                                                |
| Entering the trance                   | Move `enter-trance`: `requires: [{ kind: 'counter', state: 'whirl', compare: 'eq', value: 3 }, { kind: 'mode', state: 'trance', value: 'off' }]`, `onStart: [{ op: 'clear', state: 'whirl' }, { op: 'enter', state: 'trance', value: 'on' }]`. |
| A plain move the trance replaces      | `spin`, `reel`: `requires: [{ kind: 'mode', state: 'trance', value: 'off' }]`.                                                                                                                                                                 |
| An enhanced move                      | `trance-spin`, `trance-reel`, `trance-over-turn`, `trance-under-turn`: `requires: [{ kind: 'mode', state: 'trance', value: 'on' }]`, listed before the plain move of the same command. No whirl effect and no whirl condition.                 |
| The trance ends                       | The mode's own timer (`frames`). No move clears it.                                                                                                                                                                                            |
| Reset at the start of a round         | Not in this data; see [Engine gaps](#engine-gaps).                                                                                                                                                                                             |

Consequences, all of them from the rules above and none of them implicit:

- A whiffed `spin` still builds whirl (`onStart`). That is deliberate: it is how the patient
  playstyle builds, and each one is a 28 to 34 frame commitment that also moves him forward.
- A blocked `reel` builds nothing (`onHit` only), so follow-ups after a blocked `reel` need whirl
  banked earlier.
- In a trance the enhanced follow-ups need no whirl, and the plain ones never start (the
  enhanced move of the same command is first in the list and its condition holds).
- `low-spin`, `air-spin` and `updraft` have no enhanced version: they work the same in a trance
  and still build whirl there. Whirl built during a trance is kept for after it; `enter-trance`
  cannot start during one. M4.11 watches whether this lets one trance follow another too soon
  and, if so, gives those three a `trance` `off` condition and plain copies.
- No effect reaches the opponent, and nothing reads the opponent's state.

## Move list

Commands (the definitions `characters/dervish` will declare; a motion command also fires its
button's plain command, so the move list orders specials first):

| Command id     | Input                                                                |
| -------------- | -------------------------------------------------------------------- |
| `light`        | A1                                                                   |
| `medium`       | A2                                                                   |
| `heavy`        | A3                                                                   |
| `whirl`        | A4                                                                   |
| `throw`        | A5                                                                   |
| `back-throw`   | back + A5 (direction read on the press frame)                        |
| `qcf-medium`   | down, down-forward, forward + A2 (within 21 frames)                  |
| `qcb-light`    | down, down-back, back + A1 (within 21 frames)                        |
| `qcb-heavy`    | down, down-back, back + A3 (within 21 frames)                        |
| `qcb-whirl`    | down, down-back, back + A4 (within 21 frames)                        |
| `fdf-heavy`    | forward, down, down-forward + A3 (within 21 frames)                  |
| `hcf-heavy`    | back, down-back, down, down-forward, forward + A3 (within 33 frames) |
| `guard-cancel` | A3 + A4 pressed within 3 frames of each other                        |

A motion's window (21 frames, 33 for the half-circle) counts from the last frame of its first
step up to and including the button, not the whole input: holding the first step longer costs
nothing (`handPacedWindow` in `@mortal-doctrine/commands`, a hand pace of about 6 frames a step).

No charge input and no full circle. The hardest motion is the half-circle.

Reading the tables: frames are startup / active / recovery at 60 Hz. "On block" is the Dervish's
advantage when the move is blocked (negative: the opponent acts first). Level is the guard level
of the hitbox (`high`: a crouching guard fails; `low`: a standing guard fails; `mid`: any guard).
Damage is against `maxHealth` 1000. Every strike authors a `proximity` box at about its reach.

### Normals and throws

| Move               | Command        | Stance    | Frames (s / a / r)  | On block           | Level | Damage  | Striking surface  | Purpose                                                                                       | Loses to                                                            |
| ------------------ | -------------- | --------- | ------------------- | ------------------ | ----- | ------- | ----------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `palm`             | `light`        | standing  | 4–5 / 2–3 / 6–8     | +1 to +2           | mid   | 25–35   | Palm              | Fastest button. Starts strings, sets up tick throws.                                          | Any longer poke: it is short and whiffs outside arm's length.       |
| `toe-tap`          | `light`        | crouching | 5–6 / 2–3 / 7–9     | −1 to +1           | low   | 20–30   | Foot              | Fast low; starts the crouching chain.                                                         | A crouching guard; a jump.                                          |
| `air-knee`         | `light`        | airborne  | 5–6 / until landing | varies with height | high  | 30–40   | Knee              | Fast air-to-air.                                                                              | An anti-air; a longer air normal.                                   |
| `streamer-snap`    | `medium`       | standing  | 9–11 / 3 / 14–16    | −6 to −4           | mid   | 50–60   | Streamer          | The long mid poke; the spacing tool.                                                          | A jump over it; a whiff punish; a projectile from beyond its reach. |
| `streamer-skim`    | `medium`       | crouching | 10–12 / 3 / 16–18   | −8 to −6           | low   | 45–55   | Streamer          | The long low poke.                                                                            | A crouching guard, then an advance; a jump.                         |
| `air-heel`         | `medium`       | airborne  | 7–9 / 6–8 / rest    | varies with height | high  | 50–60   | Heel              | The jump-in.                                                                                  | An anti-air (he cannot block in the air).                           |
| `streamer-lash`    | `heavy`        | standing  | 14–17 / 4 / 22–26   | −10 to −8          | mid   | 80–95   | Streamer          | The longest poke; cancels into `enter-trance` on hit.                                         | A whiff punish (the longest recovery of his normals); a jump.       |
| `heel-sweep`       | `heavy`        | crouching | 9–11 / 3 / 22–26    | −12 to −10         | low   | 65–75   | Heel              | Low ender; hard knockdown (long `knockdown.frames`).                                          | A crouching guard, then a full punish; a jump.                      |
| `air-lash`         | `heavy`        | airborne  | 12–14 / 4–6 / rest  | varies with height | high  | 70–85   | Streamer          | A long downward diagonal: hits from further out than `air-heel`.                              | An anti-air; an early air-to-air (it is slow).                      |
| `throw`            | `throw`        | standing  | 4–6 / 2–3 / 20–24   | cannot be blocked  | throw | 100–120 | Hands (a grab)    | Beats a guard. `throw: { … tech: { window: 8, … } }`; releases in front.                      | The throw tech (A5 in the window); a jump; any strike (he whiffs).  |
| `back-throw`       | `back-throw`   | standing  | 4–6 / 2–3 / 20–24   | cannot be blocked  | throw | 100–120 | Hands (a grab)    | The same, releasing behind (`throw.x` negative): changes sides at the wall.                   | The same.                                                           |
| `guard-cancel`     | `guard-cancel` | standing  | 4 / 3 / 20          | −14                | mid   | 40      | Forearm (a shove) | Universal: `fromStun: { blockstun: { cost: { resource: 'meter', amount: 50 } } }`. +2 on hit. | A block (−14); an attacker who stops pressing and guards.           |
| `guard-cancel-low` | `guard-cancel` | crouching | 4 / 3 / 20          | −14                | mid   | 40      | Forearm (a shove) | The same out of a crouching guard (a `fromStun` move needs a move per stance).                | The same.                                                           |

### A4 moves and specials (`trance` = `off`, or either)

| Move           | Command      | Stance    | Frames (s / a / r)   | On block           | Level | Damage    | Striking surface             | Whirl                 | Purpose                                                                                                     | Loses to                                                                    |
| -------------- | ------------ | --------- | -------------------- | ------------------ | ----- | --------- | ---------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `spin`         | `whirl`      | standing  | 10–12 / 4 / 14–18    | −6 to −4           | mid   | 55–65     | Forearm (a turning backhand) | +1 at `onStart`       | The builder. A short `motion` forward. `requires` `trance` `off`.                                           | A block, then a punish; a long poke or a projectile that meets its advance. |
| `low-spin`     | `whirl`      | crouching | 11–13 / 4 / 18–22    | −10 to −8          | low   | 50–60     | Heel (a turning sweep)       | +1 at `onStart`       | A low that builds. No cancels: it ends a string.                                                            | A crouching guard, then a punish; a jump.                                   |
| `air-spin`     | `whirl`      | airborne  | 8–10 / 6–8 / rest    | varies with height | high  | 50–60     | Forearms (both sides of him) | +1 at `onHit`         | A jump-in that also hits behind him: a cross-up.                                                            | An anti-air; it builds nothing when blocked.                                |
| `reel`         | `qcf-medium` | standing  | 12–14 / 8–10 / 16–20 | −8 to −6           | mid   | 2 × 40–50 | Forearms                     | +1 at `onHit` (hit 1) | The advancing spin (`motion` forward, then `vx: 0`): two hits, groups 0 and 1. `requires` `trance` `off`.   | A block, then a punish; a long poke in its path; a jump.                    |
| `updraft`      | `fdf-heavy`  | standing  | 5–7 / 8–10 / 28–36   | −30 to −20         | mid   | 90–110    | Forearm (a rising turn)      | +1 at `onHit`         | The anti-air: rises (`motion` with `vy` above 0), launches. His upper hurtboxes are removed during startup. | A block or a baited whiff: a full punish. Low attacks hit its startup.      |
| `over-turn`    | `qcb-heavy`  | standing  | 18–22 / 3 / 14–18    | −6 to −4           | high  | 70–80     | Heel (a dropping kick)       | needs 1, −1           | The overhead follow-up.                                                                                     | Any fast button in its startup; a standing guard, then a punish.            |
| `under-turn`   | `qcb-light`  | standing  | 12–14 / 3 / 18–22    | −10 to −8          | low   | 60–70     | Shin (a turning sweep)       | needs 1, −1           | The low follow-up; soft knockdown.                                                                          | A crouching guard, then a punish.                                           |
| `enter-trance` | `qcb-whirl`  | standing  | 30–40 in total       | none               | none  | 0         | None (no hitbox)             | needs 3, clears it    | Starts the trance. `hitboxes: []`. He cannot block during it.                                               | Anything that reaches him during it.                                        |
| `grand-finale` | `hcf-heavy`  | standing  | 8–12 / 14–18 / 30–40 | −30 to −20         | mid   | 220–260   | Forearms, then heel          | none                  | The costed finishing move: `cost` 50 `meter`. Five hits; hard knockdown. Works in and out of a trance.      | A block: the largest punish he can give away.                               |

`updraft`'s `hurtboxes` ranges replace the standing default on its startup frames with a low box
only, so jump-ins and high pokes pass through it and a low attack still hits. It is not
invulnerable.

### Trance moves (`requires` `trance` = `on`)

| Move                | Command      | Stance   | Frames (s / a / r)    | On block | Level | Damage    | Striking surface             | Whirl | Purpose                                       | Loses to                                                       |
| ------------------- | ------------ | -------- | --------------------- | -------- | ----- | --------- | ---------------------------- | ----- | --------------------------------------------- | -------------------------------------------------------------- |
| `trance-spin`       | `whirl`      | standing | 7–9 / 6 / 10–14       | −1 to +1 | mid   | 2 × 35–40 | Forearm (a turning backhand) | none  | Replaces `spin`: faster, two hits, safe.      | The guard cancel; staying out of its short range.              |
| `trance-reel`       | `qcf-medium` | standing | 10–12 / 10–12 / 14–18 | −4 to −2 | mid   | 3 × 35–40 | Forearms                     | none  | Replaces `reel`: three hits, travels further. | A long poke in its path; a jump on the read; the guard cancel. |
| `trance-over-turn`  | `qcb-heavy`  | standing | 16–20 / 3 / 14–18     | −4 to −2 | high  | 70–80     | Heel (a dropping kick)       | none  | Replaces `over-turn`: no whirl needed.        | Any fast button in its startup; a standing guard.              |
| `trance-under-turn` | `qcb-light`  | standing | 11–13 / 3 / 18–22     | −8 to −6 | low   | 60–70     | Shin (a turning sweep)       | none  | Replaces `under-turn`: no whirl needed.       | A crouching guard, then a punish.                              |

The throws take no `cost` and build neither `meter` nor whirl (a throw move has no hitbox, so no
`gainOnHit` or `onHit`); nothing in the design depends on either.

**Move-list order** (priority): `grand-finale`, `updraft`, `enter-trance`, `trance-reel`, `reel`,
`trance-over-turn`, `over-turn`, `trance-under-turn`, `under-turn`, `trance-spin`, `spin`,
`low-spin`, `air-spin`, the heavies, the mediums, the lights, `back-throw`, `throw`,
`guard-cancel`, `guard-cancel-low`. So a motion wins over the button it also fires; each enhanced
move comes directly before its plain one; a follow-up whose whirl condition fails falls through
to the plain button (`qcb-heavy` with no whirl starts `streamer-lash`); back + A5 throws
backwards; and the guard cancels, last, never start from neutral, where A3 + A4 starts `spin`
instead.

## Cancel routes

A cancel target must have the stance the Dervish is in, and a move keeps the stance it started
in: standing moves cancel into standing moves and crouching ones into crouching ones (#600). So
the standing normals are the special starters; the crouching normals chain only among themselves.

Solid arrows are `cancels` entries, labelled with their `on` and what they cost. "1 whirl" is the
target move's own condition and effect, "50 meter" the target's own `cost`, and "25 meter" the
cancel entry's (`cost: { resource: 'meter', amount: 25 }`). `palm` and `streamer-snap` also
carry an entry for the trance version of each target (`trance-spin`, `trance-reel`), not drawn:
the target's `requires` picks. `under-turn` cancels on block only because on hit it knocks down.
`reel` and `trance-reel` carry two entries into each follow-up: on block a string (the window
opens on the frame after the last hit), on hit a reset (the window opens later, so the follow-up
arrives after the opponent's hitstun has ended and can be guarded).

```mermaid
flowchart LR
  palm -->|either| streamer-snap
  palm -->|either| spin
  palm -->|either| reel
  streamer-snap -->|either| spin
  streamer-snap -->|hit| reel
  streamer-lash -->|hit| reel
  streamer-lash -->|hit, 3 whirl| enter-trance
  spin -->|either, 1 whirl| over-turn
  spin -->|either, 1 whirl| under-turn
  spin -->|hit, 3 whirl| enter-trance
  spin -->|either, 25 meter| reel
  reel -->|block, 1 whirl| over-turn
  reel -->|hit, reset, 1 whirl| over-turn
  reel -->|block, 1 whirl| under-turn
  reel -->|hit, reset, 1 whirl| under-turn
  reel -->|hit, 50 meter| grand-finale
  over-turn -->|either, 25 meter| reel
  under-turn -->|block, 25 meter| reel
  toe-tap -->|either| streamer-skim
  toe-tap -->|either, string| low-spin
  streamer-skim -->|hit| heel-sweep
  subgraph trance [In a trance]
    trance-spin -->|either| trance-over-turn
    trance-spin -->|either| trance-under-turn
    trance-spin -->|either, 25 meter| trance-reel
    trance-reel -->|block| trance-over-turn
    trance-reel -->|hit, reset| trance-over-turn
    trance-reel -->|block| trance-under-turn
    trance-reel -->|hit, reset| trance-under-turn
    trance-reel -->|hit, 50 meter| grand-finale
    trance-over-turn -->|either, 25 meter| trance-reel
    trance-under-turn -->|block, 25 meter| trance-reel
  end
```

The **costed advancing cancel** is every "25 meter" entry: a spin or a follow-up cancelled into
`reel` (or `trance-reel`), which travels forward and so undoes the pushback that would end the
string.

The branches that make these routes and not scripts:

- **`reel`** branches on hit or block, on whirl and on `meter`. On hit its first hit has just
  built 1 whirl, so `over-turn` or `under-turn` is always open, late (a mix-up after a hit is a
  reset, not a combo: the combo ends, the opponent has recovered and must guess, standing against
  `over-turn`, crouching against `under-turn`), and `grand-finale` is open with 50 `meter` (a
  true combo). On block it built nothing: a follow-up is open only with whirl banked earlier (a
  string, from the frame after the last hit), and without it he is −8 to −6. `trance-reel` is
  the same in a trance.
- **`spin`** branches the same way and adds a third exit at 3 whirl: `enter-trance` on hit.
- **`over-turn` / `under-turn`** branch on `meter`: with 25, back into `reel` (which on hit
  builds the whirl for the next follow-up, whose own hit is then a reset again: another guess);
  without it the string is over and both are negative.
- **`streamer-lash`** branches on whirl: at 3 a hit confirms into `enter-trance` safely;
  otherwise into `reel`.
- **`toe-tap`** branches on the target: into `streamer-skim` it is a combo (and on hit goes on to
  `heel-sweep`); into `low-spin` it is a string, not a combo (#698). The window opens on move
  frame 6 and `low-spin` has 12 frames of startup against `toe-tap`'s 12 of hitstun, so on hit
  the low arrives as the hitstun ends and can be guarded; on block (blockstun 9) it is a frame
  trap.

## Resources

```ts
resources: [{ id: 'meter', max: 100, start: 0 }];
gainOnBeingHit: [{ resource: 'meter', amount: 3 }];
```

| Source                     | Field                           | Amount (starting values)                                                  |
| -------------------------- | ------------------------------- | ------------------------------------------------------------------------- |
| Hitting                    | `gainOnHit` on each hitbox      | A tenth of the hitbox's damage (3 for `palm`, 5 for `streamer-snap`, …)   |
| Being blocked              | `gainOnBlock` on each hitbox    | Half the hit gain                                                         |
| Being hit                  | `gainOnBeingHit` on the fighter | 3 per hit                                                                 |
| Whiffing, blocking, throws | none                            | No `gainOnWhiff` on any move (a whiffed `spin` builds whirl, not `meter`) |

| Spend                                            | Field                                           | Price |
| ------------------------------------------------ | ----------------------------------------------- | ----- |
| Guard cancel (defensive)                         | `fromStun.blockstun.cost` on both guard cancels | 50    |
| The advancing cancel into `reel` / `trance-reel` | `cost` on those cancel entries                  | 25    |
| `grand-finale` (the finishing move)              | `cost` on the move                              | 50    |

So `meter` has three competing uses: escape pressure, keep a string going, or finish a combo.

**The character state is his second economy.** `whirl` is not a `resources` entry: it is the
counter above, shown as state. It also has competing uses: spend 1 now on a follow-up, or keep
building to 3 for a trance.

**Between rounds.** `meter` is carried from round to round and starts at 0 only at the start of a
match, as universal-mechanics.md decides. That is match flow's rule (#578), not a field of this
data. The Dervish has no `resources` entry beyond `meter`, so #578 needs no per-round resource
field for him.

`airBlock` is absent (off). `throwProtection` and `buffer` start from the mannequin's values.
`scaling` is `[100, 90, 80, 70, 60, 50, 40, 30]` (a combo's eighth and later hits deal 30 %) and
`maxAirHits` is 4, the Bishop's values (#697).

## Playstyles

### Caravan

- **Game plan:** patient spacing. Hold the range of the streamer, poke, build whirl with spaced
  spins and anti-airs, and at 3 cash in a trance for one burst of pressure.
- **Key moves:** `streamer-snap`, `streamer-skim`, `streamer-lash`, `spin` (spaced, as the
  builder), `updraft`, `enter-trance`, `trance-spin`, `trance-reel`.
- **Resource habit:** whirl is saved, never spent on a follow-up before it reaches 3. `meter` is
  saved too: 50 is kept for the guard cancel while building, and what is above it pays for
  advancing cancels and `grand-finale` only inside the trance, where they do the most.
- **Loses to:** an opponent who does not let him build. Each spaced `spin` is 28 to 34 frames
  moving forward into the opponent's pokes, and the streamer's normals are all negative and
  whiff-punishable. `enter-trance` raw is 30 to 40 frames with no guard, so he needs a hit or a
  lot of space to start it. A trance spent against a patient guard and one guard cancel returns
  little, and he then starts again from 0.

### Whirlwind

- **Game plan:** mobile rushdown. Get in with `reel`, jump-ins and `air-spin` cross-ups, and
  spend every point of whirl at once on the overhead or the low follow-up, or throw instead.
- **Key moves:** `palm`, `air-heel`, `air-spin`, `reel`, `over-turn`, `under-turn`, `throw`,
  `grand-finale`, and the 25-`meter` cancel into `reel`.
- **Resource habit:** whirl never passes 1 or 2: it is spent the moment it exists and the trance
  is never used. `meter` is spent as it comes, 25 at a time, to extend strings, and 50 on
  `grand-finale` after a hit `reel`. He rarely holds the 50 a guard cancel needs.
- **Loses to:** a good anti-air and a patient guard. He cannot block in the air, so every jump is
  a bet. `reel` is −8 to −6 on block and builds nothing when blocked, so against a guard his
  follow-ups run out unless he pays `meter`; each follow-up has a gap a fast button or the guard
  cancel beats. With `meter` spent he has no guard cancel when the pressure turns.

### Why neither is strictly better

Caravan trades tempo for one strong burst; Whirlwind trades the burst for constant, smaller
threats. Caravan is safe but slow to hurt, and loses its investment if the trance is defended.
Whirlwind hurts at once but takes the risks (jumps, negative specials) that Caravan avoids, and
is broke when it has to defend. Their key moves overlap in none: Caravan's `spin` is the spaced
builder and Whirlwind's spins are `reel` and `air-spin`. (`grand-finale` is a key move of
Whirlwind only; Caravan can afford it only inside a trance, above the 50 it keeps.) A player can
also change plan mid-round: whirl left over at 2 can go either way, which is the mechanic's
point.

## Counterplay

| Core option                                        | What the opponent does about it                                                                                                                                                                                                                                        |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Building whirl with spaced `spin`s                 | Each is 28 to 34 frames and moves him forward: meet it with a long poke or a projectile, or walk in and take the space while he spins. Once #599 shows his whirl: at 2, expect the third.                                                                              |
| `enter-trance`                                     | Raw, it is 30 to 40 frames with no guard: hit it. Deny the confirm by not getting hit by `streamer-lash` or `spin` at 3 whirl (keep out of their range, or guard).                                                                                                     |
| The trance (6 to 8 seconds)                        | It runs out by itself and hitstop does not extend it by much. Guard low and stand on reaction to `trance-over-turn` (16 to 20 frames); spend 50 on the guard cancel when a string continues; or stay away: its moves are short-ranged, and time spent chasing is lost. |
| Follow-ups (`over-turn` high, `under-turn` low)    | They share a wind-up on purpose, then differ: guard low and stand late (18 to 22 against 12 to 14 frames). Both are negative on block. Each costs him 1 whirl: count it; at 0 there is no follow-up. A fast button in the gap after `reel` or `spin` beats both.       |
| `reel` (the advancing spin)                        | Block it and punish (−8 to −6) unless he has whirl or 25 `meter` to continue. Place a long poke in its path. Jump on the read.                                                                                                                                         |
| The 25-`meter` advancing cancel                    | Watch his `meter`: below 25 the string ends where the table says. Above it, the cancel into `reel` has a gap of `reel`'s startup: a fast button or the guard cancel beats it.                                                                                          |
| Streamer pokes (`streamer-snap`, `-skim`, `-lash`) | Block and advance: all are negative. Whiff-punish `streamer-lash`. Jump the low. Out-range them with a projectile.                                                                                                                                                     |
| Jump-ins and `air-spin`                            | Anti-air: he cannot block in the air. `air-spin` hits on both sides, so anti-air early instead of guarding the cross-up.                                                                                                                                               |
| `updraft` (the anti-air)                           | Do not jump at a waiting Dervish. Bait it and punish the 28 to 36 frames of recovery; blocked it is −30 to −20. A low attack beats its startup.                                                                                                                        |
| `grand-finale` (50)                                | Guard it and take the largest punish in the matchup. After he spends, he has less for a guard cancel: press him.                                                                                                                                                       |
| `guard-cancel` (50)                                | His `meter` shows when it exists. With 50 up, end strings early and guard: a blocked guard cancel is −14.                                                                                                                                                              |

## Matchup

**The Dervish against the Bishop.** The ranges are close: the streamer and the Bishop's appeal pole
reach about the same distance, and the closest pair of pokes is nearly even: `pole-jab` is a little
faster than `streamer-snap` and does about the same damage (the figures are in each document's move
list). The difference at range is the coin purse: the Dervish has no projectile, so against the
Bishop's Pulpit the Dervish is the one who must move. That suits his advancing spins and jump-ins,
and a spin that arrives next to an Old-Testament Bishop meets nothing faster than 7 frames. So
Pulpit must stop the approach before it arrives (`banner-swing` against the advancing `reel`,
`hoist` against the jump), and Whirlwind must get in without eating a `hoist`. Caravan against
Mission turns it around: the long streamer pokes keep a New-Testament Bishop out, and every spin the
Dervish starts or lands banks whirl toward a trance, so the Bishop cannot wait. He has to take a
risk with `outreach` or a jump before the trance comes, and should hold 50 `meter` for the guard
cancel while it lasts (6 to 8 seconds). Up close both have a 4 to 5 frame light, a low, an overhead
and a throw; the Bishop's conversions cost `meter`, the Dervish's cost whirl. Neither has an
invulnerable reversal: `updraft` only avoids high attacks and the Bishop has none at all, so a
knockdown matters to both. The matchup is intended to be even, decided by who makes the other play
at the wrong range.

The same paragraph from the other side is in [the Bishop's document](bishop.md#matchup); the two
were written together and state the same facts.

## Art notes

Per [Character art](../content-conventions.md#character-art): cutout parts on a rig of his own,
SVG sources, about a thousand shapes.

**Parts (16),** by attachment id:

| Part                                | Notes                                                                                                |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `head`                              | Eyes half closed, chin up. A second face attachment for the trance (eyes shut, smiling) is optional. |
| `hat`                               | **Costume only.** The tall felt hat, its own part so it can lag and tilt. Plain, no symbol.          |
| `torso`                             | The short jacket. **Costume only.**                                                                  |
| `pelvis`                            | The waist and the skirt's top.                                                                       |
| `sash-tails-1`, `-2`, `-3`          | **Costume only.** One, two or three tails of his sash on the waist: his whirl count (#664).          |
| `skirt-left`, `skirt-right`         | **Costume only.** The skirt's two panels; they flare with a turn and never carry a hitbox.           |
| `upper-arm-left`, `upper-arm-right` | Sleeves.                                                                                             |
| `forearm-left`, `forearm-right`     | Each with its hand.                                                                                  |
| `thigh-left`, `thigh-right`         | Mostly under the skirt; needed for the knee and the kicks.                                           |
| `shin-left`, `shin-right`           | Each with its boot.                                                                                  |
| `streamer-wand`                     | **Prop, a weapon.** The short wand; slot on the right hand.                                          |
| `streamer-ribbon`                   | **Prop, a weapon.** The ribbon, on a short chain of bones of its own so that it trails and snaps.    |

**Silhouette:** a tall narrow top and a wide base: the cylinder of the hat, a slim torso, and the
skirt's bell, which widens when he turns; the ribbon's long curve trails from one hand. He must
not be confused with the Bishop, whose silhouette is widest at the shoulders.

**Key poses to keep distinct:**

- `spin` (one arm out level, a backhand) against `reel` (both arms out, leaning forward, moving).
- `updraft` (arms drawn in, rising) against every other spin (arms out).
- `streamer-snap` (wand thrust level) against `streamer-lash` (wand drawn far back over the
  shoulder) against `streamer-skim` (wand low).
- `enter-trance` (stops, arms crossed on the chest, head tilted, a long still beat) against every
  attack: it has no hitbox and the opponent must be able to see that it is safe to hit.
- Each trance move against its plain move: same pose, but the trance versions are faster and the
  trance itself shows on him: the face of the trance, worn in every pose of the match view for
  as long as it runs (`clips.attachmentsByMode`, #666; the trance moves and his neutral clips,
  `clips.neutral`, key it themselves), and the HUD's readout of its seconds left (#599). A pale-gold flash and a bell mark its start (`enter-trance`); no effect follows
  a running trance.

**Deliberate look-alike startup (one):** `over-turn` and `under-turn` (and their trance versions)
share their first 6 to 8 frames: the same turn on the spot. Reason: they are the high/low
follow-up the opponent must guess between, and the guess is what whirl buys. After the shared
part they separate clearly (the heel rises for 10 or more frames; the body drops for the sweep),
so the overhead stays reactable for a prepared opponent. It is recorded at the `TURN_IN` pose
in `characters/dervish/src/clips.ts` and in the package README's authoring notes and Review
report. Every other move has a startup of its own; in particular `spin` and `reel` must not look
alike, because one builds whirl when it whiffs and the other does not.

## Engine gaps

**None in the combat data.** Every rule above uses only fields `fighterCombatDataSchema`
accepts today (see the Mechanic section and the move list). The `set` effect and the
`projectile` field are not used. Nothing depends on an effect on the opponent, on `onHit` or
`onBlock` of a projectile, on `or` or `not` conditions (the enhanced and plain moves are two
moves, one condition each), on a condition on distance or health, on a cost, gain or state effect
on a landed throw, or on an implicit reset (the trance ends by its own timer).

What the design relies on outside the combat data, each with its ticket:

| Need                                                                      | Ticket | Kind                       | Smallest typed extension, and what happens without it                                                                                                                                                                       |
| ------------------------------------------------------------------------- | ------ | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `whirl` and `trance` return to their start each round; `meter` is carried | #578   | Existing (M4.02)           | Already in its rules; no field in this data. Without it whirl and a running trance simply persist between rounds.                                                                                                           |
| The opponent can see the whirl count and a running trance                 | #599   | New, logged by this ticket | A named-state readout in the HUD model (a counter as pips, a timed mode with its time left), and neutral clips chosen by one mode's value. Without it the rules work but the counterplay that counts whirl leans on memory. |
| A crouching normal into a standing special                                | #600   | New, logged by this ticket | A move stance list, or a cancel entry that crosses grounded stances. **Not used:** the routes above stay inside one stance. The data schema now rejects such an entry, because it could never be taken.                     |

## Content-rules check

Against [Content rules](../content-conventions.md#content-rules). The Bishop's document has the
same table in the same format.

| Rule                                                            | Check                                                                                                                                              |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| An invented archetype                                           | Yes: "a dervish", with no name, order, country or period.                                                                                          |
| No prophet, deity, saint, or named historical or living figure  | None, on him or his prop. No figure appears in his art at all.                                                                                     |
| No scripture text                                               | None, and no calligraphy of any kind. Move and state names are plain words (`whirl`, `trance`), never quotations.                                  |
| No sacred object damaged, desecrated or used as a weapon        | See the two tables below: the one weapon is a separate non-sacred prop, and everything ceremonial is costume only. Nothing is damaged in any clip. |
| No ethnic or national stereotype                                | None: no accent, nationality, skin-tone joke or national costume. The hat and the skirt are the archetype's dress and nothing else marks a people. |
| No terrorism or extremism imagery                               | None.                                                                                                                                              |
| Satire aimed at institutions and human foibles, never believers | Target: the show business around a practice; vanity and love of applause. Not targeted: faith, worship, the practice of whirling, believers.       |
| Same kind and degree as the other fighter                       | See [Satire parity](bishop.md#satire-parity) in the Bishop's document, which compares the two side by side.                                        |

Weapons and props:

| Prop                                          | Used as a striking surface | Moves                                                         | Why it is not sacred                                                                                |
| --------------------------------------------- | -------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Streamer (`streamer-wand`, `streamer-ribbon`) | Yes                        | `streamer-snap`, `streamer-skim`, `streamer-lash`, `air-lash` | A stage performer's ribbon on a wand. It is not a string of prayer beads and has no devotional use. |

Worn ceremonial or devotional items:

| Item          | Used as a striking surface | Note                                                                                         |
| ------------- | -------------------------- | -------------------------------------------------------------------------------------------- |
| Tall felt hat | No                         | Costume only. No headbutt; no hitbox is authored on the head.                                |
| Skirt         | No                         | Costume only. It flares in every spin; the spins' hitboxes are on the forearms and the legs. |
| Jacket        | No                         | Costume only.                                                                                |

He carries no prayer beads, book, staff, bowl or instrument. Every unarmed strike uses a body
part (palm, forearm, foot, heel, shin, knee), as the move tables list. A spin as an attack is a
body movement, drawn as a stage turn; see [Satire parity](bishop.md#satire-parity) for how that
was weighed against the Bishop.
