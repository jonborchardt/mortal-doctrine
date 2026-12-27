// The Character Lab's Routes panel (ticket 0640): the combo explorer (M5.05) for one starter of
// the selected character in one situation, searched in a Web Worker, its routes listed, and the
// selected route played through production `step` on the production match stage with both
// fighters. It shows what the explorer computes and adds no analysis.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_COMBO_BUDGET,
  METER_LEVELS,
  routeReplay,
  type ComboEnding,
  type ComboRoute,
} from '@mortal-doctrine/analysis';
import { createCamera } from '@mortal-doctrine/camera';
import {
  createBoxOverlay,
  mountMatchStage,
  poseFor,
  type DrawFrame,
} from '@mortal-doctrine/match-view';
import { CAMERA_CONFIG, STAGE } from '@mortal-doctrine/match-view/testing';
import type { View } from '@mortal-doctrine/renderer';
import { serializeReplay } from '@mortal-doctrine/replay';
import { TICK_MS } from '@mortal-doctrine/sim-core';
import { LOADED } from '../../balance/roster';
import { LAB_ARENAS } from '../arenas';
import { queryValue, replaceQuery } from '../selection';
import {
  createRoutePlayer,
  routeTimeline,
  type RoutePlayer,
  type RouteTimeline,
} from './route-playback';
import {
  createSearchController,
  type SearchController,
  type SearchStatus,
  type SearchWorker,
} from './route-search';
import {
  HIT_KINDS,
  isRouteCharacter,
  POSITIONS,
  ROUTE_FIGHTERS,
  routePlayers,
  STANCES,
  startersOf,
  type RouteCharacter,
  type RouteRequest,
  type RouteSelection,
  type RouteWorkerMessage,
} from './routes';

const buttonClass =
  'rounded bg-neutral-800 px-3 py-1 text-sm hover:bg-neutral-700 disabled:opacity-40';
const fieldClass = 'rounded bg-neutral-800 px-2 py-1 text-sm';
const tableClass = 'font-mono text-xs [&_td]:pr-4 [&_th]:pr-4 [&_th]:text-left [&_th]:font-normal';
const captionClass = 'mb-1 text-left text-sm text-neutral-400';

/** The query's whole number at `key` when it is at least `min`. */
const queryCount = (key: string, min: number): number | undefined => {
  const text = queryValue(key);
  const value = Number(text);
  return text !== null && /^\d+$/.test(text) && value >= min ? value : undefined;
};
const pick = <T extends string | number>(values: readonly T[], wanted: unknown, fallback: T) =>
  values.find((value) => String(value) === wanted) ?? fallback;

/** The selection the URL holds for `attacker`, each field it lacks (or has wrong) defaulted. */
function selectionFromQuery(attacker: RouteCharacter): RouteSelection {
  const starters = startersOf(attacker);
  const labels = ROUTE_FIGHTERS[attacker].starts.map(({ label }) => label);
  const defender = queryValue('defender');
  return {
    attacker,
    defender: isRouteCharacter(defender) ? defender : attacker,
    starter: pick(starters, queryValue('starter'), starters[0] ?? ''),
    named: pick(labels, queryValue('named'), labels[0] ?? ''),
    meter: pick(METER_LEVELS, queryValue('meter'), 0),
    position: pick(POSITIONS, queryValue('position'), 'midscreen'),
    stance: pick(STANCES, queryValue('stance'), 'standing'),
    hit: pick(HIT_KINDS, queryValue('hit'), 'hit'),
  };
}

/** A search worker in the browser: a module worker of `routes.worker.ts`. */
function browserWorker(): SearchWorker {
  const worker = new Worker(new URL('./routes.worker.ts', import.meta.url), { type: 'module' });
  const own: SearchWorker = {
    onmessage: null,
    onerror: null,
    postMessage: (request) => worker.postMessage(request),
    terminate: () => worker.terminate(),
  };
  worker.onmessage = (event: MessageEvent<RouteWorkerMessage>) => own.onmessage?.(event);
  worker.onerror = (event) => own.onerror?.(event);
  return own;
}

const yesNo = (value: boolean) => (value ? 'yes' : 'no');

/**
 * The announced part of the status line: the stopped flags or why the situation was not searched,
 * and while running only each quarter of the budget, so a screen reader is not flooded with step
 * counts (those are shown beside it, not announced).
 */
