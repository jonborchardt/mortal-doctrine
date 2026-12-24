import { useEffect, useRef, useState } from 'react';
import {
  combatBoxes,
  moveFrames,
  movePhase,
  projectileBoxes,
  type BlockEvent,
  type HitEvent,
  type Move,
  type MoveEndEvent,
  type WorldBox,
} from '@mortal-doctrine/combat';
import {
  CHAIN_SCENARIO,
  CHAIN_STUN_SCENARIO,
  COMBAT_LAB_ARENA,
  COMBAT_SCENARIOS,
  FIREBALL_SCENARIO,
  FIXTURE_COMBAT_DATA,
  FIXTURE_COMMANDS,
  THROW_SCENARIO,
  type CombatScenario,
} from '@mortal-doctrine/combat/testing';
import { pushboxOf } from '@mortal-doctrine/movement';
import { InputBit, SUBUNITS_PER_UNIT, type FrameInputs } from '@mortal-doctrine/sim-core';
import {
  createSimulationRunner,
  type SimulationEvent,
  type SimulationRunner,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { advantageText, recordFree, startExchange, type Exchange } from '../frame-advantage';

const PLAYERS = [0, 1] as const;
const SVG_NS = 'http://www.w3.org/2000/svg';
// View in world units, y up: ground at 0, room above for a jumping fighter's boxes.
const VIEW_WIDTH = COMBAT_LAB_ARENA.width / SUBUNITS_PER_UNIT;
const VIEW_HEIGHT = 320;
const VIEW_BELOW = 24;

type BoxKind = 'pushbox' | 'hurtbox' | 'hitbox' | 'throw';
// Each kind has its own colour, dash pattern and text label, so it is not told by colour only.
// All four measure at least 7:1 against the view background, which is also the labels' halo.
const BOX_STYLES: Record<BoxKind, { label: string; color: string; dash?: string; fill: string }> = {
  pushbox: { label: 'push', color: '#b8b0c8', dash: '4 3', fill: '0' },
  hurtbox: { label: 'hurt', color: '#5aa9ff', fill: '0.18' },
  hitbox: { label: 'hit', color: '#ff7a66', dash: '1.5 1.5', fill: '0.45' },
  throw: { label: 'grab', color: '#ff9cf0', dash: '6 2 1 2', fill: '0.25' },
};
// Cell backgrounds under #f5f5f5 text: 5.48:1, 6.02:1 and 6.16:1 (WCAG 1.4.3 asks for 4.5:1).
const PHASE_COLORS = { startup: '#7a6016', active: '#a33a2b', recovery: '#2f5f8a' } as const;
const VIEW_BACKGROUND = '#171717';
// 13.8:1 against the view background.
const HIT_COLOR = '#ffe14d';

/** P2's guard: `none` plays the scenario; `stand` holds back, `crouch` down-back, every tick. */
type Guard = 'none' | 'stand' | 'crouch';
const GUARDS: readonly Guard[] = ['none', 'stand', 'crouch'];
type Contact = HitEvent | BlockEvent;

/** One move player 1 started since the last load, for the sequence readout and its timeline row. */
interface SequenceEntry {
  readonly move: Move;
  /** Why it ended; `null` while it runs. */
  reason: MoveEndEvent['reason'] | null;
  /** The move frame it would have shown on the tick it was cancelled. */
  cancelledAt: number | null;
  /** Move frames shown while commands entered the buffer, with those commands' ids. */
  readonly buffered: Map<number, string[]>;
}
/** A command player 1 buffered while not in a move (stunned), for the timeline's last row. */
interface StunBuffered {
  readonly frame: number;
  readonly command: string;
  /** What player 1 was in: the stun kind. */
  readonly during: string;
}
// Timeline text for a cancel window's condition; the full word is in the cell's title.
const CANCEL_LABELS = { hit: 'hit', block: 'blk', either: 'h/b', always: 'any' } as const;

interface Session {
  runner: SimulationRunner;
  scenario: CombatScenario;
  guard: Guard;
  /** Bumped by every load, so the loop redraws even when the frame number is unchanged. */
  loads: number;
  /**
   * The `hit` and `block` events of the latest batch of ticks that had any; kept until the next
   * hit, block or load.
   */
  contacts: readonly Contact[];
  /** The latest hit's or block's attacker and the frame each fighter could act again (`null`: not yet). */
  exchange: Exchange | null;
  /** The moves player 1 started since the last load, in order. */
  sequence: SequenceEntry[];
  /** Commands buffered while player 1 was not in a move, since the last load. */
  stunBuffered: StunBuffered[];
  /** The state before each tick of the batch being run, by frame (filled by `inputsOf`). */
  before: Map<number, SimulationState>;
}

const SCENARIOS: readonly CombatScenario[] = [
  ...COMBAT_SCENARIOS,
  CHAIN_SCENARIO,
  CHAIN_STUN_SCENARIO,
  FIREBALL_SCENARIO,
  THROW_SCENARIO,
];
const DEFAULT_SCENARIO = SCENARIOS[0] as CombatScenario;

export function CombatLab() {
  const rootRef = useRef<HTMLElement>(null);
  const boxesRef = useRef<SVGGElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<Session | null>(null);
  const [paused, setPaused] = useState(true);
  const [scenarioId, setScenarioId] = useState(DEFAULT_SCENARIO.id);
  const [guard, setGuard] = useState<Guard>('none');

  useEffect(() => {
    const root = rootRef.current;
    const boxLayer = boxesRef.current;
    const timeline = timelineRef.current;
    if (!root || !boxLayer || !timeline) return;
    const session: Session = {
      runner: createRunner(DEFAULT_SCENARIO),
      scenario: DEFAULT_SCENARIO,
      guard: 'none',
      loads: 0,
      contacts: [],
      exchange: null,
      sequence: [],
      stunBuffered: [],
      before: new Map(),
    };
    sessionRef.current = session;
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

    // Per-frame work stays outside React; React only handles control clicks.
    let last: number | undefined;
    let shownFrame = -1;
    let shownLoads = -1;
    let request = requestAnimationFrame(function loop(now) {
      const { runner, scenario } = session;
      const { ticks, events } = runner.advance(
        last === undefined ? 0 : now - last,
        inputsOf(session),
      );
      if (ticks > 0) keepEvents(session, events);
      last = now;
      const { state } = runner;
      if (state.frame !== shownFrame || session.loads !== shownLoads) {
        shownFrame = state.frame;
        shownLoads = session.loads;
        const { action, data, buffered } = state.combat[0];
        const running =
          action.kind === 'move' ? data.moves.find((move) => move.id === action.move) : undefined;
        const current = action.kind === 'move' ? action.frame : -1;
        write('frame', String(state.frame));
        write('move', action.kind === 'move' ? action.move : 'neutral');
        write('move-frame', action.kind === 'move' ? String(action.frame) : '-');
        write('phase', running ? movePhase(running, current) : 'neutral');
        write(
          'sequence',
          session.sequence
            .map((entry) => `${entry.move.id} (${entry.reason ?? 'running'})`)
            .join(' → ') || 'none',
        );
        write(
          'buffer',
          buffered.map((entry) => `${entry.command} (${entry.frames} left)`).join(', ') || 'none',
        );
        write('p1-health', healthText(state, 0));
        write('p2-health', healthText(state, 1));
        write('p1-combo', comboText(state, 0));
        write('p2-combo', comboText(state, 1));
        write('hit', contactsText(session.contacts, 'hit'));
        write('block', contactsText(session.contacts, 'block'));
        write('p2-stun', stunText(state, 1));
        write('hitstop', String(state.combat[0].hitstop));
        write('advantage', advantageText(session.exchange));
        const boxes = drawBoxes(state, session.contacts);
        write('hitboxes', String(boxes.hitboxes));
        boxLayer.replaceChildren(...boxes.elements);
        timeline.replaceChildren(
          ...drawTimelines(scenario, session.sequence, current),
          ...drawStunBuffered(session.stunBuffered),
        );
      }
      request = requestAnimationFrame(loop);
    });

    return () => {
      cancelAnimationFrame(request);
      sessionRef.current = null;
    };
  }, []);

  // Event handlers only: refs must not be read during render.
  const control = (action: (session: Session) => void) => {
    const session = sessionRef.current;
    if (!session) return;
    action(session);
    setPaused(session.runner.paused);
    setScenarioId(session.scenario.id);
    setGuard(session.guard);
  };
  const load = (session: Session) => {
    session.runner = createRunner(session.scenario);
    session.contacts = [];
    session.exchange = null;
    session.sequence = [];
    session.stunBuffered = [];
    session.before.clear();
    session.loads += 1;
  };
  const togglePause = () =>
    control(({ runner }) => {
      if (runner.paused) runner.resume();
      else runner.pause();
    });
  const stepTick = () =>
    control((session) => {
      keepEvents(session, session.runner.stepOnce(inputsOf(session)));
    });
  const chooseScenario = (id: string) =>
    control((session) => {
      session.scenario = SCENARIOS.find((s) => s.id === id) ?? DEFAULT_SCENARIO;
      load(session);
    });
  const chooseGuard = (value: Guard) =>
    control((session) => {
      session.guard = value;
      load(session);
    });

  const buttonClass =
    'rounded bg-neutral-800 px-3 py-1 text-sm hover:bg-neutral-700 disabled:opacity-40';
  const scenario = SCENARIOS.find((s) => s.id === scenarioId) ?? DEFAULT_SCENARIO;

  return (
    <section ref={rootRef} className="space-y-4">
      <header className="flex items-baseline gap-4">
        <h1 className="text-xl font-semibold">Combat Lab</h1>
        <span className="font-mono text-sm text-neutral-400">
          Frame <span data-testid="combat-frame" data-readout="frame" />
        </span>
      </header>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm text-neutral-400">
          Move{' '}
          <select
            aria-label="Move"
            className="rounded bg-neutral-800 px-2 py-1 text-sm text-neutral-100"
            value={scenarioId}
            onChange={(event) => chooseScenario(event.target.value)}
          >
            {SCENARIOS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-neutral-400">
          P2 guard{' '}
          <select
            aria-label="P2 guard"
            className="rounded bg-neutral-800 px-2 py-1 text-sm text-neutral-100"
            value={guard}
            onChange={(event) => chooseGuard(event.target.value as Guard)}
          >
            {GUARDS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={buttonClass} onClick={togglePause}>
          {paused ? 'Play' : 'Pause'}
        </button>
        <button type="button" className={buttonClass} disabled={!paused} onClick={stepTick}>
          Step
        </button>
        <button type="button" className={buttonClass} onClick={() => control(load)}>
          Reset
        </button>
      </div>
      <p className="text-sm text-neutral-400">
        P1&apos;s command fires on frame {scenario.start}: move frame 0 shows after{' '}
        {scenario.start + 1} steps. The readout shows the move id, <code>{scenario.move.id}</code>.
      </p>
      {/* Each group names its list; a role on the dl itself would hide its items from it. */}
      <div role="group" aria-label="Player 1 action">
        <dl
          id="combat-readouts"
          className="flex flex-wrap gap-x-6 font-mono text-sm text-neutral-400"
        >
          <div className="flex gap-2">
            <dt>P1 move</dt>
            <dd className="text-neutral-100" data-testid="combat-p1-move" data-readout="move" />
          </div>
          <div className="flex gap-2">
            <dt>P1 move frame</dt>
            <dd
              className="text-neutral-100"
              data-testid="combat-p1-move-frame"
              data-readout="move-frame"
            />
          </div>
          <div className="flex gap-2">
            <dt>P1 phase</dt>
            <dd className="text-neutral-100" data-testid="combat-p1-phase" data-readout="phase" />
          </div>
          <div className="flex gap-2">
            <dt>Hitboxes</dt>
            <dd
              className="text-neutral-100"
              data-testid="combat-hitboxes"
              data-readout="hitboxes"
            />
          </div>
        </dl>
      </div>
      <div role="group" aria-label="Health and hits">
        <dl
          id="combat-health"
          className="flex flex-wrap gap-x-6 font-mono text-sm text-neutral-400"
        >
          <div className="flex gap-2">
            <dt>P1 health</dt>
            <dd
              className="text-neutral-100"
              data-testid="combat-p1-health"
              data-readout="p1-health"
            />
          </div>
          <div className="flex gap-2">
            <dt>P2 health</dt>
            <dd
              className="text-neutral-100"
              data-testid="combat-p2-health"
              data-readout="p2-health"
            />
          </div>
          <div className="flex gap-2">
            <dt>P1 combo</dt>
            <dd
              className="text-neutral-100"
              data-testid="combat-p1-combo"
              data-readout="p1-combo"
            />
          </div>
          <div className="flex gap-2">
            <dt>P2 combo</dt>
            <dd
              className="text-neutral-100"
              data-testid="combat-p2-combo"
              data-readout="p2-combo"
            />
          </div>
          <div className="flex gap-2">
            <dt>Last hit</dt>
            <dd className="text-neutral-100" data-testid="combat-hit" data-readout="hit" />
          </div>
          <div className="flex gap-2">
            <dt>Last block</dt>
            <dd className="text-neutral-100" data-testid="combat-block" data-readout="block" />
          </div>
        </dl>
      </div>
      <div role="group" aria-label="Hit reaction">
        <dl
          id="combat-reaction"
          className="flex flex-wrap gap-x-6 font-mono text-sm text-neutral-400"
        >
          <div className="flex gap-2">
            <dt>P2 stun</dt>
            <dd className="text-neutral-100" data-testid="combat-p2-stun" data-readout="p2-stun" />
          </div>
          <div className="flex gap-2">
            <dt>Hitstop left</dt>
            <dd className="text-neutral-100" data-testid="combat-hitstop" data-readout="hitstop" />
          </div>
          <div className="flex gap-2">
            <dt>Frame advantage</dt>
            <dd
              className="text-neutral-100"
              data-testid="combat-advantage"
              data-readout="advantage"
            />
          </div>
        </dl>
      </div>
      <section aria-label="Buffer and cancels">
        <dl id="combat-chain" className="flex flex-wrap gap-x-6 font-mono text-sm text-neutral-400">
          <div className="flex gap-2">
            <dt>P1 sequence</dt>
            <dd
              className="text-neutral-100"
              data-testid="combat-p1-sequence"
              data-readout="sequence"
            />
          </div>
          <div className="flex gap-2">
            <dt>P1 buffer</dt>
            <dd className="text-neutral-100" data-testid="combat-p1-buffer" data-readout="buffer" />
          </div>
        </dl>
      </section>
      <section aria-label="Phase timeline" className="font-mono text-xs">
        <h2 className="mb-1 text-sm text-neutral-400">
          Phase timeline of {scenario.move.id}: one cell per move frame (S startup, A active, R
          recovery); the current frame is outlined and marked ▲. Each move P1 starts gets its own
          row. Marks under a cell: a cancel window&apos;s condition (hit, blk = block, h/b = either,
          any = always), cxl = the move was cancelled on this frame, buf = a command entered the
          buffer while this frame showed. Commands buffered while P1 was stunned are listed by frame
          number in a last row, no move.
        </h2>
        <div ref={timelineRef} className="space-y-1" />
      </section>
      <svg
        data-testid="combat-view"
        role="img"
        aria-label="Both fighters' pushboxes, hurtboxes, hitboxes and throw boxes"
        aria-describedby="combat-readouts combat-health combat-reaction combat-chain"
        className="w-full max-w-[720px] rounded"
        style={{ backgroundColor: VIEW_BACKGROUND }}
        viewBox={`0 ${-VIEW_HEIGHT} ${VIEW_WIDTH} ${VIEW_HEIGHT + VIEW_BELOW}`}
      >
        <line x1={0} y1={0} x2={VIEW_WIDTH} y2={0} stroke="#8a8398" strokeWidth={1} />
        <g ref={boxesRef} fontFamily="monospace" fontSize={7} />
      </svg>
      <p className="text-sm text-neutral-400">
        Player 1 plays the selected fixture move through production <code>step</code>; the chain
        scenario uses its own data set, with a 5-frame input buffer and cancels. P1 sequence lists
        the moves P1 started since the last load with how each ended, and P1 buffer the buffered
        commands with the unfrozen ticks each has left. Boxes come from <code>combatBoxes</code>{' '}
        (hurt, hit, and grab: the throw box, shown on the throw&apos;s active frames and on the tick
        it connects; the throw scenario uses the move set and whiffs), <code>projectileBoxes</code>{' '}
        (a fireball&apos;s projectile, as its owner&apos;s hit; the fireball scenario uses the move
        set) and <code>pushboxOf</code> (push), drawn in world units ({SUBUNITS_PER_UNIT} sub-units;
        y up, ground 0) in a {COMBAT_LAB_ARENA.width} sub-unit arena. Player 2 stands still; with P2
        guard <code>stand</code> it holds back (right) and with <code>crouch</code> down-back on
        every tick. When a hit registers, its contact point is marked with a cross labelled HIT and
        the Last hit readout names its frame; a blocked hit is labelled BLOCK with its chip damage
        and named by Last block. Both stay until the next hit or block. P2 stun shows the stun state
        and the frames it has left, Hitstop left the frozen ticks still to come, and Frame advantage
        the measured result of the latest hit or block: the frame the defender could act again minus
        the frame the attacker could (shown once both have happened).
      </p>
    </section>
  );
}

/** A fresh, paused session at frame 0 with the scenario's commands and moves for both fighters. */
function createRunner(scenario: CombatScenario): SimulationRunner {
  const data = scenario.data ?? FIXTURE_COMBAT_DATA;
  const runner = createSimulationRunner({
    commands: scenario.commands ?? FIXTURE_COMMANDS,
    combat: [data, data],
    arena: COMBAT_LAB_ARENA,
  });
  runner.pause();
  return runner;
}

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

/**
 * One rectangle and its label; `labelAt` is where the label sits relative to the box. The label
 * has a halo in the background colour, so it reads on any fill; the caller draws all labels
 * after all rectangles, so no rectangle covers one.
 */
function drawBox(
  box: WorldBox,
  kind: BoxKind,
  player: 0 | 1,
  labelAt: 'above' | 'inside' | 'below' | 'right',
): [rect: SVGElement, label: SVGElement] {
  const style = BOX_STYLES[kind];
  const x = box.x / SUBUNITS_PER_UNIT;
  const top = -(box.y + box.height) / SUBUNITS_PER_UNIT;
  const width = box.width / SUBUNITS_PER_UNIT;
  const rect = svg('rect', {
    'data-kind': kind,
    'data-player': player + 1,
    x,
    y: top,
    width,
    height: box.height / SUBUNITS_PER_UNIT,
    fill: style.color,
    'fill-opacity': style.fill,
    stroke: style.color,
    'stroke-width': 1,
    ...(style.dash ? { 'stroke-dasharray': style.dash } : {}),
  });
  const label = svg('text', {
    x: { above: x, inside: x + 2, below: x, right: x + width + 2 }[labelAt],
    y: {
      above: top - 2,
      inside: top + 8,
      below: -box.y / SUBUNITS_PER_UNIT + 8,
      right: top + 8,
    }[labelAt],
    fill: style.color,
    stroke: VIEW_BACKGROUND,
    'stroke-width': 3,
    'stroke-linejoin': 'round',
    'paint-order': 'stroke',
  });
  label.textContent = `P${player + 1} ${style.label}`;
  return [rect, label];
}

/**
 * The scenario's inputs with P2's guard applied: P2's left, right and down bits replaced by
 * right (`stand`) or right and down (`crouch`). Right is back: P2 starts on the right in every
 * lab scenario. P1's frame never changes.
 */
function guardedInputs({ scenario, guard }: Session): (frame: number) => FrameInputs {
  if (guard === 'none') return scenario.inputs;
  const { LEFT, RIGHT, DOWN } = InputBit;
  const held = guard === 'stand' ? RIGHT : RIGHT | DOWN;
  return (frame) => {
    const [p1, p2] = scenario.inputs(frame);
    return [p1, (p2 & ~(LEFT | RIGHT | DOWN)) | held];
  };
}

/** `guardedInputs` that also keeps the state before each tick it supplies inputs for. */
function inputsOf(session: Session): (frame: number) => FrameInputs {
  const inputs = guardedInputs(session);
  return (frame) => {
    session.before.set(frame, session.runner.state);
    return inputs(frame);
  };
}

const isContact = (event: SimulationEvent): event is Contact =>
  event.type === 'hit' || event.type === 'block';

/**
 * Keeps every `hit` and `block` of a batch of ticks (Play may run several per animation frame),
 * if any, and measures the frame advantage: each hit or block starts a new exchange, and the
 * first `move-end` (not interrupted) or `stun-end` of each fighter after it is the frame that
 * fighter can act again. Also keeps player 1's move sequence: each `move-start`, how the move
 * ended, the frame a cancel replaced, and the frame shown when a command entered the buffer.
 */
function keepEvents(session: Session, events: readonly SimulationEvent[]): void {
  const contacts = events.filter(isContact);
  if (contacts.length) session.contacts = contacts;
  const { sequence, before, runner } = session;
  for (const event of events) {
    if ('player' in event && event.player === 0) {
      const last = sequence.at(-1);
      if (event.type === 'move-start') {
        const { moves } = runner.state.combat[0].data;
        const move = moves.find((candidate) => candidate.id === event.move);
        if (move) sequence.push({ move, reason: null, cancelledAt: null, buffered: new Map() });
      } else if (event.type === 'move-end' && last) {
        last.reason = event.reason;
        const prior = before.get(event.frame)?.combat[0].action;
        if (event.reason === 'cancelled' && prior?.kind === 'move') {
          last.cancelledAt = prior.frame + 1;
        }
      } else if (event.type === 'command') {
        // The state after the command's tick: the next tick's `before`, or the current state.
        const { action, buffered } = (before.get(event.frame + 1) ?? runner.state).combat[0];
        if (!buffered.some((entry) => entry.command === event.command)) {
          // Used or dropped on its own tick: nothing to mark.
        } else if (action.kind === 'move' && last) {
          last.buffered.set(action.frame, [
            ...(last.buffered.get(action.frame) ?? []),
            event.command,
          ]);
        } else {
          const during = action.kind === 'stun' ? action.stun : action.kind;
          session.stunBuffered.push({ frame: event.frame, command: event.command, during });
        }
      }
    }
    if (isContact(event)) session.exchange = startExchange(event);
    else recordFree(session.exchange, event);
  }
  before.clear();
}

function stunText(state: SimulationState, player: 0 | 1): string {
  const { action } = state.combat[player];
  if (action.kind !== 'stun') return 'none';
  return action.stun === 'air' ? 'air' : `${action.stun} ${action.frames}`;
}

function healthText(state: SimulationState, player: 0 | 1): string {
  const fighter = state.combat[player];
  return `${fighter.health} / ${fighter.data.maxHealth}`;
}

/** A fighter's live combo on the opponent as `3 hits, 220 damage`, or `-`. */
function comboText(state: SimulationState, player: 0 | 1): string {
  const { combo } = state.combat[player];
  return combo ? `${combo.hits} ${combo.hits === 1 ? 'hit' : 'hits'}, ${combo.damage} damage` : '-';
}

/** The latest batch's events of `type`, or `none`. */
function contactsText(contacts: readonly Contact[], type: Contact['type']): string {
  const shown = contacts.filter((contact) => contact.type === type);
  if (!shown.length) return 'none';
  return shown
    .map(({ frame, attacker, move, defender, damage }) =>
      type === 'hit'
        ? `frame ${frame}: P${attacker + 1} ${move} hits P${defender + 1} for ${damage}`
        : `frame ${frame}: P${defender + 1} blocks P${attacker + 1} ${move}, chip ${damage}`,
    )
    .join('; ');
}

/** A cross at the contact point, labelled, so the hit or block is not shown by colour only. */
function drawContact(hit: Contact): [mark: SVGElement, label: SVGElement] {
  const x = hit.contact.x / SUBUNITS_PER_UNIT;
  const y = -hit.contact.y / SUBUNITS_PER_UNIT;
  const mark = svg('path', {
    'data-kind': 'contact',
    'data-player': hit.attacker + 1,
    d: `M ${x - 5} ${y - 5} L ${x + 5} ${y + 5} M ${x - 5} ${y + 5} L ${x + 5} ${y - 5}`,
    stroke: HIT_COLOR,
    'stroke-width': 2,
  });
  const label = svg('text', {
    x: x + 6,
    y: y - 6,
    fill: HIT_COLOR,
    stroke: VIEW_BACKGROUND,
    'stroke-width': 3,
    'stroke-linejoin': 'round',
    'paint-order': 'stroke',
  });
  label.textContent = `${hit.type === 'hit' ? 'HIT' : 'BLOCK'} ${hit.damage}`;
  return [mark, label];
}

/**
 * Every box's rectangle (a projectile's hitbox as its owner's hitbox), then every label on top,
 * and the number of active hitboxes, projectiles' included.
 */
function drawBoxes(
  state: SimulationState,
  contacts: readonly Contact[],
): { elements: SVGElement[]; hitboxes: number } {
  const boxes = combatBoxes(state.combat, state.fighters);
  const projectiles = projectileBoxes(state.combat);
  const drawn = PLAYERS.flatMap((player) => {
    const fighter = state.fighters[player];
    const { width, height } = pushboxOf(fighter);
    const pushbox = { x: fighter.x - width / 2, y: fighter.y, width, height };
    return [
      // Pushbox label under the box, hurtbox label inside its own top edge, hitbox label above:
      // a hitbox stacked on a hurtbox then leaves both labels clear of the other rectangle. The
      // grab label sits past the throw box's right edge: the box overlaps its thrower's pushbox
      // and hurtbox, whose outlines would cross a label above or inside it.
      drawBox(pushbox, 'pushbox', player, 'below'),
      ...boxes[player].hurtboxes.map((box) => drawBox(box, 'hurtbox', player, 'inside')),
      ...boxes[player].hitboxes.map((box) => drawBox(box, 'hitbox', player, 'above')),
      ...projectiles[player].map((box) => drawBox(box, 'hitbox', player, 'above')),
      ...(boxes[player].throw ? [drawBox(boxes[player].throw, 'throw', player, 'right')] : []),
    ];
  });
  drawn.push(...contacts.map(drawContact));
  return {
    elements: [...drawn.map(([rect]) => rect), ...drawn.map(([, label]) => label)],
    hitboxes:
      boxes[0].hitboxes.length +
      boxes[1].hitboxes.length +
      projectiles[0].length +
      projectiles[1].length,
  };
}

/**
 * One row per move in `sequence` (the scenario's move before any has started); the first row's
 * list is `combat-timeline`, later ones `combat-timeline-<row>`. `current` marks the last row.
 */
function drawTimelines(
  scenario: CombatScenario,
  sequence: readonly SequenceEntry[],
  current: number,
): HTMLElement[] {
  const rows: readonly SequenceEntry[] =
    sequence.length > 0
      ? sequence
      : [{ move: scenario.move, reason: null, cancelledAt: null, buffered: new Map() }];
  return rows.map((entry, row) => {
    const label = document.createElement('span');
    label.className = 'text-neutral-400';
    label.textContent = entry.move.id;
    const list = document.createElement('ol');
    list.dataset.testid = row === 0 ? 'combat-timeline' : `combat-timeline-${row}`;
    list.setAttribute('aria-label', `Move frames of ${entry.move.id}`);
    list.className = 'flex flex-wrap items-start gap-0.5';
    list.replaceChildren(...drawTimeline(entry, row === rows.length - 1 ? current : -1));
    const element = document.createElement('div');
    element.replaceChildren(label, list);
    return element;
  });
}

function drawTimeline(
  { move, cancelledAt, buffered }: SequenceEntry,
  current: number,
): HTMLLIElement[] {
  return Array.from({ length: moveFrames(move) }, (_, frame) => {
    const phase = movePhase(move, frame);
    const cell = document.createElement('li');
    cell.dataset.phase = phase;
    cell.className = 'w-6 rounded-sm py-0.5 text-center text-neutral-100';
    cell.style.backgroundColor = PHASE_COLORS[phase];
    cell.title = `frame ${frame}: ${phase}`;
    cell.textContent = phase.charAt(0).toUpperCase();
    if (frame === current) {
      cell.setAttribute('aria-current', 'step');
      cell.style.outline = '2px solid #ffffff';
      cell.textContent += '▲';
    }
    /** A second line of text under the phase letter, so no mark is shown by colour only. */
    const mark = (text: string, title: string) => {
      const line = document.createElement('span');
      line.className = 'block text-[10px] leading-tight';
      line.textContent = text;
      cell.append(line);
      cell.title += `; ${title}`;
    };
    const cancels = move.cancels.filter((cancel) => cancel.from <= frame && frame <= cancel.to);
    const conditions = [...new Set(cancels.map((cancel) => cancel.on))];
    if (conditions.length > 0) {
      cell.dataset.cancel = conditions.join(' ');
      const targets = cancels.map((cancel) => `${cancel.into} on ${cancel.on}`).join(', ');
      mark(conditions.map((on) => CANCEL_LABELS[on]).join(' '), `cancels into ${targets}`);
    }
    if (frame === cancelledAt) {
      cell.dataset.cancelled = 'true';
      mark('cxl', 'cancelled here');
    }
    const commands = buffered.get(frame);
    if (commands) {
      cell.dataset.buffered = commands.join(' ');
      mark('buf', `command ${commands.join(', ')} entered the buffer`);
    }
    return cell;
  });
}

/**
 * The row `combat-timeline-stun`, if any command was buffered while player 1 was not in a move:
 * one cell per command, showing the frame it was recognised on and the same `buf` mark.
 */
function drawStunBuffered(entries: readonly StunBuffered[]): HTMLElement[] {
  if (entries.length === 0) return [];
  const label = document.createElement('span');
  label.className = 'text-neutral-400';
  label.textContent = 'no move';
  const list = document.createElement('ol');
  list.dataset.testid = 'combat-timeline-stun';
  list.setAttribute('aria-label', 'Commands buffered while P1 was not in a move');
  list.className = 'flex flex-wrap items-start gap-0.5';
  list.replaceChildren(
    ...entries.map(({ frame, command, during }) => {
      const cell = document.createElement('li');
      cell.dataset.buffered = command;
      cell.className =
        'min-w-6 rounded-sm bg-neutral-700 px-0.5 py-0.5 text-center text-neutral-100';
      cell.title = `frame ${frame}: command ${command} entered the buffer during ${during}`;
      cell.textContent = String(frame);
      const line = document.createElement('span');
      line.className = 'block text-[10px] leading-tight';
      line.textContent = 'buf';
      cell.append(line);
      return cell;
    }),
  );
  const element = document.createElement('div');
  element.replaceChildren(label, list);
  return [element];
}
