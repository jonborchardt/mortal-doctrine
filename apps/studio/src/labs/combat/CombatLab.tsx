import { useEffect, useRef, useState } from 'react';
import {
  combatBoxes,
  moveFrames,
  movePhase,
  type BlockEvent,
  type HitEvent,
  type WorldBox,
} from '@mortal-doctrine/combat';
import {
  COMBAT_LAB_ARENA,
  COMBAT_SCENARIOS,
  FIXTURE_COMBAT_DATA,
  FIXTURE_COMMANDS,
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

const PLAYERS = [0, 1] as const;
const SVG_NS = 'http://www.w3.org/2000/svg';
// View in world units, y up: ground at 0, room above for a jumping fighter's boxes.
const VIEW_WIDTH = COMBAT_LAB_ARENA.width / SUBUNITS_PER_UNIT;
const VIEW_HEIGHT = 320;
const VIEW_BELOW = 24;

type BoxKind = 'pushbox' | 'hurtbox' | 'hitbox';
// Each kind has its own colour, dash pattern and text label, so it is not told by colour only.
// All three measure at least 7:1 against the view background, which is also the labels' halo.
const BOX_STYLES: Record<BoxKind, { label: string; color: string; dash?: string; fill: string }> = {
  pushbox: { label: 'push', color: '#b8b0c8', dash: '4 3', fill: '0' },
  hurtbox: { label: 'hurt', color: '#5aa9ff', fill: '0.18' },
  hitbox: { label: 'hit', color: '#ff7a66', dash: '1.5 1.5', fill: '0.45' },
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
  exchange: { attacker: 0 | 1; free: [number | null, number | null] } | null;
}

const DEFAULT_SCENARIO = COMBAT_SCENARIOS[0] as CombatScenario;

export function CombatLab() {
  const rootRef = useRef<HTMLElement>(null);
  const boxesRef = useRef<SVGGElement>(null);
  const timelineRef = useRef<HTMLOListElement>(null);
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
      runner: createRunner(),
      scenario: DEFAULT_SCENARIO,
      guard: 'none',
      loads: 0,
      contacts: [],
      exchange: null,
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
        guardedInputs(session),
      );
      if (ticks > 0) keepEvents(session, events);
      last = now;
      const { state } = runner;
      if (state.frame !== shownFrame || session.loads !== shownLoads) {
        shownFrame = state.frame;
        shownLoads = session.loads;
        const { action } = state.combat[0];
        const current =
          action.kind === 'move' && action.move === scenario.move.id ? action.frame : -1;
        write('frame', String(state.frame));
        write('move', action.kind === 'move' ? action.move : 'neutral');
        write('move-frame', action.kind === 'move' ? String(action.frame) : '-');
        write('phase', current < 0 ? 'neutral' : movePhase(scenario.move, current));
        write('p1-health', healthText(state, 0));
        write('p2-health', healthText(state, 1));
        write('hit', contactsText(session.contacts, 'hit'));
        write('block', contactsText(session.contacts, 'block'));
        write('p2-stun', stunText(state, 1));
        write('hitstop', String(state.combat[0].hitstop));
        write('advantage', advantageText(session));
        const boxes = drawBoxes(state, session.contacts);
        write('hitboxes', String(boxes.hitboxes));
        boxLayer.replaceChildren(...boxes.elements);
        timeline.replaceChildren(...drawTimeline(scenario, current));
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
    session.runner = createRunner();
    session.contacts = [];
    session.exchange = null;
    session.loads += 1;
  };
  const togglePause = () =>
    control(({ runner }) => {
      if (runner.paused) runner.resume();
      else runner.pause();
    });
  const stepTick = () =>
    control((session) => {
      keepEvents(session, session.runner.stepOnce(guardedInputs(session)));
    });
  const chooseScenario = (id: string) =>
    control((session) => {
      session.scenario = COMBAT_SCENARIOS.find((s) => s.id === id) ?? DEFAULT_SCENARIO;
      load(session);
    });
  const chooseGuard = (value: Guard) =>
    control((session) => {
      session.guard = value;
      load(session);
    });

  const buttonClass =
    'rounded bg-neutral-800 px-3 py-1 text-sm hover:bg-neutral-700 disabled:opacity-40';
  const scenario = COMBAT_SCENARIOS.find((s) => s.id === scenarioId) ?? DEFAULT_SCENARIO;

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
            {COMBAT_SCENARIOS.map((s) => (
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
      <dl
        id="combat-readouts"
        role="group"
        aria-label="Player 1 action"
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
          <dd className="text-neutral-100" data-testid="combat-hitboxes" data-readout="hitboxes" />
        </div>
      </dl>
      <dl
        id="combat-health"
        role="group"
        aria-label="Health and hits"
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
          <dt>Last hit</dt>
          <dd className="text-neutral-100" data-testid="combat-hit" data-readout="hit" />
        </div>
        <div className="flex gap-2">
          <dt>Last block</dt>
          <dd className="text-neutral-100" data-testid="combat-block" data-readout="block" />
        </div>
      </dl>
      <dl
        id="combat-reaction"
        role="group"
        aria-label="Hit reaction"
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
      <section aria-label="Phase timeline" className="font-mono text-xs">
        <h2 className="mb-1 text-sm text-neutral-400">
          Phase timeline of {scenario.move.id}: one cell per move frame (S startup, A active, R
          recovery); the current frame is outlined and marked ▲
        </h2>
        <ol ref={timelineRef} data-testid="combat-timeline" className="flex flex-wrap gap-0.5" />
      </section>
      <svg
        data-testid="combat-view"
        role="img"
        aria-label="Both fighters' pushboxes, hurtboxes and hitboxes"
        aria-describedby="combat-readouts combat-health combat-reaction"
        className="w-full max-w-[720px] rounded"
        style={{ backgroundColor: VIEW_BACKGROUND }}
        viewBox={`0 ${-VIEW_HEIGHT} ${VIEW_WIDTH} ${VIEW_HEIGHT + VIEW_BELOW}`}
      >
        <line x1={0} y1={0} x2={VIEW_WIDTH} y2={0} stroke="#8a8398" strokeWidth={1} />
        <g ref={boxesRef} fontFamily="monospace" fontSize={7} />
      </svg>
      <p className="text-sm text-neutral-400">
        Player 1 plays the selected fixture move through production <code>step</code>. Boxes come
        from <code>combatBoxes</code> (hurt, hit) and <code>pushboxOf</code> (push), drawn in world
        units ({SUBUNITS_PER_UNIT} sub-units; y up, ground 0) in a {COMBAT_LAB_ARENA.width} sub-unit
        arena. Player 2 stands still; with P2 guard <code>stand</code> it holds back (right) and
        with <code>crouch</code> down-back on every tick. When a hit registers, its contact point is
        marked with a cross labelled HIT and the Last hit readout names its frame; a blocked hit is
        labelled BLOCK with its chip damage and named by Last block. Both stay until the next hit or
        block. P2 stun shows the stun state and the frames it has left, Hitstop left the frozen
        ticks still to come, and Frame advantage the measured result of the latest hit or block: the
        frame the defender could act again minus the frame the attacker could (shown once both have
        happened).
      </p>
    </section>
  );
}

/** A fresh, paused session at frame 0 with the fixture commands and moves for both fighters. */
function createRunner(): SimulationRunner {
  const runner = createSimulationRunner({
    commands: FIXTURE_COMMANDS,
    combat: [FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA],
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
  labelAt: 'above' | 'inside' | 'below',
): [rect: SVGElement, label: SVGElement] {
  const style = BOX_STYLES[kind];
  const x = box.x / SUBUNITS_PER_UNIT;
  const top = -(box.y + box.height) / SUBUNITS_PER_UNIT;
  const rect = svg('rect', {
    'data-kind': kind,
    'data-player': player + 1,
    x,
    y: top,
    width: box.width / SUBUNITS_PER_UNIT,
    height: box.height / SUBUNITS_PER_UNIT,
    fill: style.color,
    'fill-opacity': style.fill,
    stroke: style.color,
    'stroke-width': 1,
    ...(style.dash ? { 'stroke-dasharray': style.dash } : {}),
  });
  const label = svg('text', {
    x: labelAt === 'inside' ? x + 2 : x,
    y: { above: top - 2, inside: top + 8, below: -box.y / SUBUNITS_PER_UNIT + 8 }[labelAt],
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

const isContact = (event: SimulationEvent): event is Contact =>
  event.type === 'hit' || event.type === 'block';

/**
 * Keeps every `hit` and `block` of a batch of ticks (Play may run several per animation frame),
 * if any, and measures the frame advantage: each hit or block starts a new exchange, and the
 * first `move-end` (not interrupted) or `stun-end` of each fighter after it is the frame that
 * fighter can act again.
 */
function keepEvents(session: Session, events: readonly SimulationEvent[]): void {
  const contacts = events.filter(isContact);
  if (contacts.length) session.contacts = contacts;
  for (const event of events) {
    if (isContact(event)) {
      session.exchange = { attacker: event.attacker, free: [null, null] };
    } else if (
      session.exchange &&
      (event.type === 'stun-end' || (event.type === 'move-end' && event.reason !== 'interrupted'))
    ) {
      session.exchange.free[event.player] ??= event.frame;
    }
  }
}

function stunText(state: SimulationState, player: 0 | 1): string {
  const { action } = state.combat[player];
  if (action.kind !== 'stun') return 'none';
  return action.stun === 'air' ? 'air' : `${action.stun} ${action.frames}`;
}

/** Defender's first free frame minus the attacker's, signed; `-` until both are known. */
function advantageText({ exchange }: Session): string {
  if (!exchange) return '-';
  const attackerFree = exchange.free[exchange.attacker];
  const defenderFree = exchange.free[exchange.attacker === 0 ? 1 : 0];
  if (attackerFree === null || defenderFree === null) return '-';
  const advantage = defenderFree - attackerFree;
  return advantage > 0 ? `+${advantage}` : String(advantage);
}

function healthText(state: SimulationState, player: 0 | 1): string {
  const fighter = state.combat[player];
  return `${fighter.health} / ${fighter.data.maxHealth}`;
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

/** Every box's rectangle, then every label on top, and the number of active hitboxes. */
function drawBoxes(
  state: SimulationState,
  contacts: readonly Contact[],
): { elements: SVGElement[]; hitboxes: number } {
  const boxes = combatBoxes(state.combat, state.fighters);
  const drawn = PLAYERS.flatMap((player) => {
    const fighter = state.fighters[player];
    const { width, height } = pushboxOf(fighter);
    const pushbox = { x: fighter.x - width / 2, y: fighter.y, width, height };
    return [
      // Pushbox label under the box, hurtbox label inside its own top edge, hitbox label above:
      // a hitbox stacked on a hurtbox then leaves both labels clear of the other rectangle.
      drawBox(pushbox, 'pushbox', player, 'below'),
      ...boxes[player].hurtboxes.map((box) => drawBox(box, 'hurtbox', player, 'inside')),
      ...boxes[player].hitboxes.map((box) => drawBox(box, 'hitbox', player, 'above')),
    ];
  });
  drawn.push(...contacts.map(drawContact));
  return {
    elements: [...drawn.map(([rect]) => rect), ...drawn.map(([, label]) => label)],
    hitboxes: boxes[0].hitboxes.length + boxes[1].hitboxes.length,
  };
}

function drawTimeline(scenario: CombatScenario, current: number): HTMLLIElement[] {
  return Array.from({ length: moveFrames(scenario.move) }, (_, frame) => {
    const phase = movePhase(scenario.move, frame);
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
    return cell;
  });
}
