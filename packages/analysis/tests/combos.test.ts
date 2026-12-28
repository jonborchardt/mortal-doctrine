// The combo explorer over fixtures whose routes can be enumerated by hand: the routes and their
// damage against a hand-written list, every reported route played again, the start rules, the
// loop check, real inputs, the same report on every run and a search stopped on its budget.
import { createReplayPlayer, hashState } from '@mortal-doctrine/replay';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  step,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  comboFlags,
  COMBO_PROGRESS_STEPS,
  comboMarkdown,
  combos,
  playRoute,
  routeFrames,
  routeReplay,
  type ComboFighter,
  type ComboOptions,
  type ComboReport,
  type ComboRoute,
  type Situation,
} from '../src/index';
import {
  COMBO_FIGHTER,
  COMBO_FIGHTER_TWO_AIR_HITS,
  COMBO_START,
  comboSession,
  LOOP_FIGHTER,
  RISE_FIGHTER,
} from './fixture';

const { RIGHT, DOWN, A2, A3 } = InputBit;

// The fixture's arithmetic (`tests/fixture.ts`): with a move's button on tick 0 it hits on tick
// `startup` and its fighter acts again on tick `startup + active + recovery`; a defender hit on
// tick b with hitstun H acts again on tick b + H + 1. No hit has hitstop or pushback.
// - `jab` (3 / 2 / 6, hitstun 10) hits on tick 3, the attacker is free on tick 11 and the defender
//   on tick 14: a link must hit by tick 13, startup 2 at most, and no move has a hitbox that fast.
//   Its cancels on hit: `kick` (60) and `smash` (150, 25 `meter`).
// - On a counter-hit its hitstun is 20, the defender free on tick 24: `jab` (hits on 14), `kick`
//   (15) and `launcher` (15) link. A linked `jab` hits a defender in hitstun (no counter): free on
//   tick 25, the attacker on 22, so nothing links after it, and it cancels into `kick` again.
// - `launcher` (50) launches; it cancels into `jab`, the one air hit of `maxAirHits` 1, after
//   which `jab`'s cancel into `kick` is taken but `kick` does not hit: the juggle limit cuts the
//   route. With `maxAirHits` 2 the `kick` hits.
// - `kick` (4 / 2 / 10, hitstun 12): free on 16, the defender on 17: no link, no free cancel.
// - `smash` costs 25 `meter`; `kick`'s cancel into it costs 25 more. `wave` has no hitbox.

const fighter = (character: string): ComboFighter => ({
  character,
  start: COMBO_START,
  starts: [{ label: 'default', setup: {} }],
});
const OPTIONS = {
  attacker: fighter('fixture'),
  defender: fighter('fixture'),
  session: comboSession(COMBO_FIGHTER),
} satisfies ComboOptions;

const MIDSCREEN: Omit<Situation, 'starter' | 'hit'> = {
  named: 'default',
  meter: 0,
  position: 'midscreen',
  stance: 'standing',
};
const resultOf = (report: ComboReport, situation: Partial<Situation>) => {
  const wanted = { ...MIDSCREEN, ...situation };
  const result = report.situations.find(({ situation: own }) =>
    Object.entries(wanted).every(([key, value]) => own[key as keyof Situation] === value),
  );
  if (!result) throw new Error(`no situation ${JSON.stringify(wanted)}`);
  return result;
};
const routes = (report: ComboReport, situation: Partial<Situation>) =>
  (resultOf(report, situation).search?.routes ?? []).map(
    ({ moves, damage }) => [moves.join(' '), damage] as const,
  );

/** Player 0's hits of the combo begun on tick `first`, up to its `combo-end`. */
function comboHits(events: readonly SimulationEvent[], first: number) {
  const hits: (SimulationEvent & { type: 'hit' })[] = [];
  for (const event of events) {
    if (event.frame < first) continue;
    if (event.type === 'combo-end' && event.attacker === 0) break;
    if (event.type === 'hit' && event.attacker === 0) hits.push(event);
  }
  return hits;
}

const decode = (text: string): InputFrame[] =>
  text.split(' ').flatMap((token) => {
    const [frame, count = '1'] = token.split('x');
    return Array<InputFrame>(Number(count)).fill(Number(frame));
  });

/** The route's frames played from the session's initial state up to and including tick `last`. */
function playTo(route: ComboRoute, last: number): SimulationState {
  const [attacker, defender] = [decode(route.inputs[0]), decode(route.inputs[1])];
  let state = createInitialState(OPTIONS.session());
  for (let tick = 0; tick <= last; tick++) {
    state = step(state, [attacker[tick] ?? 0, defender[tick] ?? 0]).state;
  }
  return state;
}

