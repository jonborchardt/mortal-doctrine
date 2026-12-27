// The combat HUD: the view model's health, trail and combo rules on the scripted chain, its
// independence of how ticks are batched into draws, each player's resources, and the
// renderable's screen-space drawing and release; the names, timer, round markers and
// announcement (M4.04) and their contrast.
import { setResource } from '@mortal-doctrine/combat';
import {
  CHAIN_COMBAT_DATA,
  CHAIN_COMMANDS,
  COMBAT_LAB_ARENA,
  combatChainScript,
} from '@mortal-doctrine/combat/testing';
import type { RenderFrame, View } from '@mortal-doctrine/renderer';
import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  simulationStateSchema,
  step,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { Container, type Graphics, type Text } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  createHud,
  HUD_COMBO_LINGER_FRAMES as L,
  HUD_TRAIL_DRAIN_FRAMES as DRAIN,
  HUD_TRAIL_HOLD_FRAMES as H,
  hudStep,
  matchHud,
  type Hud,
  type HudView,
  type Tick,
} from '../src/index';
import { hudRowsBottom, SESSION_OPTIONS } from '../src/testing';

const INITIAL = createInitialState({
  commands: CHAIN_COMMANDS,
  combat: [CHAIN_COMBAT_DATA, CHAIN_COMBAT_DATA],
  arena: COMBAT_LAB_ARENA,
});

/** `count` ticks of `script` from the chain fixture, with the simulation's own event stamps. */
function run(script: (frame: number) => FrameInputs, count: number, initial = INITIAL): Tick[] {
  const ticks: Tick[] = [];
  let state = initial;
  for (let i = 0; i < count; i++) {
    const result = step(state, script(state.frame));
    ticks.push(result);
    ({ state } = result);
  }
  return ticks;
}

/**
 * Draws frame 0, then each frame in `draws` with the events of every tick since the previous
 * draw. Returns the view model by drawn frame.
 */
function feed(
  ticks: readonly Tick[],
  draws: readonly number[],
  initial = INITIAL,
): Map<number, HudView> {
  const views = new Map<number, HudView>();
  let { memory, view } = hudStep(undefined, initial, []);
  views.set(0, view);
  let drawn = 0;
  for (const frame of draws) {
    const batch = ticks.slice(drawn, frame);
    ({ memory, view } = hudStep(
      memory,
      batch.at(-1)!.state,
      batch.flatMap((tick) => tick.events),
    ));
    views.set(frame, view);
    drawn = frame;
  }
  return views;
}
const range = (from: number, to: number, by = 1) =>
  Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, i) => from + i * by);

// The chain (light, heavy, special: hits on ticks 33, 41 and 54 for 30 + 70 + 120, `combo-end`
// on tick 81), then nothing.
const CHAIN = run((frame) => (frame < 120 ? combatChainScript(frame) : [0, 0]), 200);
// The chain, then player 0 walks in again and its light (pressed on 92) hits on tick 95, while
// the trail drains; that one-hit combo ends on tick 111.
const SECOND_PRESS = 92;
const TWICE_SCRIPT = (frame: number): FrameInputs => {
  if (frame < 84) return combatChainScript(frame);
  return [frame < SECOND_PRESS ? InputBit.RIGHT : frame === SECOND_PRESS ? InputBit.A1 : 0, 0];
};
const TWICE = run(TWICE_SCRIPT, 200);
const names = (ticks: readonly Tick[]) =>
  ticks
    .flatMap((tick) => tick.events)
    .flatMap((event) =>
      event.type === 'hit' || event.type === 'block' || event.type === 'combo-end'
        ? [`${event.frame} ${event.type} ${event.damage}`]
        : [],
    );
const eventsOf = (ticks: readonly Tick[], from: number, to: number) =>
  ticks.slice(from, to).flatMap((tick) => tick.events);

describe('the fixtures', () => {
  it('carry the simulation event stamps the HUD rules are written against', () => {
    expect(names(CHAIN)).toEqual(['33 hit 30', '41 hit 70', '54 hit 120', '81 combo-end 220']);
    expect(names(TWICE)).toEqual([
      '33 hit 30',
      '41 hit 70',
      '54 hit 120',
      '81 combo-end 220',
      '95 hit 30',
      '111 combo-end 30',
    ]);
  });
});

