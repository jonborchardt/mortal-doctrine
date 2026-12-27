// M4.16 (ticket 0592): the soak of the first playable game, in the style of
// `integration-soak.test.ts`, under the game's session. One seeded simulation RNG draws, per
// match: the pairing and each player's plan (Pulpit or Mission for a Bishop, Caravan or
// Whirlwind for a Dervish), both from shuffle bags so that all come up, the match seed and a low
// rate of noise frames that replace a plan's frame. The inputs a match used are recorded; the
// restored run and the replay consume them. Every match reaches `match-end`, the restored runs
// equal the uninterrupted ones (by the hash of every 25th tick and every tick's events) and every
// recording plays back through its export format without a desync.
import { createMission, createPulpit } from '@mortal-doctrine/character-bishop/testing';
import { createCaravan, createWhirlwind } from '@mortal-doctrine/character-dervish/testing';
import { SEED } from '@mortal-doctrine/match-view';
import { hashState } from '@mortal-doctrine/replay';
import { createRngState, nextBelow, type FrameInputs } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  deserializeState,
  serializeState,
  step,
} from '@mortal-doctrine/simulation';
import type { Policy } from '@mortal-doctrine/simulation/testing';
import { expect, it } from 'vitest';
import { gameSession, movesOf, playToEnd, replayed, type FighterId } from './m4-session';

const SOAK_MATCHES = 20;
/** Seeded restores per match, at drawn ticks. */
const RESTORES = 2;
/** The hash of every `SAMPLE`th tick is compared (a hash per tick is the costly part). */
const SAMPLE = 25;

const PAIRINGS = [
  ['bishop', 'dervish'],
  ['bishop', 'bishop'],
  ['dervish', 'dervish'],
] as const satisfies readonly (readonly [FighterId, FighterId])[];
const PLANS: Readonly<Record<FighterId, readonly (readonly [string, () => Policy])[]>> = {
  bishop: [
    ['Pulpit', createPulpit],
    ['Mission', createMission],
  ],
  dervish: [
    ['Caravan', createCaravan],
    ['Whirlwind', createWhirlwind],
  ],
};

/**
 * The moves of each fighter no match of the soak started, for either player: the narrower input
 * coverage of plan-driven play (and noise) against raw input.
 */
const NEVER_STARTED: Readonly<Record<FighterId, readonly string[]>> = {
  // No Bishop plan or noise presses up + A3 (#695, #702). Under the fighters' damage scaling and
  // juggle limit (#697), and since a hit reel's follow-up is a reset (#696), the noise also misses
  // the Bishop's back + A5 and the Dervish's A1 in the air, which no plan presses (#680). Since a
  // crouch-motion special holds a crouching tick (#633), the matches play out differently and
  // the noise also misses the Bishop's A2 in the air. A throw out of a move's recovery cannot be
  // teched (#692), so the noise missed the Dervish's `updraft` and back + A5. Since `air-spin`'s
  // boxes are at forearm height and Whirlwind's cross-up is pressed later (#655), the matches play
  // out differently again and the noise starts all of those but the Dervish's A1 in the air.
  // Since `collection`'s switch to New opens on move frame 24 (#699), the matches play out
  // differently again: the noise starts the Dervish's A1 in the air but misses the Bishop's A2
  // in the air.
  bishop: ['air-kick'],
  dervish: [],
};

