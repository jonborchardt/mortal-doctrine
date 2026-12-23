import { useEffect, useMemo, useRef, useState } from 'react';
import { moveFrames, movePhase } from '@mortal-doctrine/combat';
import { createBoxOverlay, poseFor, type LoadedCharacter } from '@mortal-doctrine/match-view';
import { createArenaRenderer, loadTextureManifest } from '@mortal-doctrine/renderer';
import type { SimulationState } from '@mortal-doctrine/simulation';
import {
  createSkeletonRenderable,
  type SkeletonRenderable,
} from '@mortal-doctrine/skeleton-renderer';
import {
  availabilityRows,
  CHARACTER_PACKAGES,
  cancelRows,
  keyPoses,
  moveRows,
  snapshot,
  startValues,
  validate,
  type FighterValues,
} from './review';

// One canvas: the three key poses on the left, then the stepped pose with its combat boxes at
// player 0's start position (24000). Player 1 starts 480 world units further right, off the
// canvas, so the overlay draws player 0's boxes only. 1 px per world unit, ground 20 px up.
const WIDTH = 960;
const HEIGHT = 330;
const STEPPED_X = 800;
const VIEW = { scale: 1, originX: STEPPED_X - 240, originY: HEIGHT - 20 } as const;
/** Screen x of the three key poses (startup, active, recovery). */
const KEY_POSE_X = [110, 330, 550] as const;
/** World sub-units of a screen x on the ground line. */
const worldX = (screenX: number) => (screenX - VIEW.originX) * 100;

const buttonClass = 'rounded bg-neutral-800 px-3 py-1 text-sm hover:bg-neutral-700';
const fieldClass = 'rounded bg-neutral-800 px-2 py-1 text-sm';
const tableClass = 'font-mono text-xs [&_td]:pr-4 [&_th]:pr-4 [&_th]:text-left [&_th]:font-normal';
const captionClass = 'mb-1 text-left text-sm text-neutral-300';

/** Clamps `value` to an integer in `min..max`; `undefined` for a non-number (an empty field). */
const bounded = (value: number, min: number, max: number) =>
  Number.isNaN(value) ? undefined : Math.min(max, Math.max(min, Math.trunc(value)));

