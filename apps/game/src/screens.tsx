// The game's screens, one at a time under the page heading. Menu input runs outside React
// (`menu-input.ts`) and reaches the screens as discrete actions; the match's per-frame loop runs
// in `match.ts`, which only the match screen loads, lazily, so PixiJS ships as its own chunk.
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { createMenuInput, type MenuAction } from './menu-input';
import { ARENAS, ROSTER, type Fighter, type Winner } from './roster';

const BUTTON =
  'rounded bg-neutral-800 px-4 py-2 hover:bg-neutral-700 focus:outline-2 focus:outline-offset-2 focus:outline-sky-300 disabled:opacity-40';
/** A pressed toggle: a different fill and a ring, so the state does not rest on colour alone. */
const PRESSED =
  'aria-pressed:bg-sky-800 aria-pressed:ring-2 aria-pressed:ring-sky-300 aria-pressed:hover:bg-sky-700';

/** Menu input while the calling screen is mounted; created before paint, so no press is lost. */
function useMenu(onAction: (player: 0 | 1, action: MenuAction) => void) {
  const act = useEffectEvent(onAction);
  useLayoutEffect(() => {
    const menu = createMenuInput((player, action) => act(player, action));
    return () => menu.dispose();
  }, []);
}

/**
 * Either player's directions move focus between the enabled buttons in `ref` and an attack
 * button activates the focused one (or focuses the first when focus is elsewhere).
 */
function useFocusMenu(ref: RefObject<HTMLElement | null>) {
  useMenu((_player, action) => {
    const controls = [...(ref.current?.querySelectorAll<HTMLElement>('button:enabled') ?? [])];
    const index = controls.findIndex((control) => control === document.activeElement);
    if (action === 'confirm') {
      if (index < 0) controls[0]?.focus();
      else controls[index]?.click();
      return;
    }
    const step = action === 'next' ? 1 : -1;
    const target = index < 0 ? (step > 0 ? 0 : controls.length - 1) : index + step;
    controls[(target + controls.length) % controls.length]?.focus();
  });
}