function statusText(status: SearchStatus): string {
  switch (status.kind) {
    case 'idle':
      return 'Not run. Choose a starter and a situation, then Run.';
    case 'running':
      return `Searching: ${Math.floor((status.steps * 4) / status.budget) * 25}% of the budget.`;
    case 'cancelled':
      return `Cancelled at ${status.steps} of ${status.budget} steps.`;
    case 'failed':
      return `Failed: ${status.message}`;
    case 'done': {
      const [result] = status.report.situations;
      if (!result) return 'Done: no such situation.';
      if (!result.search) return `Done: not searched, the starter ${result.unbuilt ?? ''}.`;
      const { steps, nodes, stopped, routes } = result.search;
      return (
        `Done: ${steps} of ${status.request.budget} steps, ${nodes} nodes; ` +
        `stopped on budget: ${yesNo(stopped.budget)}; depth cap reached: ${yesNo(stopped.depth)}; ` +
        `${routes.length} ${routes.length === 1 ? 'route' : 'routes'}.`
      );
    }
  }
}

/** `knockdown, attacker free first by 12, distance 9000, cornered`. */
function endingText({ knockdown, free, by, distance, cornered }: ComboEnding): string {
  const first =
    free === null
      ? 'nobody free within the cap'
      : free === 'both'
        ? 'both free together'
        : `${free} free first by ${by}`;
  return [knockdown && 'knockdown', first, `distance ${distance}`, cornered && 'cornered']
    .filter(Boolean)
    .join(', ');
}

/** The Routes panel of the lab's `character`, when the panel offers it. */
export function RoutesPanel({ character }: { readonly character: string }) {
  return isRouteCharacter(character) ? (
    <Panel attacker={character} />
  ) : (
    <p className="text-sm text-neutral-400">No combo explorer entry for this character.</p>
  );
}

/**
 * The Routes panel of `attacker` (player 0). Its selection starts from the URL query, and a URL
 * with a `route` runs the search at once and selects that route at its `tick`.
 */
