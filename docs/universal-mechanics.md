# Universal mechanics and the resource economy

The decision #340 asked for before the M4 backlog is written: which of the capabilities M2b built
(see the [combat README](../packages/combat/README.md)) the game actually uses for every fighter,
and the resource economy they share. Each choice is measured against
[design-principles.md](design-principles.md): a universal mechanic is here only because it gives
both players a decision. Anything not listed as universal is character content, authored per
fighter with the same capabilities.

Decided 2026-12-09, before playtesting. Every choice names what would reopen it; playtesting by
experienced players (the twenty-match criterion in the design principles) is the evidence.

## Summary

| Mechanic                        | Decision                                                                     |
| ------------------------------- | ---------------------------------------------------------------------------- |
| Universal resource              | One per fighter, `meter`, 0 to 100, gained by interacting, never shared      |
| What meter buys                 | The guard cancel (universal) and each fighter's costed moves and cancels     |
| Universal offensive option      | None beyond authored cancels                                                 |
| Guard cancel (out of blockstun) | Yes, every fighter, 50 meter                                                 |
| Combo escape (out of hitstun)   | No                                                                           |
| Parry, just-defend, guard break | No                                                                           |
| Throw escape                    | Your own throw in the tech window, except when grabbed in a move's recovery  |
| Air blocking                    | Off for every M4 fighter                                                     |
| Proximity guard                 | On: every strike authors a `proximity` box                                   |
| Knockdown and wake-up           | As built: fixed wake-up, no OTG, invulnerable while down                     |
| Counter-hit                     | As built: every hit in the opponent's startup or active frames               |
| Buttons                         | Four attack buttons and a throw button; motions no harder than a half-circle |

## The resource economy

**One universal resource, `meter`,** in every fighter's `resources`: `max` 100, `start` 0 at the
start of a match, and carried from round to round (so spending in a lost round is a choice that
costs the next one). Each fighter's meter is its own; nothing takes meter from the opponent.

**Gained by interacting, not by waiting:**

| Source                        | Amount (starting values for authoring) | Why                                                                                                                     |
| ----------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Hitting (`gainOnHit`)         | about a tenth of the hitbox's damage   | Meter follows landing attacks.                                                                                          |
| Being blocked (`gainOnBlock`) | about half the hit gain                | Pressure pays something, less than landing it.                                                                          |
| Being hit (`gainOnBeingHit`)  | 3 per hit                              | A small comeback: the fighter under pressure gets nearer its guard cancel. Small enough not to reward losing exchanges. |
| Whiffing (`gainOnWhiff`)      | none universal                         | Swinging at air must not build meter. A character may author it when whiffing is its plan.                              |
| Blocking                      | none (the engine gives none)           | Blocking is already the safe default; paying for it would make it more so.                                              |

**What it buys, so every spend costs something later:**

- **The guard cancel** (below): 50, a defensive spend.
- **Each fighter's own costed moves and costed cancels:** offensive spends, priced 25 to 100 by
  the fighter's author. Every M4 fighter has at least one offensive use of meter, so meter always
  has competing uses: spend it to extend or make safe an attack, or keep 50 to escape pressure.

Character resources beyond `meter` (stances, ammunition, a charge) are allowed and are each
fighter's own. Each needs its own competing uses, by the same principle.

**Reopen if:** playtesting shows meter is always saved for the guard cancel, or always spent on
offense; that is one use dominating, and the prices move.

## Universal offensive option: none

There is no universal meter cancel that every fighter has. Offence comes from each fighter's
authored cancel routes, including costed ones.

Why: the principles put strategy in characters' routes ("routes, not scripts"; "character
mechanics enable strategies"). A cancel any move could take would make every fighter's blocked
attacks safe the same way and flatten the frame-data reads that separate the characters. The
capability it would need, the costed cancel, already exists per move, so a fighter that should
have that freedom is authored with it.

**Reopen if:** offence is too weak against the guard cancel, so meter is only ever spent on
defence.

## Universal defensive options

**Blocking**, as built: high, mid and low against standing and crouching guard; no guard break.

**Throw escape**: the thrown fighter presses its own throw in the tech window (8 frames in the
move set); throw protection after every stun's end. A throw is how the attacker beats a blocker,
and the tech is the blocker's answer to the throw, so both have a read. A fighter grabbed in a
move's **recovery** frames cannot tech: a throw is a real punish of a blocked or whiffed move
([ADR 0010](decisions/0010-no-throw-tech-out-of-recovery.md)). Grabbed in a move's startup or
active frames, or while not in a move, it techs as before.

