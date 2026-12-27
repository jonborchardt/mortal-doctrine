/// <reference types="node" />
// The two playstyles of bishop.md as scripted plans, each playing a full match (default rules)
// against the other, from each side. Each run logs, per plan, its move starts and the meter it
// spent by use, from the match statistics (`@mortal-doctrine/analysis`), whose conservation
// invariants it checks. Against the mannequin the same plans play in apps/studio/tests (a
// content package may not depend on another one).
import {
  PLAYSTYLE_DISTANCE_THRESHOLD,
  profileDistance,
  usageProfile,
  type PlayerStats,
} from '@mortal-doctrine/analysis';
import { checkMatch } from '@mortal-doctrine/analysis/testing';
import { DEFAULT_MATCH_RULES, type SimulationEvent } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { createMission, createPulpit } from '../src/testing';
import { OPTIONS } from './harness';

const MATCH = { ...OPTIONS, match: DEFAULT_MATCH_RULES };

const sum = (record: Readonly<Record<string, number>>) =>
  Object.values(record).reduce((total, count) => total + count, 0);
/** Move starts by id, the moves started at least once. */
const startsOf = ({ moves }: PlayerStats) => ({
  starts: Object.fromEntries(
    Object.entries(moves).flatMap(([id, { starts }]) => (starts > 0 ? [[id, starts]] : [])),
  ),
});
/**
 * The `meter` spent by use: on the guard cancels (their `fromStun` cost), on the Testament
 * cancels (the switch entries' cost) and on `final-appeal` (its own cost).
 */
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
/** `player`'s Testament switches from the events: the move, its frame and its round (from 1). */
const switchesOf = (events: readonly SimulationEvent[], player: 0 | 1) => {
  let round = 1;
  return events.flatMap((event) => {
    if (event.type === 'round-start') round = event.round;
    if (event.type !== 'move-start' || event.player !== player) return [];
    if (event.move !== 'turn-old' && event.move !== 'turn-new') return [];
    return [{ move: event.move, frame: event.frame, round }];
  });
};

describe.each([
  ['Pulpit as player 1, Mission as player 2', 0],
  ['Mission as player 1, Pulpit as player 2', 1],
] as const)('%s', (name, pulpitPlayer) => {
  const missionPlayer = pulpitPlayer === 0 ? 1 : 0;
  const { state, events, result, violations } = checkMatch(
    MATCH,
    pulpitPlayer === 0 ? [createPulpit(), createMission()] : [createMission(), createPulpit()],
  );
  const pulpit = result.players[pulpitPlayer];
  const mission = result.players[missionPlayer];
  const fights = events.flatMap((e) => (e.type === 'fight' ? [e] : []));
  const log = (plan: string, stats: PlayerStats) =>
    console.log(
      `${name}: ${plan} starts ${JSON.stringify(startsOf(stats).starts)}, meter spent ${JSON.stringify(spentOf(stats))}`,
    );

  it('plays the match to its end and reports each plan', () => {
    expect(state.match?.phase).toBe('match-end');
    expect(events.filter(({ type }) => type === 'match-end')).toHaveLength(1);
    expect(state.match?.rules).toEqual({
      roundsToWin: 2,
      introFrames: 90,
      roundEndFrames: 180,
      timerFrames: 5940,
    });
    log('Pulpit', pulpit);
    log('Mission', mission);
    console.log(`${name}: rounds won ${JSON.stringify(state.match?.wins)}, ${state.frame} ticks`);
  });

  it('the match statistics keep their conservation invariants', () => {
    expect(violations).toEqual([]);
  });

  it('Pulpit never pays for a switch and never goes back to New', () => {
    expect(spentOf(pulpit).testamentCancel).toBe(0);
    expect(pulpit.moves['turn-new']?.starts).toBe(0);
    // His only switches: one raw turn-old a round, after its `fight` (the round reset returns
    // the Testament to New).
    const switches = switchesOf(events, pulpitPlayer);
    expect(switches.length).toBeGreaterThan(0);
    expect(costedSwitches(pulpit)).toBe(0);
    for (const { move, round, frame } of switches) {
      expect(move).toBe('turn-old');
      expect(switches.filter((other) => other.round === round)).toHaveLength(1);
      const fight = fights.find((event) => event.round === round);
      expect(frame).toBeGreaterThanOrEqual(fight?.frame ?? Infinity);
    }
  });

  it('Pulpit keeps meter for the guard cancel; Mission spends it on switches', () => {
    expect(spentOf(pulpit).guardCancel).toBeGreaterThanOrEqual(50);
    expect(spentOf(mission).guardCancel).toBe(0);
    expect(costedSwitches(mission)).toBeGreaterThanOrEqual(1);
    expect(spentOf(mission).testamentCancel).toBeGreaterThanOrEqual(25);
  });

  it('the plans are different playstyles: their move-start distance is at least the threshold', () => {
    const distance = profileDistance(
      usageProfile(result, pulpitPlayer),
      usageProfile(result, missionPlayer),
    );
    console.log(
      `${name}: Pulpit against Mission distance ${JSON.stringify(distance)}, ` +
        `threshold ${PLAYSTYLE_DISTANCE_THRESHOLD}`,
    );
    expect(distance.moves).toBeGreaterThanOrEqual(PLAYSTYLE_DISTANCE_THRESHOLD);
  });
});
