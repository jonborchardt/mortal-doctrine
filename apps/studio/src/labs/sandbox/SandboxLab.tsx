import { useEffect, useRef, useState } from 'react';
import { createAudioPlayer, type TriggeredCue } from '@mortal-doctrine/audio';
import { createInputCapture, DEFAULT_PLAYER_BINDINGS } from '@mortal-doctrine/input';
import {
  createBoxOverlay,
  createHud,
  createPresenter,
  createTickSource,
  mountMatchStage,
  type Tick,
} from '@mortal-doctrine/match-view';
import {
  fighterActivity,
  PLAYGROUND_SESSION_OPTIONS,
  PRESENTATION,
  STAGE,
  toneAudio,
} from '@mortal-doctrine/match-view/testing';
import { TICK_MS } from '@mortal-doctrine/sim-core';
import { createInitialState, createSimulationRunner } from '@mortal-doctrine/simulation';

const SANDBOX_PRESENTATION = {
  ...PRESENTATION,
  initial: createInitialState(PLAYGROUND_SESSION_OPTIONS),
};

/** Control actions, created with the runner inside the effect. */
interface Actions {
  setPaused(paused: boolean): void;
  step(): void;
  reset(): void;
  /** Shows or hides the combat debug overlay (hitboxes, hurtboxes, pushboxes). */
  showBoxes(visible: boolean): void;
}

