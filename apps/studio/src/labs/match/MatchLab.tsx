import { createAudioPlayer } from '@mortal-doctrine/audio';
import {
  createHud,
  createPresenter,
  createTickSource,
  mountMatchStage,
  toneAudio,
  type Tick,
} from '@mortal-doctrine/match-view';
import { TICK_MS } from '@mortal-doctrine/sim-core';
import { createSimulationRunner, type SimulationEvent } from '@mortal-doctrine/simulation';
import { useEffect, useRef, useState } from 'react';
import { characterPose, CHARACTERS } from '../fighters';
import {
  formatLogLine,
  hudReadout,
  MATCH_LAB_CAMERA,
  MATCH_LAB_HEALTH,
  MATCH_LAB_NAMES,
  MATCH_LAB_OPTIONS,
  MATCH_LAB_RULES,
  MATCH_LAB_SCRIPTS,
  MATCH_LAB_STAGE,
  MATCH_LAB_TIMERS,
  matchLabInputs,
  matchLabRules,
  matchReadout,
  timerReadout,
  type MatchLabScript,
  type MatchLabTimer,
  type MatchReadout,
} from './session';

const EVENTS_KEPT = 40;
const SCRIPTS = Object.keys(MATCH_LAB_SCRIPTS) as MatchLabScript[];
const TIMERS = Object.keys(MATCH_LAB_TIMERS) as MatchLabTimer[];

/** Control actions, created with the stage inside the effect. */
interface Actions {
  readonly paused: () => boolean;
  togglePause(): void;
  step(count: number): void;
  /** Back to the start of the match, paused or not as before; with `timer`, under its rules. */
  reset(timer?: MatchLabTimer): void;
}

