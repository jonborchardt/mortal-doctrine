# M4 playtest sheet

The owner's playtest of the first playable game: the Bishop against the Dervish in the church.
**Running it is the owner's step**; M4.16 (#592) wrote this sheet and did not run it. The headless
evidence (whole matches, soak, mirror symmetry, plans against plans, counterplay) is in
`apps/studio/tests/m4-*.test.ts` and the roadmap's "M4.16 as built".

## The criterion

From [design-principles.md](design-principles.md#how-it-is-evaluated):

> A standing criterion: two experienced players use the same character for twenty consecutive
> matches; the system is working if they develop noticeably different strategies, adapt to each
> other and keep finding new interactions.

Run it twice: twenty matches with both players on the Bishop, twenty with both on the Dervish.
Then play the Bishop against the Dervish from both sides.

## Starting a match

1. `pnpm install`, then `pnpm dev:game` and open <http://localhost:5173>.
2. **Start**. On character select each player moves their own pick (player 1: A / D; player 2:
   Numpad 4 / 6) and confirms with an attack button. The match is best of three with a 99-second
   timer in the church; the result screen offers a rematch.
3. Buttons A1 to A5 (light, medium, heavy, the fighter's A4 mechanic, throw): player 1 U, I, O, J,
   K; player 2 the digits 1 to 5. Walk, jump and crouch: W A S D, and Numpad 8 4 5 6. The title's
   Controls table still names the mannequin's moves (#675); the move lists are in
   [the Bishop's](characters/bishop.md#move-list) and [the Dervish's](characters/dervish.md#move-list)
   designs. `?debug` adds health, frame and FPS readouts and a Combat boxes toggle.

## What to watch for

**The Bishop** ([design](characters/bishop.md)). Two plans that should both be playable:
_Pulpit_ (stay in Old; purses, pole pokes, `hoist` against jumps, 50 `meter` kept for the guard
cancel) and _Mission_ (stay close in New; lights, `shin-kick`, `finger-wag`, the throw, and the
25-`meter` switch into Old after `outreach`). Watch whether the raw switch (14 to 16 frames
without a guard) gets punished on sight, whether Mission ever holds the 50 for `final-appeal`, and
whether players switch plan mid-round with one A4 press.

**The Dervish** ([design](characters/dervish.md)). _Caravan_ (spaced `spin`s to build whirl, the
streamer's pokes, `enter-trance` at 3 whirl) and _Whirlwind_ (`reel`, jump-ins and `air-spin`
cross-ups, every point of whirl spent at once on `over-turn` or `under-turn`). Watch whether a
trance is worth its cost against a patient guard, whether anyone builds to 3 inside a trance (the
design's watch item), and whether the shared startup of the two follow-ups is readable.

**The matchup** (each design's "Matchup"): intended to be even, decided by who makes the other
play at the wrong range. The purse makes the Dervish come in against Pulpit; Mission must take a
risk before Caravan's trance arrives.

**What the scripted plans showed** (scripted policies, not players; judge them, do not trust them):

- Pulpit won all four pairings with the Dervish's plans; `pole-jab` was 78% of Pulpit's starts
  against Whirlwind, `reel` 51% of Whirlwind's, and `streamer-lash` 89% of Caravan's against
  Mission, where both rounds went to the timer (#679; earlier observations #619, #634, now under
  #641).
- Every row of both Counterplay tables, and each plan's "Loses to" line, had a working answer
  from the other fighter's own moves (`m4-counterplay.test.ts`): check that players find them.
- The soak never started the Dervish's `air-lash`, `air-knee` or `back-throw` (#680): note
  whether players use them.
- Content: watch the finished art against the content rules; the owner's judgement of satire
  parity and the weapon replacements is #682 (`air-spin`'s hitboxes on the skirt, #655, are done).

## "Reopen if" checklist

Each condition of [universal-mechanics.md](universal-mechanics.md); tick one if the playtest
shows it.

- [ ] `meter` is always saved for the guard cancel, or always spent on offence: one use
      dominating, and the prices move.
- [ ] Offence is too weak against the guard cancel, so `meter` is only ever spent on defence.
- [ ] The guard cancel is always right whenever `meter` is available (raise the price or add
      `after`), or never worth it (lower it).
- [ ] The M5 combo exploration finds routes that take most of a health bar from one hit (answer
      the routes first, then consider a combo escape).
- [ ] A fighter's wake-up pressure is solved, the same setup winning whatever the defender does
      (first candidate: a defender's choice of wake-up timing on soft knockdowns).

## Recording results

Record each block of twenty matches below (copy the table), and log every finding as an orch
ticket (`orch ticket add "<title>" --type bug|chore --area <a>`), citing this sheet; balance
observations go to #641 with #679. A ticked "Reopen if" box is a ticket against
`docs/universal-mechanics.md`.

| Date | Players | Fighter(s) | Matches | Different strategies? | Adapted? | New interactions? | Notes and tickets |
| ---- | ------- | ---------- | ------- | --------------------- | -------- | ----------------- | ----------------- |
|      |         |            |         |                       |          |                   |                   |
