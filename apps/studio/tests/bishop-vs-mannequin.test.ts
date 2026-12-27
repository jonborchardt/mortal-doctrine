// The Bishop's two scripted plans (bishop.md, "Playstyles"), each playing a full match (default
// rules) against the mannequin. It lives here because a content package may not depend on
// another one, even in its tests. Headless: the session is built from the two parsed gameplay
// parts, with the command lists merged by hand (the Sandbox's drawn match of the two is in
// `e2e/studio-sandbox.spec.ts`).
import {
  PLAYSTYLE_DISTANCE_THRESHOLD,
  profileDistance,
  usageProfile,
  type PlayerStats,
} from '@mortal-doctrine/analysis';
import { checkMatch } from '@mortal-doctrine/analysis/testing';
import { BISHOP } from '@mortal-doctrine/character-bishop';
import { createMission, createPulpit } from '@mortal-doctrine/character-bishop/testing';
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

const bishop = parseCharacterDefinition(BISHOP).gameplay;
const mannequin = parseCharacterDefinition(MANNEQUIN).gameplay;
const shared = mannequin.commands.filter(({ id }) => bishop.commands.some((own) => own.id === id));

const MATCH = {
  commands: [
    ...bishop.commands,
    ...mannequin.commands.filter((command) => !shared.includes(command)),
  ],
  combat: [bishop.combat, mannequin.combat],
  movement: [bishop.movement, mannequin.movement],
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
/** The `meter` spent by use: guard cancel, Testament cancel and `final-appeal`. */
const spentOf = ({ resources }: PlayerStats) => {
  const { stun, cancel, move } = resources.meter?.spent ?? { stun: {}, cancel: {}, move: {} };
  return {
    guardCancel: sum(stun),
    testamentCancel: (cancel['turn-old'] ?? 0) + (cancel['turn-new'] ?? 0),
    finalAppeal: move['final-appeal'] ?? 0,
  };
};
/** Switches started through a cancel entry (25 `meter`), not from neutral. */
const costedSwitches = ({ moves }: PlayerStats) =>
  sum(moves['turn-old']?.cancel ?? {}) + sum(moves['turn-new']?.cancel ?? {});
/** Player 0's Testament switches from the events: the move, its frame and its round (from 1). */
const switchesOf = (events: readonly SimulationEvent[]) => {
  let round = 1;
  return events.flatMap((event) => {
    if (event.type === 'round-start') round = event.round;
    if (event.type !== 'move-start' || event.player !== 0) return [];
    if (event.move !== 'turn-old' && event.move !== 'turn-new') return [];
    return [{ move: event.move, frame: event.frame, round }];
  });
};

it('the command ids the two characters share are defined identically', () => {
  expect(shared.map(({ id }) => id).sort()).toEqual([
    'back-throw',
    'guard-cancel',
    'heavy',
    'throw',
  ]);
  for (const command of shared) {
    expect(bishop.commands.find(({ id }) => id === command.id)).toEqual(command);
  }
});

describe('the Bishop plans against the mannequin', () => {
  const play = (name: string, plan: Policy) => {
    const { state, events, result, violations } = checkMatch(MATCH, [plan, walkInAndPress]);
    const profile = usageProfile(result, 0);
    return { name, state, events, report: result.players[0], profile, violations };
  };
  const pulpit = play('Pulpit', createPulpit());
  const mission = play('Mission', createMission());

  it.each([pulpit, mission])('$name plays the match to its end and reports', (run) => {
    expect(run.state.match?.phase).toBe('match-end');
    expect(run.state.match?.rules).toEqual(DEFAULT_MATCH_RULES);
    expect(run.events.filter(({ type }) => type === 'match-end')).toHaveLength(1);
    expect(run.violations).toEqual([]);
    console.log(
      `${run.name} against the mannequin: rounds won ${JSON.stringify(run.state.match?.wins)}, ` +
        `starts ${JSON.stringify(startsOf(run.report).starts)}, meter spent ` +
        `${JSON.stringify(spentOf(run.report))}`,
    );
  });

  it('Pulpit never pays for a switch and never goes back to New', () => {
    const { report, events } = pulpit;
    const switches = switchesOf(events);
    expect(spentOf(report).testamentCancel).toBe(0);
    expect(report.moves['turn-new']?.starts).toBe(0);
    expect(switches.length).toBeGreaterThan(0);
    expect(costedSwitches(report)).toBe(0);
    // One raw turn-old a round, after its `fight`: the round reset returns the Testament to New.
    for (const { move, round, frame } of switches) {
      expect(move).toBe('turn-old');
      expect(switches.filter((other) => other.round === round)).toHaveLength(1);
      const fight = events.find((event) => event.type === 'fight' && event.round === round);
      expect(frame).toBeGreaterThanOrEqual(fight?.frame ?? Infinity);
    }
  });

  it('Mission takes at least one costed switch', () => {
    expect(costedSwitches(mission.report)).toBeGreaterThanOrEqual(1);
    expect(spentOf(mission.report).testamentCancel).toBeGreaterThanOrEqual(25);
  });

  it('the plans are different playstyles: their move-start distance is at least the threshold', () => {
    const distance = profileDistance(pulpit.profile, mission.profile);
    console.log(
      `Pulpit against Mission, each against the mannequin: distance ${JSON.stringify(distance)}, ` +
        `threshold ${PLAYSTYLE_DISTANCE_THRESHOLD}`,
    );
    expect(distance.moves).toBeGreaterThanOrEqual(PLAYSTYLE_DISTANCE_THRESHOLD);
  });
});
