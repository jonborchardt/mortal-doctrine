# 0009 — Replays are bound to the simulation build that recorded them

**Status:** Accepted

**Decision.** A replay (`@mortal-doctrine/replay`) is valid only for the simulation build that
recorded it. Its state checksum is `hashState`, the hash of the `serializeState` text, which
includes the `schemaVersion` envelope (`{ "schemaVersion": <SCHEMA_VERSION>, "state": … }`). A
replay recorded before a `SCHEMA_VERSION` bump therefore reports a desync at its first checksum
(the state hash differs, the inputs hash matches), even when the bump changed no behaviour. Old
replays are neither migrated nor accepted: that desync is the intended report.

**Context.** Ticket 0325 (M2b.05) bumped `SCHEMA_VERSION` from 1 to 2; it is 8 now. Each bump
changed every state hash although the states themselves were identical, as the pinned-hash test in
`packages/replay/tests/replay.test.ts` records. A replay carries `replayVersion` (still 1) but not
the simulation schema version, so a pre-bump replay imports fine and then stops at its first
checksum with a `desync`. The replay README already said replays are only valid for the build
that recorded them and listed migrating old replays as a non-goal; `docs/architecture.md` says
there is no migration framework until a real migration exists. No replay file is committed and
nothing persists replays, so no stored replay is affected.

**Alternatives.**

- Hash the state without the version envelope: old replays would survive version-only bumps, but
  a bump that does change behaviour still desyncs them, so they are not reliably valid either; it
  invalidates every existing replay once and re-pins every pinned hash, for no current user.
- Record the simulation schema version in the replay and reject a mismatch on import with its own
  error: a clearer message than `desync`, but a replay format change (a new field, a
  `replayVersion` bump and its handling) for replays that are never stored or shared today.
- Migrate old replays: needs a state migration framework the simulation does not have, and a
  migrated replay still re-simulates with the new build's behaviour, so it cannot promise a match.

**Rationale.** A replay is proof that one build produced one session. Any build change may change
behaviour, and the checksum is the one place that detects it; treating a version bump as a build
change keeps that rule simple and costs nothing while replays live only in a running Studio.

**Consequences.** Every `SCHEMA_VERSION` bump re-pins the `hashState` test and invalidates every
earlier replay. The Replay Lab reports such a replay as a `desync` at frame 0 or its first
checksum; it cannot tell "recorded by another build" from a real desync because the replay does
not carry the build, so the label is slightly misleading. Revisit when replays are persisted or
shared across builds (for example netcode in M7, or shipped replay files): then stamp the build
or schema version into the replay, or hash without the envelope, in a record that supersedes this
one.