describe('health and the trailing segment', () => {
  const views = feed(TWICE, range(1, 200));
  const p2 = (frame: number) => views.get(frame)![1];
  const stateAt = (frame: number): SimulationState => TWICE[frame - 1]!.state;

  it('at full health both fractions are 1, for both players', () => {
    for (const frame of range(0, 33)) {
      expect(views.get(frame)!.map(({ health, trail }) => [health, trail])).toEqual([
        [1, 1],
        [1, 1],
      ]);
    }
  });

  it('the health fraction is health / maxHealth on every frame', () => {
    for (const frame of range(1, 200)) {
      const { health, data } = stateAt(frame).combat[1];
      expect(p2(frame).health).toBe(health / data.maxHealth);
      expect(views.get(frame)![0]).toMatchObject({ health: 1, trail: 1 });
    }
    expect(p2(34).health).toBe(0.97);
    expect(p2(42).health).toBe(0.9);
    expect(p2(55).health).toBe(0.78);
    expect(p2(96).health).toBe(0.75);
  });

  it('holds at its value from before the hit for exactly H frames after the last hit, then drains', () => {
    // Hits on ticks 33, 41 and 54: each restarts the hold at the trail's value, still 1.
    for (const frame of range(34, 54 + H)) expect(p2(frame).trail).toBe(1);
    // 1 / 60 of max health per frame from the frame after the hold.
    for (const frame of range(54 + H + 1, 95)) {
      expect(p2(frame).trail).toBe(1 - (frame - 54 - H) / DRAIN);
    }
    expect(p2(85).trail).toBeCloseTo(1 - 1 / 60, 12);
  });

  it('a second hit during the drain restarts the hold at the current trail value, with no jump up', () => {
    // Tick 95 hits while the trail is at 1 - 11 / 60, above the health (0.78).
    const held = 1 - (95 - 54 - H) / DRAIN;
    expect(p2(95).trail).toBe(held);
    expect(held).toBeGreaterThan(0.78);
    for (const frame of range(96, 95 + H)) expect(p2(frame).trail).toBe(held);
    // Then down to the new health fraction, 0.75, four frames later, and it stays there.
    for (const frame of range(95 + H + 1, 95 + H + 3)) {
      expect(p2(frame).trail).toBe(held - (frame - 95 - H) / DRAIN);
    }
    for (const frame of range(95 + H + 4, 200)) expect(p2(frame).trail).toBe(0.75);
    // Never up, and never below the health.
    for (const frame of range(1, 200)) {
      expect(p2(frame).trail).toBeLessThanOrEqual(p2(frame - 1).trail);
      expect(p2(frame).trail).toBeGreaterThanOrEqual(p2(frame).health);
    }
  });

  it('without the second hit the trail reaches the health fraction and stops', () => {
    const chain = feed(CHAIN, range(1, 200));
    // 0.22 of the bar at 1 / 60 per frame: 14 frames after the hold.
    expect(chain.get(54 + H + 13)![1].trail).toBeGreaterThan(0.78);
    for (const frame of range(54 + H + 14, 200)) expect(chain.get(frame)![1].trail).toBe(0.78);
  });
});

describe('the combo readout', () => {
  const views = feed(CHAIN, range(1, 200));
  const combo = (frame: number) => views.get(frame)![0].combo;

  it('shows nothing before the first hit', () => {
    for (const frame of range(0, 33)) expect(combo(frame)).toBeNull();
  });

  it('shows the live combo of the attacker while the simulation has one', () => {
    // The hit on tick 33 is in the snapshot of frame 34; the combo ends on tick 81.
    for (const frame of range(34, 81)) {
      const live = CHAIN[frame - 1]!.state.combat[0].combo!;
      expect(combo(frame)).toEqual({ hits: live.hits, damage: live.damage });
    }
    expect(combo(34)).toEqual({ hits: 1, damage: 30 });
    expect(combo(42)).toEqual({ hits: 2, damage: 100 });
    expect(combo(55)).toEqual({ hits: 3, damage: 220 });
  });

  it('after combo-end at frame e shows its totals for e + 1 .. e + L, then nothing', () => {
    const e = 81;
    for (const frame of range(e + 1, e + L)) {
      expect(CHAIN[frame - 1]!.state.combat[0].combo).toBeNull();
      expect(combo(frame)).toEqual({ hits: 3, damage: 220 });
    }
    for (const frame of range(e + L + 1, 200)) expect(combo(frame)).toBeNull();
    // The defender never had a combo.
    for (const frame of range(0, 200)) expect(views.get(frame)![1].combo).toBeNull();
  });

  it('a new live combo replaces a lingering readout', () => {
    const twice = feed(TWICE, range(1, 200));
    expect(twice.get(95)![0].combo).toEqual({ hits: 3, damage: 220 });
    expect(twice.get(96)![0].combo).toEqual({ hits: 1, damage: 30 });
    expect(twice.get(111 + L)![0].combo).toEqual({ hits: 1, damage: 30 });
    expect(twice.get(111 + L + 1)![0].combo).toBeNull();
  });
});

describe('batching ticks into draws', () => {
  const each = feed(TWICE, range(1, 200));
  it.each([
    ['fixed batches of 3 ticks', range(3, 198, 3)],
    // 30..90 holds the whole chain: its first hit (33) and its combo-end (81).
    ['a batch in which a combo starts and ends', [10, 30, 90, 91, 200]],
    // 60..180 crosses the end of both holds and drains (84, 98, 125, 129) and of both lingers.
    ['a batch across the end of the hold, the drain and the linger', [60, 180, 200]],
    ['batches from inside the drain to after the second hit', [90, 100, 126, 128, 172]],
    ['one draw of everything', [200]],
  ])('%s: shows what one tick per draw shows', (_name, draws) => {
    const batched = feed(TWICE, draws);
    expect([...batched.keys()]).toEqual([0, ...draws]);
    for (const [frame, view] of batched) expect(view, `frame ${frame}`).toEqual(each.get(frame));
  });

  it('the same frame again changes nothing; an earlier frame resets the memory', () => {
    const at = (frame: number) => TWICE[frame - 1]!.state;
    const fresh = hudStep(undefined, INITIAL, []);
    const drawn = hudStep(fresh.memory, at(70), eventsOf(TWICE, 0, 70));
    expect(drawn.view).toEqual([
      { health: 1, trail: 1, combo: { hits: 3, damage: 220 }, resources: [], state: [] },
      { health: 0.78, trail: 1, combo: null, resources: [], state: [] },
    ]);
    // Redrawn, even with the events passed again: the same memory object and the same view.
    const again = hudStep(drawn.memory, at(70), eventsOf(TWICE, 0, 70));
    expect(again.memory).toBe(drawn.memory);
    expect(again.view).toEqual(drawn.view);

    // An earlier frame is a new timeline: trail = health, no linger, as from no memory at all.
    const later = hudStep(drawn.memory, at(100), eventsOf(TWICE, 70, 100));
    expect(later.view[1].trail).toBeGreaterThan(later.view[1].health);
    expect(later.view[0].combo).not.toBeNull();
    const reset = hudStep(later.memory, INITIAL, []);
    expect(reset).toEqual(fresh);
    expect(reset.view).toEqual([
      { health: 1, trail: 1, combo: null, resources: [], state: [] },
      { health: 1, trail: 1, combo: null, resources: [], state: [] },
    ]);
    // A new timeline first drawn after its first ticks shows what an uninterrupted feed shows.
    const replayed = hudStep(later.memory, at(60), eventsOf(TWICE, 0, 60));
    expect(replayed.view).toEqual(each.get(60));
    expect(hudStep(replayed.memory, at(100), eventsOf(TWICE, 60, 100)).view).toEqual(each.get(100));
  });

  it('the memory is plain data and the view model module imports nothing from pixi.js', () => {
    const { memory } = hudStep(undefined, TWICE[119]!.state, eventsOf(TWICE, 0, 120));
    expect(JSON.parse(JSON.stringify(memory))).toEqual(memory);
    const { readFileSync } = (
      globalThis as unknown as {
        process: {
          getBuiltinModule(id: 'node:fs'): {
            readFileSync(this: void, path: URL, encoding: 'utf8'): string;
          };
        };
      }
    ).process.getBuiltinModule('node:fs');
    const source = readFileSync(new URL('../src/hud-model.ts', import.meta.url), 'utf8');
    expect(source).not.toContain('pixi.js');
  });
});

