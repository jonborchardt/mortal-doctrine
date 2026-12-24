import { SEED } from '@mortal-doctrine/match-view/testing';
import { mirrorEvent, mirrorFighter, mirrorFrame } from '@mortal-doctrine/movement/testing';
import {
  createInitialState,
  step,
  type InputProvider,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { expect, it } from 'vitest';
import { SESSION } from '../src/labs/fighters';
import { scriptedInputs } from '../src/labs/integration/session';

// The seeded script's blocks in these frames fall on 389 and 5801 (`integration-soak`'s run); the
// first burst starts on 1789, the guard cancel on 5220 (out of a throw tech's blockstun), and
// fireballs spawn on 92, 3222 (player 1's, which leaves the arena), 3475 and 7395.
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
  if (event.type === 'projectile-spawn') {
    return { ...event, player: swap(event.player), x: width - event.x };
  }
  if (!('player' in event)) throw new Error('free play has no match event');
  return { ...mirrorEvent(event), player: swap(event.player) };
}

/**
 * A fighter's combat entry as the mirrored fight has it: its projectiles mirrored like a
 * fighter.
 */
function mirrorCombat(fighter: SimulationState['combat'][number], width: number) {
  if (!fighter.projectiles) return fighter;
  const projectiles = fighter.projectiles.map((projectile) => ({
    ...projectile,
    x: width - projectile.x,
    vx: 0 - projectile.vx,
    facing: projectile.facing === 1 ? (-1 as const) : (1 as const),
  }));
  return { ...fighter, projectiles };
}

/** A tick's events in a canonical order: same-tick events of the two players may swap order. */
const sorted = (events: readonly SimulationEvent[]) =>
  events.map((event) => JSON.stringify(Object.fromEntries(Object.entries(event).sort()))).sort();

function run(inputs: InputProvider) {
  let state = createInitialState(SESSION);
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
    const initial = createInitialState(SESSION);
    const width = initial.arena.width;
    const [f0, f1] = initial.fighters;
    expect(initial.fighters).toEqual([mirrorFighter(f1, width), mirrorFighter(f0, width)]);

    const original = run(script);
    const mirror = run(mirrored);

    const types = new Set(original.flatMap(({ events }) => events.map(({ type }) => type)));
    for (const type of ['hit', 'block', 'combo'] as const) expect(types).toContain(type);
    // Through the character definition (ticket 0549): a named-state change and the mannequin's
    // conditional `fury-jab` happen in this window, so the mirror equalities below cover them.
    expect(types).toContain('state-change');
    expect(
      original.some(({ events }) =>
        events.some((event) => event.type === 'move-start' && event.move === 'fury-jab'),
      ),
    ).toBe(true);

    original.forEach(({ state, events }, tick) => {
      const [p0, p1] = state.fighters;
      const [c0, c1] = state.combat;
      const other = mirror[tick]!;
      expect(other.state.fighters, `fighters after tick ${tick}`).toEqual([
        mirrorFighter(p1, width),
        mirrorFighter(p0, width),
      ]);
      expect(other.state.combat, `combat after tick ${tick}`).toEqual([
        mirrorCombat(c1, width),
        mirrorCombat(c0, width),
      ]);
      expect(sorted(other.events), `events of tick ${tick}`).toEqual(
        sorted(events.map((event) => mirrorOf(event, width))),
      );
    });
  },
);
