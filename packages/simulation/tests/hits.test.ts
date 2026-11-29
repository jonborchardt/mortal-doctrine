// Hits through `step`: the first hit tick at the overlap boundary, hit-once and multi-hit frame
// tables, whiffs, trade symmetry, event order, determinism, restore between two hits and the
// lab scenarios. The pure phase is tested in packages/combat/tests/hits.test.ts; what happens
// after a hit (hitstop, stun, pushback, air hits) is in tests/reactions.test.ts, and the tick
// numbers here include the fixture moves' hitstop and pushback.
import { combatBoxes, type HitEvent, type WorldBox } from '@mortal-doctrine/combat';
import {
  COMBAT_LAB_ARENA,
  COMBAT_SCENARIOS,
  combatBrawlScript,
  FIXTURE_COMBAT_DATA,
  FIXTURE_COMMANDS,
} from '@mortal-doctrine/combat/testing';
import { mirrorFighter } from '@mortal-doctrine/movement/testing';
import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  deserializeState,
  serializeState,
  step,
  type InitialStateOptions,
  type SimulationEvent,
  type SimulationState,
} from '../src/index';
import type { InputProvider } from '../src/runner';

const { A1, A2, A3 } = InputBit;

const OPTIONS = {
  commands: FIXTURE_COMMANDS,
  combat: [FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA],
} satisfies InitialStateOptions;
const WIDTH = 96_000;

interface Tick {
  readonly state: SimulationState;
  readonly events: readonly SimulationEvent[];
}

function trace(state: SimulationState, script: InputProvider, count: number): Tick[] {
  const ticks: Tick[] = [];
  for (let i = 0; i < count; i++) {
    const result = step(state, script(state.frame));
    state = result.state;
    ticks.push(result);
  }
  return ticks;
}

/** The default start with player 0 at `x0` and player 1 at `x1`, facing each other. */
function at(x0: number, x1: number): SimulationState {
  const initial = createInitialState(OPTIONS);
  const [p0, p1] = initial.fighters;
  return {
    ...initial,
    fighters: [
      { ...p0, x: x0 },
      { ...p1, x: x1 },
    ],
  };
}

const hits = (tick: Tick | undefined): HitEvent[] =>
  tick?.events.filter((event): event is HitEvent => event.type === 'hit') ?? [];
const health = (tick: Tick | undefined) => tick?.state.combat.map((fighter) => fighter.health);
/** Per tick: the damages of its `hit` events, joined (`''` for none). */
const hitTable = (ticks: readonly Tick[]) =>
  ticks.map((tick) =>
    hits(tick)
      .map((hit) => `P${hit.attacker + 1}:${hit.damage}`)
      .join(' '),
  );

const overlaps = (a: WorldBox, b: WorldBox) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
/** Does player 0 have an active hitbox overlapping a player 1 hurtbox in this state? */
const p0Overlaps = ({ combat, fighters }: SimulationState) => {
  const [own, other] = combatBoxes(combat, fighters);
  return own.hitboxes.some((hitbox) => other.hurtboxes.some((hurt) => overlaps(hitbox, hurt)));
};

const once =
  (inputs: FrameInputs, frame = 0): InputProvider =>
  (f) =>
    f === frame ? inputs : [0, 0];

describe('first hit at the overlap boundary', () => {
  // Jab from x 40000: hitbox x 43000..48000; player 1's hurtbox starts at x1 − 3000, so the
  // boxes touch at x1 = 51000. Command on frame 0: the hitbox is out after ticks 3 and 4.
  it.each([
    [50_999, 'overlap by 1', 3],
    [51_000, 'touch', null],
    [51_001, 'gap of 1', null],
  ])('player 1 at %i (%s): first hit on tick %s', (x1, _name, expected) => {
    const ticks = trace(at(40_000, x1), once([A1, 0]), 12);
    const first = ticks.findIndex((tick) => hits(tick).length > 0);
    expect(first === -1 ? null : first).toBe(expected);
    // The first hit is on the first tick whose resulting state has an overlap, never earlier.
    const firstOverlap = ticks.findIndex((tick) => p0Overlaps(tick.state));
    expect(first).toBe(firstOverlap);
    expect(health(ticks.at(-1))).toEqual([1000, expected === null ? 1000 : 950]);
  });
});

