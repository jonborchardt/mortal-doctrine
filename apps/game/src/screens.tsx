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

const FOCUS = 'focus:outline-2 focus:outline-offset-2 focus:outline-sky-300';
const BUTTON = `rounded bg-neutral-800 px-4 py-2 hover:bg-neutral-700 ${FOCUS} disabled:opacity-40`;
/** A pressed toggle: a different fill and a ring, so the state does not rest on colour alone. */
const PRESSED =
  'aria-pressed:bg-sky-800 aria-pressed:ring-2 aria-pressed:ring-sky-300 aria-pressed:hover:bg-sky-700';

/**
 * Polls (animation frames, about 1 s at 60 Hz) after the result screen mounts during which an
 * attack button does not confirm, so a tap just after the KO does not start a rematch. A design
 * call from ticket 0653; `e2e/game-flow.spec.ts` waits for it and follows this value.
 */
const RESULT_CONFIRM_GRACE_FRAMES = 60;

/** Menu input while the calling screen is mounted; created before paint, so no press is lost. */
function useMenu(onAction: (player: 0 | 1, action: MenuAction) => void, confirmGraceFrames = 0) {
  const act = useEffectEvent(onAction);
  useLayoutEffect(() => {
    const menu = createMenuInput((player, action) => act(player, action), { confirmGraceFrames });
    return () => menu.dispose();
  }, [confirmGraceFrames]);
}

/**
 * Either player's directions move focus between the enabled buttons in `ref` and an attack
 * button activates the focused one (or focuses the first when focus is elsewhere).
 */
function useFocusMenu(ref: RefObject<HTMLElement | null>, confirmGraceFrames = 0) {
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
  }, confirmGraceFrames);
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
      <ul aria-label="Fighters" className="flex flex-wrap justify-center gap-6">
        {ROSTER.map((fighter) => (
          <li key={fighter.id}>
            <figure className="flex flex-col items-center gap-2">
              <Portrait fighter={fighter} />
              <figcaption className="font-semibold">{fighter.name}</figcaption>
            </figure>
          </li>
        ))}
      </ul>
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

/**
 * A fighter's portrait (`portrait.ts`), loaded lazily so PixiJS stays out of the select screen's
 * first paint; the names and buttons beside it work before it arrives and if it fails. Leaving
 * the screen releases its renderer and textures.
 */
function Portrait({ fighter }: { fighter: Fighter }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    let disposed = false;
    let teardown = () => {};
    import('./portrait')
      .then(({ mountPortrait }) => {
        if (disposed) return;
        const portrait = mountPortrait(host, fighter);
        teardown = () => portrait.dispose();
        return portrait.ready;
      })
      .catch((cause: unknown) => console.error(cause));
    return () => {
      disposed = true;
      teardown();
    };
  }, [fighter]);
  return (
    <div
      ref={ref}
      data-testid={`portrait-${fighter.id}`}
      role="img"
      aria-label={`Portrait of ${fighter.name}`}
      className="aspect-[160/220] w-32 rounded bg-neutral-900"
    />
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
              Frame CPU (ms) <span data-testid="frame-ms" data-readout="frame-ms" />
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
        className={`peer w-full max-w-[960px] ${FOCUS}`}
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
  useFocusMenu(ref, RESULT_CONFIRM_GRACE_FRAMES);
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

/** Per action: player 1's keys, player 2's keys, the gamepad. */
const CONTROLS: readonly (readonly [string, string, string, string])[] = [
  ['Walk', 'A / D or ← →', 'Numpad 4 / 6', 'D-pad or left stick'],
  ['Jump', 'W or ↑', 'Numpad 8', 'Up'],
  ['Crouch', 'S or ↓', 'Numpad 5', 'Down'],
  ['Light', 'U', '1', 'X'],
  ['Medium', 'I', '2', 'Y'],
  ['Heavy', 'O', '3', 'RB'],
  ['Mechanic (Bishop: Testament switch; Dervish: whirl spin)', 'J', '4', 'A'],
  ['Throw (back throw when holding back)', 'K', '5', 'B'],
];
const COLUMNS = ['Player 1', 'Player 2', 'Gamepad'] as const;

/**
 * Both players' keyboard and gamepad controls, as `@mortal-doctrine/input` binds them: a table
 * from `sm` up, one block per action below it, so every binding is readable without scrolling.
 */
function Bindings() {
  return (
    <div
      data-testid="bindings"
      className="w-full max-w-[960px] space-y-2 text-center text-sm text-neutral-400"
    >
      <h2 id="controls" className="font-semibold">
        Controls
      </h2>
      <table
        aria-labelledby="controls"
        className="mx-auto hidden text-left sm:table [&_td]:pr-6 [&_td]:whitespace-nowrap [&_th]:pr-6"
      >
        <thead>
          <tr>
            <th scope="col">Action</th>
            {COLUMNS.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {CONTROLS.map(([action, ...keys]) => (
            <tr key={action}>
              <th scope="row">{action}</th>
              {keys.map((binding, index) => (
                <td key={COLUMNS[index]}>{binding}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul aria-labelledby="controls" className="mx-auto w-fit space-y-2 text-left sm:hidden">
        {CONTROLS.map(([action, ...keys]) => (
          <li key={action}>
            <p className="text-neutral-300">{action}</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3">
              {keys.map((binding, index) => (
                <div key={COLUMNS[index]} className="contents">
                  <dt>{COLUMNS[index]}</dt>
                  <dd>{binding}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <p>
        Block: hold back (away from the opponent). Guard cancel: heavy + mechanic while blocking.
        Gamepads: the first pad drives player 2, the second pad player 1. Sound plays after the
        first key or pointer press.
      </p>
    </div>
  );
}
