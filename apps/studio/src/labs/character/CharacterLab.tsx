import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { createAudioPlayer } from '@mortal-doctrine/audio';
import { moveFrames, movePhase } from '@mortal-doctrine/combat';
import { createEffectsRenderable } from '@mortal-doctrine/effects';
import {
  BOX_COLOURS,
  createBoxOverlay,
  createProjectileRenderable,
  matchEffects,
  poseFor,
  screenBoxes,
  STAGE_DEFAULTS,
  toneAudio,
  type BoxKind,
  type LoadedCharacter,
} from '@mortal-doctrine/match-view';
import { createArenaRenderer, loadTextureManifest } from '@mortal-doctrine/renderer';
import type { SimulationEvent, SimulationState } from '@mortal-doctrine/simulation';
import {
  createSkeletonRenderable,
  type SkeletonRenderable,
} from '@mortal-doctrine/skeleton-renderer';
import { findById, queryFrame, queryValue, replaceQuery, resolveSelection } from '../selection';
import {
  availabilityRows,
  CHARACTER_PACKAGES,
  cancelRows,
  keyPoses,
  loadPackage,
  moveRows,
  presentedEvents,
  snapshot,
  startValues,
  type FighterValues,
  type Validation,
} from './review';

// Its own chunk: it composes every character package (the balance roster), loaded only once the
// panel is opened, so an invalid definition under review never breaks the lab's own loading.
const RoutesPanel = lazy(() => import('./RoutesPanel').then((m) => ({ default: m.RoutesPanel })));
/** The panel's own query keys that name something of one character. */
const CHARACTER_ROUTE_KEYS = { starter: null, named: null, route: null, tick: null } as const;

// One canvas: the three key poses on the left, then the stepped pose with its combat boxes at
// player 1's (index 0's) start position (24000). Player 2 starts 480 world units further right,
// off the canvas, so the overlay draws player 1's boxes only. 1 px per world unit, ground 20 px up.
const WIDTH = 960;
const HEIGHT = 330;
const STEPPED_X = 800;
const VIEW = { scale: 1, originX: STEPPED_X - 240, originY: HEIGHT - 20 } as const;
/** Screen x of the three key poses (startup, active, recovery). */
const KEY_POSE_X = [110, 330, 550] as const;
/** The skeletons on the canvas: one per key pose, then the stepped pose. */
const SKELETONS = KEY_POSE_X.length + 1;
/** World sub-units of a screen x on the ground line. */
const worldX = (screenX: number) => (screenX - VIEW.originX) * 100;

const buttonClass = 'rounded bg-neutral-800 px-3 py-1 text-sm hover:bg-neutral-700';
const fieldClass = 'rounded bg-neutral-800 px-2 py-1 text-sm';
const tableClass = 'font-mono text-xs [&_td]:pr-4 [&_th]:pr-4 [&_th]:text-left [&_th]:font-normal';
const captionClass = 'mb-1 text-left text-sm text-neutral-400';
/** The overlay's box kinds, named for the legend. */
const BOX_LEGEND: readonly (readonly [BoxKind, string])[] = [
  ['hitbox', 'hitbox'],
  ['hurtbox', 'hurtbox'],
  ['pushbox', 'pushbox'],
  ['throw', 'throw box'],
  ['proximity', 'proximity guard box'],
];

/** Clamps `value` to an integer in `min..max`; `undefined` for a non-number (an empty field). */
const bounded = (value: number, min: number, max: number) =>
  Number.isNaN(value) ? undefined : Math.min(max, Math.max(min, Math.trunc(value)));

/**
 * A number input bounded to `min..max`, captioned with its bounds. It keeps the typed text as a
 * draft, so a field can be cleared and retyped; each valid number is clamped and committed (a
 * number the clamp changed is shown clamped at once), and leaving the field shows the committed
 * value again.
 */
function NumberField({
  min,
  max,
  value,
  onCommit,
}: {
  readonly min: number;
  readonly max: number;
  readonly value: number;
  readonly onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  // A new committed value (a clamp, or Reset) replaces the draft.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(String(value));
  }
  return (
    <>
      <input
        type="number"
        className={`${fieldClass} w-20`}
        min={min}
        max={max}
        step={1}
        value={draft}
        onChange={(event) => {
          const typed = event.target.valueAsNumber;
          const next = bounded(typed, min, max);
          setDraft(next === undefined || next === typed ? event.target.value : String(next));
          if (next !== undefined) onCommit(next);
        }}
        onBlur={() => setDraft(String(value))}
      />
      <span className="text-neutral-400">
        of {min}..{max}
      </span>
    </>
  );
}