describe('hit once and multi-hit', () => {
  it('a jab overlapping on both active frames hits once and deals 50 once', () => {
    // Hit on tick 3 (move frame 3); the jab's hitstop holds that state on ticks 4, 5 and 6;
    // tick 7 is move frame 4, with player 1 pushed back 1000 and still inside the box.
    const ticks = trace(at(40_000, 48_000), once([A1, 0]), 12);
    expect(ticks.map((tick) => p0Overlaps(tick.state))).toEqual(
      [0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0].map(Boolean),
    );
    expect(hitTable(ticks)).toEqual(['', '', '', 'P1:50', '', '', '', '', '', '', '', '']);
    expect(ticks.map((tick) => tick.state.combat[1].health)).toEqual([
      1000, 1000, 1000, 950, 950, 950, 950, 950, 950, 950, 950, 950,
    ]);
    expect(ticks[7]?.state.combat[0].action).toEqual({
      kind: 'move',
      move: 'jab',
      frame: 4,
      connected: [0],
      blocked: [],
    });
  });

  it('two-hit hits on move frames 2 (group 0, 40) and 5 (group 1, 60)', () => {
    // Frame table, command on frame 0. Group 0's hitstop (2) holds move frame 2 on ticks 3 and
    // 4, group 1's (4) holds move frame 5 on ticks 8 to 11:
    // tick        0  1  2   3  4  5   6  7   8..11  12  13
    // move frame  0  1  2   2  2  3   4  5   5      6   7
    // phase       S  S  A   A  A  A   A  A   A      A   R
    // hitbox      -  -  g0  g0 g0 g0  -  g1  g1     g1  -
    // hit         -  -  40  -  -  -   -  60  -      -   -
    // Player 1 is pushed back 800 + 400 on ticks 5 and 6 and 1600 on tick 12, and stays inside
    // the boxes.
    const ticks = trace(at(40_000, 48_000), once([A3, 0]), 14);
    expect(hitTable(ticks)).toEqual([
      ...['', '', 'P1:40', '', '', '', '', 'P1:60'],
      ...['', '', '', '', '', ''],
    ]);
    expect(ticks.map((tick) => tick.state.combat[1].health)).toEqual([
      1000, 1000, 960, 960, 960, 960, 960, 900, 900, 900, 900, 900, 900, 900,
    ]);
    expect(ticks.map((tick) => p0Overlaps(tick.state))).toEqual(
      [0, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0].map(Boolean),
    );
    expect(hits(ticks[7])).toEqual([
      {
        type: 'hit',
        frame: 7,
        attacker: 0,
        defender: 1,
        move: 'two-hit',
        damage: 60,
        // Hitbox x 43000..49000, y 5000..8000 against the hurtbox of player 1 at x 49200
        // (after group 0's 1200 of pushback): x 46200..51200, y 0..12000.
        contact: { x: 47_600, y: 6500 },
      },
    ]);
  });
});

describe('whiffs', () => {
  it('the whiff scenarios never hit, and health stays at maxHealth throughout', () => {
    const whiffs = COMBAT_SCENARIOS.filter((s) => !/-(close|corner)$/.test(s.id));
    expect(whiffs).toHaveLength(6);
    for (const scenario of whiffs) {
      const lab = createInitialState({ ...OPTIONS, arena: COMBAT_LAB_ARENA });
      const ticks = trace(lab, scenario.inputs, scenario.start + 80);
      expect(ticks.flatMap(hits), scenario.id).toEqual([]);
      for (const tick of ticks) expect(health(tick)).toEqual([1000, 1000]);
    }
  });

  it('the lab walk-in scenarios connect on the documented frames', () => {
    // Two-hit's second hit comes 2 frozen ticks (group 0's hitstop) later than move frame 5
    // alone would put it.
    const expected: Record<string, string[]> = {
      'jab-close': ['33 P1:50'],
      'two-hit-close': ['32 P1:40', '37 P1:60'],
      'sweep-close': ['35 P1:70'],
      'jab-corner': ['83 P1:50'],
    };
    for (const [id, table] of Object.entries(expected)) {
      const scenario = COMBAT_SCENARIOS.find((s) => s.id === id);
      if (!scenario) throw new Error(`no scenario ${id}`);
      const lab = createInitialState({ ...OPTIONS, arena: COMBAT_LAB_ARENA });
      const ticks = trace(lab, scenario.inputs, 110);
      expect(
        ticks.flatMap((tick, frame) =>
          hits(tick).length ? [`${frame} ${hitTable([tick]).join('')}`] : [],
        ),
      ).toEqual(table);
    }
  });
});

