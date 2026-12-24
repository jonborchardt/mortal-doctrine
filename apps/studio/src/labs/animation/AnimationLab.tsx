import { useEffect, useRef, useState } from 'react';
import {
  blendStage,
  loadClip,
  orderSlots,
  runPipeline,
  sample,
  type Mesh,
} from '@mortal-doctrine/animation';
import { RAISE_STAFF, WALK_CYCLE, WING_FLAP } from '@mortal-doctrine/animation/testing';
import { apply, radToDeg } from '@mortal-doctrine/math';
import { evaluate, loadRig, type Rig } from '@mortal-doctrine/rig';
import { MANNEQUIN_RIG, NON_HUMANOID_RIG } from '@mortal-doctrine/rig/testing';
import { CHARACTER_PACKAGES, loadPackage, type Problem } from '../character/review';
import {
  clampFrame,
  clipEntries,
  clipEntry,
  findById,
  queryFrame,
  queryValue,
  replaceQuery,
  resolveSelection,
  type ClipEntry,
} from '../selection';
import { SkeletonCanvas, type SkeletonCanvasHandle } from '../skeleton/SkeletonCanvas';

interface Entry {
  readonly id: string;
  readonly name: string;
  readonly load: () => Promise<Loaded>;
}

/** What a "Rig" entry plays: a rig, its clips by key, and its textures (default: the fixture's). */
interface Source {
  readonly rig: Rig;
  readonly clips: readonly ClipEntry[];
  readonly manifestUrl?: string;
}
type Loaded =
  | { readonly source: Source; readonly problems?: undefined }
  | { readonly source?: undefined; readonly problems: readonly Problem[] };

// Nothing is loaded with this module: every entry loads when it is selected and again after a
// hot update, inside a catch, so an invalid edit is shown in the lab instead of breaking it.
/** A fixture rig with fixture clips, each under its clip id. */
const fixture = (rig: unknown, clips: readonly unknown[]) => (): Promise<Loaded> =>
  Promise.resolve().then(() => ({
    source: {
      rig: loadRig(rig),
      clips: clips.map((data) => {
        const clip = loadClip(data);
        return clipEntry(clip.id, clip);
      }),
    },
  }));

const SOURCES: readonly [Entry, ...Entry[]] = [
  { id: 'mannequin', name: 'Mannequin', load: fixture(MANNEQUIN_RIG, [WALK_CYCLE, RAISE_STAFF]) },
  { id: 'non-humanoid', name: 'Four arms and wings', load: fixture(NON_HUMANOID_RIG, [WING_FLAP]) },
  // A character package: its rig, every clip of its table under the table key, its textures.
  ...CHARACTER_PACKAGES.map((entry) => ({
    id: `character-${entry.id}`,
    name: `${entry.name} (character package)`,
    load: async (): Promise<Loaded> => {
      const { character, problems } = await loadPackage(entry);
      if (!character) return { problems };
      const { rig, clips, manifestUrl } = character;
      return { source: { rig, clips: clipEntries(clips), manifestUrl } };
    },
  })),
];

const NONE = '';
// Stable: a new list would rebuild the canvas's renderable.
const NO_MESHES: readonly Mesh[] = [];
const FRAMES_PER_MS = 60 / 1000;
const DEFAULT_WEIGHT = 0.5;

/** Two decimals, without the `-0.00` a float residue would print. */
const fixed = (value: number) => (Math.round(value * 100) / 100 + 0).toFixed(2);

