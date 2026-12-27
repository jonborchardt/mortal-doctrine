# The Bishop

Design of the Christian fighter of M4 (M4.01, #577). It is the input of the fighter tickets
M4.08 to M4.10 (#584 to #586). It is built: the gameplay (M4.08), the rig, part art and
blocked-in clips (M4.09) and the move animation, effects, sounds and coin purse art (M4.10); the
data and the measured frame data are in [`characters/bishop`](../../characters/bishop/README.md). Its counterpart is [the Dervish](dervish.md); the two were
designed together so that their matchup and the parity of their satire can be judged side by side.

This is a design, not data. Frame numbers are ranges to tune inside (M4.08 and playtesting);
every rule is written with the fields of `fighterCombatDataSchema`
(`packages/combat/src/combat.ts`, summarised in
[Moves and boxes](../content-conventions.md#moves-and-boxes)) so that M4.08 can author it without
an engine change. The universal rules are those of
[universal-mechanics.md](../universal-mechanics.md); the content rules are
[Content rules](../content-conventions.md#content-rules).

## Identity

- **Id:** `bishop` (package `@mortal-doctrine/character-bishop` in `characters/bishop/`). Stable
  once shipped.
- **Display name:** The Bishop.
- **Who he is:** an invented archetype, a senior churchman who runs his diocese like a fundraising
  campaign. He is nobody in particular: no named, historical or living person, and no saint.
- **Visual description:** a tall, broad, top-heavy man. A high pointed mitre, a wide cope over a
  long robe, soft shoes. The trim is abstract geometric pattern only: no cross, no figure, no
  lettering anywhere on him. In his left hand he carries the **appeal pole**: a wooden pole with a
  cloth fundraising banner showing a "thermometer" chart that is nearly empty. From his belt hangs
  the **collection box**: a small locked money box on a chain. He throws **coin purses**: small
  drawstring bags of coins.
- **What the satire is about:** the institution's appetite for money and ceremony. He is pompous,
  always campaigning, and switches between a welcoming manner and a stern one depending on which
  works. The target is institutional pomp and a human foible (vanity, love of money). It is not
  the faith, its believers, its rites or anything it holds sacred.

## Home arena

The **church** (`arena-church`, M4.14, #590), the M4 arena. The pairing is the app's
knowledge; see [Content rules](../content-conventions.md#content-rules).

## Mechanic (A4): Testament

One untimed mode. A4 switches it, and the same buttons start different moves in each value.

```ts
state: [{ kind: 'mode', id: 'testament', values: ['new', 'old'] }];
```

`new` is the default (the first value). There is no `frames`: the mode stays until a move changes
it.

| Rule                           | Fields                                                                                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Switch to Old                  | Move `turn-old`: `command: 'testament'` (A4), `requires: [{ kind: 'mode', state: 'testament', value: 'new' }]`, `onStart: [{ op: 'enter', state: 'testament', value: 'old' }]` |
| Switch to New                  | Move `turn-new`: `command: 'testament'`, `requires: [{ kind: 'mode', state: 'testament', value: 'old' }]`, `onStart: [{ op: 'enter', state: 'testament', value: 'new' }]`      |
| A move of one Testament        | `requires: [{ kind: 'mode', state: 'testament', value: 'new' }]` (or `'old'`). Two moves share a command; the one whose condition holds starts.                                |
| A move of both Testaments      | No `requires`: the air normals, the throws, the guard cancels.                                                                                                                 |
| Costed switch out of a special | A cancel entry on the special: `{ into: 'turn-old', from, to, on: 'either', cost: { resource: 'meter', amount: 25 } }` (or `into: 'turn-new'`).                                |
| Reset at the start of a round  | Not in this data; see [Engine gaps](#engine-gaps).                                                                                                                             |

What the switch is: `turn-old` and `turn-new` are moves with no hitbox (`hitboxes: []`,
`cancels: []`), 14 to 16 frames long in total. From neutral they are free and are a commitment:
14 to 16 frames in which the Bishop cannot block. Through the costed cancel the same move
replaces the rest of a special's recovery, which is what makes the special safe or lets a combo
continue in the other Testament. The switch has no state effect at `onHit` or `onBlock` and none
on the opponent; it is one `enter` at `onStart`.

- **New Testament** (`new`): quick unarmed strikes, an advancing shoulder charge, an overhead,
  safe pressure and tick throws. Low damage.
- **Old Testament** (`old`): the appeal pole and the collection box. Long, slow normals, a
  projectile, a launcher, high damage. Punishable when blocked or whiffed.

## Move list

Commands (the definitions `characters/bishop` will declare; a motion command also fires its
button's plain command, so the move list orders specials first):

| Command id     | Input                                                                |
| -------------- | -------------------------------------------------------------------- |
| `light`        | A1                                                                   |
| `medium`       | A2                                                                   |
| `heavy`        | A3                                                                   |
| `testament`    | A4                                                                   |
| `throw`        | A5                                                                   |
| `back-throw`   | back + A5 (direction read on the press frame)                        |
| `overhead`     | forward + A3 (direction read on the press frame)                     |
| `qcf-light`    | down, down-forward, forward + A1 (within 21 frames)                  |
| `qcf-medium`   | down, down-forward, forward + A2 (within 21 frames)                  |
| `qcb-heavy`    | down, down-back, back + A3 (within 21 frames)                        |
| `hcf-heavy`    | back, down-back, down, down-forward, forward + A3 (within 33 frames) |
| `guard-cancel` | A3 + A4 pressed within 3 frames of each other                        |

A motion's window (21 frames, 33 for the half-circle) counts from the last frame of its first
step up to and including the button, not the whole input: holding the first step longer costs
nothing (`handPacedWindow` in `@mortal-doctrine/commands`, a hand pace of about 6 frames a step).

No charge input and no full circle. The hardest motion is the half-circle.

Reading the tables: frames are startup / active / recovery at 60 Hz. "On block" is the Bishop's
advantage when the move is blocked (negative: the opponent acts first). Level is the guard level
of the hitbox (`high`: a crouching guard fails; `low`: a standing guard fails; `mid`: any guard).
Damage is against `maxHealth` 1000. Every strike authors a `proximity` box at about its reach.

### New Testament (`requires` `testament` = `new`)

| Move          | Command      | Stance    | Frames (s / a / r)  | On block   | Level | Damage | Striking surface       | Purpose                                                              | Loses to                                                                |
| ------------- | ------------ | --------- | ------------------- | ---------- | ----- | ------ | ---------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `open-hand`   | `light`      | standing  | 4–5 / 2–3 / 6–8     | +1 to +2   | mid   | 25–35  | Open palm              | Fastest button. Starts chains, sets up tick throws.                  | Any longer poke: it is short and whiffs outside arm's length.           |
| `knuckle-rap` | `light`      | crouching | 5–6 / 2–3 / 7–9     | 0 to +1    | mid   | 25–35  | Knuckles               | Crouching jab; starts the crouching chain.                           | Longer pokes; a jump (it does not reach up).                            |
| `usher`       | `medium`     | standing  | 7–8 / 3 / 10–12     | −2 to 0    | mid   | 45–60  | Forearm                | Main pressure button; cancels into `glad-hand` and `outreach`.       | A faster light pressed in the gap after it is blocked.                  |
| `shin-kick`   | `medium`     | crouching | 7–9 / 3 / 11–13     | −3 to −1   | low   | 40–55  | Foot                   | The low of the high/low/throw choice.                                | A crouching guard; a jump over it.                                      |
| `glad-hand`   | `heavy`      | standing  | 10–12 / 3–4 / 16–18 | −5 to −3   | mid   | 70–85  | Both palms (a shove)   | Combo and frame-trap heavy; the branch point of New (Cancel routes). | A fast light after a block; the guard cancel on its block.              |
| `leg-sweep`   | `heavy`      | crouching | 10–12 / 3 / 22–26   | −12 to −10 | low   | 70–80  | Leg                    | Low ender; hard knockdown (long `knockdown.frames`).                 | A crouching guard, then a full punish; a jump.                          |
| `finger-wag`  | `overhead`   | standing  | 20–24 / 3 / 14–16   | −6 to −4   | high  | 60–75  | Hand (a downward chop) | The overhead: beats a crouching guard.                               | Any button on reaction (slow startup); a standing guard, then a punish. |
| `outreach`    | `qcf-medium` | standing  | 12–14 / 4–6 / 16–20 | −6 to −4   | mid   | 80–95  | Shoulder               | Advancing strike (`motion` forward, then `vx: 0`): closes distance.  | A block, then a punish; a long poke placed in its path; a jump.         |
| `turn-old`    | `testament`  | standing  | 14–16 in total      | none       | none  | 0      | None (no hitbox)       | The switch to Old.                                                   | Anything that reaches him during it: he cannot block.                   |

### Old Testament (`requires` `testament` = `old`)

| Move           | Command     | Stance    | Frames (s / a / r)                              | On block                                       | Level            | Damage    | Striking surface                 | Purpose                                                                             | Loses to                                                                   |
| -------------- | ----------- | --------- | ----------------------------------------------- | ---------------------------------------------- | ---------------- | --------- | -------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `pole-jab`     | `light`     | standing  | 7–9 / 3 / 12–14                                 | −5 to −3                                       | mid              | 45–55     | Appeal pole (butt end)           | Long straight poke; the fastest Old button.                                         | A jump over it; any 4–6 frame button once he is close.                     |
| `pole-skim`    | `light`     | crouching | 9–11 / 3 / 14–16                                | −7 to −5                                       | low              | 40–50     | Appeal pole                      | Long low poke along the floor.                                                      | A crouching guard, then an advance; a jump.                                |
| `banner-swing` | `medium`    | standing  | 11–13 / 4 / 16–20                               | −8 to −6                                       | mid              | 70–85     | Appeal pole (banner end)         | Wide horizontal swing; controls the space in front of him.                          | A whiff punish (long recovery); a low poke under its startup.              |
| `pole-prod`    | `medium`    | crouching | 10–12 / 4 / 16–20                               | −8 to −6                                       | mid              | 55–70     | Appeal pole                      | Aimed up and forward: stops hops and short jumps at range.                          | A crouching opponent (it passes over); a grounded advance.                 |
| `hoist`        | `heavy`     | standing  | 9–11 / 4–5 / 26–32                              | −18 to −14                                     | mid              | 80–95     | Appeal pole (an upward swing)    | Anti-air and launcher (`launchGrounded`, `launch.vy` above 0).                      | A block or a baited whiff: the longest recovery of his normals.            |
| `box-drag`     | `heavy`     | crouching | 12–14 / 4 / 18–22                               | −9 to −7                                       | low              | 65–80     | Collection box on its chain      | Long low; soft knockdown (short `knockdown.frames`).                                | A crouching guard, then a punish at close range; a jump.                   |
| `box-drop`     | `overhead`  | standing  | 20–24 / 3–4 / 22–26                             | −10 to −8                                      | high             | 110–130   | Collection box                   | Slow overhead smash; soft knockdown; cancels into `final-appeal` on hit.            | Any button on reaction; a standing guard, then a punish.                   |
| `collection`   | `qcf-light` | standing  | 44–52 in total; the purse spawns on frame 14–18 | −6 point blank; even or better from mid-screen | projectile (mid) | 50–60     | Coin purse (the projectile)      | Space control: forces the opponent to block, jump or advance. `projectile.limit` 1. | A jump over the purse into a full punish; a guard and a walk forward.      |
| `chain-swing`  | `qcb-heavy` | standing  | 16–20 / 6–8 / 22–28                             | −12 to −8                                      | mid              | 2 × 50–60 | Collection box on its chain      | Two hits (groups 0 and 1) at long range; the Old combo special.                     | A block, then a punish; a jump on the read; the guard cancel between hits. |
| `final-appeal` | `hcf-heavy` | standing  | 8–12 / 12–16 / 34–44                            | −30 to −20                                     | mid              | 220–260   | Appeal pole, then collection box | The costed finishing move: `cost` 50 `meter`. Three hits; hard knockdown.           | A block: the largest punish he can give away.                              |
| `turn-new`     | `testament` | standing  | 14–16 in total                                  | none                                           | none             | 0         | None (no hitbox)                 | The switch to New.                                                                  | Anything that reaches him during it.                                       |

`collection`: the move has no hitbox of its own. `projectile: { frame, offset, velocity, hitbox,
lifetime, limit: 1 }`; its hitbox carries `gainOnHit` and `gainOnBlock` and no `onHit` or
`onBlock` (the schema rejects state effects on a projectile's hitbox, and the design needs none).
The move still authors a `proximity` box in front of him.

### Both Testaments (no `requires`)

| Move               | Command        | Stance    | Frames (s / a / r)  | On block           | Level | Damage  | Striking surface     | Purpose                                                                                       | Loses to                                                           |
| ------------------ | -------------- | --------- | ------------------- | ------------------ | ----- | ------- | -------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `air-knee`         | `light`        | airborne  | 5–6 / until landing | varies with height | high  | 30–40   | Knee                 | Fast air-to-air.                                                                              | An anti-air; a longer air normal.                                  |
| `air-kick`         | `medium`       | airborne  | 7–9 / 6–8 / rest    | varies with height | high  | 50–60   | Foot                 | The jump-in.                                                                                  | An anti-air (he cannot block in the air).                          |
| `air-stomp`        | `heavy`        | airborne  | 10–12 / 4–6 / rest  | varies with height | high  | 70–85   | Both heels           | Slow, steep jump-in with the most hitstun.                                                    | An anti-air; an early air-to-air.                                  |
| `throw`            | `throw`        | standing  | 4–6 / 2–3 / 20–24   | cannot be blocked  | throw | 100–120 | Hands (a grab)       | Beats a guard. `throw: { … tech: { window: 8, … } }`; releases in front.                      | The throw tech (A5 in the window); a jump; any strike (he whiffs). |
| `back-throw`       | `back-throw`   | standing  | 4–6 / 2–3 / 20–24   | cannot be blocked  | throw | 100–120 | Hands (a grab)       | The same, releasing behind (`throw.x` negative): changes sides at the wall.                   | The same.                                                          |
| `guard-cancel`     | `guard-cancel` | standing  | 4 / 3 / 20          | −14                | mid   | 40      | Both palms (a shove) | Universal: `fromStun: { blockstun: { cost: { resource: 'meter', amount: 50 } } }`. +2 on hit. | A block (−14); an attacker who stops pressing and guards.          |
| `guard-cancel-low` | `guard-cancel` | crouching | 4 / 3 / 20          | −14                | mid   | 40      | Both palms (a shove) | The same out of a crouching guard (a `fromStun` move needs a move per stance).                | The same.                                                          |

There is no airborne or crouching A4 move: the Testament is switched standing only, so a switch
cannot hide behind a crouching guard. The throws take no `cost` and give no `meter` (a throw move
has no hitbox, so no `gainOnHit`); nothing in the design depends on either.

**Move-list order** (priority): `final-appeal`, `collection`, `chain-swing`, `outreach`,
`finger-wag`, `box-drop`, `turn-old`, `turn-new`, the heavies, the mediums, the lights,
`back-throw`, `throw`, `guard-cancel`, `guard-cancel-low`. So a motion wins over the button it
also fires; `hcf-heavy` (which ends on forward + A3) starts `final-appeal` before an overhead;
back + A5 throws backwards; and the guard cancels, last, never start from neutral, where A3 + A4
starts a Testament switch instead.

## Cancel routes

A cancel target must have the stance the Bishop is in, and a move keeps the stance it started in:
standing moves cancel into standing moves and crouching ones into crouching ones (#600). So the
standing normals are the special starters; the crouching normals chain only among themselves.

Solid arrows are `cancels` entries, labelled with their `on` and any cost. "50 meter" is the
target move's own `cost`; "25 meter" is the cancel entry's
(`cost: { resource: 'meter', amount: 25 }`). The `collection` entry is `on: 'always'` with
`from` move frame 24, 8 frames after the purse spawns, so that no New move links after a purse
hit: the switch out of Old is one-way through both `chain-swing` and `collection` (#695, #699). The dotted arrow is a link: the next move starts after the
first has ended, because the opponent is still stunned.

```mermaid
flowchart LR
  subgraph new [New Testament]
    open-hand -->|either| usher
    open-hand -->|either| glad-hand
    usher -->|either| glad-hand
    usher -->|either| outreach
    glad-hand -->|either| outreach
    glad-hand -->|block| finger-wag
    knuckle-rap -->|either| shin-kick
    shin-kick -->|hit| leg-sweep
  end
  subgraph old [Old Testament]
    pole-jab -->|either| banner-swing
    pole-jab -->|either| collection
    pole-jab -->|hit| chain-swing
    banner-swing -->|either| collection
    banner-swing -->|hit| chain-swing
    hoist -->|hit| chain-swing
    hoist -->|hit, 50 meter| final-appeal
    box-drop -->|hit, 50 meter| final-appeal
    chain-swing -->|hit, 50 meter| final-appeal
    pole-skim -->|hit| box-drag
  end
  outreach -->|either, 25 meter| turn-old
  chain-swing -->|either, 25 meter| turn-new
  collection -->|always, from frame 24, 25 meter| turn-new
  turn-old -.->|link on hit| pole-jab
```

The branches that make these routes and not scripts:

- **`glad-hand`** branches on hit or block. On hit: `outreach` combos. On block: `outreach` is a
  frame trap that leaves him −6 to −4, `finger-wag` (open only on block) is an overhead with a
  gap any button beats, and doing nothing leaves him −5 to −3 and in range to throw a guard that
  waits. The defender's answers differ for each: guard and punish, press a button, or tech.
- **`outreach`** branches on `meter`. With 25, on hit: `turn-old` leaves him +7 to +9, enough to
  link `pole-jab` and go on in Old (`chain-swing`, then `final-appeal` with 50 more). With 25, on
  block: `turn-old` leaves him +1 to +3, safe, but now holding the slow Old moves at close range.
  Without 25 he is −6 to −4 and pushed out.
- **`hoist`** branches on `meter` after a hit: `final-appeal` for 50 (damage and a hard
  knockdown, and no guard cancel afterwards), or `chain-swing` for nothing, then `turn-new` for 25
  to stand next to the opponent in New as it lands.
- **`collection`** branches on `meter` whiffed or not: for 25 he switches to New behind his own
  purse (from move frame 24) and walks in with it. A purse hit does not convert into a New combo.

## Resources

```ts
resources: [{ id: 'meter', max: 100, start: 0 }];
gainOnBeingHit: [{ resource: 'meter', amount: 3 }];
```

| Source                            | Field                                              | Amount (starting values)                                             |
| --------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------- |
| Hitting                           | `gainOnHit` on each hitbox                         | A tenth of the hitbox's damage (3 for `open-hand`, 5 for `usher`, …) |
| Being blocked                     | `gainOnBlock` on each hitbox                       | Half the hit gain                                                    |
| The coin purse hits or is blocked | `gainOnHit` / `gainOnBlock` on `projectile.hitbox` | 5 / 2                                                                |
| Being hit                         | `gainOnBeingHit` on the fighter                    | 3 per hit                                                            |
| Whiffing, blocking, throws        | none                                               | No `gainOnWhiff` on any move                                         |

| Spend                               | Field                                           | Price |
| ----------------------------------- | ----------------------------------------------- | ----- |
| Guard cancel (defensive)            | `fromStun.blockstun.cost` on both guard cancels | 50    |
| Testament switch out of a special   | `cost` on the three cancel entries above        | 25    |
| `final-appeal` (the finishing move) | `cost` on the move                              | 50    |

So `meter` has three competing uses: escape pressure, make a special safe or convert it, or
finish a combo.

**Between rounds.** `meter` is carried from round to round and starts at 0 only at the start of a
match, as universal-mechanics.md decides. That is match flow's rule (#578), not a field of this
data. The Bishop has no character resource beyond `meter`, so #578 needs no per-round resource
field for him.

`airBlock` is absent (off). `throwProtection` and `buffer` start from the mannequin's values.
`scaling` is `[100, 90, 80, 70, 60, 50, 40, 30]` (a combo's eighth and later hits deal 30 %) and
`maxAirHits` is 4, the fewest that keep `hoist` > `chain-swing` > `final-appeal` whole (five
hits, the last four on an airborne defender); the Dervish has the same values (#697).

**Hurtboxes (#645).** The mitre has no hurtbox: it is costume only, on its own bone so that it
can lag and tilt, and a box that followed it would let follow-through animation decide a hit.
The rule: in each stance's neutral clip (`idle`, `crouch`, `air` and the Old Testament's three)
the top of the stance's default hurtbox is at the head's crown (the end of the `head` bone) or at
most 10 units above it; `tests/hurtboxes.test.ts` measures it. Standing: 175 over a crown of 170.
Crouching: 120 over 116. Airborne: 160 over 154. Move poses are not held to the rule (a stance
box, not a pose box). Deliberately kept from the first pass: the standing box, every box's `x`
and width, and the airborne bottom (20, so the drawn shins are uncovered and a jump leaves low
attacks at once, as on every fighter). `pole-prod`'s hitbox starts at the crouching box's top
(y 12000), so "crouch under `pole-prod`" holds in the mirror too.

## Playstyles

### Pulpit

- **Game plan:** stay in Old and own the space in front of him. Throw purses to make the opponent
  move, poke the advance with the pole, and launch the jump the purses provoke.
- **Key moves:** `pole-jab`, `banner-swing`, `collection`, `hoist`, `chain-swing`,
  `guard-cancel`.
- **Resource habit:** he never switches, so the Testament is not spent at all. `meter` is saved:
  50 is kept for the guard cancel, because Old has no fast button to escape pressure with. Only
  at 100 does a landed `hoist` become `final-appeal`.
- **Loses to:** an opponent who gets inside pole range and stays there. Old's fastest button is
  7 to 9 frames, every Old move is negative on block, and a blocked or baited `hoist` is a full
  punish. Patient blocking of the purses while walking forward costs the opponent little.

### Mission

- **Game plan:** stay close in New. Press with fast strikes, mix the low (`shin-kick`), the
  overhead (`finger-wag`) and the throw, and turn every confirmed hit into Old damage with a
  costed switch.
- **Key moves:** `open-hand`, `shin-kick`, `finger-wag`, `outreach`, `throw`, `turn-old` (as the
  costed cancel), `final-appeal`.
- **Resource habit:** `meter` is spent as it comes, 25 at a time on Testament cancels, and 50 on
  `final-appeal` when a conversion lands. He rarely holds the 50 a guard cancel needs. The
  Testament is switched several times a round; each conversion leaves him in Old at close range
  and he has to get back (`chain-swing` into `turn-new` for another 25, or a raw `turn-new`).
- **Loses to:** being kept out. New has no projectile and nothing longer than a shove, so a
  spaced long poke or a retreating opponent leaves him walking through attacks; `outreach` is
  punishable on block without 25 `meter`. With `meter` spent he has no guard cancel when the
  opponent turns the pressure around.

### Why neither is strictly better

Pulpit wins the long range and loses the short; Mission is the reverse. Pulpit's damage needs the
opponent to come to him and make a mistake, and it banks `meter` for defence. Mission makes its
own openings but pays `meter` for every conversion and is defenceless when it is spent. Their key
moves overlap in none: `final-appeal` is a key move of Mission only, and Pulpit reaches it only
at 100 `meter` from a landed `hoist`. A player can also change plan mid-round with one A4 press,
at the price of the switch's 14 to 16 frames or of 25 `meter`, which is the mechanic's point.

## Counterplay

| Core option                                          | What the opponent does about it                                                                                                                                                                                                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The Testament switch (raw `turn-old` / `turn-new`)   | It is 14 to 16 frames with no guard. Stay in range of a long poke or an advancing move and hit it on sight; at full screen, use the time to advance. Once #599 shows the mode to the opponent, the read is the switch, not the mode.                                            |
| The costed switch (25)                               | Watch his `meter`: below 25 the specials are punishable as listed. Above it, block the special and expect the switch; after `turn-old` on block he is +1 to +3 but in Old, whose fastest button is 7 to 9 frames: a 4 to 6 frame light or the guard cancel takes the turn back. |
| New pressure (lights, `usher`, tick throws)          | Guard low by default and stand on reaction to `finger-wag` (20 to 24 frames). Tech the throw. Spend 50 on the guard cancel when the string would continue. Keep him out with long pokes so the pressure never starts.                                                           |
| `outreach`                                           | Block it and punish (−6 to −4, when he has no 25). Place a long poke in its path. Jump on the read.                                                                                                                                                                             |
| `collection` (the projectile)                        | Jump over the purse on a read and punish the 44 to 52 frames. Or block it and walk: only one purse is on screen at a time. Close in, the move is −6 on block.                                                                                                                   |
| Pole pokes (`pole-jab`, `banner-swing`, `pole-skim`) | Block and advance: all are negative. Whiff-punish `banner-swing`. Jump the low `pole-skim`. Crouch under `pole-prod`.                                                                                                                                                           |
| `hoist` (the anti-air)                               | Do not jump at a waiting Bishop. Bait it with an empty walk-in and punish the 26 to 32 frames of recovery. Blocked, it is −18 to −14.                                                                                                                                           |
| `final-appeal` (50)                                  | Guard it and take the largest punish in the matchup. After he spends, he has less for a guard cancel: press him.                                                                                                                                                                |
| `guard-cancel` (50)                                  | His `meter` shows when it exists. With 50 up, end strings early and guard: a blocked guard cancel is −14.                                                                                                                                                                       |

## Matchup

**The Bishop against the Dervish.** The ranges are close: the appeal pole and the Dervish's streamer
reach about the same distance, and the closest pair of pokes is nearly even: `pole-jab` is a little
faster than `streamer-snap` and does about the same damage (the figures are in each document's move
list). The difference at range is the coin purse: the Dervish has no projectile, so against Pulpit
the Dervish is the one who must move. That suits the Dervish's advancing spins and jump-ins, and a
spin that arrives next to an Old-Testament Bishop meets nothing faster than 7 frames. So Pulpit must
stop the approach before it arrives (`banner-swing` against the advancing `reel`, `hoist` against
the jump), and Whirlwind must get in without eating a `hoist`. Mission against Caravan turns it
around: the Dervish's long streamer pokes keep a New-Testament Bishop out, and every spin the
Dervish starts or lands banks whirl toward a trance, so the Bishop cannot wait. He has to take a
risk with `outreach` or a jump before the trance comes, and should hold 50 `meter` for the guard
cancel while it lasts (6 to 8 seconds). Up close both have a 4 to 5 frame light, a low, an overhead
and a throw; the Bishop's conversions cost `meter`, the Dervish's cost whirl. Neither has an
invulnerable reversal: the Dervish's `updraft` only avoids high attacks and the Bishop has none at
all, so a knockdown matters to both. The matchup is intended to be even, decided by who makes the
other play at the wrong range.

The same paragraph from the other side is in [the Dervish's document](dervish.md#matchup); the
two were written together and state the same facts.

## Art notes

Per [Character art](../content-conventions.md#character-art): cutout parts on a rig of his own,
SVG sources, about a thousand shapes.

**Parts (15),** by attachment id:

| Part                                | Notes                                                                                                     |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `head`                              | Heavy jowls, raised eyebrow. A second face attachment for the stern Old expression is optional.           |
| `mitre`                             | **Costume only.** Its own part so it can lag and tilt; abstract trim, no symbol. No hurtbox.              |
| `torso`                             | Robe chest and the cope's shoulders. **Costume only.**                                                    |
| `pelvis`                            | The robe's skirt to the shins; hides the thighs' tops. **Costume only.**                                  |
| `cope-tail`                         | The cope's back drape, a follow-through part. **Costume only.**                                           |
| `upper-arm-left`, `upper-arm-right` | Wide sleeves.                                                                                             |
| `forearm-left`, `forearm-right`     | Each with its hand. A plain ring on the right hand is **costume only**: `knuckle-rap` uses the left hand. |
| `thigh-left`, `thigh-right`         | Mostly under the robe; needed for the knee and the stomp.                                                 |
| `shin-left`, `shin-right`           | Each with its shoe.                                                                                       |
| `appeal-pole`                       | **Prop, a weapon.** Pole and banner with the thermometer chart. Slot on the left hand.                    |
| `collection-box`                    | **Prop, a weapon.** Box and chain in one part; slot on the right hand or the belt.                        |

The coin purse is projectile art (M4.10, through M4.05's projectile texture), not a rig part.
Attachment switching is pose data, so New-Testament clips show the pole upright in the crook of
his arm and the box at his belt, and Old-Testament clips show both in his hands.

**Silhouette:** a tall, top-heavy wedge: the mitre's point, the cope's wide shoulders, a narrow
hem, and the long vertical line of the pole. He must not be confused with the Dervish, whose
silhouette widens toward the ground.

**Key poses to keep distinct:**

- `turn-old` (plants the pole and grips it two-handed, shoulders square) against `turn-new`
  (tucks the pole into his arm and opens his free hand). These two must never look alike: they
  tell the opponent which move list comes next.
- `finger-wag` (hand raised high, long anticipation) against `glad-hand` (both hands drawn back
  at chest height): the overhead must be readable in its 20 to 24 frames.
- `hoist` (pole dips low before swinging up) against `banner-swing` (pole drawn back level).
- `box-drop` (box swung up over the head) against `box-drag` (box lowered to the floor).
- `outreach` (shoulder dropped, head down) against every New normal.

**Deliberate look-alike startup (one):** `collection` and `chain-swing` share their first 6 to 8
frames: he reaches back to his belt, for the purse or for the box. Reason: the opponent's answer
to the purse is a jump and the answer to the swing is a guard, so a shared wind-up makes jumping
at the wind-up a read instead of a reaction. Both are 14 or more frames, so after the shared part
each is still readable before it is active. M4.10 records it in the moves' authoring notes.
Every other move has a startup of its own.

## Engine gaps

**None in the combat data.** Every rule above uses fields `fighterCombatDataSchema` accepts
today: one `mode`, the `enter` effect at `onStart`, `requires` with `mode` conditions, `cost` on
a move and on cancel entries, `fromStun.blockstun`, `projectile`, `motion`, `proximity`,
`throw`, `launchGrounded`, `knockdown`, gains on hitboxes and on the projectile's hitbox. Nothing
depends on an effect on the opponent, on `onHit` or `onBlock` of a projectile, on `or` or `not`
conditions, on a condition on distance or health, on a cost or gain on a throw, or on an implicit
reset.

What the design relies on outside the combat data, each with its ticket:

| Need                                                        | Ticket | Kind                       | Smallest typed extension, and what happens without it                                                                                                                                                                            |
| ----------------------------------------------------------- | ------ | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `testament` returns to `new` each round; `meter` is carried | #578   | Existing (M4.02)           | Already in its rules; no field in this data. Without it the mode simply persists between rounds.                                                                                                                                 |
| The opponent can see the current Testament                  | #599   | New, logged by this ticket | A named-state readout in the HUD model, and neutral clips chosen by one mode's value in the clip table. Without it the rules work but the mode shows only through the moves; the counterplay to the switch then leans on memory. |
| A crouching normal into a standing special                  | #600   | New, logged by this ticket | A move stance list, or a cancel entry that crosses grounded stances. **Not used:** the routes above stay inside one stance. The data schema now rejects such an entry, because it could never be taken.                          |

## Content-rules check

Against [Content rules](../content-conventions.md#content-rules). The Dervish's document has the
same table in the same format.

| Rule                                                            | Check                                                                                                                                            |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| An invented archetype                                           | Yes: "a bishop", with no name, see, country or period.                                                                                           |
| No prophet, deity, saint, or named historical or living figure  | None, on him or his props. No figure appears in his art at all.                                                                                  |
| No scripture text                                               | None. The banner shows a chart; move and state names are words (`testament`, `new`, `old`), never quotations.                                    |
| No sacred object damaged, desecrated or used as a weapon        | See the two tables below: every weapon is a separate non-sacred prop, and everything ceremonial is costume only. Nothing is damaged in any clip. |
| No ethnic or national stereotype                                | None: no accent, nationality, skin-tone joke or national costume. The costume is the office's.                                                   |
| No terrorism or extremism imagery                               | None.                                                                                                                                            |
| Satire aimed at institutions and human foibles, never believers | Target: institutional fundraising and pomp; vanity and love of money. Not targeted: faith, worship, rites, believers.                            |
| Same kind and degree as the other fighter                       | See [Satire parity](#satire-parity).                                                                                                             |

Weapons and props:

| Prop             | Used as a striking surface | Moves                                                                         | Why it is not sacred                                                                               |
| ---------------- | -------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `appeal-pole`    | Yes                        | `pole-jab`, `pole-skim`, `banner-swing`, `pole-prod`, `hoist`, `final-appeal` | A fundraising banner on a wooden pole. It is not a crozier and has no crook; it has no ritual use. |
| `collection-box` | Yes                        | `box-drag`, `box-drop`, `chain-swing`, `final-appeal`                         | A locked money box on a chain. It is not a thurible or any vessel; it has no ritual use.           |
| Coin purse       | Yes (the projectile)       | `collection`                                                                  | A bag of coins.                                                                                    |

Worn ceremonial or devotional items:

| Item          | Used as a striking surface | Note                                                                                       |
| ------------- | -------------------------- | ------------------------------------------------------------------------------------------ |
| Mitre         | No                         | Costume only. No headbutt; no hitbox is authored on the head.                              |
| Cope and robe | No                         | Costume only. They trail and follow through; they never carry a hitbox.                    |
| Ring          | No                         | Costume only, on the right hand. `knuckle-rap`, the one closed-hand strike, uses the left. |

He carries no crozier, thurible, cross, book, rosary or vessel. Every unarmed strike uses a body
part (palm, knuckles, forearm, shoulder, hand, leg, foot, knee, heels), as the move tables list.

### Satire parity

How the two fighters were compared, so that a reviewer can repeat it:

| Dimension                | The Bishop                                                            | The Dervish                                                           |
| ------------------------ | --------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Who is mocked            | A church official as fundraiser                                       | A troupe's star performer as showman                                  |
| The foible               | Vanity and love of money: the office turned into a campaign           | Vanity and love of applause: the practice turned into a ticketed show |
| What is never mocked     | Faith, worship, rites, believers                                      | Faith, worship, the practice of whirling itself, believers            |
| The joke in the props    | A nearly empty fundraising chart; a locked money box; purses of coins | A stage streamer; the bow to an audience that is not there            |
| The joke in the mechanic | He changes manner (welcoming or stern) to suit the moment             | He gets carried away by his own performance                           |
| Weapons                  | Separate non-sacred props (2) and a projectile                        | A separate non-sacred prop (1)                                        |
| Worn regalia             | Costume only (mitre, cope, robe, ring)                                | Costume only (hat, skirt, jacket)                                     |
| Tone                     | Comic pomposity; never cruel, never grotesque                         | Comic self-absorption; never cruel, never grotesque                   |

Both are the same kind of joke: a person who has turned a calling into a performance for gain,
money in one case and applause in the other. Both are the same degree: a vain, slightly
ridiculous professional, drawn with the same level of caricature, with nothing that degrades the
body, the dress or the belief. One asymmetry was found and handled. Whirling is itself a
devotional practice, while nothing the Bishop does in a fight is a rite. So the Dervish's spins
are drawn as a stage performer's turns (the bow, the flourish, the glance at the audience), his
satire names the show and never the practice, and neither fighter performs a recognisable rite
as an attack: the Bishop has no blessing, sign or sacrament among his moves either. The owner
judges whether this holds in the art (M4.09, M4.12) and confirms the weapon replacements.