describe('event order', () => {
  it('hit comes after command, move-start and movement events on the tick a move starts', () => {
    // Flick has no startup: its hitbox is out after the tick its command fires.
    const ticks = trace(at(40_000, 46_000), once([A2, 0], 2), 4);
    expect(ticks[2]?.events).toEqual([
      { type: 'command', frame: 2, player: 0, command: 'kick' },
      { type: 'move-start', frame: 2, player: 0, move: 'flick' },
      {
        type: 'hit',
        frame: 2,
        attacker: 0,
        defender: 1,
        move: 'flick',
        damage: 30,
        contact: { x: 44_500, y: 7000 },
      },
      { type: 'stun-start', frame: 2, player: 1, kind: 'hitstun' },
      { type: 'combo', frame: 2, attacker: 0, defender: 1, hits: 1, damage: 30 },
    ]);
    expect(Object.isFrozen(ticks[2]?.events)).toBe(true);
    expect(ticks[2]?.events.every((event) => Object.isFrozen(event))).toBe(true);
  });
});

describe('trade symmetry', () => {
  // Player 0 jabs on frame 0 (hits on tick 3), player 1 starts two-hit on frame 1 (group 0 on
  // tick 3): a trade on tick 3, which interrupts both moves, so two-hit's group 1 never comes
  // out. Every contact sum is even here, so the mirror of contact x is exactly WIDTH − x.
  const script: InputProvider = (f) => (f === 0 ? [A1, 0] : f === 1 ? [0, A3] : [0, 0]);
  /** Sides and roles swapped: positions mirrored and player inputs exchanged. */
  const swapped: InputProvider = (f) => {
    const [p0, p1] = script(f);
    return [p1, p0];
  };

  it('damages both on the same tick, player 0’s hit first', () => {
    const ticks = trace(at(40_000, 46_000), script, 12);
    expect(hitTable(ticks)).toEqual(['', '', '', 'P1:50 P2:40', '', '', '', '', '', '', '', '']);
    expect(hits(ticks[3]).map((hit) => [hit.attacker, hit.defender, hit.move])).toEqual([
      [0, 1, 'jab'],
      [1, 0, 'two-hit'],
    ]);
    expect(health(ticks[3])).toEqual([960, 950]);
    expect(health(ticks.at(-1))).toEqual([960, 950]);
    expect(ticks.at(-1)?.state.combat.map((fighter) => fighter.action.kind)).toEqual([
      'stun',
      'stun',
    ]);
  });

  it('the mirrored setup gives the mirrored result', () => {
    const ticks = trace(at(40_000, 46_000), script, 12);
    const mirrored = trace(at(WIDTH - 46_000, WIDTH - 40_000), swapped, 12);
    const mirrorHit = (hit: HitEvent): HitEvent => ({
      ...hit,
      attacker: hit.defender,
      defender: hit.attacker,
      contact: { x: WIDTH - hit.contact.x, y: hit.contact.y },
    });
    ticks.forEach((tick, i) => {
      const other = mirrored[i];
      const [f0, f1] = tick.state.fighters;
      const [c0, c1] = tick.state.combat;
      expect(other?.state.fighters, `tick ${i}`).toEqual([
        mirrorFighter(f1, WIDTH),
        mirrorFighter(f0, WIDTH),
      ]);
      expect(other?.state.combat).toEqual([c1, c0]);
      const expected = hits(tick)
        .map(mirrorHit)
        .sort((a, b) => a.attacker - b.attacker);
      expect(hits(other)).toEqual(expected);
    });
    expect(health(mirrored.at(-1))).toEqual([950, 960]);
  });
});

