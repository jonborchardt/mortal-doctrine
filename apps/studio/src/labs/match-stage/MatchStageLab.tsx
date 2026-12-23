import { useEffect, useRef, useState } from 'react';
import {
  createPresenter,
  loadCharacter,
  mountMatchStage,
  poseFor,
  sessionOptions,
} from '@mortal-doctrine/match-view';
import { CAMERA_CONFIG, SECOND_CHARACTER, SEED, STAGE } from '@mortal-doctrine/match-view/testing';
import { createInitialState } from '@mortal-doctrine/simulation';
import { CHARACTERS } from '../fighters';

// Player 0 is the tailed test character (textures from `/content/character-tailed/`, a Studio
// fixture), player 1 the mannequin: two rigs with different bones, slots and manifests.
const CHARACTERS_SHOWN = [loadCharacter(SECOND_CHARACTER), CHARACTERS[1]] as const;
const INITIAL = createInitialState({ seed: SEED, ...sessionOptions(CHARACTERS_SHOWN) });
const SILENT = { play() {} };

export function MatchStageLab() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let unsubscribe = () => {};
    const mount = mountMatchStage(host, { ...STAGE, characters: CHARACTERS_SHOWN });

    mount.ready
      .then((stage) => {
        if (!stage || disposed) return;
        const presenter = createPresenter({
          camera: CAMERA_CONFIG,
          initial: INITIAL,
          pose: (state, player) => poseFor(CHARACTERS_SHOWN[player].clips, state, player),
          audio: SILENT,
          draw: stage.draw,
        });
        // Static: the frame-0 snapshot, redrawn each display frame (no ticks).
        unsubscribe = stage.renderer.onFrame(() => presenter.present(INITIAL, []));
      })
      .catch((cause: unknown) => {
        console.error(cause);
        if (!disposed) setError(cause instanceof Error ? cause.message : String(cause));
      });

    return () => {
      disposed = true;
      unsubscribe();
      mount.dispose();
    };
  }, []);

  return (
    <section className="space-y-4">
      <h1 className="text-xl font-semibold">Match Stage Lab</h1>
      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
      <div
        ref={hostRef}
        data-testid="arena"
        role="img"
        aria-label="The tailed test character facing the mannequin in the placeholder arena, frame 0"
        className="w-full max-w-[960px]"
      />
      <p className="text-sm text-neutral-400">
        The production <code>mountMatchStage</code> with a rig that is not the mannequin: the tailed
        test character (12 bones with a tail, slots <code>tail</code>, <code>body</code> and{' '}
        <code>head</code>, textures from <code>/content/character-tailed/</code>) against the
        mannequin, drawn once at frame 0 of their mixed session. Nothing moves; there is nothing to
        reset.
      </p>
    </section>
  );
}