/** Every starter of the fixture from no `meter`, every route of each situation. */
const REPORT = combos({ ...OPTIONS, meter: 0, top: 20 });

describe('the combo explorer on the fixture', { timeout: 60_000 }, () => {
  const report = REPORT;

  it('finds exactly the hand-computed routes and their damage', () => {
    expect(routes(report, { starter: 'jab', hit: 'hit' })).toEqual([
      ['jab kick', 100],
      ['jab', 40],
    ]);
    // The links exist only on the counter-hit.
    expect(routes(report, { starter: 'jab', hit: 'counter' })).toEqual([
      ['jab jab kick', 140],
      ['jab launcher jab', 130],
      ['jab kick', 100],
      ['jab launcher', 90],
      ['jab jab', 80],
      ['jab', 40],
    ]);
    expect(routes(report, { starter: 'kick', hit: 'hit' })).toEqual([['kick', 60]]);
    // `launcher jab kick` is cut by the juggle limit ...
    expect(routes(report, { starter: 'launcher', hit: 'hit' })).toEqual([
      ['launcher jab', 90],
      ['launcher', 50],
    ]);
    // ... and found with one more air hit.
    const two = combos({
      ...OPTIONS,
      session: comboSession(COMBO_FIGHTER_TWO_AIR_HITS),
      starters: ['launcher'],
      meter: 0,
      top: 20,
    });
    expect(routes(two, { starter: 'launcher', hit: 'hit' })).toEqual([
      ['launcher jab kick', 150],
      ['launcher jab', 90],
      ['launcher', 50],
    ]);
  });

  it('builds each start by its rule and lists a starter that does not connect', () => {
    const start = (situation: Partial<Situation>) => {
      const result = resultOf(report, { starter: 'jab', hit: 'hit', ...situation });
      const route = result.search!.routes[0]!;
      // Played again to the first `hit`, from the route's own frames.
      const at = playTo(route, result.search!.start.tick);
      return { ...result.search!.start, defender: at.fighters[1], arena: at.arena.width };
    };
    const cornered = start({ position: 'cornered' });
    expect(cornered.cornered).toBe(true);
    expect(cornered.defender.x + 3500).toBe(cornered.arena);
    expect(start({}).cornered).toBe(false);
    const crouching = start({ stance: 'crouching' });
    expect([crouching.crouching, crouching.defender.crouching]).toEqual([true, true]);
    const airborne = start({ stance: 'airborne' });
    expect([airborne.airborne, airborne.defender.grounded]).toEqual([true, false]);
    const counter = start({ hit: 'counter' });
    expect(counter).toMatchObject({ counter: true, counterMove: 'kick' });
    expect(
      playRoute(OPTIONS, resultOf(report, { starter: 'jab', hit: 'counter' }).search!.routes[0]!)
        .events,
    ).toContainEqual(
      expect.objectContaining({ type: 'hit', attacker: 0, frame: counter.tick, counter: true }),
    );
    expect(resultOf(report, { starter: 'wave', hit: 'hit' })).toMatchObject({
      unbuilt: 'has no hitbox, projectile or throw',
      search: null,
    });
    expect(resultOf(report, { starter: 'smash', hit: 'hit' })).toMatchObject({
      unbuilt: 'does not start from its start inputs',
      search: null,
    });
    // The fixture has no crouching move to be counter-hit in.
    expect(resultOf(report, { starter: 'jab', stance: 'crouching', hit: 'counter' }).unbuilt).toBe(
      'the defender has no crouching move to be counter-hit in',
    );
    const markdown = comboMarkdown(report);
    for (const line of [
      '## Start rules',
      '- **Spacing.** The attacker holds forward until the gap stops shrinking (point blank)',
      '- **Cornered.** Before that, the defender holds back until its x stops changing.',
      '- **Crouching.** The defender holds down until the tick of the first `hit`.',
      '- **Airborne.** The defender neutral-jumps (up for one tick)',
      "- **Counter-hit.** The defender starts its move of the situation's stance with the longest startup",
      '## Thresholds',
      "- Health-bar route: over 50% of the defender's health spending no meter, or over 70% spending any",
      '- Possible loop: a route comes back to a state equal apart from health and the combo counter',
      "- Meter never worth it: starting with meter, no route spending it beats the meterless best by more than 10% of the defender's health",
      "- One starter: among situations equal but for the starter, one starter's best route deals more than 2 times every other's",
      '## Known limits',
      '- No walking, dashing or jumping between hits',
      '- The defender does nothing',
      '- Against one defender at a time',
      '- `wave` · default · 0 meter · midscreen · standing · hit: has no hitbox, projectile or throw.',
    ]) {
      expect(markdown).toContain(line);
    }
  });

  it('replays every reported route to its hits, damage and final hash', () => {
    const crafted = combos({ ...OPTIONS, meter: 50, top: 20 });
    const kinds = { replay: 0, crafted: 0 };
    for (const [run, kind] of [
      [report, 'replay'],
      [crafted, 'crafted'],
    ] as const) {
      for (const { search } of run.situations) {
        for (const route of search
          ? [...search.routes, ...(search.meterless ? [search.meterless] : [])]
          : []) {
          // Every meter-0 default-state route is a replay; with 50 meter, crafted.
          expect(route.kind).toBe(kind);
          kinds[kind]++;
          const { state, events } = playRoute(OPTIONS, route);
          const hits = comboHits(events, search!.start.tick);
          expect(hits.map(({ move }) => move)).toHaveLength(route.hits);
          expect(hits.reduce((sum, { damage }) => sum + damage, 0)).toBe(route.damage);
          expect(hashState(state)).toBe(route.hash);
          if (kind === 'replay') {
            const player = createReplayPlayer(routeReplay(OPTIONS, route));
            player.seek(player.length);
            expect(player.desync).toBeNull();
            expect(hashState(player.state)).toBe(route.hash);
          }
        }
      }
    }
    expect(kinds.replay).toBeGreaterThan(0);
    expect(kinds.crafted).toBeGreaterThan(0);
    expect(() =>
      routeReplay(
        OPTIONS,
        resultOf(crafted, { starter: 'jab', meter: 50, hit: 'hit' }).search!.routes[0]!,
      ),
    ).toThrow();
  });

  it('gives the same report on every run, and says when a search stops on its budget', () => {
    const again = combos({ ...OPTIONS, meter: 0, top: 20 });
    expect(again).toEqual(report);
    expect(comboMarkdown(again)).toBe(comboMarkdown(report));
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
    expect(
      report.situations.every(
        ({ search }) => !search || (!search.stopped.budget && !search.stopped.depth),
      ),
    ).toBe(true);
    const short = combos({ ...OPTIONS, starters: ['jab'], meter: 0, budget: 10 });
    const stopped = resultOf(short, { starter: 'jab', hit: 'counter' }).search!;
    expect(stopped.stopped.budget).toBe(true);
    expect(comboMarkdown(short)).toContain(
      `- Search: ${stopped.steps} steps, ${stopped.nodes} nodes; stopped on budget: yes; depth cap reached: no.`,
    );
  });
});

