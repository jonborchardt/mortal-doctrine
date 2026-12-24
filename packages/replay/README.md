# @mortal-doctrine/replay

**Layer:** `simulation` · **May depend on:** `combat`, `commands`, `movement`, `sim-core`, `simulation`, `zod`.

Records a simulation session as its seeded initial-state options plus the complete per-tick
`FrameInputs` stream, and plays it back by re-simulating. Periodic checksums of the live session
let playback detect a desync. Pure and headless: no clocks, DOM or Node APIs.

**Non-goals:** netcode and rollback (M7), compression, video export, file dialogs and
persistence, recording simulation events, migrating old replay versions, reverse stepping.
Replays are only valid for the simulation build that recorded them: a behaviour change shows up
as a desync at the first checksum. The state checksum hashes `serializeState` text, which
includes `SCHEMA_VERSION`, so a `SCHEMA_VERSION` bump alone (no behaviour change) makes every
earlier replay report a desync at its first checksum, with the state hash differing and the
inputs hash matching. Old replays are not migrated
([ADR 0009](../../docs/decisions/0009-replays-bound-to-simulation-build.md)).

## Format

`serializeReplay` writes this object as JSON (a 99 second match is under 200 kB):

```ts
{
  replayVersion: 1,
  options: { seed, historyCapacity, commands, movement, arena, combat }, // createInitialState options, always explicit (plus `match` for a session with match rules)
  characters: ['mannequin', 'mannequin'],       // optional: player 0's and player 1's character ids
  checksumInterval: 60,                         // ticks between checksums
  inputs: [[p1, p2], ...],                      // inputs[f] is what tick f was stepped with
  checksums: [{ frame, stateHash, inputsHash }, ...],
}
```

`options.commands` is the session's command definitions (`@mortal-doctrine/commands`), `[]` when
it has none. The recorder always writes it; on import a missing `commands` is read as `[]`, so
version 1 replays exported before it existed still play. Import rejects a definition that needs
more history than `historyCapacity`.

`options.movement` is the `[player 0, player 1]` movement parameters and `options.arena` the
arena rules (`@mortal-doctrine/movement`). The recorder always writes both, as validated copies
of the caller's values, or `[DEFAULT_MOVEMENT_PARAMETERS, DEFAULT_MOVEMENT_PARAMETERS]` and
`DEFAULT_ARENA_RULES` for a session created without them. On import a missing `movement` or
`arena` is read as that default: version 1 replays exported before they existed were necessarily
recorded with the defaults, so they still play. Import rejects malformed values, and an arena
that `createInitialState` would reject for these fighters (narrower than their widest pushboxes
side by side, or a `maxSeparation` that forces them to overlap), naming a path under
`replay.options.movement` or `replay.options.arena`.