// Every match is simulated four times (live, restored, recorded and played back), which takes
// longer than Vitest's 5 s default.
it(
  'twenty seeded matches of plans and noise are deterministic under restore and replay',
  { timeout: 120_000 },
  () => {
    let rng = createRngState(SEED);
    const draw = (bound: number): number => {
      const next = nextBelow(rng, bound);
      rng = next.rng;
      return next.value;
    };

    /**
     * A shuffle bag: draws from what `key`'s bag has left, refilled with `items` when empty, so
     * each item comes up once in every `items.length` draws for that key.
     */
    const bags = new Map<string, number[]>();
    const fromBag = <T>(key: string, items: readonly T[]): T => {
      let left = bags.get(key) ?? [];
      if (left.length === 0) left = items.map((_, index) => index);
      const [index = 0] = left.splice(draw(left.length), 1);
      bags.set(key, left);
      const item = items[index];
      if (item === undefined) throw new Error(`empty bag ${key}`);
      return item;
    };

    const started: Record<FighterId, Set<string>> = { bishop: new Set(), dervish: new Set() };
    const sides = [new Set<string>(), new Set<string>()];
    const pairings = new Set<string>();
    let totalTicks = 0;
    let totalEvents = 0;
    let totalRestores = 0;
    const lines: string[] = [];

    for (let match = 0; match < SOAK_MATCHES; match++) {
      // From shuffle bags, so every pairing and every plan on each side comes up.
      const fighters = fromBag('pairing', PAIRINGS);
      const plans = [
        fromBag(`0 ${fighters[0]}`, PLANS[fighters[0]]),
        fromBag(`1 ${fighters[1]}`, PLANS[fighters[1]]),
      ] as const;
      const seed = draw(0x1_0000_0000);
      // Noise: 1 to 4 frames in 100 per player, each any frame of the ten input bits.
      const rate = 1 + draw(4);
      const noise = (frame: number) => (draw(100) < rate ? draw(1024) : frame);
      const options = gameSession(fighters[0], fighters[1], seed);
      pairings.add(fighters.join(' v '));
      plans.forEach(([name], side) => sides[side]?.add(name));

      // The uninterrupted run: the inputs it used, every tick's events, sampled hashes.
      const live = playToEnd(options, [plans[0][1](), plans[1][1]()], {
        alter: ([one, two]): FrameInputs => [noise(one), noise(two)],
        hashAt: (tick) => tick % SAMPLE === 0,
      });
      const { inputs, hashes, events, phases } = live;
      expect(phases.at(-1)).toBe('match-end');

      // The same inputs again, serialized and restored at drawn ticks.
      const restores = new Set<number>();
      while (restores.size < RESTORES) restores.add(1 + draw(inputs.length - 1));
      let state = createInitialState(options);
      for (let tick = 0; tick < inputs.length; tick++) {
        if (restores.has(tick)) state = deserializeState(serializeState(state));
        const result = step(state, inputs[tick] ?? [0, 0]);
        state = result.state;
        const expected = hashes[tick];
        if (expected !== undefined && hashState(state) !== expected) {
          expect.fail(
            `match ${match}: state diverged from the uninterrupted run after tick ${tick}`,
          );
        }
        // The deep comparison runs only to report a difference.
        if (JSON.stringify(result.events) !== JSON.stringify(events[tick])) {
          expect(result.events, `match ${match}: events of tick ${tick}`).toEqual(events[tick]);
        }
      }
      totalRestores += restores.size;

      // The recording, through its export format, replays without a desync to the same state.
      const replay = replayed(options, fighters, inputs);
      expect(replay.desync).toBeNull();
      expect(replay.frame).toBe(inputs.length);
      expect(replay.hash).toBe(hashes.at(-1));

      const all = events.flat();
      for (const event of all) {
        if (event.type === 'move-start') started[fighters[event.player]].add(event.move);
      }
      totalTicks += inputs.length;
      totalEvents += all.length;
      const result = all.find((event) => event.type === 'match-end');
      lines.push(
        `  ${match}: ${plans[0][0]} v ${plans[1][0]}, seed ${seed}, noise ${rate}%, ` +
          `${inputs.length} ticks, winner ${result?.type === 'match-end' ? result.winner : '?'}, ` +
          `restores at ${[...restores].sort((a, b) => a - b).join(' ')}, final hash ${hashes.at(-1)}`,
      );
    }

    const never = Object.fromEntries(
      (['bishop', 'dervish'] as const).map((fighter) => {
        return [
          fighter,
          movesOf(fighter)
            .map(({ id }) => id)
            .filter((id) => !started[fighter].has(id)),
        ];
      }),
    );
    console.log(
      [
        `m4 soak: ${SOAK_MATCHES} matches, ${totalTicks} ticks, ${totalEvents} events, ` +
          `${totalRestores} restores, never started ${JSON.stringify(never)}`,
        ...lines,
      ].join('\n'),
    );
    expect([...pairings].sort()).toEqual([
      'bishop v bishop',
      'bishop v dervish',
      'dervish v dervish',
    ]);
    for (const side of sides) {
      expect([...side].sort()).toEqual(['Caravan', 'Mission', 'Pulpit', 'Whirlwind']);
    }
    expect(totalRestores).toBeGreaterThanOrEqual(24);

    expect(never).toEqual(NEVER_STARTED);
  },
);