describe('the combo explorer flags', { timeout: 60_000 }, () => {
  it('flags a deliberate loop and not the fixture', () => {
    const loop = combos({
      ...OPTIONS,
      session: comboSession(LOOP_FIGHTER),
      starters: ['tap'],
      meter: 0,
      corner: true,
      budget: 5000,
    });
    const search = resultOf(loop, { starter: 'tap', position: 'cornered', hit: 'hit' }).search!;
    expect(search.loop).toMatchObject({ kind: 'revisit' });
    const flagged = comboFlags(loop).filter(({ kind }) => kind === 'possible-loop');
    expect(flagged.map(({ situation }) => [situation.starter, situation.hit])).toContainEqual([
      'tap',
      'hit',
    ]);
    const fixture = REPORT;
    expect(fixture.situations.every(({ search: own }) => own?.loop == null)).toBe(true);
    expect(comboFlags(fixture).filter(({ kind }) => kind === 'possible-loop')).toEqual([]);
  });

  it('gives the damage each extra 25 meter buys, as computed by hand', () => {
    const report = combos({ ...OPTIONS, starters: ['jab'], meter: 100 });
    const { extra, bests, meterless } = resultOf(report, {
      starter: 'jab',
      meter: 100,
      hit: 'hit',
    }).search!;
    // jab kick (100) spends nothing, jab smash (40 + 150) spends 25 and jab kick smash
    // (40 + 60 + 150) spends 25 on the cancel and 25 on smash.
    expect(bests).toEqual([
      { spent: 0, damage: 100 },
      { spent: 25, damage: 190 },
      { spent: 50, damage: 250 },
    ]);
    expect(meterless?.moves).toEqual(['jab', 'kick']);
    expect(extra).toEqual([
      { meter: 25, damage: 90 },
      { meter: 50, damage: 150 },
      { meter: 75, damage: 150 },
      { meter: 100, damage: 150 },
    ]);
    expect(comboMarkdown(report)).toContain(
      '- Damage each extra 25 meter buys over the meterless best: 25: +90, 50: +150, 75: +150, 100: +150.',
    );
  });

  it('judges meter never worth it only on starts with meter, and one starter only over two', () => {
    const meterless = REPORT;
    expect(comboFlags(meterless).filter(({ kind }) => kind === 'meter-never-worth-it')).toEqual([]);
    // `launcher`'s routes cannot spend meter: with 50 it is never worth it.
    const withMeter = combos({ ...OPTIONS, starters: ['launcher', 'jab'], meter: 50 });
    const never = comboFlags(withMeter).filter(({ kind }) => kind === 'meter-never-worth-it');
    const standing = never.filter(({ situation }) => situation.stance === 'standing');
    expect(standing.map(({ situation }) => situation.starter)).toContain('launcher');
    // jab's routes spend meter for 150 more (jab kick smash against jab kick).
    expect(standing.map(({ situation }) => situation.starter)).not.toContain('jab');
    const alone = combos({ ...OPTIONS, starters: ['jab'], meter: 0 });
    expect(alone.starters).toEqual(['jab']);
    expect(comboFlags(alone).filter(({ kind }) => kind === 'one-starter')).toEqual([]);
  });
});