function Panel({ attacker }: { readonly attacker: RouteCharacter }) {
  const [selection, setSelection] = useState(() => selectionFromQuery(attacker));
  const [budget, setBudget] = useState(() => queryCount('budget', 1) ?? DEFAULT_COMBO_BUDGET);
  const [budgetDraft, setBudgetDraft] = useState(String(budget));
  const [status, setStatus] = useState<SearchStatus>({ kind: 'idle' });
  const [routeIndex, setRouteIndex] = useState<number | null>(null);
  const [startTick, setStartTick] = useState(0);
  // The route and tick of the URL, taken by the first report, and the search that finds them.
  const linked = useRef<{ readonly route: number; readonly tick: number } | null>(null);
  const [linkedOnce] = useState(() => {
    const at = queryCount('route', 0);
    return at === undefined
      ? null
      : {
          link: { route: at, tick: queryCount('tick', 0) ?? 0 },
          request: { ...selectionFromQuery(attacker), budget },
        };
  });
  const controllerRef = useRef<SearchController | null>(null);
  const runRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const starters = useMemo(() => startersOf(attacker), [attacker]);
  const labels = ROUTE_FIGHTERS[attacker].starts.map(({ label }) => label);

  // One controller per mount: disposing it terminates any worker, so none outlives the panel.
  useEffect(() => {
    const controller = createSearchController(browserWorker, (next) => {
      setStatus(next);
      if (next.kind !== 'done') return;
      const wanted = linked.current;
      linked.current = null;
      setRouteIndex(wanted?.route ?? null);
      setStartTick(wanted?.tick ?? 0);
    });
    controllerRef.current = controller;
    // A linked URL: its search runs at once (each mount, so StrictMode's second one too).
    if (linkedOnce) {
      linked.current = linkedOnce.link;
      controller.run(linkedOnce.request);
    }
    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, [linkedOnce]);

  useEffect(() => {
    const { defender, starter, named, meter, position, stance, hit } = selection;
    controllerRef.current?.select(selection);
    replaceQuery({ defender, starter, named, meter, position, stance, hit });
  }, [selection]);
  const { defender, starter, named, meter, position, stance, hit } = selection;
  useEffect(() => replaceQuery({ budget }), [budget]);

  const change = (next: Partial<RouteSelection>) => {
    linked.current = null;
    setSelection({ ...selection, ...next });
    setRouteIndex(null);
    replaceQuery({ route: null, tick: null });
  };
  const run = () => {
    linked.current = null;
    setRouteIndex(null);
    replaceQuery({ route: null, tick: null });
    controllerRef.current?.run({ ...selection, budget });
  };
  // Cancel is disabled once nothing runs (cancelled or finished): its focus goes back to Run.
  useLayoutEffect(() => {
    if (status.kind !== 'running' && document.activeElement === cancelRef.current) {
      runRef.current?.focus();
    }
  }, [status.kind]);

  const done = status.kind === 'done' ? status : undefined;
  const search = done?.report.situations[0]?.search ?? null;
  const routes = search?.routes ?? [];
  const route = routeIndex === null ? undefined : routes[routeIndex];
  const request = done?.request;

  const select = (
    label: string,
    id: string,
    value: string | number,
    options: readonly (readonly [string, string])[],
    onChange: (value: string) => void,
  ) => (
    <label className="flex items-center gap-2" htmlFor={id}>
      <span className="text-neutral-400">{label}</span>
      <select
        id={id}
        className={fieldClass}
        value={String(value)}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  const same = (values: readonly (string | number)[]) =>
    values.map((value) => [String(value), String(value)] as const);

  return (
    <div className="space-y-3">
      <p className="text-sm text-neutral-400">
        The combo explorer of <code>@mortal-doctrine/analysis</code> for one starter of this
        character (player 1) against a defender (player 2) in one situation, searched in a worker.
        Its session is the balance commands&apos;, so the routes are those of{' '}
        <code>pnpm balance combos</code>.
      </p>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        {select('Starter', 'routes-starter', starter, same(starters), (value) =>
          change({ starter: value }),
        )}
        {select('Named start', 'routes-named', named, same(labels), (value) =>
          change({ named: value }),
        )}
        {select('Start meter', 'routes-meter', meter, same(METER_LEVELS), (value) =>
          change({ meter: Number(value) }),
        )}
        {select('Position', 'routes-position', position, same(POSITIONS), (value) =>
          change({ position: pick(POSITIONS, value, 'midscreen') }),
        )}
        {select('Defender stance', 'routes-stance', stance, same(STANCES), (value) =>
          change({ stance: pick(STANCES, value, 'standing') }),
        )}
        {select('Hit kind', 'routes-hit', hit, same(HIT_KINDS), (value) =>
          change({ hit: pick(HIT_KINDS, value, 'hit') }),
        )}
        {select(
          'Defender',
          'routes-defender',
          defender,
          (Object.keys(ROUTE_FIGHTERS) as RouteCharacter[]).map(
            (id) => [id, LOADED[id].name] as const,
          ),
          (value) => {
            if (isRouteCharacter(value)) change({ defender: value });
          },
        )}
        <label className="flex items-center gap-2" htmlFor="routes-budget">
          <span className="text-neutral-400">Budget (steps)</span>
          <input
            id="routes-budget"
            type="number"
            min={1}
            step={1}
            className={`${fieldClass} w-28`}
            value={budgetDraft}
            onChange={(event) => {
              setBudgetDraft(event.target.value);
              const value = event.target.valueAsNumber;
              if (Number.isInteger(value) && value >= 1) setBudget(value);
            }}
            onBlur={() => setBudgetDraft(String(budget))}
          />
        </label>
      </div>
      <div className="flex items-center gap-2">
        <button ref={runRef} type="button" className={buttonClass} onClick={run}>
          Run
        </button>
        <button
          ref={cancelRef}
          type="button"
          className={buttonClass}
          onClick={() => controllerRef.current?.cancel()}
          disabled={status.kind !== 'running'}
        >
          Cancel
        </button>
      </div>
      <p data-testid="routes-status" className="font-mono text-sm">
        <span role="status">{statusText(status)}</span>
        {status.kind === 'running' && (
          <>
            {' '}
            <span data-testid="routes-steps">
              {status.steps} of {status.budget} steps.
            </span>
          </>
        )}
      </p>
      {routes.length > 0 && (
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <caption className={captionClass}>Routes, by damage</caption>
            <thead>
              <tr>
                {['Route', 'Moves', 'Hits', 'Damage', 'Meter spent', 'Ending', 'Kind'].map(
                  (name) => (
                    <th key={name} scope="col">
                      {name}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {routes.map((entry, index) => (
                <tr key={entry.moves.join(' ')}>
                  <th scope="row">
                    <button
                      type="button"
                      className={`${buttonClass} ${index === routeIndex ? 'outline outline-2 outline-sky-400' : ''}`}
                      aria-pressed={index === routeIndex}
                      onClick={() => {
                        // The selected route again: nothing, so the stage and the URL keep its tick.
                        if (index === routeIndex) return;
                        setRouteIndex(index);
                        setStartTick(0);
                        replaceQuery({ route: index, tick: 0 });
                      }}
                    >
                      Route {index + 1}
                    </button>
                  </th>
                  <td>{entry.moves.join(' > ')}</td>
                  <td>{entry.hits}</td>
                  <td>{entry.damage}</td>
                  <td>{entry.meterSpent}</td>
                  <td>{endingText(entry.ending)}</td>
                  <td>{entry.kind}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {route && request && search && routeIndex !== null && (
        <RouteView
          key={`${request.attacker} ${request.defender}`}
          request={request}
          route={route}
          routeIndex={routeIndex}
          first={search.start.tick}
          startTick={startTick}
        />
      )}
    </div>
  );
}

/** One readout line: its label and the element the player writes. */
const READOUT: readonly (readonly [string, string])[] = [
  ['tick', 'Tick'],
  ['p1-action', 'P1 action'],
  ['p1-frame', 'P1 move frame'],
  ['p2-action', 'P2 action'],
  ['p2-frame', 'P2 move frame'],
  ['hits', 'Combo hits'],
  ['damage', 'Combo damage'],
  ['p1-meter', 'P1 meter'],
  ['p2-meter', 'P2 meter'],
];

/**
 * The selected route: its stage (mounted while a route is selected; another route of the same
 * search is loaded into the same stage), the step and play controls, the per-tick readout, the
 * move list and the replay copy.
 */
function RouteView({
  request,
  route,
  routeIndex,
  first,
  startTick,
}: {
  readonly request: RouteRequest;
  readonly route: ComboRoute;
  readonly routeIndex: number;
  readonly first: number;
  readonly startTick: number;
}) {
  const rootRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const replayRef = useRef<HTMLTextAreaElement>(null);
  const playerRef = useRef<RoutePlayer | null>(null);
  /** Shows or hides the box overlay and draws the shown tick again. */
  const showBoxesRef = useRef<((visible: boolean) => void) | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [boxes, setBoxes] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const players = useMemo(() => routePlayers(request), [request]);
  const timeline = useMemo(() => routeTimeline(players, route, first), [players, route, first]);
  // What the stage loads once built.
  const latest = useRef({ timeline, startTick, boxes });
  useEffect(() => {
    latest.current = { timeline, startTick, boxes };
  });

  useEffect(() => {
    const host = hostRef.current;
    const root = rootRef.current;
    if (!host || !root) return;
    let disposed = false;
    let teardown = () => {};
    const characters = [LOADED[request.attacker], LOADED[request.defender]] as const;
    const { arena, manifest } = LAB_ARENAS.church;
    const mount = mountMatchStage(host, { ...STAGE, arena, arenaManifest: manifest, characters });
    mount.ready
      .then((stage) => {
        if (!stage || disposed) return;
        const { renderer, effects } = stage;
        // The production overlay; the renderer's destroy destroys it.
        const overlay = createBoxOverlay();
        overlay.visible = latest.current.boxes;
        renderer.register(overlay);
        let drawn: DrawFrame | undefined;
        const draw = (frame: DrawFrame) => {
          drawn = frame;
          stage.draw(frame);
        };
        showBoxesRef.current = (visible) => {
          overlay.visible = visible;
          if (drawn) stage.draw({ ...drawn, events: [] });
        };
        const readouts = new Map(
          [...root.querySelectorAll<HTMLElement>('[data-readout]')].map((element) => [
            element.dataset.readout,
            element,
          ]),
        );
        const write = (key: string, text: string) => {
          const element = readouts.get(key);
          if (element && element.textContent !== text) element.textContent = text;
        };
        // The camera of each tick, played in order once per route, so stepping back frames a tick
        // as playing forward did.
        let views: View[] = [];
        let shownFor: RouteTimeline | undefined;
        const framing = (own: RouteTimeline) => {
          if (shownFor === own) return views;
          const camera = createCamera(CAMERA_CONFIG);
          views = own.ticks.map(({ state, events }, index) =>
            index === 0 ? camera.update(state).view : camera.update(state, events).view,
          );
          shownFor = own;
          return views;
        };
        const player = createRoutePlayer(
          renderer,
          ({ index, tick, readout, advanced }) => {
            const own = latest.current.timeline;
            if (advanced.length === 0) effects.clear();
            effects.advance(advanced.length * TICK_MS);
            draw({
              state: tick.state,
              events: advanced.flatMap(({ events }) => events),
              view: framing(own)[index]!,
              poses: [
                poseFor(characters[0].clips, tick.state, 0),
                poseFor(characters[1].clips, tick.state, 1),
              ],
            });
            write('tick', String(readout.tick));
            write('p1-action', readout.actions[0]);
            write('p1-frame', readout.frames[0]);
            write('p2-action', readout.actions[1]);
            write('p2-frame', readout.frames[1]);
            write('hits', String(readout.hits));
            write('damage', String(readout.damage));
            write('p1-meter', String(readout.meter[0]));
            write('p2-meter', String(readout.meter[1]));
            if (!player.playing) replaceQuery({ tick: index });
          },
          (now) => {
            if (!now) replaceQuery({ tick: player.index });
            setPlaying(now);
          },
        );
        playerRef.current = player;
        player.load(latest.current.timeline, latest.current.startTick);
        setReady(true);
        teardown = () => {
          player.dispose();
          playerRef.current = null;
          showBoxesRef.current = null;
          for (const element of readouts.values()) element.textContent = '';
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
  }, [request]);

  // Another route of the same search: loaded into the stage, paused, at its start tick.
  useEffect(() => {
    playerRef.current?.load(timeline, latest.current.startTick);
    if (replayRef.current) replayRef.current.value = '';
  }, [timeline]);
  useEffect(() => {
    showBoxesRef.current?.(boxes);
  }, [boxes]);

  const copyReplay = () => {
    const text = serializeReplay(routeReplay(players, route));
    const field = replayRef.current;
    // The clipboard may be refused (no permission): the text area holds the replay either way,
    // focused and selected for copying, so the copy is perceivable.
    navigator.clipboard?.writeText(text).catch(() => undefined);
    if (!field) return;
    field.value = text;
    field.focus();
    field.select();
  };
  const moveList = (player: 0 | 1) =>
    timeline.moves
      .filter((entry) => entry.player === player)
      .map(({ move, tick }) => `${move} @ ${tick}`)
      .join(', ');

  return (
    <section ref={rootRef} aria-labelledby="route-heading" className="space-y-2">
      <h3 id="route-heading" className="text-sm text-neutral-400">
        Route {routeIndex + 1}: {route.moves.join(' > ')} ({route.hits} hits, {route.damage} damage,
        final hash <span data-testid="route-hash">{route.hash}</span>)
      </h3>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={buttonClass}
          disabled={!ready}
          onClick={() => playerRef.current?.step(-1)}
        >
          Step back a tick
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={!ready}
          onClick={() => playerRef.current?.step(1)}
        >
          Step forward a tick
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={!ready}
          onClick={() => (playing ? playerRef.current?.pause() : playerRef.current?.play())}
        >
          {playing ? 'Pause' : 'Play'}
        </button>
        <label className="flex items-center gap-2 text-sm text-neutral-400">
          <input
            type="checkbox"
            checked={boxes}
            onChange={(event) => setBoxes(event.target.checked)}
          />
          Show boxes
        </label>
      </div>
      <dl
        aria-label="Route readout"
        className="grid w-fit grid-cols-[auto_auto] gap-x-4 font-mono text-sm"
      >
        {READOUT.map(([key, label]) => (
          <div key={key} className="contents">
            <dt className="text-neutral-400">{label}</dt>
            <dd data-testid={`route-${key}`} data-readout={key} />
          </div>
        ))}
      </dl>
      <div
        ref={hostRef}
        role="img"
        aria-label={`Route ${routeIndex + 1} on the match stage: player 1 attacks, player 2 defends`}
        data-testid="route-stage"
        className="w-full max-w-[960px]"
      />
      {error !== null && (
        <p role="alert" className="text-sm text-red-400">
          Stage failed: {error}
        </p>
      )}
      <table className={tableClass}>
        <caption className={captionClass}>Move list (move @ tick of its start)</caption>
        <tbody>
          <tr>
            <th scope="row">P1</th>
            <td data-testid="route-moves-p1">{moveList(0)}</td>
          </tr>
          <tr>
            <th scope="row">P2</th>
            <td data-testid="route-moves-p2">{moveList(1) || 'none'}</td>
          </tr>
        </tbody>
      </table>
      <div className="space-y-2">
        <button
          type="button"
          className={buttonClass}
          disabled={route.kind !== 'replay'}
          aria-describedby={route.kind === 'replay' ? undefined : 'route-replay-reason'}
          onClick={copyReplay}
        >
          Copy replay
        </button>
        {route.kind !== 'replay' && (
          <p id="route-replay-reason" className="text-sm text-neutral-400">
            No replay: this route starts from a crafted state (start meter or a named state), and a
            replay starts from the session&apos;s initial state.
          </p>
        )}
        <label htmlFor="route-replay" className="block text-sm text-neutral-400">
          Route replay JSON (opens in the Replay Lab)
        </label>
        <textarea
          id="route-replay"
          ref={replayRef}
          rows={4}
          readOnly
          spellCheck={false}
          className="block w-full max-w-[960px] rounded bg-neutral-900 p-2 font-mono text-xs"
        />
      </div>
    </section>
  );
}