describe('hit determinism', () => {
  const FRAMES = 3600;

  it('two runs of the brawl script are byte-identical, with hits, trades and clamped health', () => {
    const a = trace(createInitialState(OPTIONS), combatBrawlScript, FRAMES);
    const b = trace(createInitialState(OPTIONS), combatBrawlScript, FRAMES);
    expect(a.map((t) => serializeState(t.state))).toEqual(b.map((t) => serializeState(t.state)));
    expect(JSON.stringify(a.flatMap((t) => t.events))).toBe(
      JSON.stringify(b.flatMap((t) => t.events)),
    );
    // Not vacuous: both hit, at least one trade, and health reached zero and stayed there while
    // hits kept registering.
    const all = a.flatMap(hits);
    expect(new Set(all.map((hit) => hit.attacker))).toEqual(new Set([0, 1]));
    expect(a.some((tick) => new Set(hits(tick).map((hit) => hit.attacker)).size === 2)).toBe(true);
    const zero = a.findIndex((tick) => tick.state.combat[1].health === 0);
    expect(zero).toBeGreaterThan(0);
    expect(a.slice(zero).every((tick) => tick.state.combat[1].health === 0)).toBe(true);
    expect(a.slice(zero + 1).some((tick) => hits(tick).some((hit) => hit.defender === 1))).toBe(
      true,
    );
    // Health only goes down, by exactly the damage while above zero.
    a.forEach((tick, i) => {
      const before = i === 0 ? [1000, 1000] : (health(a[i - 1]) ?? []);
      for (const player of [0, 1] as const) {
        const damage = hits(tick)
          .filter((hit) => hit.defender === player)
          .reduce((sum, hit) => sum + hit.damage, 0);
        expect(tick.state.combat[player].health).toBe(Math.max(0, (before[player] ?? 0) - damage));
      }
    });
  });

  it('restoring between two-hit’s two hits continues with the second hit only', () => {
    const uninterrupted = trace(at(40_000, 48_000), once([A3, 0]), 14);
    // After tick 5 (move frame 3, the hitstop over): group 0 has hit, group 1 has not.
    const middle = uninterrupted[5]?.state;
    if (!middle) throw new Error('no state');
    expect(middle.combat[0].action).toEqual({
      kind: 'move',
      move: 'two-hit',
      frame: 3,
      connected: [0],
      blocked: [],
    });
    const restored = deserializeState(serializeState(middle));
    expect(restored).toEqual(middle);
    const rest = trace(restored, once([A3, 0]), 8);
    expect(rest.flatMap(hits).map((hit) => [hit.frame, hit.damage])).toEqual([[7, 60]]);
    expect(rest.map((t) => serializeState(t.state))).toEqual(
      uninterrupted.slice(6).map((t) => serializeState(t.state)),
    );
    expect(rest.flatMap((t) => t.events)).toEqual(uninterrupted.slice(6).flatMap((t) => t.events));
  });

  it('rejects a serialized state with health above maxHealth or an unknown connected group', () => {
    const middle = trace(at(40_000, 48_000), once([A3, 0]), 4).at(-1)?.state;
    if (!middle) throw new Error('no state');
    const edited = (change: (json: { state: { combat: Record<string, unknown>[] } }) => void) => {
      const json = JSON.parse(serializeState(middle)) as {
        state: { combat: Record<string, unknown>[] };
      };
      change(json);
      return () => deserializeState(JSON.stringify(json));
    };
    expect(
      edited((json) => {
        if (json.state.combat[1]) json.state.combat[1].health = 1001;
      }),
    ).toThrow('state.combat.1.health');
    expect(
      edited((json) => {
        const fighter = json.state.combat[0];
        if (fighter) fighter.action = { ...(fighter.action as object), connected: [0, 7] };
      }),
    ).toThrow('state.combat.0.action.connected.1');
  });
});
