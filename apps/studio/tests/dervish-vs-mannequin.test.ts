// The Dervish's two scripted plans (dervish.md, "Playstyles"), each playing a full match (default
// rules) against the mannequin. It lives here because a content package may not depend on
// another one, even in its tests. Headless: the session is built from the two parsed gameplay
// parts, with the command lists merged by hand (`sandbox-fighters.test.ts` mounts the two in the
// Sandbox's drawn match).
import {
  PLAYSTYLE_DISTANCE_THRESHOLD,
  profileDistance,
  usageProfile,
  type PlayerStats,
} from '@mortal-doctrine/analysis';
import { checkMatch } from '@mortal-doctrine/analysis/testing';
import { DERVISH } from '@mortal-doctrine/character-dervish';
import { createCaravan, createWhirlwind } from '@mortal-doctrine/character-dervish/testing';
import { MANNEQUIN } from '@mortal-doctrine/character-mannequin';
import { InputBit } from '@mortal-doctrine/sim-core';
import {
  DEFAULT_MATCH_RULES,
  parseCharacterDefinition,
  type InitialStateOptions,
  type SimulationEvent,
} from '@mortal-doctrine/simulation';
import type { Policy } from '@mortal-doctrine/simulation/testing';
import { describe, expect, it } from 'vitest';

const dervish = parseCharacterDefinition(DERVISH).gameplay;
const mannequin = parseCharacterDefinition(MANNEQUIN).gameplay;
const shared = mannequin.commands.filter(({ id }) => dervish.commands.some((own) => own.id === id));

const MATCH = {
  commands: [
    ...dervish.commands,
    ...mannequin.commands.filter((command) => !shared.includes(command)),
  ],
  combat: [dervish.combat, mannequin.combat],
  movement: [dervish.movement, mannequin.movement],
  match: DEFAULT_MATCH_RULES,
} satisfies InitialStateOptions;

const { LEFT, RIGHT, A1, A3 } = InputBit;

/** The mannequin's script: walk in, then its light and its heavy in turn, every 45 ticks. */
const walkInAndPress: Policy = (state, player) => {
  const me = state.fighters[player];
  const other = state.fighters[player === 0 ? 1 : 0];
  if (Math.abs(other.x - me.x) > 7500) return me.facing === 1 ? RIGHT : LEFT;
  const beat = state.frame % 45;
  return beat === 0 ? A1 : beat === 20 ? A3 : 0;
};

const sum = (record: Readonly<Record<string, number>>) =>
  Object.values(record).reduce((total, count) => total + count, 0);
/** Move starts by id, the moves started at least once. */
const startsOf = ({ moves }: PlayerStats) => ({
  starts: Object.fromEntries(
    Object.entries(moves).flatMap(([id, { starts }]) => (starts > 0 ? [[id, starts]] : [])),
  ),
});
/** The `meter` spent by use: guard cancel, advancing cancel and `grand-finale`. */
const spentOf = ({ resources }: PlayerStats) => {
  const { stun, cancel, move } = resources.meter?.spent ?? { stun: {}, cancel: {}, move: {} };
  return {
    guardCancel: sum(stun),
    advancingCancel: sum(cancel),
    grandFinale: move['grand-finale'] ?? 0,
  };
};
/** Whirl spent on the plain follow-ups: each start times its move's negative `onStart` whirl. */
const whirlSpentOf = ({ moves }: PlayerStats) =>
  dervish.combat.moves.reduce(
    (total, { id, onStart = [] }) =>
      onStart.reduce(
        (paid, effect) =>
          effect.op === 'add' && effect.state === 'whirl' && effect.amount < 0
            ? paid - effect.amount * (moves[id]?.starts ?? 0)
            : paid,
        total,
      ),
    0,
  );
/** Entries into the `trance` (its `on` value). */
const trancesEntered = ({ states }: PlayerStats) => states.trance?.values?.on?.entries ?? 0;
/**
 * Player 0's trances from the events: the frame and round (from 1) each started on, the highest
 * whirl reached inside it and the whirl when it ended (its timer, the round reset or the run's
 * end).
 */