/** A report of searched situations with the given routes, for the flag thresholds. */
function reportOf(
  entries: readonly {
    readonly situation: Partial<Situation>;
    readonly routes: readonly (readonly [number, number])[];
  }[],
): ComboReport {
  const route = ([damage, meterSpent]: readonly [number, number]): ComboRoute => ({
    moves: ['a'],
    hits: 1,
    damage,
    share: damage / 1000,
    meterSpent,
    meterGained: 0,
    ticks: 1,
    ending: { knockdown: false, free: 'both', by: 0, distance: 0, cornered: false },
    kind: 'replay',
    setups: [{}, {}],
    inputs: ['', ''],
    hash: '',
  });
  const base = combos({ ...OPTIONS, starters: ['jab'], meter: 0, budget: 1 });
  const [first] = base.situations;
  return {
    ...base,
    starters: [...new Set(entries.map(({ situation }) => situation.starter ?? 'a'))],
    situations: entries.map(({ situation, routes: list }) => {
      const sorted = [...list].map(route).sort((a, b) => b.damage - a.damage);
      const spent = [...new Set(list.map(([, cost]) => cost))].sort((a, b) => a - b);
      return {
        situation: { ...MIDSCREEN, starter: 'a', hit: 'hit', ...situation },
        unbuilt: null,
        search: {
          ...first!.search!,
          routes: sorted,
          meterless: sorted.find(({ meterSpent }) => meterSpent === 0) ?? null,
          bests: spent.map((cost) => ({
            spent: cost,
            damage: Math.max(...list.filter(([, own]) => own === cost).map(([damage]) => damage)),
          })),
          loop: null,
        },
      };
    }),
  };
}
const kinds = (report: ComboReport) => comboFlags(report).map(({ kind }) => kind);

describe('the combo explorer flag thresholds', { timeout: 60_000 }, () => {
  it('raises health-bar over half a bar for no meter, and over 70% for any', () => {
    expect(kinds(reportOf([{ situation: {}, routes: [[500, 0]] }]))).toEqual([]);
    expect(kinds(reportOf([{ situation: {}, routes: [[501, 0]] }]))).toEqual(['health-bar']);
    expect(kinds(reportOf([{ situation: {}, routes: [[700, 50]] }]))).toEqual([]);
    expect(kinds(reportOf([{ situation: {}, routes: [[701, 50]] }]))).toEqual(['health-bar']);
  });

  it('raises meter never worth it at a gain of 10% of health or less, with meter only', () => {
    const at = (gain: number, meter: number) =>
      kinds(
        reportOf([
          {
            situation: { meter },
            routes: [
              [200, 0],
              [200 + gain, 25],
            ],
          },
        ]),
      );
    expect(at(100, 50)).toEqual(['meter-never-worth-it']);
    expect(at(101, 50)).toEqual([]);
    expect(at(0, 0)).toEqual([]);
  });

  it('raises one starter above double every other starter, never for one starter', () => {
    const pair = (top: number) =>
      kinds(
        reportOf([
          { situation: { starter: 'a' }, routes: [[top, 0]] },
          { situation: { starter: 'b' }, routes: [[100, 0]] },
        ]),
      );
    expect(pair(200)).toEqual([]);
    expect(pair(201)).toEqual(['one-starter']);
    expect(kinds(reportOf([{ situation: { starter: 'a' }, routes: [[400, 0]] }]))).toEqual([]);
  });
});