describe('a refill (refillOnComboEnd): health rises when the combo on the player ends', () => {
  const REFILL = { ...CHAIN_COMBAT_DATA, refillOnComboEnd: true };
  const START = createInitialState({
    commands: CHAIN_COMMANDS,
    combat: [REFILL, REFILL],
    arena: COMBAT_LAB_ARENA,
  });
  // `TWICE` with refills: the same events, health back at full after ticks 81 and 111.
  const ticks = run(TWICE_SCRIPT, 200, START);
  const each = feed(ticks, range(1, 200), START);

  it('shows health 1 with the trail on it after the combo-end tick, and the next hit from full', () => {
    expect(names(ticks)).toEqual(names(TWICE));
    expect(each.get(81)![1]).toMatchObject({ health: 0.78, trail: 1 });
    expect(each.get(82)![1]).toMatchObject({ health: 1, trail: 1 });
    // The second combo's hit (tick 95): the trail holds at the full bar, not at the old drain.
    expect(each.get(96)![1]).toMatchObject({ health: 0.97, trail: 1 });
    expect(each.get(112)![1]).toMatchObject({ health: 1, trail: 1 });
    for (const [frame, view] of each)
      for (const { health, trail } of view) {
        expect(trail, `frame ${frame}`).toBeGreaterThanOrEqual(health);
        expect(trail, `frame ${frame}`).toBeLessThanOrEqual(1);
      }
  });

  it.each([
    ['fixed batches of 3 ticks', range(3, 198, 3)],
    ['a batch holding the whole chain and its refill', [10, 30, 90, 91, 200]],
    // 60..100 holds the refill (81) and the next hit (95) on the refilled bar.
    ['a batch with a refill and then a new hit', [60, 100, 105, 200]],
    ['a batch with a refill, a hit and its refill', [60, 180, 200]],
    ['one draw of everything', [200]],
  ])('%s: shows what one tick per draw shows', (_name, draws) => {
    for (const [frame, view] of feed(ticks, draws, START))
      expect(view, `frame ${frame}`).toEqual(each.get(frame));
  });
});

/**
 * The placeholder match (meter 0 of 100, focus 1 of 3 each) with player 1 at 50 meter and player
 * 2 at 3 focus.
 */
const WITH_RESOURCES = ((initial: SimulationState): SimulationState => ({
  ...initial,
  combat: setResource(setResource(initial.combat, 0, 'meter', 50), 1, 'focus', 3),
}))(createInitialState(SESSION_OPTIONS));

describe('resources', () => {
  it("shows each player's resources from the snapshot: id, amount and max in data order", () => {
    const { view } = hudStep(undefined, WITH_RESOURCES, []);
    expect(view.map(({ resources }) => resources)).toEqual([
      [
        { id: 'meter', amount: 50, max: 100 },
        { id: 'focus', amount: 1, max: 3 },
      ],
      [
        { id: 'meter', amount: 0, max: 100 },
        { id: 'focus', amount: 3, max: 3 },
      ],
    ]);
    // A player whose data declares none shows none.
    expect(hudStep(undefined, INITIAL, []).view.map(({ resources }) => resources)).toEqual([
      [],
      [],
    ]);
  });

  it('follows the snapshot on every draw, like health', () => {
    const first = hudStep(undefined, createInitialState(SESSION_OPTIONS), []);
    const later = hudStep(first.memory, { ...WITH_RESOURCES, frame: 5 }, []);
    expect(first.view[0].resources[0]).toEqual({ id: 'meter', amount: 0, max: 100 });
    expect(later.view[0].resources[0]).toEqual({ id: 'meter', amount: 50, max: 100 });
  });
});

/** The placeholder match with player 1's named state set: `marked` 1, `streak` 2, `stance` fury. */
function withState(left: number): SimulationState {
  const initial = createInitialState(SESSION_OPTIONS);
  return simulationStateSchema.parse({
    ...initial,
    combat: [
      {
        ...initial.combat[0],
        state: { marked: 1, streak: 2, stance: 1 },
        stateTimers: { stance: left },
      },
      initial.combat[1],
    ],
  });
}