function trancesOf(events: readonly SimulationEvent[]) {
  const trances: { frame: number; round: number; peakWhirl: number; endWhirl: number }[] = [];
  let round = 1;
  let whirl = 0;
  let running: { frame: number; round: number; peakWhirl: number } | undefined;
  const end = () => {
    if (running) trances.push({ ...running, endWhirl: whirl });
    running = undefined;
  };
  for (const event of events) {
    if (event.type === 'round-start') {
      // The round reset returns whirl to 0 and the trance to `off`, with no `state-change`.
      if (event.round !== round) {
        end();
        whirl = 0;
      }
      round = event.round;
    }
    if (event.type !== 'state-change' || event.player !== 0) continue;
    if (event.state === 'whirl') {
      whirl = event.value;
      if (running) running.peakWhirl = Math.max(running.peakWhirl, whirl);
    } else if (event.state === 'trance') {
      if (event.value === 1) running = { frame: event.frame, round, peakWhirl: whirl };
      else end();
    }
  }
  end();
  return trances;
}

it('the command ids the two characters share are defined identically', () => {
  expect(shared.map(({ id }) => id).sort()).toEqual([
    'back-throw',
    'guard-cancel',
    'heavy',
    'throw',
  ]);
  for (const command of shared) {
    expect(dervish.commands.find(({ id }) => id === command.id)).toEqual(command);
  }
});

describe('the Dervish plans against the mannequin', () => {
  const play = (name: string, plan: Policy) => {
    const { state, events, result, violations } = checkMatch(MATCH, [plan, walkInAndPress]);
    const profile = usageProfile(result, 0);
    return { name, state, events, report: result.players[0], profile, violations };
  };
  const caravan = play('Caravan', createCaravan());
  const whirlwind = play('Whirlwind', createWhirlwind());

  it.each([caravan, whirlwind])('$name plays the match to its end and reports', (run) => {
    expect(run.state.match?.phase).toBe('match-end');
    expect(run.state.match?.rules).toEqual(DEFAULT_MATCH_RULES);
    expect(run.events.filter(({ type }) => type === 'match-end')).toHaveLength(1);
    expect(run.violations).toEqual([]);
    console.log(
      `${run.name} against the mannequin: rounds won ${JSON.stringify(run.state.match?.wins)}, ` +
        `${run.state.frame} ticks, starts ${JSON.stringify(startsOf(run.report).starts)}, meter ` +
        `spent ${JSON.stringify(spentOf(run.report))}, whirl spent on follow-ups ` +
        `${whirlSpentOf(run.report)}, trances ${JSON.stringify(trancesOf(run.events))}`,
    );
  });

  it('Caravan enters a trance and spends no whirl on a plain follow-up', () => {
    const { report, events } = caravan;
    const trances = trancesOf(events);
    expect(trances.length).toBeGreaterThan(0);
    expect(trancesEntered(report)).toBe(trances.length);
    expect(report.moves['enter-trance']?.starts).toBe(trances.length);
    expect(whirlSpentOf(report)).toBe(0);
    expect(report.moves['over-turn']?.starts).toBe(0);
    expect(report.moves['under-turn']?.starts).toBe(0);
  });

  it('Whirlwind never enters a trance', () => {
    expect(trancesOf(whirlwind.events)).toEqual([]);
    expect(trancesEntered(whirlwind.report)).toBe(0);
    expect(whirlwind.report.moves['enter-trance']?.starts).toBe(0);
  });

  it('the plans are different playstyles: their move-start distance is at least the threshold', () => {
    const distance = profileDistance(caravan.profile, whirlwind.profile);
    console.log(
      `Caravan against Whirlwind, each against the mannequin: distance ${JSON.stringify(distance)}, ` +
        `threshold ${PLAYSTYLE_DISTANCE_THRESHOLD}`,
    );
    expect(distance.moves).toBeGreaterThanOrEqual(PLAYSTYLE_DISTANCE_THRESHOLD);
  });
});