`options.combat` is the `[player 0, player 1]` fighter combat data (`@mortal-doctrine/combat`:
moves and default hurtboxes). The recorder always writes it, as a validated copy of the caller's
value or `[DEFAULT_FIGHTER_COMBAT_DATA, DEFAULT_FIGHTER_COMBAT_DATA]` (no moves) for a session
created without it, so `Replay['options'].combat` is required in the type while
`ReplayRecorderConfig.options.combat` stays optional. On import a missing `combat` is read as
that default (replays exported before it existed had no moves). Import rejects malformed data
naming a path under `replay.options.combat`, and a move whose `command` is not the id of one of
`options.commands` as `replay.options.combat.<player>.moves.<move>.command: unknown command "…"`
(the same rule the simulation applies, from `combat`'s `unknownMoveCommands`). That failure is
never reported under `options.arena`. Other combinations only `createInitialState` rejects are
still reported under `replay.options.arena`, so a future cross-slice rule needs its own check
here.

`options.match` (optional) is the session's match rules (`MatchRules`, `@mortal-doctrine/simulation`:
`{ roundsToWin, introFrames, roundEndFrames, timerFrames? }`, `timerFrames` the round timer since
M4.03 #579). The recorder writes it, as a validated copy, only
for a session created with match rules, and playback passes it to `createInitialState`; a replay
without it (every replay recorded before match flow, and every free-play session) plays as free
play. `replayVersion` is still 1. Import rejects invalid rules naming a path under
`replay.options.match`.

`characters` (optional) names player 0's and player 1's characters by their character
definition `id` (kebab-case, the character id rule). The recorder writes it only when
`ReplayRecorderConfig.characters` is given, as a validated copy; a replay without it imports
and plays as before (`REPLAY_VERSION` stays 1). Import rejects a malformed id as
`replay.characters.<i>: id "…" must be kebab-case`. Playback ignores it: `options` already holds
each fighter's gameplay data, so the ids only tell a presenter which rig and clips to draw.

A checksum at `frame` describes the session after `inputs[0..frame)`: `stateHash` is
`hashState` of the live state at that frame and `inputsHash` a running digest of those inputs.
Checksum frames ascend strictly, lie in `0..inputs.length`, and the last one is always
`inputs.length`. Hashes are 8 lowercase hex digits (FNV-1a, 32 bit): they detect desyncs and
accidental edits, not deliberate forgery.

## API

| Export                                                                         | Purpose                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `replaySchema`, `Replay`                                                       | Zod schema and types of the format                                                                                                                                                                                    |
| `REPLAY_VERSION`                                                               | `1`                                                                                                                                                                                                                   |
| `serializeReplay(replay)` / `deserializeReplay(json)`                          | JSON export and import. Import throws on text that is not JSON, an unknown `replayVersion` (naming found and supported) and schema failures (naming paths)                                                            |
| `hashState(state)`                                                             | Deterministic hash of `serializeState(state)`                                                                                                                                                                         |
| `createReplayRecorder({ options?, characters?, checksumInterval?, getState })` | Recorder: `length`, `provider(inner)`, `finish()`. `checksumInterval` defaults to `60`; `characters` (two character ids) is written to the replay when given                                                          |
| `createReplayPlayer(replay)`                                                   | Player: `state`, `frame`, `length`, `paused`, `desync`, `play()`, `pause()`, `advance(elapsedMs)`, `stepOnce()`, `seek(frame)`. `advance` returns `StepResult[]`, `stepOnce` a `StepResult` or `null`, `seek` nothing |
| `ReplayRecorder`, `ReplayRecorderConfig`, `ReplayPlayer`, `ReplayDesync`       | Their types                                                                                                                                                                                                           |

## Recording

The recorder hooks into the simulation runner through its `InputProvider` seam; the runner is
not changed. It never reads the bounded gameplay input history.

```ts
const runner = createSimulationRunner(options);
const recorder = createReplayRecorder({ options, getState: () => runner.state });
const provider = recorder.provider(sampleInputs); // wrap once, use for every tick

runner.advance(elapsedMs, provider); // or runner.stepOnce(provider)
const replay = recorder.finish();
```

Call protocol:

- `createReplayRecorder` throws unless `getState()` is currently `createInitialState(options)`.
  Missing options are stored as explicit defaults, `movement`, `arena` and `combat` included;
  `match` is written only when given.
- The wrapped provider must be called once per tick, in order, with the frame the state is at
  (which is what the runner does). For frame `f` it throws "non-contiguous" unless
  `f === recorder.length === getState().frame`; calls `inner(f)` once and validates the result;
  takes the checksum for `f` when `f > 0` and `f % checksumInterval === 0`; then records the
  inputs and returns them unchanged. If `inner` throws or returns invalid inputs, nothing is
  recorded for `f`, so the call can be retried or the recording finished.
- Every tick of the session must go through the wrapped provider. `finish()` throws if the state
  frame differs from the recorded length (for example after a tick that bypassed the recorder,
  or after `step` threw), takes the final checksum and returns the replay. The recorder cannot be
  used afterwards.

## Playback and the desync rule

```ts
const player = createReplayPlayer(deserializeReplay(json)); // paused at frame 0
player.play();
const ticks = player.advance(elapsedMs); // from the host's frame loop; whole 60 Hz ticks, stops at the end
player.seek(120); // re-simulates from frame 0 when seeking backwards; returns no events
render(player.state, ticks);
```

`advance` returns the `StepResult` (`{ state, events }`) of each tick it ran, oldest first: the
values `step` produced, unchanged. It returns `[]` while paused or when no whole tick accrued.
`stepOnce` returns its tick's `StepResult`, or `null` at the end or at a desync. **`seek` returns
no events**, forwards or backwards: a seek is a jump, not playback, so a host that seeks resets
or re-anchors its presentation (effects clear on a lower frame, audio dedupes). The ticks played
after a seek come from `advance` and `stepOnce` as usual.

Whenever the player reaches a checksum frame it recomputes both hashes. If either differs from
the recorded one, `desync` becomes `{ frame, expected, actual }`, the player pauses on that
frame, and `play`, `advance`, `stepOnce` and `seek` never move past it. Seeking to an earlier
frame clears the report and re-verifies on the way. Because the input digest is checked as well
as the state, a changed input frame is detected at the next checksum even when it had no lasting
effect on state. `seek` throws on a frame that is not an integer in `0..length`. The player never
mutates the replay.

Consumers: the Studio Replay Lab (`/labs/replay`).