export function CharacterLab() {
  const [packageId, setPackageId] = useState<string>(CHARACTER_PACKAGES[0].id);
  const definition = (
    CHARACTER_PACKAGES.find(({ id }) => id === packageId) ?? CHARACTER_PACKAGES[0]
  ).definition;
  const validation = useMemo(() => validate(definition), [definition]);

  return (
    <section className="space-y-4">
      <h1 className="text-xl font-semibold">Character Lab</h1>
      <div className="flex items-center gap-2">
        <label className="text-sm text-neutral-300" htmlFor="character-package">
          Character
        </label>
        <select
          id="character-package"
          className={fieldClass}
          value={packageId}
          onChange={(event) => setPackageId(event.target.value)}
        >
          {CHARACTER_PACKAGES.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <section aria-labelledby="character-validation-heading">
        <h2 id="character-validation-heading" className="text-sm text-neutral-300">
          Validation (<code>loadCharacter</code>)
        </h2>
        {validation.character ? (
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
      {validation.character && <Review key={packageId} character={validation.character} />}
    </section>
  );
}

function Review({ character }: { readonly character: LoadedCharacter }) {
  const { moves, state: declared = [], resources = [] } = character.gameplay.combat;
  const fixture = useMemo(() => startValues(character), [character]);
  const [values, setValues] = useState<FighterValues>(fixture);
  const [moveId, setMoveId] = useState(moves[0]?.id ?? '');
  const [frame, setFrame] = useState(0);
  const move = moves.find(({ id }) => id === moveId) ?? moves[0];
  if (!move) throw new Error(`Character Lab: character has no moves`);
  const last = moveFrames(move) - 1;
  const keys = keyPoses(move);

  const preview = snapshot(character, values, { move: move.id, frame });
  const poses = [
    ...keys.map(({ frame: at }) =>
      at === null
        ? null
        : poseFor(character.clips, snapshot(character, values, { move: move.id, frame: at }), 0),
    ),
    poseFor(character.clips, preview, 0),
  ];
  const availability = useMemo(() => availabilityRows(character, values), [character, values]);
  const rows = useMemo(() => moveRows(character), [character]);
  const cancels = useMemo(() => cancelRows(character), [character]);

  const reset = () => {
    setValues(fixture);
    setMoveId(moves[0]?.id ?? '');
    setFrame(0);
  };
  const setState = (id: string, value: number | undefined) =>
    value !== undefined && setValues({ ...values, state: { ...values.state, [id]: value } });
  const setResourceValue = (id: string, value: number | undefined) =>
    value !== undefined &&
    setValues({ ...values, resources: { ...values.resources, [id]: value } });

  return (
    <>
      <section aria-labelledby="character-preview-heading" className="space-y-2">
        <h2 id="character-preview-heading" className="text-sm text-neutral-300">
          Move preview (player 1, never stepped)
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm text-neutral-300" htmlFor="character-move">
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
        <dl className="grid w-fit grid-cols-[auto_auto] gap-x-4 font-mono text-sm">
          <dt className="text-neutral-300">Move frame</dt>
          <dd data-testid="character-frame">{frame}</dd>
          <dt className="text-neutral-300">Move frames</dt>
          <dd data-testid="character-frames">{last + 1}</dd>
          <dt className="text-neutral-300">Phase</dt>
          <dd data-testid="character-phase">{movePhase(move, frame)}</dd>
        </dl>
        <figure data-testid="character-poses" className="w-fit space-y-1">
          <PoseCanvas character={character} state={preview} poses={poses} />
          <figcaption className="text-sm text-neutral-300">
            Left to right: key poses{' '}
            {keys
              .map(({ phase, frame: at }) =>
                at === null ? `no ${phase}` : `${phase} (frame ${at})`,
              )
              .join(', ')}
            ; then the stepped pose on frame {frame} with its combat boxes.
          </figcaption>
        </figure>
      </section>

      <section aria-labelledby="character-fighter-heading" className="space-y-2">
        <h2 id="character-fighter-heading" className="text-sm text-neutral-300">
          Named state and resources (player 1, at rest)
        </h2>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          {declared.map((entry) => (
            <label key={entry.id} className="flex items-center gap-2">
              <span className="text-neutral-300">{entry.id}</span>
              {entry.kind === 'counter' ? (
                <input
                  type="number"
                  className={`${fieldClass} w-20`}
                  min={entry.min}
                  max={entry.max}
                  step={1}
                  value={values.state[entry.id] ?? entry.start}
                  onChange={(event) =>
                    setState(entry.id, bounded(event.target.valueAsNumber, entry.min, entry.max))
                  }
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
              <span className="text-neutral-300">{id}</span>
              <input
                type="number"
                className={`${fieldClass} w-20`}
                min={0}
                max={max}
                step={1}
                value={values.resources[id] ?? 0}
                onChange={(event) =>
                  setResourceValue(id, bounded(event.target.valueAsNumber, 0, max))
                }
              />
              <span className="text-neutral-300">of {max}</span>
            </label>
          ))}
        </div>
      </section>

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
    </>
  );
}

type Pose = ReturnType<typeof poseFor>;

/**
 * Hands each skeleton its pose: the key poses at their fixed spots (hidden for a missing phase),
 * the stepped pose at player 0's position, where the overlay draws its boxes.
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
 * (each with its own texture handle) and the combat box overlay, drawing `state` and `poses`.
 */
function PoseCanvas({
  character,
  state,
  poses,
}: {
  readonly character: LoadedCharacter;
  readonly state: SimulationState;
  readonly poses: readonly (Pose | null)[];
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const skeletons = useRef<SkeletonRenderable[]>([]);
  const latest = useRef({ state, poses });

  useEffect(() => {
    latest.current = { state, poses };
    applyPoses(skeletons.current, latest.current);
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let destroy = () => {};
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
      // One texture handle per skeleton, loaded one after another.
      for (let index = 0; index <= KEY_POSE_X.length; index++) {
        const textures = await loadTextureManifest(character.manifestUrl);
        if (disposed) return void (await textures.release());
        const skeleton = createSkeletonRenderable({
          rig: character.rig,
          layer: 'fighters',
          textures,
        });
        renderer.register(skeleton);
        skeletons.current.push(skeleton);
      }
      applyPoses(skeletons.current, latest.current);
      const unsubscribe = renderer.onFrame(() => renderer.render(latest.current.state));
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
      destroy();
    };
  }, [character]);

  return (
    <div className="max-w-full" style={{ width: WIDTH }}>
      <div
        ref={hostRef}
        role="img"
        aria-label="Key poses and the stepped pose with its combat boxes"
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