export function MatchLab() {
  const rootRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const eventsRef = useRef<HTMLOListElement>(null);
  const actionsRef = useRef<Actions | null>(null);
  const scriptRef = useRef<MatchLabScript>('p1');
  const [script, setScript] = useState<MatchLabScript>('p1');
  const [timer, setTimer] = useState<MatchLabTimer>('none');
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    const root = rootRef.current;
    const eventList = eventsRef.current;
    if (!host || !root || !eventList) return;
    let disposed = false;
    let teardown = () => {};
    const mount = mountMatchStage(host, MATCH_LAB_STAGE);

    mount.ready
      .then((stage) => {
        // Disposed just after the stage was built: nothing may be created that outlives teardown.
        if (!stage || disposed) return;
        const { renderer, effects } = stage;
        // The production HUD with the characters' names; the renderer's destroy destroys it.
        const hud = createHud(MATCH_LAB_STAGE.viewport.width, MATCH_LAB_NAMES);
        renderer.register(hud);

        // The runner's options object: `runner.reset()` rebuilds the state from it.
        const options = { ...MATCH_LAB_OPTIONS, match: matchLabRules('none') };
        const runner = createSimulationRunner(options);
        const ticks = createTickSource(
          () => runner.state,
          () => matchLabInputs(scriptRef.current, runner.state),
        );
        // Locked until the first key or pointer press on the page.
        const audio = createAudioPlayer({
          ...toneAudio(new AudioContext(), CHARACTERS),
          gestureTarget: window,
        });
        let presenter: ReturnType<typeof createPresenter>;
        // Ticks run by Step and Advance 10, presented with the next display frame.
        let pending: Tick[] = [];
        /** A new timeline from the runner's state: nothing presented before it carries over. */
        const restart = () => {
          audio.clear();
          effects.clear();
          pending = [];
          presenter = createPresenter({
            camera: MATCH_LAB_CAMERA,
            initial: runner.state,
            pose: characterPose,
            audio,
            draw: stage.draw,
          });
        };
        restart();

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
        // Recent log lines, oldest first; never React state.
        const log: string[] = [];
        let shownLog = '';
        const record = (events: readonly SimulationEvent[]) => {
          for (const event of events) {
            const line = formatLogLine(event);
            if (line !== null) log.push(line);
          }
          log.splice(0, Math.max(0, log.length - EVENTS_KEPT));
        };
        /** Writes the readouts, the HUD's match view and the log for the runner's state. */
        const show = () => {
          const { state } = runner;
          write('frame', String(state.frame));
          const readout = matchReadout(state);
          for (const key of Object.keys(readout) as (keyof MatchReadout)[]) {
            write(key, readout[key]);
          }
          write('timer', timerReadout(state));
          const shown = hudReadout(hud.match);
          write('hud-timer', shown.timer);
          write('hud-markers', shown.markers);
          write('announcement', shown.announcement);
          const logText = log.join('\n');
          if (logText === shownLog) return;
          shownLog = logText;
          eventList.replaceChildren(
            ...log.toReversed().map((line) => {
              const item = document.createElement('li');
              item.textContent = line;
              return item;
            }),
          );
        };

        actionsRef.current = {
          paused: () => runner.paused,
          togglePause() {
            if (runner.paused) runner.resume();
            else runner.pause();
          },
          step(count) {
            for (let i = 0; i < count; i++) {
              const stepped = ticks.run(() => runner.stepOnce(ticks.inputs));
              record(stepped.flatMap((tick) => tick.events));
              pending.push(...stepped);
            }
            show();
          },
          reset(next) {
            if (next) options.match = matchLabRules(next);
            runner.reset();
            log.length = 0;
            restart();
            show();
          },
        };

        // Per-frame work stays outside React; React only handles the controls.
        const unsubscribe = renderer.onFrame((elapsedMs) => {
          const advanced = ticks.run(() => runner.advance(elapsedMs, ticks.inputs).events);
          record(advanced.flatMap((tick) => tick.events));
          const all = pending.length ? [...pending, ...advanced] : advanced;
          pending = [];
          // Effects age by display time; paused, only stepped ticks age them.
          effects.advance(runner.paused ? all.length * TICK_MS : elapsedMs);
          presenter.present(runner.state, all);
          show();
        });

        setPaused(runner.paused);
        setReady(true);
        teardown = () => {
          unsubscribe();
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

  // Event handlers only: refs must not be read during render.
  const control = (action: (actions: Actions) => void) => {
    const actions = actionsRef.current;
    if (!actions) return;
    action(actions);
    setPaused(actions.paused());
  };
  const chooseScript = (next: MatchLabScript) => {
    scriptRef.current = next;
    setScript(next);
    control((actions) => actions.reset());
  };
  const chooseTimer = (next: MatchLabTimer) => {
    setTimer(next);
    control((actions) => actions.reset(next));
  };

  const buttonClass =
    'rounded bg-neutral-800 px-3 py-1 text-sm hover:bg-neutral-700 disabled:opacity-40';
  const { roundsToWin, introFrames, roundEndFrames } = MATCH_LAB_RULES;
  const timerFrames = MATCH_LAB_TIMERS[timer].frames;

  return (
    <section ref={rootRef} className="space-y-4">
      <header className="flex items-baseline gap-4">
        <h1 className="text-xl font-semibold">Match Flow Lab</h1>
        <span className="font-mono text-sm text-neutral-400">
          Frame <span data-testid="match-frame" data-readout="frame" />
        </span>
      </header>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={buttonClass}
          disabled={!ready}
          onClick={() => control((actions) => actions.togglePause())}
        >
          {paused ? 'Resume' : 'Pause'}
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={!ready || !paused}
          onClick={() => control((actions) => actions.step(1))}
        >
          Step
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={!ready || !paused}
          onClick={() => control((actions) => actions.step(10))}
        >
          Advance 10
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={!ready}
          onClick={() => control((actions) => actions.reset())}
        >
          Reset
        </button>
        <label className="ml-2 flex items-center gap-2 text-sm">
          Script
          <select
            className="rounded bg-neutral-800 px-2 py-1"
            value={script}
            aria-describedby="match-script-hint"
            onChange={(event) => chooseScript(event.target.value as MatchLabScript)}
          >
            {SCRIPTS.map((id) => (
              <option key={id} value={id}>
                {MATCH_LAB_SCRIPTS[id]}
              </option>
            ))}
          </select>
        </label>
        <label className="ml-2 flex items-center gap-2 text-sm">
          Timer
          <select
            className="rounded bg-neutral-800 px-2 py-1"
            value={timer}
            disabled={!ready}
            aria-describedby="match-script-hint"
            onChange={(event) => chooseTimer(event.target.value as MatchLabTimer)}
          >
            {TIMERS.map((id) => (
              <option key={id} value={id}>
                {MATCH_LAB_TIMERS[id].label}
              </option>
            ))}
          </select>
        </label>
        <span id="match-script-hint" className="text-xs text-neutral-400">
          (changing either resets the match)
        </span>
      </div>
      <p className="font-mono text-sm">
        Announcement:{' '}
        <span
          data-testid="match-announcement"
          data-readout="announcement"
          aria-live="polite"
          className="font-semibold text-neutral-100"
        />
      </p>
      <h2 id="match-readouts" className="text-sm text-neutral-400">
        Match
      </h2>
      <dl
        aria-labelledby="match-readouts"
        className="grid w-fit grid-cols-[auto_auto] gap-x-4 font-mono text-sm text-neutral-400 [&>dd]:text-neutral-100"
      >
        <dt>Phase</dt>
        <dd data-testid="match-phase" data-readout="phase" />
        <dt>Round</dt>
        <dd data-testid="match-round" data-readout="round" />
        <dt>Round wins (P1–P2)</dt>
        <dd data-testid="match-wins" data-readout="wins" />
        <dt>Health (P1 / P2)</dt>
        <dd data-testid="match-health" data-readout="health" />
        <dt>Timer (s, frames left)</dt>
        <dd data-testid="match-timer" data-readout="timer" />
        <dt>Result</dt>
        <dd data-testid="match-result" data-readout="result" />
        <dt>HUD timer</dt>
        <dd data-testid="match-hud-timer" data-readout="hud-timer" />
        <dt>HUD round markers (lit of total)</dt>
        <dd data-testid="match-hud-markers" data-readout="hud-markers" />
        <dt>Rules</dt>
        <dd data-testid="match-rules">
          first to {roundsToWin} rounds, intro {introFrames} frames, round end {roundEndFrames}{' '}
          frames, {timerFrames === undefined ? 'no timer' : `timer ${timerFrames} frames`}
        </dd>
      </dl>
      <div className="flex flex-wrap items-start gap-4">
        <div
          ref={hostRef}
          data-testid="arena"
          role="img"
          aria-label="Two mannequin fighters in the Training Hall, with the match HUD"
          className="w-full max-w-[960px]"
        />
        <section
          aria-label="Event log"
          className="min-w-64 rounded bg-neutral-900 p-3 font-mono text-xs"
        >
          <h2 className="mb-1 text-neutral-400">Events (newest first, last {EVENTS_KEPT})</h2>
          <ol
            ref={eventsRef}
            data-testid="match-events"
            className="max-h-96 space-y-0.5 overflow-y-auto"
          />
        </section>
      </div>
      <p className="text-sm text-neutral-400">
        The production simulation runner under match rules, with lab-local short phases and{' '}
        {MATCH_LAB_HEALTH} health, drawn on the production match stage: the mannequin for both
        players in the Training Hall, the camera, effects, audio and the HUD (names, round timer,
        round-win markers and announcements). Both fighters walk in until the light reaches; then
        player 1 presses the light (30 damage) on every 20th frame, and the selected script decides
        whether player 2 does too, which makes every round a double KO and the match a draw. The
        simulation ignores inputs outside <code>fight</code>, knocks a fighter out on the tick its
        health reaches 0 or, with a timer, ends the round by time-out when the timer reaches 0 (the
        larger health share wins; equal shares are a drawn round), resets the round after{' '}
        <code>round-end</code> and stops at <code>match-end</code>. A KO and a round&apos;s start
        each play a tone (after the first key or pointer press) and show an effect. Reset starts the
        match again. Both HUD names read Mannequin (a mirror match; the announcements say P1 and
        P2). &quot;Fight&quot; shows for one second (60 frames); the short phases show the other
        announcements for about half a second (the game&apos;s phases are longer).
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-400">
          Renderer failed: {error}
        </p>
      )}
    </section>
  );
}
