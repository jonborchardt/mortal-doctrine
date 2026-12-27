// M4.16 (ticket 0592): mirror symmetry under the game's session (the church). For the Bishop
// mirror and the Dervish mirror, the match replayed with the two players' frames swapped and
// mirrored gives, every tick, the fighters and the combat slices swapped and mirrored, the
// mirrored events, and at the end the opposite winner. The pattern of each character's
// `determinism.test.ts` ("mirrors exactly with the sides swapped"), here in the game's arena.
import { createMission, createPulpit } from '@mortal-doctrine/character-bishop/testing';
import { mirrorFighter, mirrorFrame } from '@mortal-doctrine/movement/testing';
import type { FrameInputs } from '@mortal-doctrine/sim-core';
import { createInitialState } from '@mortal-doctrine/simulation';
import { mirrorCombat, mirrorOf, play, sorted } from '@mortal-doctrine/simulation/testing';
import { expect, it } from 'vitest';
import { gameSession, MATCHES, playToEnd } from './m4-session';

const dervishMatch = MATCHES.find(({ name }) => name === 'Dervish v Dervish');
if (!dervishMatch) throw new Error('m4-session has no Dervish v Dervish match');

const CASES = [
  {
    // Pulpit against Mission: Pulpit (player 0) wins 2–0 by KO.
    name: 'the Bishop mirror (Pulpit v Mission)',
    options: gameSession('bishop', 'bishop'),
    policies: () => [createPulpit(), createMission()] as const,
  },
  {
    // The Dervish match of `m4-matches.test.ts`: two KOs and a time-out won on health.
    name: 'the Dervish mirror (KO, KO, time-out)',
    options: gameSession('dervish', 'dervish'),
    policies: dervishMatch.policies,
  },
];

// Three passes over a match of some thousand ticks (recorded, then played and played mirrored), with a deep comparison every tick.
it.each(CASES)('$name mirrors exactly with the sides swapped', { timeout: 120_000 }, (each) => {
  const { inputs } = playToEnd(each.options, each.policies(), { hashAt: () => false });
  const initial = createInitialState(each.options);
  const { width } = initial.arena;
  const [f0, f1] = initial.fighters;
  expect(initial.fighters).toEqual([mirrorFighter(f1, width), mirrorFighter(f0, width)]);

  const ticks = play(inputs, initial);
  const mirror = play(
    inputs.map(([one, two]): FrameInputs => [mirrorFrame(two), mirrorFrame(one)]),
    initial,
  );
  expect(mirror).toHaveLength(ticks.length);
  ticks.forEach(({ state, events }, tick) => {
    const [p0, p1] = state.fighters;
    const [c0, c1] = state.combat;
    const other = mirror[tick];
    expect(other?.state.fighters, `fighters after tick ${tick}`).toEqual([
      mirrorFighter(p1, width),
      mirrorFighter(p0, width),
    ]);
    expect(
      other?.state.combat.map((fighter) => ({ ...fighter, data: null })),
      `combat after tick ${tick}`,
    ).toEqual([mirrorCombat(c1, width), mirrorCombat(c0, width)]);
    expect(sorted(other?.events ?? []), `events of tick ${tick}`).toEqual(
      sorted(events.map((event) => mirrorOf(event, width))),
    );
  });
  const end = ticks.at(-1)?.state.match;
  const mirrored = mirror.at(-1)?.state.match;
  expect(end?.phase).toBe('match-end');
  expect(mirrored?.phase).toBe('match-end');
  const wins = end?.wins ?? [0, 0];
  expect(mirrored?.wins).toEqual([wins[1], wins[0]]);
  // Neither case is a draw: the winner changes sides.
  expect(end?.result?.winner).toBe(0);
  expect(mirrored?.result?.winner).toBe(1);
  console.log(`${each.name}: ${inputs.length} ticks, wins ${JSON.stringify(wins)}`);
});
