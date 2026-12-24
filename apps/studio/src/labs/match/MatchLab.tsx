import type { MatchRules, SimulationEvent } from '@mortal-doctrine/simulation';
import { useEffect, useRef, useState } from 'react';
import { startSimLoop, type SimLoop } from '../simulation/sim-loop';
import {
  formatLogLine,
  MATCH_LAB_OPTIONS,
  MATCH_LAB_RULES,
  MATCH_LAB_SCRIPTS,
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

interface Session {
  readonly loop: SimLoop;
  /** The runner's options object: `runner.reset()` rebuilds the state from it, `match` included. */
  readonly options: { match: MatchRules };
  /** Recent log lines, oldest first. Mutated by the loop and the controls, never React state. */
  readonly log: string[];
  /** Writes the readouts and the log for the runner's current state. */
  readonly show: () => void;
}

export function MatchLab() {
  const rootRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const eventsRef = useRef<HTMLOListElement>(null);
  const sessionRef = useRef<Session | null>(null);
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
    let shownLog = '';
    const options = { ...MATCH_LAB_OPTIONS, match: matchLabRules('none') };

    // Per-frame work stays outside React; React only handles the controls.
    const loop = startSimLoop(host, {
      inputs: () => matchLabInputs(scriptRef.current, loop.runner.state),
      runner: options,
      renderer: { width: 960, height: 540 },
      onFrame: ({ events }) => {
        record(session.log, events);
        session.show();
      },
    });
    const session: Session = {
      loop,
      options,
      log: [],
      show() {
        const { state } = loop.runner;
        write('frame', String(state.frame));
        const readout = matchReadout(state);
        for (const key of Object.keys(readout) as (keyof MatchReadout)[]) write(key, readout[key]);
        write('timer', timerReadout(state));
        const logText = session.log.join('\n');
        if (logText === shownLog) return;
        shownLog = logText;
        eventList.replaceChildren(
          ...session.log.toReversed().map((line) => {
            const item = document.createElement('li');
            item.textContent = line;
            return item;
          }),
        );
      },
    };
    sessionRef.current = session;
    loop.ready
      .then(() => {
        if (disposed) return;
        setPaused(loop.runner.paused);
        setReady(true);
      })
      .catch((cause: unknown) => {
        console.error(cause);
        if (!disposed) setError(cause instanceof Error ? cause.message : String(cause));
      });

    return () => {
      disposed = true;
      loop.destroy();
      if (sessionRef.current === session) sessionRef.current = null;
    };
  }, []);

  // Event handlers only: refs must not be read during render.
  const control = (action: (session: Session) => void) => {
    const session = sessionRef.current;
    if (!session) return;
    action(session);
    session.show();
    setPaused(session.loop.runner.paused);
  };
  const togglePause = () =>
    control(({ loop: { runner } }) => {
      if (runner.paused) runner.resume();
      else runner.pause();
    });
  const stepTicks = (count: number) =>
    control(({ loop, log }) => {
      for (let i = 0; i < count; i++) record(log, loop.stepOnce());
    });
  const reset = () =>
    control(({ loop: { runner }, log }) => {
      runner.reset();
      log.length = 0;
    });
  const chooseScript = (next: MatchLabScript) => {
    scriptRef.current = next;
    setScript(next);
    reset();
  };
  const chooseTimer = (next: MatchLabTimer) => {
    setTimer(next);
    control(({ options, loop: { runner }, log }) => {
      options.match = matchLabRules(next);
      runner.reset();
      log.length = 0;
    });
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
        <button type="button" className={buttonClass} disabled={!ready} onClick={togglePause}>
          {paused ? 'Resume' : 'Pause'}
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={!ready || !paused}
          onClick={() => stepTicks(1)}
        >
          Step
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={!ready || !paused}
          onClick={() => stepTicks(10)}
        >
          Advance 10
        </button>
        <button type="button" className={buttonClass} disabled={!ready} onClick={reset}>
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
          aria-label="Placeholder arena"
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
        The production simulation runner under match rules, with lab-local short phases and 100
        health. Player 1 presses the jab (50 damage) on every 20th frame; the selected script
        decides whether player 2 jabs too, which makes every round a double KO and the match a draw.
        The simulation ignores inputs outside <code>fight</code>, knocks a fighter out on the tick
        its health reaches 0 or, with a timer, ends the round by time-out when the timer reaches 0
        (the larger health share wins; equal shares are a drawn round), resets the round after{' '}
        <code>round-end</code> and stops at <code>match-end</code>. Reset starts the match again.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-400">
          Renderer failed: {error}
        </p>
      )}
    </section>
  );
}

function record(log: string[], events: readonly SimulationEvent[]) {
  for (const event of events) {
    const line = formatLogLine(event);
    if (line !== null) log.push(line);
  }
  log.splice(0, Math.max(0, log.length - EVENTS_KEPT));
}