**Guard cancel: yes, for every fighter.** A move that starts out of `blockstun` (`fromStun.blockstun`)
for **50 meter**, with no `after` and no `limit` (the price is the limit).

- Its job is to end pressure, not to win: low damage, no knockdown, near even on hit, and badly
  punishable on block (the move set's: 40 damage, +2 on hit, −14 on block).
- Without it the only answer to a blocked string is to find its gaps: blocking is then correct
  for as long as the attacker likes, against the principle that blocking should not always be
  correct. With it the defender chooses when to spend, and the attacker chooses whether to keep
  pressing (and be guard-cancelled) or stop and block the guard cancel to punish it. Both decisions
  are reads; the meter display tells the attacker when the threat exists.
- Input: the same command for every fighter, a chord nothing else uses, so it starts only out of
  blockstun (the move set's A3 + A4).

**Reopen if:** the guard cancel is always right whenever meter is available (raise the price or
add `after`), or never worth it (lower it).

**Combo escape out of hitstun: no.** Combos are already bounded by damage scaling, the juggle
limit, the rebound limits, and knockdowns that end the combo with no hits on a downed fighter.
The M4 fighters author `scaling: [100, 90, 80, 70, 60, 50, 40, 30]` and `maxAirHits: 4`.
A universal escape mainly taxes long combos and, with a per-round limit, becomes a panic button
rather than a read. It is also the burst the principles warn against copying. The capability
(`fromStun.hitstun`) stays available for one character whose design calls for it.

**Reopen if:** the M5 combo exploration finds routes that take most of a health bar from one
hit; first answer the routes, and only then consider an escape.

**Parry, just-defend timing and guard break: no.** They add timing to memorise more than they add
decisions, and the guard cancel already gives the defender a costed way out.

## Air blocking: off

`airBlock` stays false for the M4 fighters. A jump is a commitment: in the air a fighter cannot
block, so jumping in is a risk the defender can punish with an anti-air, and the defender's
anti-air is a risk the jumper can bait. With air blocking a jump becomes nearly free, and that
read goes away.

A later fighter whose design is about the air may turn it on (`airBlock` is per fighter data),
with `airUnblockable` moves as its counterplay.

**Proximity guard stays on:** every strike authors a `proximity` box at about its hitbox reach.
It makes holding back near an attack guard instead of walking away. That decides nothing by
itself, it removes an accident.

## Knockdown and wake-up: as built

Every fighter: fixed wake-up (`WAKE_UP_FRAMES`, 12), nothing hits a fighter that is down or
waking up (no OTG), throw protection after waking, and the buffered reversal on the first
actionable tick. The length of each knockdown is per move content: short (soft) after combos and
launches, long (hard) only on moves that are punishable on block (the move set's sweep, −10).

The defender's wake-up answers are blocking, the throw tech, the guard cancel once it blocks, and
each fighter's reversal options, which are content with their own risk. No universal invulnerable
reversal: one would make every wake-up safe.

**Reopen if:** playtesting shows a fighter's wake-up pressure is solved, the same setup winning
whatever the defender does: then the first candidate is a defender's choice of wake-up timing on
soft knockdowns, which the engine does not have yet.

## Counter-hit: as built

An unblocked hit on a fighter in its own startup or active frames is a counter-hit, every
fighter, and moves may author a `counter` bonus. It rewards the read of when the opponent will
press, and punishes pressing into an opponent's attack. Recovery frames are a punish, not a
counter.

## Buttons and controls

- **Four attack buttons and a throw button:** A1 light, A2 medium, A3 heavy, A4 the fighter's own
  button (its character mechanic: a stance, a summon, a charge), A5 throw. A6 is not used in M4.
- **Throw on its own button**, forward or back for the side; the tech is the same button, so
  escaping needs no new input.
- **Guard cancel:** A3 + A4, out of blockstun only.
- **Motions** no harder than a quarter-circle, a half-circle or a forward-down-forward; no full
  circles and no charge inputs in M4. The buffer (5) stays as built.
- **No simplified-input mode in M4.** A second input scheme is a second balance surface. Settings
  and accessibility come in M6, which revisits it.

Why four attack buttons: more buttons means more normals per fighter, and the principles prefer
more interactions between moves over more moves. The fighter's own button keeps each character's
mechanic one press away, so it shapes play instead of being hidden in a motion.

## What follows for the M4 backlog

- Each M4 fighter declares `meter` as above, a guard cancel on A3 + A4 for 50, at least one
  offensive meter use, proximity boxes on every strike, and `airBlock` off.
- The match flow (M4) carries meter from round to round and resets it per match.
- The fixture move set's burst (`fromStun.hitstun`) is a test fixture of the capability, not a
  game mechanic.
