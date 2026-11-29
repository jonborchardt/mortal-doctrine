# @mortal-doctrine/match-view

**Layer:** `presentation` · **May depend on:** `renderer`, `skeleton-renderer`, `arena`, `effects`,
`camera` (the systems it composes), `simulation`, `movement`, `animation`, `rig` (types only),
`combat` (with `movement`, the box queries `combatBoxes`, `pushboxOf`), `sim-core` (`SUBUNITS_PER_UNIT`), `pixi.js` (the overlay);
`./testing` also uses `audio`, `commands` and the other packages' `./testing` fixtures.

The match as it is shown: the one composition of the M1 presentation systems, used by
`apps/game` and by the Studio Integration Lab (`/labs/integration`, this package's lab). It fixes
the order of a display frame: per-tick capture → `step` → camera and audio per tick → one draw
through the camera's view. It names no rig, arena, cue or effect: callers pass them in. The
placeholder match (mannequins, placeholder arena, tone cues) is the `./testing` fixture.

**Non-goals:** owning the simulation runner, input capture or the audio player (the app creates
them); recording, playback, pause and step (Integration Lab); an animation state machine (the
pose function is the caller's); HUD; content. It adds no options for the open engine gaps
(#220 to #222): their workarounds live here once, as they were in the lab.

## API

| Export                                                            | Meaning                                                                                                                                                                                     |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createTickSource(getState, inputs)`                              | Splits a runner batch into ticks. Give `source.inputs` to the runner; `source.run(() => runner.advance(ms, source.inputs).events)` returns `Tick[]`.                                        |
| `Tick`                                                            | `{ state, events }`: the snapshot after one tick and the events it emitted (an event's `frame` is the frame its tick started from).                                                         |
| `createPresenter({ camera, initial, pose, audio, draw })`         | One timeline's presentation. `present(state, ticks)` returns the camera output. `pose(state, player)` gives a fighter's pose for a snapshot.                                                |
| `DrawFrame`                                                       | What `draw` receives: `{ state, events, view, poses }`, with the events of every tick since the previous draw.                                                                              |
| `mountMatchStage(host, options)`                                  | Builds the Pixi stage in `host`. Returns `{ ready, dispose }` at once; `ready` resolves to the `MatchStage`, or `undefined` when disposed first.                                            |
| `MatchStage`                                                      | `{ renderer, effects, draw }`. `draw(frame)` sets the view and both fighters' poses, then renders. Pass it to `createPresenter`. Register extra renderables (the overlay) on `renderer`.    |
| `createBoxOverlay()`                                              | The combat debug overlay: a renderable on the `overlay` layer with a `visible` toggle (getter and setter, hidden by default). Register it with `stage.renderer.register(...)`.              |
| `screenBoxes(state, view)`, `ScreenBox`, `BoxKind`                | Pixi-free: every fighter's boxes in screen space, `{ kind, player, x, y, width, height }` (top-left, logical pixels, y down), per player pushbox, hurtboxes, then hitboxes.                 |
| `BOX_COLOURS`                                                     | The outline colours by kind: pushbox `#b8b0c8`, hurtbox `#5aa9ff`, hitbox `#ff7a66` (the Combat Lab's hues).                                                                                |
| `SEED`, `SESSION_OPTIONS`, `ARENA`, `CAMERA_CONFIG` (`./testing`) | The placeholder match: seeded initial-state options with the generic commands plus the fixture move set and its commands for both players, the parsed placeholder arena, the camera config. |
| `fighterActivity` (`./testing`)                                   | Placeholder movement-state names (`idle`, `walk`, `crouch`, `air`).                                                                                                                         |
| `fighterClip`, `fighterPose` (`./testing`)                        | The placeholder pose mapping: `fighterClip(state, player)` is `{ clip, frame }`, `fighterPose(state, player)` that clip sampled there.                                                      |
| `PRESENTATION`, `STAGE`, `toneAudio(context)` (`./testing`)       | Ready-made options for `createPresenter` (add `audio`, `draw`), `mountMatchStage`, and `createAudioPlayer` (add `gestureTarget`).                                                           |

## Rules

**Presenter.** For each tick in order, the camera is updated with the tick's snapshot and events
and `audio.play` receives the tick's events; then `draw` is called once. The camera therefore
sees every tick, so its output does not depend on how ticks are batched into display frames.
The camera is first updated with `initial`, so its path does not depend on which snapshot is
drawn first. `present(state, [])` redraws: the same frame again returns the camera's last
output. A presenter is one timeline; create a new one when the simulation restarts.

**Pose.** `pose(state, player)` receives the drawn snapshot and the player index (until ticket
0248 it received the fighter's movement state and the frame), so a mapping can follow the
fighter's combat action. It must be a function of its arguments only: the presenter calls it once
per fighter per draw and keeps nothing between draws.

**Placeholder pose mapping (`./testing`).** `fighterClip` is a pure function of the snapshot, not
an animation state machine: in a move, the move's clip (`MOVE_CLIPS` of
`@mortal-doctrine/animation/testing`, by move id, as long as the move) at the action's own
`frame`; stunned, the stun's clip at `duration − frames left` (hitstun and blockstun by
standing or crouching, the landing clip, one held pose for an air stun); neutral, the movement
state (walk cycle on the simulation frame, raised staff in the air, crouch, idle). Move frames
and stun counts do not change during hitstop and the walk cycle is held then, so both poses hold
for as long as the simulation is frozen. A move without a clip throws.

**Stage.** The renderer is created without placeholders. The arena renderable owns the arena
manifest's textures. Both skeletons draw from one manifest, loaded once per skeleton: each
renderable owns its own handle, and the textures are unloaded when the last one is released.
`dispose()` destroys the renderer, which destroys every renderable and releases the textures.

**Mount queue.** Mounts are queued in this module, so a stage being torn down and the one
replacing it never interleave: a mount starts building only after the previous mount finished building (or gave up) and
every texture release it started has finished. A mount disposed while waiting builds nothing; one
disposed while loading registers nothing further on a live renderer and releases what it loaded.
This is what makes a React StrictMode mount, unmount and remount safe; callers keep no chain of
their own. If loading fails, `ready` rejects and `dispose()` still releases the renderer.

**Combat debug overlay.** `screenBoxes` composes `combatBoxes(state.combat, state.fighters)`
(hurtboxes and active hitboxes), `pushboxOf(fighter)` (world rectangle: left `fighter.x - width / 2`,
bottom `fighter.y`) and the renderer's `worldToScreen`: a world box maps to its top-left corner
`worldToScreen(view, x, y + height)` and its size in sub-units / `SUBUNITS_PER_UNIT` × `view.scale`.
The overlay draws each box as an opaque 3 px outline in its `BOX_COLOURS` colour, from
`frame.state` through `frame.view` (no interpolation: the boxes are the simulation's). It reads
snapshots only. The caller registers it; `mountMatchStage` and `MatchStage.draw` do not. While
hidden its container is invisible and `update` draws nothing; toggling reuses the same container.
The renderer's destroy destroys it (idempotent). The Integration Lab's **Combat boxes** button
toggles it.

## Usage

```ts
import { createPresenter, createTickSource, mountMatchStage } from '@mortal-doctrine/match-view';

const mount = mountMatchStage(host, stageOptions);
const stage = await mount.ready;
if (stage) {
  const runner = createSimulationRunner(sessionOptions);
  const ticks = createTickSource(
    () => runner.state,
    () => [p1.sample(), p2.sample()],
  );
  const presenter = createPresenter({ camera, initial, pose, audio, draw: stage.draw });
  stage.renderer.onFrame((elapsedMs) => {
    const advanced = ticks.run(() => runner.advance(elapsedMs, ticks.inputs).events);
    stage.effects.advance(elapsedMs);
    presenter.present(runner.state, advanced);
  });
}
// Later: dispose what you created (captures, audio player), then
mount.dispose();
```

## Testing and integration

- `tests/overlay.test.ts` covers the overlay's box tables (standing, crouching, airborne, a
  move's active frame; both facings), pan and zoom, the toggle and release.
- `tests/pose.test.ts` covers the placeholder fixture (valid move set, unique command ids) and
  the pose mapping: a clip for every move, as long as the move, every stun kind in every stance,
  the movement states, and the hold through hitstop. `tests/headroom.test.ts` keeps the airborne
  mannequin, jumping attack included, below the viewport top. Replay and restore equivalence of
  the poses is in `apps/studio/tests/integration-poses.test.ts`.
- Node tests (`tests/match-view.test.ts`) cover the presenter order, batch independence of the
  camera and the tick split. The stage needs WebGL: its build, release and remount are covered in
  the browser by `e2e/game.spec.ts` and `e2e/studio-integration.spec.ts`.
- **Used by** `apps/game` (`src/match.ts`, with the `./testing` fixture until content packages
  exist, #226) and the Integration Lab, whose Node tests
  (`apps/studio/tests/integration-*.test.ts`) run the presenter and the fixture headless.
