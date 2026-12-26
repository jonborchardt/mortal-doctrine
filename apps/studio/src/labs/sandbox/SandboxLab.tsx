import { useEffect, useMemo, useRef, useState } from 'react';
import { createAudioPlayer, type TriggeredCue } from '@mortal-doctrine/audio';
import { createInputCapture, DEFAULT_PLAYER_BINDINGS } from '@mortal-doctrine/input';
import {
  createBoxOverlay,
  createHud,
  createPresenter,
  createTickSource,
  mountMatchStage,
  poseFor,
  type Tick,
} from '@mortal-doctrine/match-view';
import {
  CAMERA_CONFIG,
  fighterActivity,
  STAGE,
  toneAudio,
} from '@mortal-doctrine/match-view/testing';
import { TICK_MS, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createSimulationRunner,
  playerFacing,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { LAB_ARENA_IDS, LAB_ARENAS, type LabArenaId } from '../arenas';
import { createDummy, walkToCorner, type DummyBehaviour } from './dummy';
import { DEFAULT_FIGHTERS, fightersLabel, playground, SANDBOX_FIGHTERS } from './fighters';
import { BUTTONS, inputRuns, runText } from './inputs';
import {
  buttonKeys,
  buttonNames,
  moveListRows,
  moveStatuses,
  PAD_BUTTONS,
  type Player,
} from './moves';
import { createReadouts, foldReadouts, readoutTexts } from './readouts';

/** What drives player 2: its own keys and pad, or a dummy behaviour. */
type P2Source = 'device' | DummyBehaviour;
const P2_SOURCES: readonly (readonly [P2Source, string])[] = [
  ['device', 'Off'],
  ['stand', 'Stand'],
  ['crouch', 'Crouch'],
  ['jump', 'Jump'],
  ['block', 'Block all'],
  ['block-after-first-hit', 'Block after first hit'],
  ['playback', 'Playback'],
];

const PLAYERS: readonly Player[] = [0, 1];
/** The input runs shown per player, newest first. */
const RUNS_SHOWN = 10;

/** Control actions, created with the runner inside the effect. */
interface Actions {
  setPaused(paused: boolean): void;
  step(): void;
  /** Start positions, or both fighters walked to the wall on `corner`'s side. */
  reset(corner?: 'left' | 'right'): void;
  setP2Source(source: P2Source): void;
  /**
   * Starts a new recording of player 2's device input (the source becomes the device), or stops
   * the running one (the source becomes playback).
   */
  setRecording(recording: boolean): void;
  /** Shows or hides the combat debug overlay (hitboxes, hurtboxes, pushboxes). */
  showBoxes(visible: boolean): void;
  /** Sets every resource of `player` to its max (`full`) or to 0 (`empty`). */
  setResources(player: Player, level: 'full' | 'empty'): void;
  /** Sets `player`'s resource `id` to `amount` (clamped to its `0..max`). */
  setResource(player: Player, id: string, amount: number): void;
}

/**
 * Keys typed into a training field stay in it: stopped here, they never reach the players'
 * window-level key capture.
 */
const keepKeys = (event: { stopPropagation(): void }) => event.stopPropagation();

export function SandboxLab() {
  const rootRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<Actions | null>(null);
  const [arenaId, setArenaId] = useState<LabArenaId>('placeholder');
  const { label: arenaLabel, arena, manifest: arenaManifest } = LAB_ARENAS[arenaId];
  const [fighterIds, setFighterIds] = useState(DEFAULT_FIGHTERS);
  const { characters, session } = useMemo(() => playground(fighterIds), [fighterIds]);
  /** Each player's resource ids, in data order, for the training controls. */
  const resourceIds = session.combat.map((data) => data.resources?.map(({ id }) => id) ?? []);
  /** Each player's button names, keys and move list: they change only with the fighter choice. */
  const moveLists = useMemo(() => {
    const list = (player: Player) => ({
      name: characters[player].name,
      names: buttonNames(characters[player]),
      keys: buttonKeys(player),
      rows: moveListRows(characters[player], player),
    });
    return [list(0), list(1)] as const;
  }, [characters]);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const [boxes, setBoxes] = useState(false);
  const [p2Source, setP2Source] = useState<P2Source>('device');
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    const root = rootRef.current;
    if (!host || !root) return;
    let disposed = false;
    let teardown = () => {};
    const mount = mountMatchStage(host, {
      ...STAGE,
      arena,
      arenaManifest,
      characters,
    });
    mount.ready
      .then((stage) => {
        // Disposed just after the stage was built: nothing may be created that outlives teardown.
        if (!stage || disposed) return;
        const { renderer, effects } = stage;
        // The production overlay, hidden until toggled; the renderer's destroy destroys it.
        const overlay = createBoxOverlay();
        renderer.register(overlay);
        // The production HUD, after the overlay so it draws on top.
        const hud = createHud(STAGE.viewport.width);
        renderer.register(hud);

        const captures = [
          createInputCapture(DEFAULT_PLAYER_BINDINGS[0]),
          createInputCapture(DEFAULT_PLAYER_BINDINGS[1]),
        ] as const;
        const runner = createSimulationRunner(session);
        const dummy = createDummy();
        let source: P2Source = 'device';
        /** Player 2's device frames: the take being recorded, and the last finished one. */
        let take: InputFrame[] | null = null;
        let recorded: readonly InputFrame[] = [];
        // Sampled once per simulation tick, stepped ticks included: a key held while Step is
        // pressed drives that tick. Recording sets the source to the device.
        const ticks = createTickSource(
          () => runner.state,
          () => {
            const device = captures[1].sample();
            take?.push(device);
            const p2 = source === 'device' ? device : dummy.input(source, runner.state, recorded);
            return [captures[0].sample(), p2];
          },
        );
        // One player for the lab's lifetime, cleared for each new timeline.
        const audio = createAudioPlayer({
          ...toneAudio(new AudioContext(), characters),
          gestureTarget: window,
        });

        let presenter: ReturnType<typeof createPresenter>;
        // Ticks run by Step, presented with the next display frame.
        let pending: Tick[] = [];
        // Counted as they appear: the effects list and the audio log both forget old entries.
        let activeEffects = new Set<string>();
        let countedCues = new WeakSet<TriggeredCue>();
        const counts = { hits: 0, blocks: 0, effects: 0, cues: 0 };
        let frameData = createReadouts();
        /** A new timeline from the runner's snapshot: nothing presented before it carries over. */
        const restart = () => {
          audio.clear();
          presenter = createPresenter({
            camera: CAMERA_CONFIG,
            initial: runner.state,
            pose: (state, player) => poseFor(characters[player].clips, state, player),
            audio,
            draw: stage.draw,
          });
          dummy.reset();
          frameData = createReadouts();
          effects.clear();
          pending = [];
          activeEffects = new Set();
          countedCues = new WeakSet();
          counts.hits = counts.blocks = counts.effects = counts.cues = 0;
        };
        restart();

        actionsRef.current = {
          setPaused(next) {
            if (next) runner.pause();
            else runner.resume();
          },
          step() {
            pending.push(...ticks.run(() => runner.stepOnce(ticks.inputs)));
          },
          reset(corner) {
            // Keeps the pause flag.
            runner.reset();
            // The walk-in is scripted, not sampled: it never enters a recording of player 2,
            // and it is not presented (no effects or cues from before the new timeline).
            if (corner) {
              walkToCorner(corner, runner.state, (inputs) => {
                runner.stepOnce(() => inputs);
                return runner.state;
              });
            }
            restart();
          },
          setP2Source(next) {
            source = next;
            dummy.reset();
          },
          setRecording(next) {
            // An empty take keeps the previous recording.
            if (take?.length) recorded = take;
            take = next ? [] : null;
            // Player 2's device drives it while recording; the take is what Playback loops.
            source = next ? 'device' : 'playback';
            dummy.reset();
          },
          showBoxes(visible) {
            overlay.visible = visible;
          },
          setResources(player, level) {
            // Between ticks, through the simulation's own operation: never a snapshot edit.
            for (const { id, max } of runner.state.combat[player].data.resources ?? []) {
              runner.setResource(player, id, level === 'full' ? max : 0);
            }
          },
          setResource(player, id, amount) {
            runner.setResource(player, id, amount);
          },
        };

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

        /** The snapshot the input displays and move statuses were last written from. */
        let shown: SimulationState | undefined;

        // Per-frame work stays outside React.
        const unsubscribe = renderer.onFrame((elapsedMs) => {
          const advanced = ticks.run(() => runner.advance(elapsedMs, ticks.inputs).events);
          const run = pending.length ? [...pending, ...advanced] : advanced;
          pending = [];
          // Effects age by display time; paused, only stepped ticks age them.
          effects.advance(runner.paused ? run.length * TICK_MS : elapsedMs);
          const { state } = runner;
          presenter.present(state, run);

          for (const tick of run) {
            foldReadouts(frameData, tick.state, tick.events);
            for (const { type } of tick.events) {
              if (type === 'hit') counts.hits += 1;
              else if (type === 'block') counts.blocks += 1;
            }
          }
          const keys = new Set(effects.active.map(({ key }) => key));
          for (const key of keys) if (!activeEffects.has(key)) counts.effects += 1;
          activeEffects = keys;
          for (const cue of audio.log) {
            if (countedCues.has(cue)) continue;
            countedCues.add(cue);
            counts.cues += 1;
          }

          write('frame', String(state.frame));
          state.fighters.forEach((fighter, index) => {
            write(`p${index + 1}-x`, String(fighter.x));
            write(`p${index + 1}-y`, String(fighter.y));
            write(`p${index + 1}-state`, fighterActivity(fighter));
          });
          // What the HUD drew for this frame: its own view model.
          hud.view?.forEach(({ health, combo }, index) => {
            write(`p${index + 1}-health`, health.toFixed(3));
            write(`p${index + 1}-combo-hits`, String(combo?.hits ?? '-'));
            write(`p${index + 1}-combo-damage`, String(combo?.damage ?? '-'));
          });
          for (const [key, text] of Object.entries(readoutTexts(frameData, state)))
            write(key, text);
          // Derived from the snapshot alone: nothing to do until it changes (a tick, a reset, a
          // resource set).
          if (state !== shown) {
            shown = state;
            const facing = playerFacing(state);
            for (const player of PLAYERS) {
              const { history, capacity } = state.input;
              const runs = inputRuns(history[player], capacity, facing[player]);
              const { names } = moveLists[player];
              for (let index = 0; index < RUNS_SHOWN; index++) {
                const run = runs[index];
                write(`p${player + 1}-input-${index}`, run ? runText(run, names) : '');
              }
              for (const { id, text } of moveStatuses(state, player)) {
                write(`p${player + 1}-move-${id}`, text);
              }
            }
          }
          write('recording', take ? `recording ${take.length}` : String(recorded.length));
          write('hits', String(counts.hits));
          write('blocks', String(counts.blocks));
          write('effects-spawned', String(counts.effects));
          write('cues', String(counts.cues));
          write('fps', String(Math.round(renderer.fps)));
          write('frame-ms', renderer.frameCpuMs.toFixed(2));
        });

        setReady(true);
        teardown = () => {
          unsubscribe();
          for (const capture of captures) capture.dispose();
          audio.dispose();
          actionsRef.current = null;
          // The next stage writes its own values with its first frame.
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
  }, [arena, arenaManifest, characters, session, moveLists]);

  /** A new stage and a new match: every control returns to its state on load. */
  const restartMatch = () => {
    setReady(false);
    setError(null);
    setPaused(false);
    setBoxes(false);
    setP2Source('device');
    setRecording(false);
  };

  const buttonClass =
    'rounded bg-neutral-800 px-3 py-1 text-sm hover:bg-neutral-700 disabled:opacity-40';
  const pressableClass = `${buttonClass} aria-pressed:bg-sky-800 aria-pressed:text-white aria-pressed:ring-2 aria-pressed:ring-sky-300 aria-pressed:hover:bg-sky-700`;
  // Event handlers only: refs must not be read during render.
  const button = (name: string, enabled: boolean, action: (actions: Actions) => void) => (
    <button
      type="button"
      className={buttonClass}
      disabled={!ready || !enabled}
      onClick={() => {
        if (actionsRef.current) action(actionsRef.current);
      }}
    >
      {name}
    </button>
  );
  const readout = (label: string, key: string) => (
    <>
      <dt>{label}</dt>
      <dd data-testid={`sandbox-${key}`} data-readout={key} />
    </>
  );

  return (
    <section ref={rootRef} className="space-y-4">
      <header className="flex flex-wrap items-baseline gap-x-4">
        <h1 className="text-xl font-semibold">Combat Sandbox</h1>
        <span className="font-mono text-sm text-neutral-400">
          Frame <span data-testid="sandbox-frame" data-readout="frame" />
        </span>
      </header>
      <div className="flex flex-wrap items-center gap-2">
        {button(paused ? 'Play' : 'Pause', true, (actions) => {
          actions.setPaused(!paused);
          setPaused(!paused);
        })}
        {button('Step', paused, (actions) => actions.step())}
        {button('Advance 10', paused, (actions) => {
          for (let tick = 0; tick < 10; tick++) actions.step();
        })}
        {button('Reset', true, (actions) => actions.reset())}
        {button('Reset left corner', true, (actions) => actions.reset('left'))}
        {button('Reset right corner', true, (actions) => actions.reset('right'))}
        <button
          type="button"
          className={pressableClass}
          aria-pressed={boxes}
          disabled={!ready}
          onClick={() => {
            actionsRef.current?.showBoxes(!boxes);
            setBoxes(!boxes);
          }}
        >
          Combat boxes
        </button>
      </div>
      <div
        role="group"
        aria-label="Arena"
        className="flex flex-wrap items-center gap-2 text-sm text-neutral-400"
      >
        <span>Arena</span>
        {/* Buttons, like the dummy's. Never disabled: the pressed one keeps keyboard focus while
            the new stage loads. */}
        {LAB_ARENA_IDS.map((id) => (
          <button
            key={id}
            type="button"
            // A light label: the group's grey one is under 4.5:1 on the hover background.
            className={`${pressableClass} text-neutral-100`}
            aria-pressed={arenaId === id}
            onClick={() => {
              if (id === arenaId) return;
              setArenaId(id);
              restartMatch();
            }}
          >
            {LAB_ARENAS[id].label}
          </button>
        ))}
      </div>
      <div
        role="group"
        aria-label="Fighters"
        className="flex flex-wrap items-center gap-2 text-sm text-neutral-400"
      >
        <span>Fighters</span>
        {/* Buttons, like the arena's: a focused select would take the players' keys. Each is
            named with its player, so the two rows' names differ. */}
        {([0, 1] as const).flatMap((player) =>
          SANDBOX_FIGHTERS.map(({ id, name }) => (
            <button
              key={`${player} ${id}`}
              type="button"
              className={`${pressableClass} text-neutral-100`}
              aria-pressed={fighterIds[player] === id}
              onClick={() => {
                if (id === fighterIds[player]) return;
                setFighterIds(player === 0 ? [id, fighterIds[1]] : [fighterIds[0], id]);
                restartMatch();
              }}
            >
              P{player + 1} {name}
            </button>
          )),
        )}
      </div>
      <div
        role="group"
        aria-label="Player 2 dummy"
        className="flex flex-wrap items-center gap-2 text-sm text-neutral-400"
      >
        <span>Player 2 dummy</span>
        {/* Buttons, not a select: a focused select would take the players' keys. */}
        {P2_SOURCES.map(([source, name]) => (
          <button
            key={source}
            type="button"
            className={pressableClass}
            aria-pressed={p2Source === source}
            disabled={!ready || recording}
            onClick={() => {
              actionsRef.current?.setP2Source(source);
              setP2Source(source);
            }}
          >
            {name}
          </button>
        ))}
        {/* One button, like Pause / Play: it stays enabled, so it keeps keyboard focus. */}
        {button(recording ? 'Stop' : 'Record', true, (actions) => {
          actions.setRecording(!recording);
          setRecording(!recording);
          setP2Source(recording ? 'playback' : 'device');
        })}
        <span className="font-mono text-xs">
          Recorded frames <span data-testid="sandbox-recording" data-readout="recording" />
        </span>
      </div>
      <div
        role="group"
        aria-label="Resources"
        className="flex flex-wrap items-center gap-2 text-sm text-neutral-400"
      >
        <span>Resources</span>
        {button('P1 refill', true, (actions) => actions.setResources(0, 'full'))}
        {button('P1 empty', true, (actions) => actions.setResources(0, 'empty'))}
        {button('P2 refill', true, (actions) => actions.setResources(1, 'full'))}
        {button('P2 empty', true, (actions) => actions.setResources(1, 'empty'))}
        {([0, 1] as const).map((player) => (
          <form
            key={player}
            aria-label={`P${player + 1} set resource`}
            className="flex items-center gap-1"
            onKeyDown={keepKeys}
            onKeyUp={keepKeys}
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const resource = form.get('resource');
              const raw = form.get('amount');
              const amount = Number(raw);
              // A blank field is no amount (Number('') would be 0 and empty the meter).
              if (typeof resource !== 'string' || !raw || !Number.isInteger(amount)) return;
              actionsRef.current?.setResource(player, resource, amount);
              // Give the keys back to the players.
              if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            }}
          >
            <select
              name="resource"
              aria-label={`P${player + 1} resource`}
              className="rounded bg-neutral-800 px-1 py-1"
              disabled={!ready}
            >
              {resourceIds[player]?.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
            <input
              name="amount"
              type="number"
              min={0}
              step={1}
              defaultValue={0}
              required
              aria-label={`P${player + 1} amount`}
              className="w-16 rounded bg-neutral-800 px-1 py-1"
              disabled={!ready}
            />
            <button type="submit" className={buttonClass} disabled={!ready}>
              P{player + 1} set
            </button>
          </form>
        ))}
      </div>
      <div
        ref={hostRef}
        data-testid="arena"
        role="img"
        aria-label={`${fightersLabel(fighterIds)} in the ${arenaLabel.toLowerCase()} arena`}
        aria-describedby="sandbox-diagnostics"
        className="w-full max-w-[960px]"
      />
      <div className="grid grid-cols-2 gap-4 text-sm text-neutral-400">
        {PLAYERS.map((player) => (
          <section key={player} aria-labelledby={`sandbox-p${player + 1}-inputs-title`}>
            <h2 id={`sandbox-p${player + 1}-inputs-title`}>
              P{player + 1} inputs (newest first, frames held)
            </h2>
            <ol data-testid={`sandbox-p${player + 1}-inputs`} className="font-mono text-xs">
              {Array.from({ length: RUNS_SHOWN }, (_, index) => (
                <li
                  key={index}
                  className="empty:hidden"
                  data-readout={`p${player + 1}-input-${index}`}
                />
              ))}
            </ol>
          </section>
        ))}
      </div>
      <div data-testid="bindings" className="space-y-2 text-sm text-neutral-400">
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
            {BUTTONS.map((button) => (
              <tr key={button}>
                <th scope="row">{button}</th>
                {moveLists.map(({ names, keys }, player) => (
                  <td key={player}>
                    {keys[button]}
                    {names[button] !== button && ` ${names[button]}`}
                  </td>
                ))}
                <td>{PAD_BUTTONS[button]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          A1 to A6 are the six attack buttons, in the order the move lists use them. Each button row
          gives the key and the name that player&apos;s fighter has for the button; the move lists
          below give each fighter&apos;s moves. Block: hold back (away from the opponent). Pressing
          throw within the throw&apos;s tech window after being thrown breaks it (a throw tech):
          both fighters are pushed apart. Player 2&apos;s attack buttons are the top-row digits 1 to
          6; the numpad drives walk, jump and crouch. Gamepads: the first pad drives player 2, the
          second pad player 1. Sound plays after the first key or pointer press.
        </p>
      </div>
      {/* One list per row at the lab's full width. Only the Now column wraps, so no name or key
          breaks; a column narrower than the table scrolls it sideways, like the Character Lab's. */}
      <div className="space-y-4 text-sm text-neutral-400">
        {moveLists.map(({ name, rows }, player) => (
          // A tab stop named by the caption, so the keyboard can scroll to the Now column. End
          // and Home are handled here: the browser scrolls the page with them, and the arrow
          // keys are player 1's.
          <div
            key={player}
            role="region"
            aria-labelledby={`sandbox-p${player + 1}-moves-caption`}
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key !== 'End' && event.key !== 'Home') return;
              event.preventDefault();
              event.currentTarget.scrollLeft =
                event.key === 'End' ? event.currentTarget.scrollWidth : 0;
            }}
            className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-100"
          >
            <table
              data-testid={`sandbox-p${player + 1}-moves`}
              className="w-full min-w-176 text-left align-top font-mono text-xs [&_td]:pr-3 [&_td:not(:last-child)]:whitespace-nowrap [&_th]:pr-3 [&_th]:whitespace-nowrap"
            >
              <caption
                id={`sandbox-p${player + 1}-moves-caption`}
                className="text-left font-sans text-sm font-semibold"
              >
                P{player + 1} moves: {name}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Move</th>
                  <th scope="col">Input</th>
                  <th scope="col">Keys</th>
                  <th scope="col">Stance</th>
                  <th scope="col">Needs</th>
                  <th scope="col" className="w-full">
                    Now
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ id, motion, buttons, keys, stance, requires, cost, fromStun }) => (
                  <tr key={id}>
                    <th scope="row">{id}</th>
                    <td>{[motion, buttons].filter(Boolean).join(' ')}</td>
                    <td>{keys}</td>
                    <td>{stance}</td>
                    <td>{[requires, cost, fromStun].filter(Boolean).join(', ')}</td>
                    <td
                      data-testid={`sandbox-p${player + 1}-move-${id}`}
                      data-readout={`p${player + 1}-move-${id}`}
                    />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
      <p className="text-sm text-neutral-400">
        Move lists come from each character&apos;s definition, in priority order: when one input
        fits several moves, the first that can start does. Input is the motion, then the button; →
        is forward, the way the fighter faces. Needs lists the move&apos;s conditions and cost, and
        the stun it can start out of (from hitstun, from blockstun) with that start&apos;s cost. Now
        reads ok when the move could start on the fighter&apos;s next tick, else no and every
        reason: its own stance, conditions and cost in neutral; during a move only that move&apos;s
        cancels count (no cancel into it, outside the cancel window). A move that starts out of a
        stun also reads ok in neutral, where an earlier move on the same buttons starts instead. On
        a narrow screen a list scrolls sideways: with the list focused, End shows the Now column and
        Home goes back.
      </p>
      <h2 id="sandbox-diagnostics" className="text-sm text-neutral-400">
        Diagnostics (world values in sub-units, 100 per world unit; health as a fraction of full)
      </h2>
      {/* The group names the list; a role on the dl itself would hide its items from it. */}
      <div role="group" aria-labelledby="sandbox-diagnostics">
        <dl className="grid w-fit grid-cols-1 gap-x-4 font-mono text-xs wrap-anywhere text-neutral-400 sm:grid-cols-[auto_auto] lg:grid-cols-[auto_auto_auto_auto]">
          {readout('P1 x', 'p1-x')}
          {readout('P2 x', 'p2-x')}
          {readout('P1 y', 'p1-y')}
          {readout('P2 y', 'p2-y')}
          {readout('P1 state', 'p1-state')}
          {readout('P2 state', 'p2-state')}
          {readout('P1 health', 'p1-health')}
          {readout('P2 health', 'p2-health')}
          {readout('P1 combo hits', 'p1-combo-hits')}
          {readout('P2 combo hits', 'p2-combo-hits')}
          {readout('P1 combo damage', 'p1-combo-damage')}
          {readout('P2 combo damage', 'p2-combo-damage')}
          {readout('P1 action', 'p1-action')}
          {readout('P2 action', 'p2-action')}
          {readout('P1 resources', 'p1-resources')}
          {readout('P2 resources', 'p2-resources')}
          {readout('P1 named state', 'p1-named-state')}
          {readout('P2 named state', 'p2-named-state')}
          {readout('P1 proximity guard', 'p1-guard')}
          {readout('P2 proximity guard', 'p2-guard')}
          {readout('P1 projectiles', 'p1-projectiles')}
          {readout('P2 projectiles', 'p2-projectiles')}
          {readout('Last move', 'last-move')}
          {readout('Startup', 'startup')}
          {readout('Last contact', 'contact')}
          {readout('Contact damage', 'contact-damage')}
          {readout('Frame advantage', 'advantage')}
          {readout('Last combo', 'combo')}
          {readout('Hits', 'hits')}
          {readout('Blocks', 'blocks')}
          {readout('Last throw tech', 'tech')}
          {readout('Effects spawned', 'effects-spawned')}
          {readout('Audio cues', 'cues')}
          {readout('Render FPS', 'fps')}
          {readout('Frame CPU (ms)', 'frame-ms')}
        </dl>
      </div>
      <p className="text-sm text-neutral-400">
        The full combat composition from the production packages, as on the game screen: a
        fighter&apos;s health refills when the combo against it ends, so play never stops. The
        Bishop and the Dervish cannot block in the air; a jumping mannequin holding back blocks,
        which is the mannequin&apos;s playground rule only. Fighters picks each player&apos;s
        character among the loaded character packages (the mannequin, the default, the Bishop or the
        Dervish) and starts a new match, which clears the Player 2 recording. Arena draws the
        placeholder arena or the church (the same rules and bounds) and starts a new match, which
        clears the Player 2 recording. Pause, then Step runs one tick with the keys held at that
        moment and Advance 10 runs ten such ticks. Reset returns both fighters to their start
        positions at full health; Reset left corner and Reset right corner then walk both to that
        wall. Combat boxes draws each fighter&apos;s pushbox (grey), hurtboxes (blue), active
        hitboxes (red) and active throw boxes (pink).
      </p>
      <p className="text-sm text-neutral-400">
        Training: a Player 2 dummy replaces player 2&apos;s keys and pad. Block all holds back while
        player 1 is in a move or has a projectile in flight (down-back against a low); Block after
        first hit only guards once a hit has landed, until it has stood free for a second. Record
        captures player 2&apos;s own input tick by tick (the dummy is off meanwhile), and Stop loops
        it as Playback (raw left and right, so record on the side you play it on). Startup is the
        last move&apos;s; Frame advantage is the defender&apos;s first free frame minus the
        attacker&apos;s after the last hit or block (positive: the attacker acts first), and after a
        knockdown it reads - until the wake-up ends; Last combo shows the live totals, then those it
        ended with. Actions read move and frame, throw and sequence frame, or stun and frames left
        (a thrown fighter: the frames left in the throw). A throw's Last contact appears on its
        damage tick; a throw refused by throw protection reads as a whiff. Last contact ends in
        counter for a counter-hit (the defender was in the startup or active frames of its own
        move). Proximity guard reads guarding while that fighter holds back inside the proximity box
        of an attack (it stands its ground instead of walking back); Projectiles lists each
        projectile in flight as move, x and y. Last throw tech names the fighter that broke a throw
        and the frame. Resources read each player&apos;s meter and focus as amount/max (the HUD bars
        under the health bars): a lunge hit gains 20 meter, its block 10, being hit 5, and a whiffed
        overhead 1 focus. Refill sets every resource of that player to its maximum and Empty to 0;
        Set puts the chosen resource at the typed amount (clamped to its maximum; keys typed there
        do not drive the fighters). None of them is an input, so a recording does not repeat them.
        Named state reads each fighter&apos;s own flags, counters and modes, which only its moves
        change: marked (a flag: the low sets it, the sweep clears it), streak (0 to 3: a lunge hit
        adds 1, a blocked lunge subtracts 1) as value/max, and stance (neutral, or fury with the
        ticks left for 90 ticks after an overhead starts; hitstop does not count).
      </p>
      {!ready && !error && (
        <p role="status" className="text-sm text-neutral-400">
          Loading the {arenaLabel.toLowerCase()} arena…
        </p>
      )}
      {error && (
        <p role="alert" className="text-red-400">
          Sandbox failed: {error}
        </p>
      )}
    </section>
  );
}
