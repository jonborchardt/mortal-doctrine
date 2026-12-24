import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import type { AnimatedPose, Mesh } from '@mortal-doctrine/animation';
import {
  createArenaRenderer,
  loadTextureManifest,
  type ArenaRenderer,
} from '@mortal-doctrine/renderer';
import type { Rig } from '@mortal-doctrine/rig';
import { createInitialState } from '@mortal-doctrine/simulation';
import {
  createSkeletonRenderable,
  type Facing,
  type SkeletonRenderable,
} from '@mortal-doctrine/skeleton-renderer';

const MANIFEST = '/fixtures/skeleton/manifest.json';
// Same framing as the SVG debug view (260 × 210 world units, ground line 15 above the bottom
// edge), at 2 px per world unit.
const WIDTH = 520;
const HEIGHT = 420;
const VIEW = { scale: 2, originX: 260, originY: 390 } as const;
const CHARACTER_ORIGIN = { x: 0, y: 0 } as const;
// The renderer's frame carries a simulation snapshot; nothing here reads it.
const STATE = createInitialState();

/** Per-frame pose input of a `SkeletonCanvas`, for a caller that draws outside React. */
export interface SkeletonCanvasHandle {
  /**
   * Draws `pose` from the next frame on, without a React update. A renderable registered later
   * (first texture load, rig change) starts from the last pose given.
   */
  setPose(pose: AnimatedPose): void;
}

/**
 * The production skeletal renderable drawing `rig` (with `meshes`, loaded for it) in its own Pixi
 * canvas. Keep `meshes` stable per rig: a new list rebuilds the renderable. The pose comes from
 * the `pose` prop or, per frame, from `ref.setPose`; a caller uses one of the two, not both.
 * Textures come from `manifestUrl` (default: the Studio skeleton fixture's manifest).
 */
export function SkeletonCanvas({
  rig,
  meshes,
  pose,
  facing,
  manifestUrl = MANIFEST,
  ref,
}: {
  readonly rig: Rig;
  readonly meshes: readonly Mesh[];
  readonly pose?: AnimatedPose;
  readonly facing: Facing;
  readonly manifestUrl?: string | undefined;
  readonly ref?: Ref<SkeletonCanvasHandle>;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [renderer, setRenderer] = useState<ArenaRenderer>();
  const [error, setError] = useState<string | null>(null);
  // What a renderable registered later starts from. No pose yet is the rest pose.
  const latest = useRef<{ pose: AnimatedPose; facing: Facing }>({ pose: pose ?? {}, facing });
  const renderableRef = useRef<SkeletonRenderable>(undefined);
  // Tail of the texture loads so far: the manifest's URLs have one owner at a time, so a load
  // starts only after the previous one finished and (if its rig was dropped) was released.
  const loads = useRef<Promise<void>>(Promise.resolve());

  // React only hands over inputs on change; drawing happens in the renderer's frame callback.
  useEffect(() => {
    // Without a `pose` prop the pose is the one `ref.setPose` stored: keep it.
    latest.current = { pose: pose ?? latest.current.pose, facing };
    renderableRef.current?.setPose(latest.current.pose, facing, CHARACTER_ORIGIN);
  }, [pose, facing]);

  useImperativeHandle(
    ref,
    () => ({
      setPose(next) {
        latest.current = { ...latest.current, pose: next };
        renderableRef.current?.setPose(next, latest.current.facing, CHARACTER_ORIGIN);
      },
    }),
    [],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let created: ArenaRenderer | undefined;
    createArenaRenderer(host, { width: WIDTH, height: HEIGHT, placeholders: false }).then(
      (next) => {
        if (disposed) return next.destroy();
        created = next;
        next.setView(VIEW);
        next.onFrame(() => next.render(STATE));
        setRenderer(next);
      },
      (cause: unknown) => {
        console.error(cause);
        setError(String(cause));
      },
    );
    return () => {
      disposed = true;
      created?.destroy();
    };
  }, []);

  // A rig needs its own renderable: unregister the old one (which releases its textures), then
  // load again and register the new one.
  useEffect(() => {
    if (!renderer) return;
    let cancelled = false;
    let unregister = () => {};
    loads.current = loads.current
      .then(async () => {
        if (cancelled) return;
        const textures = await loadTextureManifest(manifestUrl);
        const renderable = createSkeletonRenderable({
          rig,
          layer: 'fighters',
          textures,
          meshes,
        });
        if (cancelled) return renderable.destroy();
        renderable.setPose(latest.current.pose, latest.current.facing, CHARACTER_ORIGIN);
        renderableRef.current = renderable;
        unregister = renderer.register(renderable);
        setError(null);
      })
      .catch((cause: unknown) => {
        console.error(cause);
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
      });
    return () => {
      cancelled = true;
      renderableRef.current = undefined;
      unregister();
    };
  }, [renderer, rig, meshes, manifestUrl]);

  return (
    <figure className="w-[36rem] max-w-full space-y-1">
      <figcaption className="text-sm text-neutral-400">
        Rendered view (@mortal-doctrine/skeleton-renderer)
      </figcaption>
      {/* The canvas's height from the first paint: the ratio sizes the content box, which the
          canvas (`width: 100%; height: auto`) fills exactly inside the border. */}
      <div
        ref={hostRef}
        role="img"
        aria-label={`${rig.id} rig rendered view`}
        data-testid="arena"
        style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }}
        className="box-content overflow-hidden rounded border border-neutral-800"
      />
      {error !== null && (
        <p role="alert" className="mt-1 text-sm text-red-400">
          Skeleton rendering failed: {error}
        </p>
      )}
    </figure>
  );
}