describe('the combo explorer plays real inputs', { timeout: 60_000 }, () => {
  const RISE_OPTIONS = { ...OPTIONS, session: comboSession(RISE_FIGHTER) };

  it('does not find a route whose motion, entered while free, crouches the fighter', () => {
    // `sweep` and `rise` are the same strike. After `launcher` it hits only as the defender
    // comes down, ticks after the attacker is free: found with `timing: 'all'` for `sweep`
    // (A1). `rise`'s motion played then is entered while free: its down crouches the fighter,
    // and a standing move does not start from a crouch.
    const report = combos({
      ...RISE_OPTIONS,
      starters: ['launcher'],
      meter: 0,
      timing: 'all',
      top: 20,
    });
    const found = routes(report, { starter: 'launcher', hit: 'hit' }).map(([moves]) => moves);
    expect(found).toContain('launcher sweep');
    expect(found.some((moves) => moves.includes('rise'))).toBe(false);
    // On the first free tick `sweep` whiffs over the defender: not found without `all`.
    const first = combos({ ...RISE_OPTIONS, starters: ['launcher'], meter: 0, top: 20 });
    expect(
      routes(first, { starter: 'launcher', hit: 'hit' }).map(([moves]) => moves),
    ).not.toContain('launcher sweep');
  });

  it('starts rise when its motion is played inside a move, and not when it is played free', () => {
    // From neutral at point blank: launcher (A3), then rise's motion inside launcher's
    // recovery with the button on its first free tick (26), or with the motion two ticks later.
    const play = (press: number) => {
      let state = createInitialState(RISE_OPTIONS.session());
      const events: SimulationEvent[] = [];
      const motion = [RIGHT, DOWN, DOWN | RIGHT, DOWN | RIGHT | A2];
      for (let tick = 0; tick <= press; tick++) {
        const frame = tick === 0 ? A3 : (motion[tick - (press - 3)] ?? 0);
        const next = step(state, [frame, 0]);
        state = next.state;
        events.push(...next.events);
      }
      return {
        state,
        started: events.some((event) => event.type === 'move-start' && event.move === 'rise'),
      };
    };
    expect(play(26).started).toBe(true);
    const free = play(28);
    expect(free.started).toBe(false);
    expect(free.state.fighters[0].crouching).toBe(true);
  });
});

describe('one situation of the combo explorer (ticket 0640)', { timeout: 60_000 }, () => {
  const one = {
    ...OPTIONS,
    starters: ['jab'],
    meter: 0,
    named: 'default',
    position: 'midscreen',
    stance: 'standing',
    hit: 'counter',
    top: 20,
  } satisfies ComboOptions;

  it('narrows to the named start, position, stance and hit kind given, with the same result', () => {
    const report = combos(one);
    expect(report.situations.map(({ situation }) => situation)).toEqual([
      {
        starter: 'jab',
        named: 'default',
        meter: 0,
        position: 'midscreen',
        stance: 'standing',
        hit: 'counter',
      },
    ]);
    expect(report.situations[0]).toEqual(resultOf(REPORT, { starter: 'jab', hit: 'counter' }));
    expect(combos({ ...one, named: 'none' }).situations).toEqual([]);
  });

  it('reports progress every COMBO_PROGRESS_STEPS steps without changing the report', () => {
    const calls: [number, number][] = [];
    const budget = 2 * COMBO_PROGRESS_STEPS + 1;
    const report = combos({
      ...one,
      budget,
      progress: (steps, of) => calls.push([steps, of]),
    });
    const { steps } = report.situations[0]!.search!;
    expect(calls).toEqual(
      Array.from({ length: Math.floor(steps / COMBO_PROGRESS_STEPS) }, (_, index) => [
        (index + 1) * COMBO_PROGRESS_STEPS,
        budget,
      ]),
    );
    expect(report).toEqual(combos({ ...one, budget }));
  });

  it("gives a route's start state and decoded frames, which play to its hash", () => {
    const route = combos(one).situations[0]!.search!.routes[0]!;
    const { start, inputs } = routeFrames(OPTIONS, route);
    expect(start).toEqual(createInitialState(OPTIONS.session()));
    let state = start;
    for (let tick = 0; tick < inputs[0].length; tick++) {
      state = step(state, [inputs[0][tick] ?? 0, inputs[1][tick] ?? 0]).state;
    }
    expect(hashState(state)).toBe(route.hash);
    expect(hashState(playRoute(OPTIONS, route).state)).toBe(route.hash);
  });
});
