# @mortal-doctrine/effects

**Layer:** `presentation` · **May depend on:** `renderer` (`Renderable`, `RenderFrame`, `View`,
`worldToScreen`), `simulation` (read-only state and event types), `pixi.js`, `zod`.

Spawns presentation effects from simulation events, safely under rewinds, replays and restores: a
data-defined, Zod-validated effect registry, an event-type → effect mapping, and a renderable for
the renderer's `effects` layer that draws geometric placeholder sprites and particle bursts and
expires them on display time. It reads snapshots and events and writes nothing: gameplay cannot
observe it. It never reads a clock or `Math.random`.

**Non-goals:** camera shake (`camera`), audio (`audio`), textured or art assets, manifest loading,
character content, pooling, blend modes, screen-space or HUD effects, rollback. The mapping
matches on the event `type`; any other choice is the caller's `select`.

## API

| Export                                                                        | Meaning                                                                                                                                                                          |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `parseEffectDefinitions(json)`                                                | Validates `EffectDefinition[]`; rejects malformed or duplicate ids and non-positive lifetimes, sizes and counts.                                                                 |
| `parseEffectMapping(json, definitions)`                                       | Validates `{ [eventType]: { effect, offset?: { x, y } } }`; rejects an `effect` missing from `definitions`.                                                                      |
| `createEffectsRenderable({ definitions, mapping, select? })`                  | The renderable, in the `effects` layer. Validates `definitions` and `mapping` and throws naming the field. `select(event)` may choose the effect of one event (see "Select").    |
| `effects.update(frame)`                                                       | Called by the renderer: spawns effects for new mapped events and places every effect through `frame.view`.                                                                       |
| `effects.advance(elapsedMs)`                                                  | Ages every effect by host display time; an effect whose age reaches `lifetimeMs` is destroyed.                                                                                   |
| `effects.clear()`                                                             | Destroys every effect and forgets every spawned event, for a host-driven restore or seek.                                                                                        |
| `effects.active`                                                              | Diagnostics: `{ id, key, ageMs, lifetimeMs }` per active effect, oldest first.                                                                                                   |
| `effects.destroy()`                                                           | Destroys every effect's display objects and the container. Idempotent; the renderer calls it on unregister.                                                                      |
| `KEY_WINDOW_FRAMES`                                                           | 600: spawned-event keys older than this many frames before the newest snapshot frame are forgotten.                                                                              |
| `CORE_EFFECTS`, `CORE_MAPPING`                                                | The core effects (two sprites and a particle burst) and a mapping for every movement event type with an anchor, plus `hit`. Production data: the match's defaults build on them. |
| `effectDefinitionSchema`, `EffectDefinition`, `EffectMapping`, `EffectTarget` | The Zod schema of one definition (for schemas that embed effect definitions) and the types; `EffectTarget` is one mapping entry, `{ effect, offset? }`.                          |
| `FIXTURE_EVENTS`, `TWIN_LAND_EVENTS` (`./testing`)                            | Representative events (two of them identical); `./testing` also re-exports `CORE_EFFECTS` and `CORE_MAPPING`.                                                                    |

Errors name the offending field: `0.id: must be "core/<name>" or "<character>/<name>" in
kebab-case`, `2.id: duplicate effect id "core/land-ring"`, `1.lifetimeMs: …`,
`jump.effect: unknown effect "core/missing"`.

## Definitions

Every definition has `id` (`core/<name>` or `<character>/<name>`, kebab-case, see
`docs/content-conventions.md`), `lifetimeMs` (> 0), `colour` (`0xRRGGBB`) and `size` (> 0, world
units: logical pixels at view scale 1).

- `kind: 'sprite'`: one circle of diameter `size` that grows from half to full size and fades out.
- `kind: 'particles'`: `count` squares of side `size` that move from the origin out to `distance`
  world units and fade out. Each particle's direction is a hash of the event identity and its
  index, so the same event always looks the same.

## Rules

**Position.** An effect spawns at the event's `player` fighter position in the snapshot drawn
with it, plus the mapping's `offset` (sub-units). A combat `hit` or `block` spawns at its
`contact` point plus the `offset`, whatever the fighters' positions, and a `projectile-spawn` at
the event's `x`/`y` (where the projectile appears) plus the `offset`. A mapped event with neither
a `player` nor a `contact` (`round-start`, `fight`, `combo`, ...) spawns at the midpoint of the
two fighters, `((x₀ + x₁) / 2, (y₀ + y₁) / 2)`, plus the `offset`.
It stays at that world position and follows the view (camera) on every drawn frame. In a
multi-tick batch, an earlier tick's event uses the latest snapshot position.

**Select.** With `select`, the renderable asks it for each event: a returned
`{ effect, offset? }` is spawned instead of the mapping's entry for the event's type (a fighter's
own hit spark instead of the core one); `undefined` leaves the event to the mapping. It must be
a function of the event only, so the same event always gets the same effect; the event's
identity does not depend on it. An `effect` that is not in `definitions` throws
`Effect "<id>" is not defined` when the event is drawn.

**Event identity.** As in `@mortal-doctrine/audio`: frame, type and every other field, plus the
occurrence index among identical events in one `update`. A key already spawned never spawns
again, so re-feeding a batch, at the same or a later frame, adds nothing. Two identical events in
one batch spawn two effects.

**Restore and seek.** A snapshot whose `frame` is lower than the last one seen destroys every
active effect and forgets every key, as does `clear()`. Re-simulating the same frames afterwards
shows each effect once. Keys older than `KEY_WINDOW_FRAMES` are forgotten.

**Display time.** `RenderFrame` has no elapsed time, so the host supplies it with `advance`, e.g.
from `renderer.onFrame(elapsedMs)`. Without it effects freeze: pausing is not calling `advance`.

## Usage

```ts
import { createEffectsRenderable, parseEffectDefinitions } from '@mortal-doctrine/effects';

const definitions = parseEffectDefinitions(effectsJson);
const effects = createEffectsRenderable({ definitions, mapping: mappingJson });
renderer.register(effects);
renderer.onFrame((elapsedMs) => {
  const { events } = runner.advance(elapsedMs, inputs);
  effects.advance(elapsedMs);
  renderer.render(runner.state, { events });
});
// on a host-driven restore that keeps the frame number: effects.clear();
```

## Integration points

- **Consumes** `RenderFrame` (`state.fighters`: the event's `player`, or both for the midpoint;
  `events` including the `contact` of `hit` and `block`; `view`) from
  `@mortal-doctrine/renderer`, and display time from the host.
- **Produces** Pixi display objects in its own container, and the `active` diagnostics.
- **Used by** the Studio Effects Lab (`/labs/effects`) and `@mortal-doctrine/match-view`,
  through which `apps/game` and the Studio labs draw the match; its core effects build on
  `CORE_EFFECTS` and `CORE_MAPPING`, its character definition schema embeds
  `effectDefinitionSchema`, and its stage passes `select` to spawn each fighter's own effects.

**Public API change (#581, M4.05).** New: `EffectsRenderableOptions.select`, `EffectTarget`,
`effectDefinitionSchema`; `CORE_EFFECTS` and `CORE_MAPPING` moved to the main entry (`./testing`
still exports them); an effect mapped or selected for `projectile-spawn` is anchored at the
event's position instead of the fighter's.

## Testing

`tests/effects.test.ts` covers the definitions and mapping parse, the position rules (a fighter
plus offset, a `hit` or `block` contact point, a `projectile-spawn` position, and the fighters'
midpoint for a mapped event with neither a player nor a contact, such as `round-start`), event
identity, restore and seek, display time and release.
