import { useEffect, useRef, useState } from 'react';

export function App() {
  const rootRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState(false);
  // The toggle is disabled until the match exists, so it never reads "on" with nothing to show.
  const [match, setMatch] = useState<{ showBoxes(visible: boolean): void } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    const root = rootRef.current;
    if (!host || !root) return;
    let disposed = false;
    let teardown = () => {};
    const fail = (cause: unknown) => {
      console.error(cause);
      if (!disposed) setError(String(cause));
    };

    // Loaded lazily so PixiJS ships as its own chunk and the page shell paints first. The
    // per-frame loop lives in `match.ts`, outside React: HUD text is written directly.
    import('./match')
      .then(({ startMatch }) => {
        if (disposed) return;
        const started = startMatch(host, root, fail);
        setMatch(started);
        teardown = () => started.dispose();
      })
      .catch(fail);

    return () => {
      disposed = true;
      teardown();
    };
  }, []);

  return (
    <main
      ref={rootRef}
      className="flex min-h-screen flex-col items-center gap-4 bg-neutral-950 p-6 text-neutral-100"
    >
      <h1 className="text-3xl font-bold tracking-widest uppercase">Mortal Doctrine</h1>
      <div
        data-testid="readouts"
        className="flex flex-wrap justify-center gap-x-6 gap-y-1 font-mono text-sm text-neutral-400"
      >
        <span>
          Frame <span data-testid="sim-frame" data-readout="frame" />
        </span>
        <span>
          FPS <span data-testid="render-fps" data-readout="fps" />
        </span>
        <span>
          P1 x <span data-testid="p1-x" data-readout="p1-x" />
        </span>
        <span>
          P2 x <span data-testid="p2-x" data-readout="p2-x" />
        </span>
        <span>
          Effects <span data-testid="effects-spawned" data-readout="effects-spawned" />
        </span>
        <span>
          Cues <span data-testid="audio-cues" data-readout="audio-cues" />
        </span>
        <span>
          Hits <span data-testid="hits" data-readout="hits" />
        </span>
        <span>
          Blocks <span data-testid="blocks" data-readout="blocks" />
        </span>
      </div>
      <button
        type="button"
        className="rounded bg-neutral-800 px-3 py-1 text-sm hover:bg-neutral-700 aria-pressed:bg-sky-800 aria-pressed:ring-2 aria-pressed:ring-sky-300 aria-pressed:hover:bg-sky-700 disabled:opacity-40"
        aria-pressed={boxes}
        disabled={!match}
        onClick={() => {
          match?.showBoxes(!boxes);
          setBoxes(!boxes);
        }}
      >
        Combat boxes
      </button>
      <div
        ref={hostRef}
        data-testid="arena"
        role="img"
        aria-label="Two mannequin fighters in the Training Hall arena"
        className="w-full max-w-[960px]"
      />
      <div
        data-testid="bindings"
        className="w-full max-w-[960px] space-y-2 text-sm text-neutral-400"
      >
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
              <th scope="row">Heavy (sweep when crouching)</th>
              <td>O</td>
              <td>3</td>
              <td>RB</td>
            </tr>
            <tr>
              <th scope="row">Lunge (moves forward; wall bounce when crouching)</th>
              <td>J</td>
              <td>4</td>
              <td>A</td>
            </tr>
            <tr>
              <th scope="row">Launcher (ground bounce when crouching)</th>
              <td>L</td>
              <td>6</td>
              <td>RT</td>
            </tr>
          </tbody>
        </table>
        <p>
          Special: down, down-forward, forward, then the overhead button. Block: hold back (away
          from the opponent). Gamepads: the first pad drives player 2, the second pad player 1.
          Sound plays after the first key or pointer press.
        </p>
      </div>
      {error && <p className="text-red-400">Renderer failed: {error}</p>}
    </main>
  );
}
