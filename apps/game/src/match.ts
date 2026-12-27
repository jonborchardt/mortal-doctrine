// The match screen's match, outside React: device capture, the simulation runner, the audio
// player and the per-frame loop on the `@mortal-doctrine/match-view` stage. Loaded lazily by the
// match screen (`screens.tsx`), so PixiJS ships as its own chunk.
import { createAudioPlayer, type TriggeredCue } from '@mortal-doctrine/audio';
import { createInputCapture, DEFAULT_PLAYER_BINDINGS } from '@mortal-doctrine/input';
// The camera, the core effects and cues and the seed are the match view's production defaults.
import {
  CAMERA_DEFAULTS,
  createBoxOverlay,
  createHud,
  createPresenter,
  createTickSource,
  loadCharacter,
  matchHud,
  mountMatchStage,
  poseFor,
  SEED,
  sessionOptions,
  STAGE_DEFAULTS,
  toneAudio,
} from '@mortal-doctrine/match-view';
import { SUBUNITS_PER_UNIT } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  createSimulationRunner,
  DEFAULT_MATCH_RULES,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import type { ArenaEntry, Fighter, Winner } from './roster';

export interface MatchCallbacks {
  /** Hears a stage that failed to load. */
  readonly onError: (cause: unknown) => void;
  /** Called once, on the first frame in the `match-end` phase. */
  readonly onResult: (winner: Winner) => void;
}

/**
 * Starts a match of `picks[0]` against `picks[1]` in `arena` under `DEFAULT_MATCH_RULES` in
 * `host`, writing the `[data-readout]` nodes of `root` (the announcement, and the debug readouts
 * when present) directly every display frame. `dispose` releases the captures, the audio player,
 * the frame subscription and the renderer; `showBoxes` shows or hides the combat debug overlay
 * (hidden at first).
 */
export function startMatch(
  host: HTMLElement,
  root: HTMLElement,
  picks: readonly [Fighter, Fighter],
  arena: ArenaEntry,
  { onError, onResult }: MatchCallbacks,
): { dispose(): void; showBoxes(visible: boolean): void } {
  const characters = [loadCharacter(picks[0]), loadCharacter(picks[1])] as const;
  const session = {
    seed: SEED,
    ...sessionOptions(characters),
    arena: arena.rules,
    match: DEFAULT_MATCH_RULES,
  };
  const stageOptions = {
    ...STAGE_DEFAULTS,
    arena: arena.arena,
    arenaManifest: arena.manifest,
    characters,
  };
  const mount = mountMatchStage(host, stageOptions);
  let disposed = false;
  let teardown = () => {};
  // Asked for before the stage is ready: applied when the overlay exists.
  let boxes = false;
  let overlay: ReturnType<typeof createBoxOverlay> | null = null;
  const readouts = new Map(
    [...root.querySelectorAll<HTMLElement>('[data-readout]')].map((el) => [el.dataset.readout, el]),
  );
  const write = (key: string, text: string) => {
    const element = readouts.get(key);
    if (element && element.textContent !== text) element.textContent = text;
  };

  mount.ready
    .then((stage) => {
      // Disposed just after the stage was built: nothing may be created that outlives teardown.
      if (!stage || disposed) return;
      const { renderer, effects } = stage;
      // The debug overlay, then the HUD so it draws on top; the renderer's destroy destroys both.
      overlay = createBoxOverlay();
      overlay.visible = boxes;
      renderer.register(overlay);
      renderer.register(
        createHud(stageOptions.viewport.width, [characters[0].name, characters[1].name]),
      );
      const captures = [
        createInputCapture(DEFAULT_PLAYER_BINDINGS[0]),
        createInputCapture(DEFAULT_PLAYER_BINDINGS[1]),
      ] as const;
      const runner = createSimulationRunner(session);
      // Sampled once per simulation tick, so taps shorter than a tick are not lost.
      const ticks = createTickSource(
        () => runner.state,
        () => [captures[0].sample(), captures[1].sample()],
      );
      // Locked until the first key or pointer press on the page.
      const audio = createAudioPlayer({
        ...toneAudio(new AudioContext(), characters),
        gestureTarget: window,
      });
      const presenter = createPresenter({
        camera: { ...CAMERA_DEFAULTS, bounds: arena.arena.visualBounds },
        initial: createInitialState(session),
        pose: (state: SimulationState, player: 0 | 1) =>
          poseFor(characters[player].clips, state, player),
        audio,
        draw: stage.draw,
      });

      // Counted as they appear: the effects list and the audio log both forget old entries.
      let activeEffects = new Set<string>();
      let effectsSpawned = 0;
      const countedCues = new WeakSet<TriggeredCue>();
      let cuesPlayed = 0;
      let hits = 0;
      let blocks = 0;
      let reported = false;

      const unsubscribe = renderer.onFrame((elapsedMs) => {
        const advanced = ticks.run(() => runner.advance(elapsedMs, ticks.inputs).events);
        effects.advance(elapsedMs);
        const { state } = runner;
        presenter.present(state, advanced);

        for (const { events } of advanced)
          for (const { type } of events) {
            if (type === 'hit') hits += 1;
            else if (type === 'block') blocks += 1;
          }
        const keys = new Set(effects.active.map(({ key }) => key));
        for (const key of keys) if (!activeEffects.has(key)) effectsSpawned += 1;
        activeEffects = keys;
        for (const cue of audio.log) {
          if (countedCues.has(cue)) continue;
          countedCues.add(cue);
          cuesPlayed += 1;
        }

        write('frame', String(state.frame));
        // Test hook, with or without `?debug`: the flow e2e paces its presses by it (ticket 0745).
        host.dataset.frame = String(state.frame);
        write('fps', String(Math.round(renderer.fps)));
        write('frame-ms', renderer.frameCpuMs.toFixed(2));
        write('p1-x', String(state.fighters[0].x / SUBUNITS_PER_UNIT));
        write('p2-x', String(state.fighters[1].x / SUBUNITS_PER_UNIT));
        write('effects-spawned', String(effectsSpawned));
        write('audio-cues', String(cuesPlayed));
        write('hits', String(hits));
        write('blocks', String(blocks));
        write('p1-health', String(state.combat[0].health));
        write('p2-health', String(state.combat[1].health));
        write('announcement', matchHud(state).announcement ?? '');

        const { match } = state;
        if (!reported && match?.phase === 'match-end' && match.result) {
          reported = true;
          onResult(match.result.winner);
        }
      });

      teardown = () => {
        unsubscribe();
        for (const capture of captures) capture.dispose();
        audio.dispose();
      };
    })
    .catch(onError);

  return {
    dispose() {
      disposed = true;
      teardown();
      mount.dispose();
    },
    showBoxes(visible) {
      boxes = visible;
      if (overlay) overlay.visible = visible;
    },
  };
}
