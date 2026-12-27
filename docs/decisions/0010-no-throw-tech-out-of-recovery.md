# 0010 — No throw tech out of a move's recovery

**Status:** Accepted

**Decision.** A throw that grabs a fighter during the **recovery** frames of a move cannot be
teched. The phase is the thrown fighter's `move` action as phase 6 sees it on the connect tick,
read with `movePhase` (the reading the counter-hit rule uses), for any move: blocked, hit or
whiffed, a whiffed throw move included. A fighter grabbed in a move's startup or active frames,
or while not in a move, techs as before (its own throw command on sequence frames
`1..tech.window`); two throws connecting on one tick still tech each other. The connect tick
records it in state as the `thrown` stun's optional `untechable: true`, `SCHEMA_VERSION` 13.

**Context.** Ticket 0692. Until now any thrown fighter could break the throw with its throw
command, recovery included. The matchup matrix (`packages/analysis`) asks the engine whether the
attacker's tech breaks a defender's throw, so a throw punished no attacker that has a throw of
its own: no blocked or whiffed move was ever listed as punished by a throw, however long its
recovery. The owner decided (2026-12-26): "A throw that grabs a fighter during a move's recovery
cannot be teched. Recovery only: a fighter grabbed in a move's startup or active frames, or while
not in a move, can still tech as today." The phase is gone by the next tick's phase 3 (the action
is already `thrown`), so it has to live in state.

**Alternatives.**

- Keep every throw techable: throws never punish, and a long recovery is only punished by
  strikes; the matrix keeps reporting no throw punisher.
- No tech on any fighter that was in a move when thrown (the ticket's first proposal, "not
  actionable on the tick it was thrown"): would also take the tech from a fighter grabbed in its
  startup or active frames, which is a read on the attacker's part, not a punish. Narrowed by the
  owner to recovery only.
- Judge the phase from the start-of-tick action instead of phase 6's: differs by one frame at the
  active/recovery and recovery/neutral boundaries and disagrees with the counter-hit rule.
- Derive "untechable" each tick without a state field: the thrown fighter's move action no
  longer exists after the connect tick, so the information would be lost.

**Rationale.** Throws are real punishes of blocked moves: a move that leaves its fighter in
recovery next to the opponent is open to a throw as it is to a strike, and the tech stays the
answer to a throw that is a read (startup, active, neutral). Reading the phase as the counter-hit
rule does keeps one definition of "recovery" in the engine.

**Consequences.** The `thrown` stun gains one optional field and `SCHEMA_VERSION` goes from 12 to
13, so every earlier replay reports a desync and the `hashState` pins are re-pinned (ADR 0009).
`pnpm balance matchup` lists `throw` and `back-throw` under the punishers of blocked and whiffed
moves whose recovery they reach, which can move matchup flags; AI plans that tech on sight no
longer escape a throw out of their recovery, so tournament and soak results move. No new event:
presentation sees a throw that is not teched as one that deals its damage.