describe('named state (#599)', () => {
  it("shows each player's named state from the snapshot, in data order", () => {
    const { view } = hudStep(undefined, withState(37), []);
    expect(view.map(({ state }) => state)).toEqual([
      [
        { id: 'marked', kind: 'counter', value: 1, min: 0, max: 1 },
        { id: 'streak', kind: 'counter', value: 2, min: 0, max: 3 },
        { id: 'stance', kind: 'mode', value: 'fury', framesLeft: 37 },
      ],
      [
        { id: 'marked', kind: 'counter', value: 0, min: 0, max: 1 },
        { id: 'streak', kind: 'counter', value: 0, min: 0, max: 3 },
        // At its default: no `framesLeft` key at all.
        { id: 'stance', kind: 'mode', value: 'neutral' },
      ],
    ]);
    expect(Object.keys(view[1].state[2]!)).toEqual(['id', 'kind', 'value']);
    // A player whose data declares none shows none.
    expect(hudStep(undefined, INITIAL, []).view.map(({ state }) => state)).toEqual([[], []]);
  });

  it('is a function of the drawn snapshot: equal after a round trip, with no memory', () => {
    const state = withState(37);
    const restored = simulationStateSchema.parse(JSON.parse(JSON.stringify(state)));
    const first = hudStep(undefined, state, []);
    expect(hudStep(undefined, restored, []).view.map((player) => player.state)).toEqual(
      first.view.map((player) => player.state),
    );
    // The next draw shows the next snapshot's values, whatever was drawn before.
    const later = hudStep(first.memory, { ...withState(36), frame: 5 }, []);
    expect(later.view[0].state[2]).toEqual({
      id: 'stance',
      kind: 'mode',
      value: 'fury',
      framesLeft: 36,
    });
  });

  it('reads a state id such as constructor as an own key only', () => {
    // Two timed modes: `constructor` at its default (no timer) and `other` away from it, so
    // `stateTimers` exists and holds only `other`.
    const data = {
      ...CHAIN_COMBAT_DATA,
      state: [
        { kind: 'mode', id: 'constructor', values: ['idle', 'built'], frames: 9 },
        { kind: 'mode', id: 'other', values: ['off', 'on'], frames: 9 },
      ],
    } as const;
    const initial = createInitialState({ commands: CHAIN_COMMANDS, combat: [data, data] });
    const [p1, p2] = initial.combat;
    const state = simulationStateSchema.parse({
      ...initial,
      combat: [{ ...p1, state: { ...p1.state, other: 1 }, stateTimers: { other: 4 } }, p2],
    });
    expect(hudStep(undefined, state, []).view[0].state).toEqual([
      { id: 'constructor', kind: 'mode', value: 'idle' },
      { id: 'other', kind: 'mode', value: 'on', framesLeft: 4 },
    ]);
    // Even a snapshot whose own values are missing reads 0, never `Object.prototype`.
    const bare = { ...state, combat: [{ ...state.combat[0], state: {} }, p2] } as SimulationState;
    expect(hudStep(undefined, bare, []).view[0].state[0]).toEqual({
      id: 'constructor',
      kind: 'mode',
      value: 'idle',
    });
  });
});