export function AnimationLab() {
  const rootRef = useRef<HTMLElement>(null);
  // The playhead, in frames. Playback moves it every display frame without touching React.
  // The selection starts from the URL query (`?rig=&clip=&frame=`) and is kept there, so it
  // survives a hot update, an invalid edit and a reload.
  const headRef = useRef(queryFrame());
  const canvasRef = useRef<SkeletonCanvasHandle>(null);
  const [rigId, setRigId] = useState(() => findById(SOURCES, queryValue('rig')).id);
  const [loaded, setLoaded] = useState<Loaded>();
  const [clipId, setClipId] = useState(() => queryValue('clip'));
  const [secondId, setSecondId] = useState(NONE);
  const [weight, setWeight] = useState(DEFAULT_WEIGHT);
  const [playing, setPlaying] = useState(false);
  // Where the controls last put the playhead; changing it redraws.
  const [frame, setFrame] = useState(0);

  // Runs after mount, on a rig change and again after a hot update of anything this module
  // imports: the module is evaluated again then, so `chosen` is a new object whose `load` reads
  // the edited fixtures or imports the edited character package.
  const chosen = findById(SOURCES, rigId);
  useEffect(() => {
    let stale = false;
    void chosen
      .load()
      .catch((cause: unknown): Loaded => {
        // A fixture that fails to load: one problem at `rig`, as a package that fails while it is
        // imported is one problem at `character`. The loader's text names the rig or clip.
        const message = cause instanceof Error ? cause.message : String(cause);
        return { problems: [{ path: 'rig', message }] };
      })
      .then((next) => {
        if (!stale) setLoaded(next);
      });
    return () => {
      stale = true;
    };
  }, [chosen]);

  // Until a newly chosen rig has loaded, the previous one stays on screen.
  const source = loaded?.source;
  const rig = source?.rig;
  // The chosen clip, or the first one when the rig has no such key (any more).
  const entry = source && resolveSelection(source.clips, clipId, 0)?.entry;
  const clip = entry?.clip;
  const clipKey = entry?.id;
  const second = source?.clips.find((candidate) => candidate.id === secondId)?.clip;

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !rig || !clip) return;
    // A URL frame, or a playhead from before an edit shortened the clip, stays inside the clip.
    headRef.current = clampFrame(headRef.current, clip.duration);
    const byTestId = (id: string) => root.querySelector(`[data-testid="${id}"]`);
    const write = (target: Element | null, text: string) => {
      if (target && target.textContent !== text) target.textContent = text;
    };
    const bones = rig.bones.map((bone) => ({
      ...bone,
      line: root.querySelector(`[data-bone="${bone.id}"] line`),
      angle: byTestId(`animation-angle-${bone.id}`),
    }));
    const slots = byTestId('animation-slots');
    const frameReadout = byTestId('animation-frame');
    const scrub = root.querySelector<HTMLInputElement>('input[data-scrub]');

    // All pose math is the production packages'; this writes the result to the DOM and passes
    // the pose to the canvas.
    const draw = () => {
      const head = headRef.current;
      const pose = runPipeline(
        rig,
        sample(clip, head),
        second ? [blendStage(sample(second, head), weight)] : [],
      );
      // The canvas's only pose source: no React state, and it is also the pose a renderable
      // that registers later (texture load, rig change) starts from.
      canvasRef.current?.setPose(pose);
      const result = evaluate(rig, pose);
      const transforms = new Map(result.bones.map(({ id, transform }) => [id, transform]));
      for (const { id, length, rest, line, angle } of bones) {
        const transform = transforms.get(id);
        if (transform && line) {
          const tip = apply(transform, { x: length, y: 0 });
          // World space is y-up; the view flips y.
          line.setAttribute('x1', String(transform.tx));
          line.setAttribute('y1', String(-transform.ty));
          line.setAttribute('x2', String(tip.x));
          line.setAttribute('y2', String(-tip.y));
        }
        write(angle, `${fixed(radToDeg(pose.bones?.[id]?.rotation ?? rest.rotation))}°`);
      }
      write(
        slots,
        orderSlots(result.slots, pose.drawOrder)
          .map((slot) => `${slot.id}: ${slot.attachment ?? 'none'}`)
          .join(', '),
      );
      write(frameReadout, fixed(head));
      if (scrub) scrub.value = String(Math.floor(head));
    };

    draw();
    if (!playing) return;

    let last: number | undefined;
    let handle = requestAnimationFrame(function tick(now: number) {
      let head = headRef.current + (last === undefined ? 0 : (now - last) * FRAMES_PER_MS);
      last = now;
      // A looping clip wraps; any other clip stops on its last frame.
      if (head >= clip.duration && clip.loop) head %= clip.duration;
      headRef.current = Math.min(head, clip.duration);
      draw();
      if (head >= clip.duration) {
        // Once, at the stop: `frame` is the playhead again, so a control that moves it from here
        // (Reset to 0 after Play from 0) changes state and redraws.
        setFrame(headRef.current);
        setPlaying(false);
      } else handle = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(handle);
  }, [rig, clip, second, weight, playing, frame]);

  // Whole frames only, and never while playing: the playhead moves without React then.
  useEffect(() => {
    if (clipKey === undefined || playing) return;
    replaceQuery({ rig: rigId, clip: clipKey, frame: Math.floor(headRef.current) });
  }, [rigId, clip, clipKey, playing, frame]);

  // Event handlers only: refs must not be read during render.
  /** Stops playback on `next`, clamped to the clip. */
  const stopAt = (next: number) => {
    headRef.current = clampFrame(next, clip?.duration ?? 0);
    setFrame(headRef.current);
    setPlaying(false);
  };
  const reset = () => {
    stopAt(0);
    setSecondId(NONE);
    setWeight(DEFAULT_WEIGHT);
  };

  const buttonClass =
    'rounded bg-neutral-800 px-3 py-1 text-sm hover:bg-neutral-700 disabled:opacity-40';
  const fieldClass = 'rounded bg-neutral-800 px-2 py-1 text-sm';
  const labelClass = 'flex items-center gap-2 text-sm text-neutral-400';

  const rigSelect = (
    <div className={labelClass}>
      <label htmlFor="animation-rig">Rig</label>
      <select
        id="animation-rig"
        className={fieldClass}
        value={rigId}
        onChange={(event) => {
          setRigId(event.target.value);
          setClipId(null);
          reset();
        }}
      >
        {SOURCES.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );

  // Nothing to play: the load failed (its problems, each with its path), or is still running.
  // The rig picker sits where it does below, so it keeps the keyboard focus across the switch.
  if (!rig || !clip || clipKey === undefined) {
    return (
      <section ref={rootRef} className="space-y-4">
        <header className="flex items-baseline gap-4">
          <h1 className="text-xl font-semibold">Animation Lab</h1>
        </header>
        <div className="flex flex-wrap items-center gap-4">{rigSelect}</div>
        {loaded?.problems ? (
          // An alert: the view was replaced, and nothing else tells a screen reader why.
          <div role="alert">
            <h2 className="text-sm text-neutral-400">Validation</h2>
            <ul
              aria-label="Problems"
              data-testid="animation-problems"
              className="font-mono text-sm text-red-400"
            >
              {loaded.problems.map(({ path, message }) => (
                <li key={`${path}: ${message}`}>
                  {path}: {message}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-sm text-neutral-400">{loaded ? 'No clips.' : 'Loading…'}</p>
        )}
      </section>
    );
  }

  return (
    <section ref={rootRef} className="space-y-4">
      <header className="flex items-baseline gap-4">
        <h1 className="text-xl font-semibold">Animation Lab</h1>
        <span className="font-mono text-sm text-neutral-400">
          Frame <span data-testid="animation-frame" /> / {clip.duration} ·{' '}
          <span data-testid="animation-mode">{playing ? 'playing' : 'paused'}</span>
        </span>
      </header>
      <div className="flex flex-wrap items-center gap-4">
        {rigSelect}
        <div className={labelClass}>
          <label htmlFor="animation-clip">Clip</label>
          <select
            id="animation-clip"
            className={fieldClass}
            value={clipKey}
            onChange={(event) => {
              setClipId(event.target.value);
              stopAt(0);
            }}
          >
            {source.clips.map(({ id }) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </div>
        <div className={labelClass}>
          <label htmlFor="animation-second-clip">Second clip</label>
          <select
            id="animation-second-clip"
            className={fieldClass}
            value={second ? secondId : NONE}
            onChange={(event) => setSecondId(event.target.value)}
          >
            <option value={NONE}>none</option>
            {source.clips.map(({ id }) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </div>
        <label className={labelClass}>
          Blend weight
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={weight}
            disabled={!second}
            onChange={(event) => setWeight(event.target.valueAsNumber)}
          />
          <output data-testid="animation-weight" className="font-mono">
            {weight.toFixed(2)}
          </output>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={buttonClass}
          disabled={playing}
          onClick={() => {
            // Play at the end of a clip that does not loop starts over.
            if (headRef.current >= clip.duration) headRef.current = 0;
            setPlaying(true);
          }}
        >
          Play
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={!playing}
          onClick={() => stopAt(Math.floor(headRef.current))}
        >
          Pause
        </button>
        <button
          type="button"
          className={buttonClass}
          onClick={() => stopAt(Math.floor(headRef.current) - 1)}
        >
          Step back
        </button>
        <button
          type="button"
          className={buttonClass}
          onClick={() => stopAt(Math.floor(headRef.current) + 1)}
        >
          Step forward
        </button>
        <button type="button" className={buttonClass} onClick={reset}>
          Reset
        </button>
        <label className={labelClass}>
          Frame
          <input
            data-scrub
            type="range"
            min={0}
            max={clip.duration}
            step={1}
            defaultValue={0}
            onChange={(event) => stopAt(event.target.valueAsNumber)}
            className="w-64"
          />
        </label>
      </div>
      <div className="flex flex-wrap items-start gap-6">
        <figure className="w-[36rem] max-w-full space-y-1">
          <figcaption className="text-sm text-neutral-400">Bone view (debug)</figcaption>
          <svg
            role="img"
            aria-label={`${rig.id} rig playing ${clipKey}`}
            data-testid="animation-view"
            viewBox="-130 -195 260 210"
            className="w-full rounded border border-neutral-800 bg-neutral-950"
          >
            <line x1={-130} y1={0} x2={130} y2={0} stroke="#404040" strokeWidth={0.5} />
            {rig.bones.map(({ id }) => (
              <g key={`${rig.id}/${id}`} data-bone={id}>
                <title>{`bone ${id}`}</title>
                <line stroke="#e5e5e5" strokeWidth={2} strokeLinecap="round" />
              </g>
            ))}
          </svg>
        </figure>
        <SkeletonCanvas
          ref={canvasRef}
          rig={rig}
          meshes={NO_MESHES}
          facing={1}
          manifestUrl={source.manifestUrl}
        />
        <div className="space-y-4">
          <section aria-labelledby="animation-slots-heading">
            <h2 id="animation-slots-heading" className="mb-1 text-sm text-neutral-400">
              Slots in draw order (back to front): active attachment
            </h2>
            <p data-testid="animation-slots" className="font-mono text-xs" />
          </section>
          <section aria-labelledby="animation-angles-heading">
            <h2 id="animation-angles-heading" className="mb-1 text-sm text-neutral-400">
              Bone rotations (local, degrees, counter-clockwise)
            </h2>
            <dl className="grid w-fit grid-cols-[auto_auto] gap-x-4 font-mono text-xs">
              {rig.bones.map(({ id }) => (
                <div key={`${rig.id}/${id}`} className="contents">
                  <dt>{id}</dt>
                  <dd data-testid={`animation-angle-${id}`} />
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
      <p className="text-sm text-neutral-400">
        Poses come from <code>@mortal-doctrine/animation</code> (sample, then the blend stage when a
        second clip is chosen, both clips at the same frame) and <code>@mortal-doctrine/rig</code>;
        the line drawing is a lab-local debug view of the bones. The canvas is the production{' '}
        <code>@mortal-doctrine/skeleton-renderer</code> renderable drawing the same pose
        (attachments and draw order included) with placeholder textures, or a character package's
        own. Playback advances 60 frames per second and samples between frames; Pause, Step and the
        Frame slider land on whole frames.
      </p>
    </section>
  );
}