export function TitleScreen({ onStart }: { onStart: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusMenu(ref);
  return (
    <div ref={ref} className="flex w-full max-w-[960px] flex-col items-center gap-6">
      <button type="button" className={`${BUTTON} text-lg`} autoFocus onClick={onStart}>
        Start
      </button>
      <Bindings />
    </div>
  );
}

export function SelectScreen({
  onReady,
}: {
  onReady: (picks: readonly [Fighter, Fighter]) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [picks, setPicks] = useState<readonly [number, number]>([0, 0]);
  const [confirmed, setConfirmed] = useState<readonly [boolean, boolean]>([false, false]);
  const ready = useEffectEvent(() => onReady([ROSTER[picks[0]]!, ROSTER[picks[1]]!]));
  // Both players may confirm on the same poll: state updates are functional, and the match starts
  // once both confirmations have rendered.
  useEffect(() => {
    if (confirmed[0] && confirmed[1]) ready();
  }, [confirmed]);

  // Functional, so moves landing before a render build on each other.
  const pick = (player: 0 | 1, next: (index: number) => number) =>
    setPicks((now) => {
      const index = next(now[player]);
      return player === 0 ? [index, now[1]] : [now[0], index];
    });
  const move = (player: 0 | 1, step: number) =>
    pick(player, (index) => (index + step + ROSTER.length) % ROSTER.length);
  const confirm = (player: 0 | 1) => {
    setConfirmed((now) => (player === 0 ? [true, now[1]] : [now[0], true]));
    // This player's controls are disabled now: focus goes on to the other player's pick.
    const other = player === 0 ? 1 : 0;
    ref.current
      ?.querySelector<HTMLElement>(`[data-player="${other}"] [data-pick="${picks[other]}"]`)
      ?.focus();
  };
  useMenu((player, action) => {
    if (confirmed[player]) return;
    if (action === 'confirm') confirm(player);
    else move(player, action === 'next' ? 1 : -1);
  });

  return (
    <div ref={ref} className="flex w-full max-w-[960px] flex-col items-center gap-4">
      <h2 className="text-2xl font-semibold">Character select</h2>
      <p className="text-center text-sm text-neutral-300">
        Each player picks with their own directions and confirms with an attack button.
      </p>
      <div className="flex flex-wrap justify-center gap-6">
        {([0, 1] as const).map((player) => (
          <section
            key={player}
            data-player={player}
            aria-labelledby={`player-${player + 1}`}
            className="flex min-w-40 flex-col items-center gap-3 rounded border border-neutral-700 p-4"
          >
            <h3 id={`player-${player + 1}`} className="text-lg font-semibold">
              Player {player + 1}
            </h3>
            {ROSTER.map((fighter, index) => (
              <button
                key={fighter.id}
                type="button"
                data-pick={index}
                className={`${BUTTON} ${PRESSED}`}
                aria-pressed={picks[player] === index}
                disabled={confirmed[player]}
                autoFocus={player === 0 && index === picks[0]}
                onClick={() => pick(player, () => index)}
              >
                <span className="sr-only">Player {player + 1}: </span>
                {/* The pick shows by shape too, not by its fill alone. */}
                {picks[player] === index && <span aria-hidden="true">✓ </span>}
                {fighter.name}
              </button>
            ))}
            <button
              type="button"
              className={BUTTON}
              disabled={confirmed[player]}
              onClick={() => confirm(player)}
            >
              Confirm<span className="sr-only"> player {player + 1}</span>
            </button>
            <p className="text-sm text-neutral-300">{confirmed[player] ? 'Ready' : 'Choosing'}</p>
          </section>
        ))}
      </div>
    </div>
  );
}

/** What the match screen holds of a started match (`match.ts`). */
interface StartedMatch {
  dispose(): void;
  showBoxes(visible: boolean): void;
}

export function MatchScreen({
  picks,
  debug,
  onResult,
  onSelect,
}: {
  picks: readonly [Fighter, Fighter];
  debug: boolean;
  onResult: (winner: Winner) => void;
  onSelect: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState(false);
  // The toggle is disabled until the match exists, so it never reads "on" with nothing to show.
  const [match, setMatch] = useState<StartedMatch | null>(null);
  const [failed, setFailed] = useState(false);
  const report = useEffectEvent(onResult);

  useEffect(() => {
    const host = hostRef.current;
    const root = rootRef.current;
    if (!host || !root) return;
    // Focus would otherwise drop to the page body: the match screen has no control to hold it.
    host.focus();
    let disposed = false;
    let teardown = () => {};
    const fail = (cause: unknown) => {
      console.error(cause);
      if (!disposed) setFailed(true);
    };

    // Loaded lazily so PixiJS ships as its own chunk and the title paints first. The per-frame
    // loop lives in `match.ts`, outside React: the readouts and the announcement are written
    // directly. Leaving the screen (to the result, or by unmount) disposes the match.
    import('./match')
      .then(({ startMatch }) => {
        if (disposed) return;
        const started = startMatch(host, root, picks, ARENAS[0], {
          onError: fail,
          onResult: (winner) => report(winner),
        });
        setMatch(started);
        teardown = () => started.dispose();
      })
      .catch(fail);

    return () => {
      disposed = true;
      teardown();
    };
  }, [picks]);

  return (
    <div ref={rootRef} className="flex w-full flex-col items-center gap-4">
      {debug && (
        <>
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
              P1 health <span data-testid="p1-health" data-readout="p1-health" />
            </span>
            <span>
              P2 health <span data-testid="p2-health" data-readout="p2-health" />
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
            className={`${BUTTON} ${PRESSED} text-sm`}
            aria-pressed={boxes}
            disabled={!match}
            onClick={() => {
              match?.showBoxes(!boxes);
              setBoxes(!boxes);
            }}
          >
            Combat boxes
          </button>
        </>
      )}
      <div
        ref={hostRef}
        data-testid="arena"
        role="img"
        aria-label={`Player 1's ${picks[0].name} against player 2's ${picks[1].name}`}
        tabIndex={-1}
        className="peer w-full max-w-[960px] outline-none"
      />
      {/* Until the stage's canvas is in the host. */}
      {!failed && (
        <p className="hidden text-sm text-neutral-300 peer-empty:block">Loading match…</p>
      )}
      {/* The HUD draws the announcement on the canvas; this is its text for screen readers. */}
      <p role="status" aria-live="polite" data-readout="announcement" className="sr-only" />
      {failed && <MatchFailed onSelect={onSelect} />}
    </div>
  );
}

export function ResultScreen({
  winner,
  onRematch,
  onSelect,
}: {
  winner: Winner;
  onRematch: () => void;
  onSelect: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusMenu(ref);
  const text = winner === null ? 'Draw' : `Player ${winner + 1} wins`;
  // Written into the live region after it mounts, so screen readers announce it (focus is on
  // Rematch, not the heading).
  const status = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (status.current) status.current.textContent = text;
  }, [text]);
  return (
    <div ref={ref} className="flex flex-col items-center gap-6">
      <h2 className="text-2xl font-semibold">{text}</h2>
      <p ref={status} role="status" className="sr-only" />
      <div className="flex flex-wrap justify-center gap-4">
        <button type="button" className={BUTTON} autoFocus onClick={onRematch}>
          Rematch
        </button>
        <button type="button" className={BUTTON} onClick={onSelect}>
          Character select
        </button>
      </div>
    </div>
  );
}

/** A match that could not start: the way back, focused, on keyboard, gamepad and pointer. */
function MatchFailed({ onSelect }: { onSelect: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusMenu(ref);
  return (
    <div ref={ref} className="flex flex-col items-center gap-4">
      <p role="alert" className="text-red-300">
        The match could not start.
      </p>
      <button type="button" className={BUTTON} autoFocus onClick={onSelect}>
        Character select
      </button>
    </div>
  );
}

/** Both players' keyboard and gamepad controls, as `@mortal-doctrine/input` binds them. */
function Bindings() {
  return (
    <div data-testid="bindings" className="w-full max-w-[960px] space-y-2 text-sm text-neutral-400">
      {/* Scrolls inside its own box on narrow screens, so labels do not break into columns. */}
      <div
        role="region"
        aria-label="Controls"
        tabIndex={0}
        className="overflow-x-auto focus:outline-2 focus:outline-sky-300"
      >
        <table className="mx-auto text-left [&_td]:pr-6 [&_td]:whitespace-nowrap [&_th]:pr-6 [&_th]:whitespace-nowrap">
          <caption className="text-left font-semibold sm:text-center">Controls</caption>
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
      </div>
      <p className="text-center">
        Special: down, down-forward, forward, then the overhead button. Block: hold back (away from
        the opponent). Gamepads: the first pad drives player 2, the second pad player 1. Sound plays
        after the first key or pointer press.
      </p>
    </div>
  );
}