describe('createHud', () => {
  const VIEW: View = { scale: 2, originX: 100, originY: 500 };
  /** The drawn frame `frame` with the events of the ticks since frame `from`. */
  const frameAt = (frame: number, view: View, from = 0): RenderFrame => ({
    state: frame === 0 ? INITIAL : TWICE[frame - 1]!.state,
    previous: undefined,
    alpha: 0,
    events: eventsOf(TWICE, from, frame),
    view,
  });
  const parts = (hud: Hud) => {
    const [bars, ...texts] = hud.container.children as [Graphics, Text, Text];
    return { bars, texts };
  };
  /** Everything the HUD drew: each bar rectangle `[x, y, width, height]` and each text. */
  const drawn = (hud: Hud) => {
    const { bars, texts } = parts(hud);
    return {
      rects: bars.context.instructions.flatMap((instruction) =>
        (
          instruction.data as { path: { instructions: { action: string; data: number[] }[] } }
        ).path.instructions
          .filter(({ action }) => action === 'rect')
          .map(({ data }) => [instruction.action, 'rect', ...data.slice(0, 4)]),
      ),
      texts: texts.map(({ text, visible, x, y, anchor }) => ({
        text,
        visible,
        x,
        y,
        anchor: anchor.x,
      })),
      origin: [hud.container.x, hud.container.y, hud.container.scale.x, bars.x, bars.y],
    };
  };

  it('is on the overlay layer and exposes the view model it drew', () => {
    const hud = createHud(960);
    expect(hud.layer).toBe('overlay');
    expect(hud.view).toBeUndefined();
    hud.update(frameAt(0, VIEW));
    expect(hud.view).toEqual(hudStep(undefined, INITIAL, []).view);
    // Mid-combo on frame 60: the bars and player 1's readout.
    hud.update(frameAt(60, VIEW));
    expect(hud.view).toEqual([
      { health: 1, trail: 1, combo: { hits: 3, damage: 220 }, resources: [], state: [] },
      { health: 0.78, trail: 1, combo: null, resources: [], state: [] },
    ]);
    expect(drawn(hud)).toEqual({
      rects: [
        // Player 1, full: back, trail, health, frame.
        ['fill', 'rect', 60, 20, 400, 18],
        ['fill', 'rect', 60, 20, 400, 18],
        ['fill', 'rect', 60, 20, 400, 18],
        ['stroke', 'rect', 60, 20, 400, 18],
        // Player 2: the health fill is 0.78 of the bar, from its outer (right) edge.
        ['fill', 'rect', 500, 20, 400, 18],
        ['fill', 'rect', 500, 20, 400, 18],
        ['fill', 'rect', 900 - 312, 20, 312, 18],
        ['stroke', 'rect', 500, 20, 400, 18],
      ],
      texts: [
        { text: 'P1 · 3 hits · 220 damage', visible: true, x: 60, y: 48, anchor: 0 },
        { text: '', visible: false, x: 900, y: 48, anchor: 1 },
      ],
      origin: [0, 0, 1, 0, 0],
    });
    // The readout follows the view model through the batches of a 3-tick feed, to its end.
    for (const frame of range(63, 198, 3)) {
      hud.update(frameAt(frame, VIEW, frame - 3));
      expect(parts(hud).texts[0].visible, `frame ${frame}`).toBe(hud.view![0].combo !== null);
    }
    expect(parts(hud).texts[0].visible).toBe(false);
    hud.destroy();
  });

  it('labels each readout with its attacker: a singular hit, and player 2 on the right', () => {
    const hud = createHud(960);
    // One hit in, on frame 36.
    const one = frameAt(36, VIEW);
    hud.update(one);
    expect(parts(hud).texts[0].text).toBe('P1 · 1 hit · 30 damage');
    // The same fight with the players' combat slices swapped: the combo is player 2's.
    const { state } = frameAt(60, VIEW);
    const combat = [state.combat[1], state.combat[0]] as const;
    hud.update({ ...one, state: { ...state, combat }, events: [] });
    expect(drawn(hud).texts).toEqual([
      { text: 'P1 · 1 hit · 30 damage', visible: false, x: 60, y: 48, anchor: 0 },
      { text: 'P2 · 3 hits · 220 damage', visible: true, x: 900, y: 48, anchor: 1 },
    ]);
    hud.destroy();
  });

  it('is in screen space: pan and zoom change nothing it draws', () => {
    const results = [VIEW, { scale: 0.75, originX: -300, originY: 610 }].map((view) => {
      const hud = createHud(960);
      hud.update(frameAt(0, view));
      // In the drain, with the lingering readout: every part of the HUD is drawn.
      hud.update(frameAt(90, view));
      const result = drawn(hud);
      hud.destroy();
      return result;
    });
    expect(results[0]!.rects).toHaveLength(8);
    expect(results[0]!.texts[0]).toMatchObject({ text: 'P1 · 3 hits · 220 damage', visible: true });
    expect(results[1]).toEqual(results[0]);
  });

  it("draws each resource as an outlined, labelled bar under its player's health bar", () => {
    const hud = createHud(960);
    hud.update({ state: WITH_RESOURCES, previous: undefined, alpha: 0, events: [], view: VIEW });
    const { rects, texts } = drawn(hud);
    // The health bars' 4 rectangles each, then per resource its back, its fill and its outline
    // (the frame colour, so an empty track still shows), half as long (200), 6 high, in rows 44
    // and 56, from the outer end; then the placeholder's named state (#599): the pips of
    // `marked` (1) and `streak` (3), each a fill and an outline, in rows 68 and 80.
    const pip = (x: number, y: number) => [
      ['fill', 'rect', x, y, 6, 6],
      ['stroke', 'rect', x, y, 6, 6],
    ];
    expect(rects).toEqual([
      ...rects.slice(0, 4),
      ['fill', 'rect', 60, 44, 200, 6],
      ['fill', 'rect', 60, 44, 100, 6],
      ['stroke', 'rect', 60, 44, 200, 6],
      ['fill', 'rect', 60, 56, 200, 6],
      ['fill', 'rect', 60, 56, 200 * (1 / 3), 6],
      ['stroke', 'rect', 60, 56, 200, 6],
      ...pip(60, 68),
      ...pip(60, 80),
      ...pip(69, 80),
      ...pip(78, 80),
      ...rects.slice(18, 22),
      ['fill', 'rect', 700, 44, 200, 6],
      ['fill', 'rect', 900, 44, 0, 6],
      ['stroke', 'rect', 700, 44, 200, 6],
      ['fill', 'rect', 700, 56, 200, 6],
      ['fill', 'rect', 700, 56, 200, 6],
      ['stroke', 'rect', 700, 56, 200, 6],
      ...pip(894, 68),
      ...pip(894, 80),
      ...pip(885, 80),
      ...pip(876, 80),
    ]);
    expect(rects).toHaveLength(36);
    // The two combo readouts sit five rows lower (two resources, three named states); each
    // bar's id is written beside its inner end (player 1's to the right of 260, player 2's to
    // the left of 700), centred on its row; the named-state texts follow each player's labels.
    expect(texts).toEqual([
      { text: '', visible: false, x: 60, y: 108, anchor: 0 },
      { text: '', visible: false, x: 900, y: 108, anchor: 1 },
      { text: 'meter', visible: true, x: 266, y: 47, anchor: 0 },
      { text: 'focus', visible: true, x: 266, y: 59, anchor: 0 },
      { text: 'marked', visible: true, x: 72, y: 71, anchor: 0 },
      { text: 'streak', visible: true, x: 90, y: 83, anchor: 0 },
      { text: 'stance neutral', visible: true, x: 60, y: 95, anchor: 0 },
      { text: 'meter', visible: true, x: 694, y: 47, anchor: 1 },
      { text: 'focus', visible: true, x: 694, y: 59, anchor: 1 },
      { text: 'marked', visible: true, x: 888, y: 71, anchor: 1 },
      { text: 'streak', visible: true, x: 870, y: 83, anchor: 1 },
      { text: 'stance neutral', visible: true, x: 900, y: 95, anchor: 1 },
    ]);
    // Drawn again without resources or named state: the labels hide, the readouts move back up.
    hud.update({ state: INITIAL, previous: undefined, alpha: 0, events: [], view: VIEW });
    expect(drawn(hud).texts.map(({ visible, y }) => [visible, y])).toEqual([
      [false, 48],
      [false, 48],
      [false, 47],
      [false, 59],
      [false, 71],
      [false, 83],
      [false, 95],
      [false, 47],
      [false, 59],
      [false, 71],
      [false, 83],
      [false, 95],
    ]);
    // Every label is a child of the container, so destroy releases them too.
    const children = [...hud.container.children];
    expect(children).toHaveLength(13);
    hud.destroy();
    expect(children.every((child) => child.destroyed)).toBe(true);
  });

  const labelled = (hud: Hud, label: string) =>
    hud.container.children.find((child) => child.label === label) as Text | undefined;
  const stateTexts = (hud: Hud, player: 1 | 2) =>
    [0, 1, 2].map((index) => {
      const text = labelled(hud, `state-p${player}-${index}`);
      return text && [text.text, text.visible];
    });
  const still = (state: SimulationState): RenderFrame => ({
    state,
    previous: undefined,
    alpha: 0,
    events: [],
    view: VIEW,
  });

  it('writes each named state under the resources: pips, a mode name, whole seconds left', () => {
    const hud = createHud(960);
    hud.update(still(withState(90)));
    expect(stateTexts(hud, 1)).toEqual([
      ['marked', true],
      ['streak', true],
      ['stance fury 2', true],
    ]);
    expect(stateTexts(hud, 2)).toEqual([
      ['marked', true],
      ['streak', true],
      ['stance neutral', true],
    ]);
    // Lit pips are filled like health, unlit like the bar's back: player 1 has `marked` 1 of 1
    // and `streak` 2 of 3 lit, player 2 none.
    const fills = (hud.container.children[0] as Graphics).context.instructions.flatMap(
      (instruction) => {
        const { style, path } = instruction.data as {
          style: { color: number };
          path: { instructions: { action: string; data: number[] }[] };
        };
        const rect = path.instructions.find(({ action }) => action === 'rect');
        return instruction.action === 'fill' && rect?.data[2] === 6
          ? [[rect.data[0], rect.data[1], style.color]]
          : [];
      },
    );
    expect(fills).toEqual([
      [60, 68, 0xe8c547],
      [60, 80, 0xe8c547],
      [69, 80, 0xe8c547],
      [78, 80, 0x1c1a22],
      [894, 68, 0x1c1a22],
      [894, 80, 0x1c1a22],
      [885, 80, 0x1c1a22],
      [876, 80, 0x1c1a22],
    ]);
    // Whole seconds, rounded up: 61 frames is 2, 60 is 1, 1 is 1.
    for (const [left, text] of [
      [61, 'stance fury 2'],
      [60, 'stance fury 1'],
      [1, 'stance fury 1'],
    ] as const) {
      hud.update(still({ ...withState(left), frame: 100 - left }));
      expect(labelled(hud, 'state-p1-2')?.text).toBe(text);
    }
    // The combo readout sits one row lower per resource and per named state.
    expect(labelled(hud, 'combo-p1')?.y).toBe(48 + (2 + 3) * 12);
    // Drawn again with a snapshot without named state: hidden, and the readout is back up.
    hud.update(still(INITIAL));
    expect(stateTexts(hud, 1).map((text) => text?.[1])).toEqual([false, false, false]);
    expect(stateTexts(hud, 2).map((text) => text?.[1])).toEqual([false, false, false]);
    expect(labelled(hud, 'combo-p1')?.y).toBe(48);
    const children = [...hud.container.children];
    hud.destroy();
    expect(children.every((child) => child.destroyed)).toBe(true);
  });

  it('writes a counter whose range exceeds 10 as text, with no pips', () => {
    const data = {
      ...CHAIN_COMBAT_DATA,
      state: [
        { kind: 'counter', id: 'wide', min: 0, max: 2_000_000_000, start: 7 },
        { kind: 'counter', id: 'ten', min: -4, max: 6, start: -1 },
      ],
    } as const;
    const hud = createHud(960);
    hud.update(still(createInitialState({ commands: CHAIN_COMMANDS, combat: [data, data] })));
    expect(stateTexts(hud, 1)).toEqual([['wide 7/2000000000', true], ['ten', true], undefined]);
    // The health bars' 8 rectangles, and per player the ten pips of `ten` only (a fill and an
    // outline each); `value - min` = 3 are lit.
    const { rects } = drawn(hud);
    expect(rects).toHaveLength(8 + 2 * 10 * 2);
    expect(labelled(hud, 'state-p1-0')).toMatchObject({ x: 60, y: 47 });
    expect(labelled(hud, 'state-p1-1')).toMatchObject({ x: 60 + 10 * 9 - 3 + 6, y: 59 });
    hud.destroy();
  });

  it('destroy() destroys every Pixi object it created; again is a no-op', () => {
    const hud = createHud(960);
    hud.update(frameAt(60, VIEW));
    const { container } = hud;
    const { bars, texts } = parts(hud);
    expect(container.children).toHaveLength(3);
    hud.destroy();
    expect([container, bars, ...texts].map((object) => object.destroyed)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    hud.destroy();
    hud.update(frameAt(61, VIEW, 60));
    expect(container.destroyed).toBe(true);
  });

  it('unregistering as the renderer does (off its layer, then destroy()) destroys it', () => {
    // `ArenaRenderer.register` adds the container to the layer; its unregister and its destroy
    // remove it and call `destroy()` once. The renderer itself needs WebGL (the e2e suite).
    const layer = new Container({ label: 'overlay' });
    const hud = createHud(960);
    layer.addChild(hud.container);
    hud.update(frameAt(60, VIEW));
    const objects = [hud.container, ...hud.container.children];
    hud.container.removeFromParent();
    hud.destroy();
    expect(layer.children).toEqual([]);
    expect(objects.map((object) => object.destroyed)).toEqual([true, true, true, true]);
    layer.destroy({ children: true });
  });
});

describe('createHud: names and the match (M4.04)', () => {
  const VIEW: View = { scale: 1, originX: 0, originY: 500 };
  const RULES = { roundsToWin: 2, introFrames: 30, roundEndFrames: 60, timerFrames: 5940 };
  const MATCH = createInitialState({
    commands: CHAIN_COMMANDS,
    combat: [CHAIN_COMBAT_DATA, CHAIN_COMBAT_DATA],
    arena: COMBAT_LAB_ARENA,
    match: RULES,
  });
  /** `MATCH` in the second half of round 1's end, won by player 1, with 3721 frames left. */
  const WON = simulationStateSchema.parse({
    ...MATCH,
    frame: 500,
    match: {
      ...MATCH.match,
      phase: 'round-end',
      elapsed: 40,
      wins: [1, 0],
      timer: 3721,
      roundWinner: 0,
    },
  });
  const drawFrame = (state: SimulationState): RenderFrame => ({
    state,
    previous: undefined,
    alpha: 0,
    events: [],
    view: VIEW,
  });
  const text = (hud: Hud, label: string) =>
    hud.container.children.find((child) => child.label === label) as Text | undefined;
  /** The markers: each circle `[x, y, radius, fill colour]` the HUD's graphics drew. */
  const circles = (hud: Hud) =>
    (hud.container.children[0] as Graphics).context.instructions.flatMap((instruction) =>
      instruction.action !== 'fill'
        ? []
        : (
            instruction.data as {
              style: { color: number };
              path: { instructions: { action: string; data: number[] }[] };
            }
          ).path.instructions
            .filter(({ action }) => action === 'circle')
            .map(({ data }) => [...data.slice(0, 3), instruction.data.style.color]),
    );
  /** The timer's and the announcement's plates: each filled rectangle the plate graphics drew. */
  const plates = (hud: Hud) =>
    (text(hud, 'match-plates') as unknown as Graphics).context.instructions.map((instruction) => {
      const { style, path } = instruction.data as {
        style: { color: number; alpha: number };
        path: { instructions: { action: string; data: number[] }[] };
      };
      const [x, y, w, h] = path.instructions.find(({ action }) => action === 'rect')!.data as [
        number,
        number,
        number,
        number,
      ];
      return { action: instruction.action, color: style.color, alpha: style.alpha, x, y, w, h };
    });
  const HEALTH = 0xe8c547;
  const BACK = 0x1c1a22;

  it('draws each name above its bar, the timer between the bars and the announcement', () => {
    const hud = createHud(960, ['Mannequin', 'Tailed']);
    hud.update(drawFrame(MATCH));
    expect(hud.match).toEqual(matchHud(MATCH));
    const placed = (label: string) => {
      const found = text(hud, label)!;
      return {
        text: found.text,
        visible: found.visible,
        x: found.x,
        y: found.y,
        anchor: [found.anchor.x, found.anchor.y],
      };
    };
    expect(placed('name-p1')).toEqual({
      text: 'Mannequin',
      visible: true,
      x: 60,
      y: 2,
      anchor: [0, 0],
    });
    expect(placed('name-p2')).toEqual({
      text: 'Tailed',
      visible: true,
      x: 900,
      y: 2,
      anchor: [1, 0],
    });
    // Centred in the 40 px gap between the bars (460..500), on the bars' middle line.
    expect(placed('timer')).toEqual({
      text: '99',
      visible: true,
      x: 480,
      y: 29,
      anchor: [0.5, 0.5],
    });
    expect(placed('announcement')).toEqual({
      text: 'Round 1',
      visible: true,
      x: 480,
      y: 104,
      anchor: [0.5, 0.5],
    });
    hud.destroy();
  });

  it('draws roundsToWin markers per player from the inner bar ends outward, the won ones lit', () => {
    const hud = createHud(960);
    hud.update(drawFrame(MATCH));
    expect(circles(hud)).toEqual([
      [454, 48, 5, BACK],
      [440, 48, 5, BACK],
      [506, 48, 5, BACK],
      [520, 48, 5, BACK],
    ]);
    hud.update(drawFrame(WON));
    expect(hud.match).toEqual({
      timer: '63',
      markers: [
        [true, false],
        [false, false],
      ],
      announcement: 'P1 wins',
    });
    expect(circles(hud)).toEqual([
      [454, 48, 5, HEALTH],
      [440, 48, 5, BACK],
      [506, 48, 5, BACK],
      [520, 48, 5, BACK],
    ]);
    expect(text(hud, 'timer')?.text).toBe('63');
    expect(text(hud, 'announcement')?.text).toBe('P1 wins');
    hud.destroy();
  });

  it('hides the announcement when there is none, and draws nothing of a match in free play', () => {
    const hud = createHud(960);
    const quiet = simulationStateSchema.parse({
      ...MATCH,
      match: { ...MATCH.match, phase: 'fight', elapsed: 200 },
    });
    hud.update(drawFrame(quiet));
    expect(text(hud, 'announcement')?.visible).toBe(false);
    expect(text(hud, 'timer')?.visible).toBe(true);
    hud.destroy();

    const free = createHud(960);
    free.update(drawFrame(INITIAL));
    expect(free.match).toEqual({ timer: null, markers: [[], []], announcement: null });
    expect(circles(free)).toEqual([]);
    // The bars and the two combo readouts, as before M4.04: no name, timer or announcement.
    expect(free.container.children).toHaveLength(3);
    free.destroy();
  });

  it('writes names, the timer and the announcement at least 4.5:1 against their casing and plate', () => {
    const hud = createHud(960, ['Mannequin', 'Tailed']);
    hud.update(drawFrame(MATCH));
    // WCAG 2.x contrast, as the overlay test measures its casing.
    const luminance = (colour: string) => {
      const [r, g, b] = [1, 3, 5].map((at) => {
        const channel = parseInt(colour.slice(at, at + 2), 16) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contrast = (a: string, b: string) => {
      const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
      return (high! + 0.05) / (low! + 0.05);
    };
    for (const label of ['name-p1', 'name-p2', 'timer', 'announcement']) {
      const { style } = text(hud, label)!;
      const fill = style.fill as string;
      const casing = (style.stroke as { color: string }).color;
      expect([fill, casing], label).toEqual(['#f2efe6', '#1c1a22']);
      expect(contrast(fill, casing), label).toBeGreaterThanOrEqual(4.5);
    }
    // The timer and the announcement sit on a dark plate covering their bounds; the fill reads
    // at least 4.5:1 against the plate even composited over white (an arena's light fixture).
    const drawn = plates(hud);
    expect(drawn).toHaveLength(2);
    ['timer', 'announcement'].forEach((label, index) => {
      const shown = text(hud, label)!;
      const plate = drawn[index]!;
      expect([plate.action, plate.color, plate.alpha], label).toEqual(['fill', BACK, 0.9]);
      // Centred on the text and wider than a 0.6 em monospace advance per character.
      expect([plate.x + plate.w / 2, plate.y + plate.h / 2], label).toEqual([shown.x, shown.y]);
      expect(plate.w, label).toBeGreaterThan(shown.text.length * shown.style.fontSize * 0.6);
      expect(plate.h, label).toBeGreaterThan(shown.style.fontSize);
      const overWhite = `#${[0x1c, 0x1a, 0x22]
        .map((channel) =>
          Math.round(channel * plate.alpha + 255 * (1 - plate.alpha))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')}`;
      const fill = shown.style.fill as string;
      expect(contrast(fill, '#1c1a22'), label).toBeGreaterThanOrEqual(4.5);
      expect(contrast(fill, overWhite), label).toBeGreaterThanOrEqual(4.5);
    });
    hud.destroy();
  });

  it("sizes the plates to the text as it changes, and drops a hidden text's plate", () => {
    const hud = createHud(960);
    const widths = (state: SimulationState) => {
      hud.update(drawFrame(state));
      return plates(hud).map((plate) => plate.w);
    };
    const [, roundOne] = widths(MATCH);
    const [, won] = widths(WON);
    // 'Round 1' and 'P1 wins' are both seven characters; 'Fight' is shorter.
    expect(won).toBe(roundOne);
    const fight = simulationStateSchema.parse({
      ...MATCH,
      match: { ...MATCH.match, phase: 'fight', elapsed: 0 },
    });
    const [, shorter] = widths(fight);
    expect(shorter).toBeLessThan(roundOne!);
    const quiet = simulationStateSchema.parse({
      ...MATCH,
      match: { ...MATCH.match, phase: 'fight', elapsed: 200 },
    });
    expect(widths(quiet)).toHaveLength(1);
    hud.destroy();
  });

  it('keeps a two-digit timer plate at least 4 px inside the inner end of each bar', () => {
    const hud = createHud(960);
    hud.update(drawFrame(MATCH));
    expect(text(hud, 'timer')?.text).toBe('99');
    // The bars' inner ends are at 460 and 500.
    const timer = text(hud, 'timer')!;
    const plate = plates(hud).find(({ y, h }) => y <= timer.y && timer.y <= y + h);
    expect(plate!.x).toBeGreaterThanOrEqual(464);
    expect(plate!.x + plate!.w).toBeLessThanOrEqual(496);
    hud.destroy();
  });

  it('hides the combo readouts while an announcement shows, and shows them again after it', () => {
    const hud = createHud(960);
    // Player 1's three-hit combo (frame 60 of the chain) under the round-end announcement, and
    // the same combo as player 2's.
    const { combat } = TWICE[59]!.state;
    const swapped = [combat[1], combat[0]] as const;
    hud.update(drawFrame({ ...WON, combat }));
    expect(hud.match?.announcement).toBe('P1 wins');
    expect(hud.view![0].combo).toEqual({ hits: 3, damage: 220 });
    expect(text(hud, 'combo-p1')?.visible).toBe(false);
    hud.update(drawFrame({ ...WON, frame: 501, combat: swapped }));
    expect(hud.view![1].combo).toEqual({ hits: 3, damage: 220 });
    expect(text(hud, 'combo-p2')?.visible).toBe(false);
    // The announcement gone and the combo still showing: the readout is back, worded as usual.
    const quiet = simulationStateSchema.parse({
      ...MATCH,
      frame: 502,
      match: { ...MATCH.match, phase: 'fight', elapsed: 200 },
    });
    hud.update(drawFrame({ ...quiet, combat }));
    expect(hud.match?.announcement).toBeNull();
    expect(text(hud, 'combo-p1')).toMatchObject({
      text: 'P1 · 3 hits · 220 damage',
      visible: true,
      y: 48,
    });
    expect(text(hud, 'combo-p2')?.visible).toBe(false);
    hud.destroy();
  });

  it('destroy() destroys the names, the timer, the announcement and its plates too', () => {
    const hud = createHud(960, ['A', 'B']);
    hud.update(drawFrame(WON));
    const children = [...hud.container.children];
    expect(children.map((child) => child.label)).toEqual([
      'health-bars',
      'combo-p1',
      'combo-p2',
      'name-p1',
      'name-p2',
      'match-plates',
      'timer',
      'announcement',
    ]);
    hud.destroy();
    expect(children.every((child) => child.destroyed)).toBe(true);
  });
});

describe('hudRowsBottom', () => {
  it('ends the rows under the bars at y 80 for three rows (the Dervish), 12 px a row from 44', () => {
    expect(hudRowsBottom(3)).toBe(80);
    expect(hudRowsBottom(0)).toBe(44);
  });
});
