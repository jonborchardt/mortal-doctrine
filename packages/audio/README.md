# @mortal-doctrine/audio

**Layer:** `presentation` · **May depend on:** `sim-core` (`SimulationEventEnvelope`), `zod`.

Plays sound cues from simulation events through a small Web Audio mixer, safely under rewinds
and replays: a data-defined cue registry plus an event-consuming audio player with SFX, voice
and music buses.

**Non-goals:** music systems or adaptive music, spatial or panned audio, settings persistence,
recorded production sounds, queueing events that arrive while locked. Cues match on the event
`type`; any other choice is the caller's `select`. It never writes simulation state.

## API

| Export                                                                  | Meaning                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createAudioPlayer({ context, cues, buffers, gestureTarget, select? })` | Builds the player. Validates `cues` and throws `Cue "<id>" names sound "<sound>", which has no buffer` for a variation without one. Subscribes to the first gesture. `select(event)` may choose the cue of one event (see "Select"). |
| `player.play(events)`                                                   | Triggers the cues bound to each new event's `type` (or the one cue `select` names), once per event identity. Dropped while `locked` or `disposed`.                                                                                   |
| `player.state`                                                          | `'locked'` until the first `pointerdown`/`keydown` on `gestureTarget`, then `'unlocked'`; `'disposed'` after `dispose()`.                                                                                                            |
| `player.setVolume(bus, 0..1)` / `player.setMuted(bus, bool)`            | Set the bus gain immediately (clamped to 0..1). Muted gain is 0; unmuting restores the last volume. `player.bus(bus)` reads both.                                                                                                    |
| `player.voices`                                                         | Playing voices `{ cue, bus }`, oldest first; a voice leaves when its source ends.                                                                                                                                                    |
| `player.log`                                                            | Triggered cues `{ frame, type, cue, variation }`, oldest first, last 64.                                                                                                                                                             |
| `player.clear()`                                                        | Starts a new timeline: forgets every played identity, stops voices, empties `log`. Keeps the context, `state`, volume and mute.                                                                                                      |
| `player.dispose()`                                                      | Stops voices, removes gesture and `ended` listeners, closes the context. Idempotent.                                                                                                                                                 |
| `parseCueRegistry(json)`                                                | Validates `CueDefinition[]` `{ id, bus: 'sfx'\|'voice'\|'music', variations: soundId[], events: type[] }`; rejects duplicate ids. `events` may be empty.                                                                             |
| `TONES`, `createToneBuffers(context)`, `CORE_CUES`                      | The synthesized sounds: sound id → `{ frequency, durationMs }`; buffers of them keyed by sound id; the four core cues on them (see "Tones").                                                                                         |
| `parseSoundManifest(json, manifestUrl)`                                 | Validates `{ schemaVersion: 1, sounds: { id: path } }` (relative, forward slashes, no `..`, no control characters or leading/trailing spaces) and returns id → absolute URL.                                                         |
| `loadSoundManifest(manifestUrl, { fetch, context })`                    | Fetches the manifest and every sound, decodes with `context.decodeAudioData`; buffers keyed by sound id. Failures name the id and URL.                                                                                               |
| `AUDIO_BUSES`, `DEDUPE_WINDOW_FRAMES`, `AudioContextLike`               | Bus names, the dedupe window, and the Web Audio subset the player needs (a real `AudioContext` satisfies it).                                                                                                                        |

The player owns the context it is given: `dispose()` closes it. Errors name the offending field
(`1.bus`, `4.id: duplicate cue id "jump"`, `sounds.hit: must not contain ".."`).

**Select.** With `select`, the player asks it for each new event: a cue id means that one cue
plays instead of the cues the event's type triggers (a fighter's own hit sound instead of the
core one); `undefined` leaves the event to its type. It runs after the event's identity is taken,
so it does not change dedupe. It must be a function of the event only. An id that is no cue of
`cues` throws `Cue "<id>" is not defined` when the event is played. A cue may have empty
`events`: then only `select` plays it.

**Tones.** Until recorded audio exists, the game's sounds are synthesized: `TONES` maps twelve
sound ids (`command-low`, `command-mid`, `command-high`, `jump-voice`, `land-thud`, `wall-sting`,
`hit-thump`, `block-clack`, `ko-boom` and `round-bell` for the match's `ko` and
`round-start` cues, and the short pair `switch-low` (185 Hz) and `switch-high` (740 Hz), 150 ms
each, for a fighter's mode switch) to a frequency and a duration, `createToneBuffers(context)` renders
them as decaying sine tones into buffers for `createAudioPlayer`, and `CORE_CUES` are four cues
on them (`command`, `jump`, `land`, `wall`), one per movement event type.

**Public API change (#581, M4.05).** New: `AudioPlayerOptions.select`; `TONES`, `CORE_CUES` and
`createToneBuffers` in the main entry (`createToneBuffers` moved from `./testing`, which still
exports it; `FIXTURE_CUES` is now `CORE_CUES`). A cue's `events` may be empty.

**Public API change (ticket 0660).** `TONES` gains two sound ids, `switch-low` and `switch-high`
(additive: the other ten are unchanged). `createToneBuffers` renders them too.

## Event identity and dedupe

An event's identity is its frame, type and every other field, plus its occurrence index among
identical events in the same `play` call (the simulation's event order is deterministic). An
identity already played is never played again, so feeding the same events after a restore,
seek or replay is silent. Keys whose frame is more than **`DEDUPE_WINDOW_FRAMES` (600, 10 s)**
before the newest frame seen are forgotten; a rewind further back than that replays its cues.

A timeline that starts again (replay, rematch, reset to frame 0) repeats identities on purpose:
call `player.clear()` first, or what it sounds like depends on its length. `clear()` forgets
every played identity, stops the playing voices and empties `log`; the context, the unlocked
state, bus volume and mute are kept. On a disposed player it does nothing.

The variation of a multi-variation cue is a hash of the cue id and the event identity: the same
event always picks the same sound. No `Math.random`.

Events that arrive while `locked` are dropped and not remembered, so stale SFX never burst out
on unlock.

## Usage

```ts
import { createAudioPlayer, loadSoundManifest, parseCueRegistry } from '@mortal-doctrine/audio';

const context = new AudioContext();
const buffers = await loadSoundManifest(new URL('audio/manifest.json', location.href).href, {
  fetch,
  context,
});
const player = createAudioPlayer({
  context,
  cues: parseCueRegistry(cueJson),
  buffers,
  gestureTarget: window,
});
// each display frame:
player.play(events); // the simulation events of the ticks just run
// teardown:
player.dispose();
```

## Integration points

- **Consumes** simulation event arrays (`SimulationEventEnvelope` / `SimulationEvent`), e.g. the
  runner's `advance(...).events` or the renderer's `RenderFrame.events`. Re-sending events after
  a restore is safe.
- **Testing** (`@mortal-doctrine/audio/testing`): `createFakeAudioContext` (records gains,
  sources, `resume`, `close`, decodes), `FakeGestureTarget` (counts listeners), `FIXTURE_CUES`,
  `FIXTURE_EVENTS` (current event shapes); `FIXTURE_CUES` is `CORE_CUES`, and `createToneBuffers`
  is re-exported from the main entry.
- The Studio **Audio Lab** (`/labs/audio`) uses the production player with a real
  `AudioContext` and the synthesized tones.
- **Used by** `@mortal-doctrine/match-view`: its core cues build on `CORE_CUES`, a character's
  cue variations are checked against `TONES`, and `toneAudio` passes `select` to play each
  fighter's own cues.
