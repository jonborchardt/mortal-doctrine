// The game screen's match, outside React: device capture, the simulation runner, the audio
// player and the per-frame loop on the `@mortal-doctrine/match-view` stage. Loaded lazily by
// `App.tsx`, so PixiJS ships as its own chunk.
import { createAudioPlayer, type TriggeredCue } from '@mortal-doctrine/audio';
import { createInputCapture, DEFAULT_PLAYER_BINDINGS } from '@mortal-doctrine/input';
import { TRAINING_HALL } from '@mortal-doctrine/arena-training-hall';
import { MANNEQUIN } from '@mortal-doctrine/character-mannequin';
import {
  createBoxOverlay,
  createHud,
  createPresenter,
  createTickSource,
  loadCharacter,
  mountMatchStage,
  poseFor,
  sessionOptions,
  type MatchStageOptions,
} from '@mortal-doctrine/match-view';
// The arena is the Training Hall and both fighters the mannequin character; the camera,
// effects, audio and seed are still the placeholder match fixture. The one production import of
// a `testing` entry; see `docs/testing.md`.
import { CAMERA_CONFIG, SEED, STAGE, toneAudio } from '@mortal-doctrine/match-view/testing';
import { SUBUNITS_PER_UNIT } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  createSimulationRunner,
  type SimulationState,
} from '@mortal-doctrine/simulation';

const mannequin = loadCharacter(MANNEQUIN);
const CHARACTERS = [mannequin, mannequin] as const;
const { commands, movement, combat } = sessionOptions(CHARACTERS);
// Free play: a fighter's health refills when the combo against it ends, and air blocking is on.
const SESSION = {
  seed: SEED,
  commands,
  movement,
  combat: [
    { ...combat[0], refillOnComboEnd: true, airBlock: true },
    { ...combat[1], refillOnComboEnd: true, airBlock: true },
  ],
  arena: TRAINING_HALL.rules,
} as const;
const ARENA_STAGE: MatchStageOptions = {
  ...STAGE,
  arena: TRAINING_HALL.arena,
  // Served by this app's Vite config from the packages' `assets/` (ADR 0008).
  arenaManifest: '/content/arena-training-hall/manifest.json',
  characters: CHARACTERS,
};
const ARENA_PRESENTATION = {
  camera: { ...CAMERA_CONFIG, bounds: TRAINING_HALL.arena.visualBounds },
  initial: createInitialState(SESSION),
  pose: (state: SimulationState, player: 0 | 1) => poseFor(CHARACTERS[player].clips, state, player),
};

/**
 * Starts the match in `host`, writing the HUD into the `[data-readout]` nodes of `root` directly
 * every display frame. `dispose` releases the captures, the audio player, the frame subscription
 * and the renderer; `showBoxes` shows or hides the combat debug overlay (hidden at first).
 * `onError` hears a stage that failed to load.
 */
export function startMatch(
  host: HTMLElement,
  root: HTMLElement,
  onError: (cause: unknown) => void,
): { dispose(): void; showBoxes(visible: boolean): void } {
  const mount = mountMatchStage(host, ARENA_STAGE);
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
      renderer.register(createHud(ARENA_STAGE.viewport.width));
      const captures = [
        createInputCapture(DEFAULT_PLAYER_BINDINGS[0]),
        createInputCapture(DEFAULT_PLAYER_BINDINGS[1]),
      ] as const;
      const runner = createSimulationRunner(SESSION);
      // Sampled once per simulation tick, so taps shorter than a tick are not lost.
      const ticks = createTickSource(
        () => runner.state,
        () => [captures[0].sample(), captures[1].sample()],
      );
      // Locked until the first key or pointer press on the page.
      const audio = createAudioPlayer({
        ...toneAudio(new AudioContext()),
        gestureTarget: window,
      });
      const presenter = createPresenter({ ...ARENA_PRESENTATION, audio, draw: stage.draw });

      // Counted as they appear: the effects list and the audio log both forget old entries.
      let activeEffects = new Set<string>();
      let effectsSpawned = 0;
      const countedCues = new WeakSet<TriggeredCue>();
      let cuesPlayed = 0;
      let hits = 0;
      let blocks = 0;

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
        write('fps', String(Math.round(renderer.fps)));
        write('p1-x', String(state.fighters[0].x / SUBUNITS_PER_UNIT));
        write('p2-x', String(state.fighters[1].x / SUBUNITS_PER_UNIT));
        write('effects-spawned', String(effectsSpawned));
        write('audio-cues', String(cuesPlayed));
        write('hits', String(hits));
        write('blocks', String(blocks));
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
