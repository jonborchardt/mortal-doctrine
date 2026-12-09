import { SEED, SESSION_OPTIONS } from '@mortal-doctrine/match-view/testing';
import { mirrorEvent, mirrorFighter, mirrorFrame } from '@mortal-doctrine/movement/testing';
import {
  createInitialState,
  step,
  type InputProvider,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { expect, it } from 'vitest';
import { scriptedInputs } from '../src/labs/integration/session';

// The seeded script's blocks in these frames fall on 1471, 2371 and 3917 (`integration-soak`'s
// run); the first burst starts on 1692 and the guard cancel on 2376.
const FRAMES = 7800;

const swap = (player: 0 | 1): 0 | 1 => (player === 0 ? 1 : 0);

/**
 * `event` as the mirrored fight emits it: players swapped, sides and contact x mirrored. Contact
 * x mirrors to `W − x` only for an even intersection `l + r` (combat README, Hits); every contact
 * in this fight has one, so the exact rule is asserted.
 */
function mirrorOf(event: SimulationEvent, width: number): SimulationEvent {
  if (event.type === 'hit' || event.type === 'block') {
    return {
      ...event,
      attacker: swap(event.attacker),
      defender: swap(event.defender),
      contact: { x: width - event.contact.x, y: event.contact.y },
    };
  }
  if (event.type === 'combo' || event.type === 'combo-end' || event.type === 'throw') {
    return { ...event, attacker: swap(event.attacker), defender: swap(event.defender) };
  }
  return { ...mirrorEvent(event), player: swap(event.player) };
}

/** A tick's events in a canonical order: same-tick events of the two players may swap order. */
const sorted = (events: readonly SimulationEvent[]) =>
  events.map((event) => JSON.stringify(Object.fromEntries(Object.entries(event).sort()))).sort();

function run(inputs: InputProvider) {
  let state = createInitialState(SESSION_OPTIONS);
  const ticks: { state: SimulationState; events: readonly SimulationEvent[] }[] = [];
  for (let frame = 0; frame < FRAMES; frame++) {
    const result = step(state, inputs(frame));
    state = result.state;
    ticks.push(result);
  }
  return ticks;
}

// Two runs of 7,800 ticks with a deep comparison per tick: longer than Vitest's 5 s default on a
// loaded CI runner.
it(
  'a whole scripted fight with the move set mirrors exactly with the players swapped',
  { timeout: 120_000 },
  () => {
    const script = scriptedInputs(SEED);
    const mirrored: InputProvider = (frame) => {
      const [one, two] = script(frame);
      return [mirrorFrame(two), mirrorFrame(one)];
    };

    // The fixture's start positions are mirror images, so the same initial state is its own mirror
    // with the players swapped.
    const initial = createInitialState(SESSION_OPTIONS);
    const width = initial.arena.width;
    const [f0, f1] = initial.fighters;
    expect(initial.fighters).toEqual([mirrorFighter(f1, width), mirrorFighter(f0, width)]);

    const original = run(script);
    const mirror = run(mirrored);

    const types = new Set(original.flatMap(({ events }) => events.map(({ type }) => type)));
    for (const type of ['hit', 'block', 'combo'] as const) expect(types).toContain(type);

    original.forEach(({ state, events }, tick) => {
      const [p0, p1] = state.fighters;
      const [c0, c1] = state.combat;
      const other = mirror[tick]!;
      expect(other.state.fighters, `fighters after tick ${tick}`).toEqual([
        mirrorFighter(p1, width),
        mirrorFighter(p0, width),
      ]);
      expect(other.state.combat, `combat after tick ${tick}`).toEqual([c1, c0]);
      expect(sorted(other.events), `events of tick ${tick}`).toEqual(
        sorted(events.map((event) => mirrorOf(event, width))),
      );
    });
  },
);
