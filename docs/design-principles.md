# Design principles

What the game is trying to be for its players. Engineering rules live in
[architecture.md](architecture.md); this file is the design intent that milestone planning,
character authoring and balance work are measured against. It records intent, not systems:
nothing here is a commitment to a specific mechanic.

## Player expression and opponent mastery

These are the primary design objectives.

- **Complexity is justified by meaningful decisions.** A mechanic earns its place when it gives
  players a real choice, not when it adds execution difficulty or something to memorize.
- **One character, several playstyles.** Two players using the same character should be able to
  develop substantially different, effective ways to play it, without picking a different
  configuration of the character.
- **Character mechanics enable strategies; they do not prescribe them.** A fighter's unique
  mechanic should open options, not dictate the one correct way to use the fighter.
- **Knowing the moveset is the starting point.** Learning every move should not exhaust the
  game's strategic depth. Mastery moves from "what can my character do" to "what can theirs do"
  to "what will this opponent do": observation, prediction, adaptation and deception.
- **More interactions, not more moves.** Prefer increasing the meaningful interactions between
  moves over increasing move counts.

The characters provide the vocabulary, the combat system the grammar, the players the
conversation.

## What follows from them

- **Routes, not scripts.** Combos come from authored cancel rules that branch, with conditions
  and timing windows, so the same opening can lead to several outcomes. No prescribed sequences.
- **Resources force choices.** A resource should have competing uses, so spending it now costs
  something later.
- **Commitment and risk.** Strong options expose the player who chooses them. Feints, delays and
  baits are legitimate tools.
- **Several defensive answers.** Blocking should not always be correct, and no defensive option
  should be free.
- **Counterplay, not a table.** Every core option should have meaningful counterplay somewhere:
  through positioning, anticipation, timing, commitment, resource expenditure or punishment. That
  does not mean a rigid rock-paper-scissors relationship, or a direct counter to every option in
  every situation.
- **No universally optimal move, combo or strategy.** One found is a balance defect.
- **Readable animation is gameplay.** Players learn opponents by reading poses and timing, so
  attacks need recognizable anticipation, silhouettes and timing. Deliberate ambiguity (shared
  startup poses, feints, mix-ups) is a design tool; unintended ambiguity is a defect. The
  difference is whether somebody decided it.
- **Advanced execution is supported, never mandatory.** Input recognition allows demanding
  techniques without making them the price of playing a character well.

## What this is not

- Not a licence to imitate other games. Do not add a system (parries, a shared tug-of-war
  resource, a burst) because successful fighting games have one. Each universal mechanic needs
  its own rationale against the objectives above; the ones the game has, and why, are in
  [universal-mechanics.md](universal-mechanics.md) (#340).
- Not a reason to build general machinery early. The engine provides bounded, typed capabilities
  (see the roadmap's [M3 planning input](roadmap.md#m3-planning-input-character-state-and-rules));
  a scripting language or rules engine is justified only by actual character requirements.

## How it is evaluated

- **Playtesting decides viability.** Whether a playstyle is competitive is a question for
  experienced players, not for automated tests. A standing criterion: two experienced players use
  the same character for twenty consecutive matches; the system is working if they develop
  noticeably different strategies, adapt to each other and keep finding new interactions.
- **Tooling finds problems; it does not prove depth.** Because the simulation is deterministic
  and headless, tools can explore combo graphs, measure resource efficiency and move utilization,
  compare scripted opponents, analyse replays and estimate strategy diversity. Their job is to
  flag potential dominant strategies and balance problems for a human to judge.