export function CharacterLab() {
  // The selection lives in the URL query (`?character=&move=&frame=`), so it survives a hot
  // update, an invalid definition (which unmounts `Review`) and a reload.
  const [packageId, setPackageId] = useState<string>(
    () => findById(CHARACTER_PACKAGES, queryValue('character')).id,
  );
  // The last load, with the package it was for; another package's result reads as loading.
  const [loaded, setLoaded] = useState<{ readonly id: string; readonly validation: Validation }>();
  const validation = loaded?.id === packageId ? loaded.validation : undefined;
  // The named state and resources set in `Review`, with the package they are for. Held here so
  // they survive an invalid definition, as they survive a valid hot update.
  const [kept, setKept] = useState<{ readonly id: string; readonly values: FighterValues }>();
  // The Routes panel: open when the URL holds its selection.
  const [routesOpen, setRoutesOpen] = useState(() => queryValue('starter') !== null);

  // Runs after mount, on a package change and again after a hot update of the package or
  // anything it imports: `review.ts` is evaluated again then, so `entry` is a new object whose
  // `load` imports the edited modules.
  const entry = findById(CHARACTER_PACKAGES, packageId);
  useEffect(() => {
    let stale = false;
    void loadPackage(entry).then((next) => {
      if (!stale) setLoaded({ id: entry.id, validation: next });
    });
    replaceQuery({ character: entry.id });
    return () => {
      stale = true;
    };
  }, [entry]);

  return (
    <section className="space-y-4">
      <h1 className="text-xl font-semibold">Character Lab</h1>
      <div className="flex items-center gap-2">
        <label className="text-sm text-neutral-400" htmlFor="character-package">
          Character
        </label>
        <select
          id="character-package"
          className={fieldClass}
          value={packageId}
          onChange={(event) => {
            replaceQuery(CHARACTER_ROUTE_KEYS);
            setPackageId(event.target.value);
          }}
        >
          {CHARACTER_PACKAGES.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {/* Polite: the result changes after a save in the editor, with the focus elsewhere. */}
      <section aria-labelledby="character-validation-heading" aria-live="polite">
        <h2 id="character-validation-heading" className="text-sm text-neutral-400">
          Validation (<code>loadCharacter</code>)
        </h2>
        {!validation ? (
          <p data-testid="character-validation" className="font-mono text-sm text-neutral-400">
            loading…
          </p>
        ) : validation.character ? (
          <p data-testid="character-validation" className="font-mono text-sm text-green-400">
            valid
          </p>
        ) : (
          <ul data-testid="character-validation" className="font-mono text-sm text-red-400">
            {validation.problems.map(({ path, message }) => (
              <li key={`${path}: ${message}`}>
                {path}: {message}
              </li>
            ))}
          </ul>
        )}
      </section>
      {validation?.character && (
        <Review
          key={packageId}
          character={validation.character}
          kept={kept?.id === packageId ? kept.values : undefined}
          onValues={(values) => setKept({ id: packageId, values })}
        />
      )}
      {validation?.character && (
        <section aria-labelledby="character-routes-heading" className="space-y-2">
          <h2 id="character-routes-heading" className="text-sm text-neutral-400">
            Combo routes (player 1 against player 2)
          </h2>
          <button
            type="button"
            className="rounded bg-neutral-800 px-3 py-1 text-sm hover:bg-neutral-700"
            aria-expanded={routesOpen}
            aria-controls="character-routes"
            onClick={() => setRoutesOpen(!routesOpen)}
          >
            {routesOpen ? 'Hide routes' : 'Show routes'}
          </button>
          <div id="character-routes">
            {routesOpen && (
              <Suspense fallback={<p className="text-sm text-neutral-400">loading routes…</p>}>
                <RoutesPanel key={packageId} character={packageId} />
              </Suspense>
            )}
          </div>
        </section>
      )}
    </section>
  );
}

function Review({
  character,
  kept,
  onValues: setValues,
}: {
  readonly character: LoadedCharacter;
  /** The values set so far; `undefined` for the character's start values. */
  readonly kept: FighterValues | undefined;
  readonly onValues: (values: FighterValues) => void;
}) {
  const { moves, state: declared = [], resources = [] } = character.gameplay.combat;
  const fixture = useMemo(() => startValues(character), [character]);
  const values = kept ?? fixture;
  const firstMove = moves[0]?.id ?? '';
  // What was last chosen (at first, by the URL); `selected` is what the definition still has.
  const [moveId, setMoveId] = useState(() => queryValue('move') ?? firstMove);
  const [wantedFrame, setFrame] = useState(queryFrame);
  const selected = resolveSelection(
    moves.map((entry) => ({ id: entry.id, last: moveFrames(entry) - 1, move: entry })),
    moveId,
    wantedFrame,
  );
  const selectedId = selected?.entry.id;
  const selectedFrame = selected?.frame;
  useEffect(() => {
    if (selectedId !== undefined && selectedFrame !== undefined)
      replaceQuery({ move: selectedId, frame: selectedFrame });
  }, [selectedId, selectedFrame]);
  const availability = useMemo(() => availabilityRows(character, values), [character, values]);
  const rows = useMemo(() => moveRows(character), [character]);
  const cancels = useMemo(() => cancelRows(character), [character]);
  if (!selected) return <p className="text-sm text-neutral-400">No moves to review.</p>;
  const { frame } = selected;
  const { move, last } = selected.entry;
  const keys = keyPoses(move);

  const preview = snapshot(character, values, { move: move.id, frame });
  // The kinds the overlay draws for player 1 on this frame, in the legend's names and order.
  const drawn = new Set(
    screenBoxes(preview, VIEW).flatMap((box) => (box.player === 0 ? [box.kind] : [])),
  );
  const kinds = BOX_LEGEND.flatMap(([kind, name]) => (drawn.has(kind) ? [name] : []));
  const presented = presentedEvents(character, move, frame, preview);
  /** `move-start: core/x, projectile-spawn: monk/y`, per event of the frame. */
  const presentedText = (named: (entry: (typeof presented)[number]) => readonly string[]) =>
    presented.length === 0
      ? 'no event on this frame'
      : presented
          .map((entry) => `${entry.event.type}: ${named(entry).join(' + ') || 'none'}`)
          .join(', ');
  const poses = [
    ...keys.map(({ frame: at }) =>
      at === null
        ? null
        : poseFor(character.clips, snapshot(character, values, { move: move.id, frame: at }), 0),
    ),
    poseFor(character.clips, preview, 0),
  ];
  const reset = () => {
    setValues(fixture);
    setMoveId(firstMove);
    setFrame(0);
  };
  const setState = (id: string, value: number) =>
    setValues({ ...values, state: { ...values.state, [id]: value } });
  const setResourceValue = (id: string, value: number) =>
    setValues({ ...values, resources: { ...values.resources, [id]: value } });

  return (
    <>
      <section aria-labelledby="character-preview-heading" className="space-y-2">
        <h2 id="character-preview-heading" className="text-sm text-neutral-400">
          Move preview (player 1, never stepped)
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm text-neutral-400" htmlFor="character-move">
            Move
          </label>
          <select
            id="character-move"
            className={fieldClass}
            value={move.id}
            onChange={(event) => {
              setMoveId(event.target.value);
              setFrame(0);
            }}
          >
            {moves.map(({ id }) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={buttonClass}
            onClick={() => setFrame(Math.max(0, frame - 1))}
          >
            Step back
          </button>
          <button
            type="button"
            className={buttonClass}
            onClick={() => setFrame(Math.min(last, frame + 1))}
          >
            Step
          </button>
          <button type="button" className={buttonClass} onClick={() => setFrame(move.startup)}>
            First active frame
          </button>
          <button type="button" className={buttonClass} onClick={reset}>
            Reset
          </button>
        </div>
        <dl
          aria-live="polite"
          className="grid w-fit grid-cols-[auto_auto] gap-x-4 font-mono text-sm"
        >
          <dt className="text-neutral-400">Move frame</dt>
          <dd data-testid="character-frame">{frame}</dd>
          <dt className="text-neutral-400">Move frames</dt>
          <dd data-testid="character-frames">{last + 1}</dd>
          <dt className="text-neutral-400">Phase</dt>
          <dd data-testid="character-phase">{movePhase(move, frame)}</dd>
        </dl>
        {/* Outside the live region: Step announces the frame and phase, not these each time. */}
        <dl className="grid w-fit grid-cols-[auto_auto] gap-x-4 font-mono text-sm">
          <dt className="text-neutral-400">Effect</dt>
          <dd data-testid="character-effect">
            {presentedText(({ effect }) => (effect === null ? [] : [effect]))}
          </dd>
          <dt className="text-neutral-400">Cue</dt>
          <dd data-testid="character-cue">{presentedText(({ cues }) => cues)}</dd>
        </dl>
        <figure data-testid="character-poses" className="w-fit space-y-1">
          <PoseCanvas
            character={character}
            state={preview}
            poses={poses}
            events={presented.map(({ event }) => event)}
          />
          <figcaption id="character-poses-caption" className="text-sm text-neutral-400">
            Left to right: key poses{' '}
            {keys
              .map(({ phase, frame: at }) =>
                at === null ? `no ${phase}` : `${phase} (frame ${at})`,
              )
              .join(', ')}
            ; then the stepped pose on frame {frame} with its combat boxes (boxes on frame {frame}:{' '}
            {kinds.join(', ')}) and, from its spawn frame on, its projectile. On a move's first
            frame and on its projectile's spawn frame, any effect named above plays there and any
            cue named above sounds (after the first key or pointer press on the page).
            <ul
              aria-label="Combat box colours"
              data-testid="character-box-legend"
              className="mt-1 flex flex-wrap gap-x-4"
            >
              {BOX_LEGEND.map(([kind, name]) => (
                <li key={kind} className="flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="inline-block h-3 w-3 border-2"
                    style={{ borderColor: BOX_COLOURS[kind] }}
                  />
                  {name}
                </li>
              ))}
            </ul>
          </figcaption>
        </figure>
      </section>

      <section aria-labelledby="character-fighter-heading" className="space-y-2">
        <h2 id="character-fighter-heading" className="text-sm text-neutral-400">
          Named state and resources (player 1, at rest)
        </h2>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          {declared.map((entry) => (
            <label key={entry.id} className="flex items-center gap-2">
              <span className="text-neutral-400">{entry.id}</span>
              {entry.kind === 'counter' ? (
                <NumberField
                  min={entry.min}
                  max={entry.max}
                  value={values.state[entry.id] ?? entry.start}
                  onCommit={(value) => setState(entry.id, value)}
                />
              ) : (
                <select
                  className={fieldClass}
                  value={values.state[entry.id] ?? 0}
                  onChange={(event) => setState(entry.id, Number(event.target.value))}
                >
                  {entry.values.map((value, index) => (
                    <option key={value} value={index}>
                      {value}
                    </option>
                  ))}
                </select>
              )}
            </label>
          ))}
          {resources.map(({ id, max }) => (
            <label key={id} className="flex items-center gap-2">
              <span className="text-neutral-400">{id}</span>
              <NumberField
                min={0}
                max={max}
                value={values.resources[id] ?? 0}
                onCommit={(value) => setResourceValue(id, value)}
              />
            </label>
          ))}
        </div>
      </section>

      <div className="overflow-x-auto">
        <table className={tableClass}>
          <caption className={captionClass}>Move availability at rest</caption>
          <thead>
            <tr>
              <th scope="col">Move</th>
              <th scope="col">Available</th>
              <th scope="col">Why not</th>
            </tr>
          </thead>
          <tbody>
            {availability.map(({ move: id, available, reasons }) => (
              <tr key={id}>
                <th scope="row">{id}</th>
                <td className={available ? 'text-green-400' : 'text-red-400'}>
                  {available ? 'yes' : 'no'}
                </td>
                <td>{reasons.join('; ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="overflow-x-auto">
        <table className={tableClass}>
          <caption className={captionClass}>Moves (frame data)</caption>
          <thead>
            <tr>
              {[
                'Move',
                'Command',
                'Stance',
                'Startup',
                'Active',
                'Recovery',
                'Total',
                'Requires',
                'Cost',
              ].map((name) => (
                <th key={name} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">{row.id}</th>
                <td>{row.command}</td>
                <td>{row.stance}</td>
                <td>{row.startup}</td>
                <td>{row.active}</td>
                <td>{row.recovery}</td>
                <td>{row.total}</td>
                <td>{row.requires}</td>
                <td>{row.cost}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="overflow-x-auto">
        <table className={tableClass}>
          <caption className={captionClass}>Cancel graph</caption>
          <thead>
            <tr>
              {['From', 'Into', 'Frames', 'On', 'Requires', 'Cost'].map((name) => (
                <th key={name} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cancels.map((row) => (
              <tr key={`${row.source} ${row.into} ${row.window}`}>
                <th scope="row">{row.source}</th>
                <td>{row.into}</td>
                <td>{row.window}</td>
                <td>{row.on}</td>
                <td>{row.requires}</td>
                <td>{row.cost}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

type Pose = ReturnType<typeof poseFor>;

/**
 * Hands each skeleton its pose: the key poses at their fixed spots (hidden for a missing phase),
 * the stepped pose at player 1's (index 0's) position, where the overlay draws its boxes.
 */
function applyPoses(
  skeletons: readonly SkeletonRenderable[],
  { state, poses }: { readonly state: SimulationState; readonly poses: readonly (Pose | null)[] },
) {
  skeletons.forEach((skeleton, index) => {
    const pose = poses[index] ?? null;
    skeleton.container.visible = pose !== null;
    const x = index < KEY_POSE_X.length ? worldX(KEY_POSE_X[index] ?? 0) : state.fighters[0].x;
    skeleton.setPose(pose ?? {}, 1, { x, y: 0 });
  });
}

/**
 * One production renderer for `character`: three key-pose skeletons and the stepped skeleton
 * (each with its own texture handle), the match's projectiles (player 1's textures borrowed from
 * the stepped skeleton's handle), the combat box overlay and the match's effects, drawing
 * `state` and `poses`. Each new list of `events` (the stepped frame's) is played once, as a new
 * timeline: its effects spawn on the canvas and its cues play on this canvas's audio player.
 */
function PoseCanvas({
  character,
  state,
  poses,
  events,
}: {
  readonly character: LoadedCharacter;
  readonly state: SimulationState;
  readonly poses: readonly (Pose | null)[];
  readonly events: readonly SimulationEvent[];
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const skeletons = useRef<SkeletonRenderable[]>([]);
  const latest = useRef({ state, poses });
  /** The events not played yet: taken by the next display frame. */
  const pending = useRef<readonly SimulationEvent[]>([]);
  // By value: a re-render on the same frame (a resource edit) does not play them again.
  const eventsKey = JSON.stringify(events);
  useEffect(() => {
    pending.current = JSON.parse(eventsKey) as SimulationEvent[];
  }, [eventsKey]);

  useEffect(() => {
    latest.current = { state, poses };
    applyPoses(skeletons.current, latest.current);
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let destroy = () => {};
    // Locked until the first key or pointer press on the page (a Step press is one).
    const audio = createAudioPlayer({
      ...toneAudio(new AudioContext(), [character, character]),
      gestureTarget: window,
    });
    const setup = async () => {
      const renderer = await createArenaRenderer(host, {
        width: WIDTH,
        height: HEIGHT,
        placeholders: false,
      });
      if (disposed) return renderer.destroy();
      // The renderer's destroy destroys the overlay and the skeletons, which release textures.
      destroy = () => renderer.destroy();
      renderer.setView(VIEW);
      const overlay = createBoxOverlay();
      overlay.visible = true;
      renderer.register(overlay);
      const effects = createEffectsRenderable(
        matchEffects(STAGE_DEFAULTS.effects, [character, character]),
      );
      renderer.register(effects);
      // One texture handle per skeleton, loaded one after another.
      for (let index = 0; index < SKELETONS; index++) {
        const textures = await loadTextureManifest(character.manifestUrl);
        if (disposed) return void (await textures.release());
        const skeleton = createSkeletonRenderable({
          rig: character.rig,
          layer: 'fighters',
          textures,
        });
        renderer.register(skeleton);
        skeletons.current.push(skeleton);
        // The stepped skeleton's (the last) handle lends player 1 its projectile textures, as
        // `mountMatchStage` borrows them; it outlives every drawn frame.
        if (index === SKELETONS - 1) {
          const projectileTextures = new Map(
            Object.entries(character.presentation.projectiles).flatMap(([move, id]) => {
              const texture = textures.textures[id];
              return texture ? [[move, texture] as const] : [];
            }),
          );
          // After the skeletons: the projectile is drawn over the fighters.
          renderer.register(createProjectileRenderable([projectileTextures]));
        }
      }
      applyPoses(skeletons.current, latest.current);
      const unsubscribe = renderer.onFrame((elapsedMs) => {
        effects.advance(elapsedMs);
        const played = pending.current;
        pending.current = [];
        if (played.length > 0) {
          // A new timeline each time: stepping back onto the frame plays it again.
          effects.clear();
          audio.clear();
          audio.play(played);
        }
        renderer.render(latest.current.state, { events: played });
      });
      destroy = () => {
        unsubscribe();
        renderer.destroy();
      };
    };
    setup().catch((cause: unknown) => {
      console.error(cause);
      if (!disposed) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => {
      disposed = true;
      skeletons.current = [];
      audio.dispose();
      destroy();
    };
  }, [character]);

  return (
    <div className="max-w-full" style={{ width: WIDTH }}>
      <div
        ref={hostRef}
        role="img"
        aria-label="Key poses and the stepped pose with its combat boxes"
        aria-describedby="character-poses-caption"
        data-testid="arena"
        className="overflow-hidden rounded border border-neutral-800"
      />
      {error !== null && (
        <p role="alert" className="mt-1 text-sm text-red-400">
          Pose rendering failed: {error}
        </p>
      )}
    </div>
  );
}