export function SandboxLab() {
  const rootRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<Actions | null>(null);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const [boxes, setBoxes] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    const root = rootRef.current;
    if (!host || !root) return;
    let disposed = false;
    let teardown = () => {};
    const mount = mountMatchStage(host, STAGE);

    mount.ready
      .then((stage) => {
        // Disposed just after the stage was built: nothing may be created that outlives teardown.
        if (!stage || disposed) return;
        const { renderer, effects } = stage;
        // The production overlay, hidden until toggled; the renderer's destroy destroys it.
        const overlay = createBoxOverlay();
        renderer.register(overlay);
        // The production HUD, after the overlay so it draws on top.
        const hud = createHud(STAGE.viewport.width);
        renderer.register(hud);

        const captures = [
          createInputCapture(DEFAULT_PLAYER_BINDINGS[0]),
          createInputCapture(DEFAULT_PLAYER_BINDINGS[1]),
        ] as const;
        const runner = createSimulationRunner(PLAYGROUND_SESSION_OPTIONS);
        // Sampled once per simulation tick, stepped ticks included: a key held while Step is
        // pressed drives that tick.
        const ticks = createTickSource(
          () => runner.state,
          () => [captures[0].sample(), captures[1].sample()],
        );
        // One player for the lab's lifetime, cleared for each new timeline.
        const audio = createAudioPlayer({
          ...toneAudio(new AudioContext()),
          gestureTarget: window,
        });

        let presenter: ReturnType<typeof createPresenter>;
        // Ticks run by Step, presented with the next display frame.
        let pending: Tick[] = [];
        // Counted as they appear: the effects list and the audio log both forget old entries.
        let activeEffects = new Set<string>();
        let countedCues = new WeakSet<TriggeredCue>();
        const counts = { hits: 0, blocks: 0, effects: 0, cues: 0 };
        /** A new timeline from the fixture: nothing presented before it carries over. */
        const restart = () => {
          audio.clear();
          presenter = createPresenter({ ...SANDBOX_PRESENTATION, audio, draw: stage.draw });
          effects.clear();
          pending = [];
          activeEffects = new Set();
          countedCues = new WeakSet();
          counts.hits = counts.blocks = counts.effects = counts.cues = 0;
        };
        restart();

        actionsRef.current = {
          setPaused(next) {
            if (next) runner.pause();
            else runner.resume();
          },
          step() {
            pending.push(...ticks.run(() => runner.stepOnce(ticks.inputs)));
          },
          reset() {
            // Keeps the pause flag.
            runner.reset();
            restart();
          },
          showBoxes(visible) {
            overlay.visible = visible;
          },
        };

        const readouts = new Map(
          [...root.querySelectorAll<HTMLElement>('[data-readout]')].map((el) => [
            el.dataset.readout,
            el,
          ]),
        );
        const write = (key: string, text: string) => {
          const element = readouts.get(key);
          if (element && element.textContent !== text) element.textContent = text;
        };

        // Per-frame work stays outside React.
        const unsubscribe = renderer.onFrame((elapsedMs) => {
          const advanced = ticks.run(() => runner.advance(elapsedMs, ticks.inputs).events);
          const run = pending.length ? [...pending, ...advanced] : advanced;
          pending = [];
          // Effects age by display time; paused, only stepped ticks age them.
          effects.advance(runner.paused ? run.length * TICK_MS : elapsedMs);
          const { state } = runner;
          presenter.present(state, run);

          for (const { events } of run)
            for (const { type } of events) {
              if (type === 'hit') counts.hits += 1;
              else if (type === 'block') counts.blocks += 1;
            }
          const keys = new Set(effects.active.map(({ key }) => key));
          for (const key of keys) if (!activeEffects.has(key)) counts.effects += 1;
          activeEffects = keys;
          for (const cue of audio.log) {
            if (countedCues.has(cue)) continue;
            countedCues.add(cue);
            counts.cues += 1;
          }

          write('frame', String(state.frame));
          state.fighters.forEach((fighter, index) => {
            write(`p${index + 1}-x`, String(fighter.x));
            write(`p${index + 1}-y`, String(fighter.y));
            write(`p${index + 1}-state`, fighterActivity(fighter));
          });
          // What the HUD drew for this frame: its own view model.
          hud.view?.forEach(({ health, combo }, index) => {
            write(`p${index + 1}-health`, health.toFixed(3));
            write(`p${index + 1}-combo-hits`, String(combo?.hits ?? '-'));
            write(`p${index + 1}-combo-damage`, String(combo?.damage ?? '-'));
          });
          write('hits', String(counts.hits));
          write('blocks', String(counts.blocks));
          write('effects-spawned', String(counts.effects));
          write('cues', String(counts.cues));
          write('fps', String(Math.round(renderer.fps)));
          write('frame-ms', renderer.frameCpuMs.toFixed(2));
        });

        setReady(true);
        teardown = () => {
          unsubscribe();
          for (const capture of captures) capture.dispose();
          audio.dispose();
          actionsRef.current = null;
        };
      })
      .catch((cause: unknown) => {
        console.error(cause);
        if (!disposed) setError(cause instanceof Error ? cause.message : String(cause));
      });

    return () => {
      disposed = true;
      teardown();
      mount.dispose();
    };
  }, []);

  const buttonClass =
    'rounded bg-neutral-800 px-3 py-1 text-sm hover:bg-neutral-700 disabled:opacity-40';
  // Event handlers only: refs must not be read during render.
  const button = (name: string, enabled: boolean, action: (actions: Actions) => void) => (
    <button
      type="button"
      className={buttonClass}
      disabled={!ready || !enabled}
      onClick={() => {
        if (actionsRef.current) action(actionsRef.current);
      }}
    >
      {name}
    </button>
  );
  const readout = (label: string, key: string) => (
    <>
      <dt>{label}</dt>
      <dd data-testid={`sandbox-${key}`} data-readout={key} />
    </>
  );

  return (
    <section ref={rootRef} className="space-y-4">
      <header className="flex items-baseline gap-4">
        <h1 className="text-xl font-semibold">Combat Sandbox</h1>
        <span className="font-mono text-sm text-neutral-400">
          Frame <span data-testid="sandbox-frame" data-readout="frame" />
        </span>
      </header>
      <div className="flex flex-wrap items-center gap-2">
        {button(paused ? 'Play' : 'Pause', true, (actions) => {
          actions.setPaused(!paused);
          setPaused(!paused);
        })}
        {button('Step', paused, (actions) => actions.step())}
        {button('Reset', true, (actions) => actions.reset())}
        <button
          type="button"
          className={`${buttonClass} aria-pressed:bg-sky-800 aria-pressed:ring-2 aria-pressed:ring-sky-300 aria-pressed:hover:bg-sky-700`}
          aria-pressed={boxes}
          disabled={!ready}
          onClick={() => {
            actionsRef.current?.showBoxes(!boxes);
            setBoxes(!boxes);
          }}
        >
          Combat boxes
        </button>
      </div>
      <div
        ref={hostRef}
        data-testid="arena"
        role="img"
        aria-label="Two mannequin fighters in the placeholder arena"
        aria-describedby="sandbox-diagnostics"
        className="w-full max-w-[960px]"
      />
      <div data-testid="bindings" className="space-y-2 text-sm text-neutral-400">
        <table className="text-left [&_td]:pr-6 [&_th]:pr-6">
          <caption className="text-left font-semibold">Controls</caption>
          <thead>
            <tr>
              <th scope="col">Action</th>
              <th scope="col">Player 1</th>
              <th scope="col">Player 2</th>
              <th scope="col">Gamepad</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Walk</th>
              <td>A / D or ← →</td>
              <td>Numpad 4 / 6</td>
              <td>D-pad or left stick</td>
            </tr>
            <tr>
              <th scope="row">Jump</th>
              <td>W or ↑</td>
              <td>Numpad 8</td>
              <td>Up</td>
            </tr>
            <tr>
              <th scope="row">Crouch</th>
              <td>S or ↓</td>
              <td>Numpad 5</td>
              <td>Down</td>
            </tr>
            <tr>
              <th scope="row">Light (low when crouching)</th>
              <td>U</td>
              <td>1</td>
              <td>X</td>
            </tr>
            <tr>
              <th scope="row">Overhead (jump attack in the air)</th>
              <td>I</td>
              <td>2</td>
              <td>Y</td>
            </tr>
            <tr>
              <th scope="row">Heavy</th>
              <td>O</td>
              <td>3</td>
              <td>RB</td>
            </tr>
          </tbody>
        </table>
        <p>
          Special: down, down-forward, forward, then the overhead button. Block: hold back (away
          from the opponent). Gamepads: the first pad drives player 2, the second pad player 1.
          Sound plays after the first key or pointer press.
        </p>
      </div>
      <h2 id="sandbox-diagnostics" className="text-sm text-neutral-400">
        Diagnostics (world values in sub-units, 100 per world unit; health as a fraction of full)
      </h2>
      <dl
        role="group"
        aria-labelledby="sandbox-diagnostics"
        className="grid w-fit grid-cols-[auto_auto_auto_auto] gap-x-4 font-mono text-xs text-neutral-400"
      >
        {readout('P1 x', 'p1-x')}
        {readout('P2 x', 'p2-x')}
        {readout('P1 y', 'p1-y')}
        {readout('P2 y', 'p2-y')}
        {readout('P1 state', 'p1-state')}
        {readout('P2 state', 'p2-state')}
        {readout('P1 health', 'p1-health')}
        {readout('P2 health', 'p2-health')}
        {readout('P1 combo hits', 'p1-combo-hits')}
        {readout('P2 combo hits', 'p2-combo-hits')}
        {readout('P1 combo damage', 'p1-combo-damage')}
        {readout('P2 combo damage', 'p2-combo-damage')}
        {readout('Hits', 'hits')}
        {readout('Blocks', 'blocks')}
        {readout('Effects spawned', 'effects-spawned')}
        {readout('Audio cues', 'cues')}
        {readout('Render FPS', 'fps')}
        {readout('Frame CPU (ms)', 'frame-ms')}
      </dl>
      <p className="text-sm text-neutral-400">
        The full combat composition from the production packages, as on the game screen: a
        fighter&apos;s health refills when the combo against it ends, so play never stops. Pause,
        then Step runs one tick with the keys held at that moment. Reset returns both fighters to
        their start positions at full health. Combat boxes draws each fighter&apos;s pushbox (grey),
        hurtboxes (blue) and active hitboxes (red).
      </p>
      {error && (
        <p role="alert" className="text-red-400">
          Sandbox failed: {error}
        </p>
      )}
    </section>
  );
}
