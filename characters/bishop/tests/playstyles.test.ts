/// <reference types="node" />
// The two playstyles of bishop.md as scripted plans, each playing a full match (default rules)
// against the other, from each side. Each run logs, per plan, its move starts and the meter it
// spent by use. Against the mannequin the same plans play in apps/studio/tests (a content
// package may not depend on another one).
import { DEFAULT_MATCH_RULES } from '@mortal-doctrine/simulation';
import { coreMoves, playMatch } from '@mortal-doctrine/simulation/testing';
import { describe, expect, it } from 'vitest';
import { createMission, createPulpit, planReport, type PlanReport } from '../src/testing';
import { MOVES, OPTIONS } from './harness';

const MATCH = { ...OPTIONS, match: DEFAULT_MATCH_RULES };

describe.each([
  ['Pulpit as player 1, Mission as player 2', 0],
  ['Mission as player 1, Pulpit as player 2', 1],
] as const)('%s', (name, pulpitPlayer) => {
  const missionPlayer = pulpitPlayer === 0 ? 1 : 0;
  const { state, events } = playMatch(
    MATCH,
    pulpitPlayer === 0 ? [createPulpit(), createMission()] : [createMission(), createPulpit()],
  );
  const pulpit = planReport(events, pulpitPlayer, MOVES);
  const mission = planReport(events, missionPlayer, MOVES);
  const fights = events.flatMap((e) => (e.type === 'fight' ? [e] : []));
  const log = (plan: string, report: PlanReport) =>
    console.log(
      `${name}: ${plan} starts ${JSON.stringify(report.starts)}, meter spent ${JSON.stringify(report.spent)}`,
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

  it('Pulpit never pays for a switch and never goes back to New', () => {
    expect(pulpit.spent.testamentCancel).toBe(0);
    expect(pulpit.starts['turn-new']).toBeUndefined();
    // His only switches: one raw turn-old a round, after its `fight` (the round reset returns
    // the Testament to New).
    expect(pulpit.switches.length).toBeGreaterThan(0);
    for (const { move, costed, round, frame } of pulpit.switches) {
      expect(move).toBe('turn-old');
      expect(costed).toBe(false);
      expect(pulpit.switches.filter((other) => other.round === round)).toHaveLength(1);
      const fight = fights.find((event) => event.round === round);
      expect(frame).toBeGreaterThanOrEqual(fight?.frame ?? Infinity);
    }
  });

  it('Pulpit keeps meter for the guard cancel; Mission spends it on switches', () => {
    expect(pulpit.spent.guardCancel).toBeGreaterThanOrEqual(50);
    expect(mission.spent.guardCancel).toBe(0);
    expect(mission.switches.filter(({ costed }) => costed).length).toBeGreaterThanOrEqual(1);
    expect(mission.spent.testamentCancel).toBeGreaterThanOrEqual(25);
  });

  it('the moves that make up 80% of each plan share fewer than half with the other', () => {
    const [a, b] = [coreMoves(pulpit), coreMoves(mission)];
    const shared = a.filter((move) => b.includes(move));
    expect(shared.length * 2).toBeLessThan(a.length);
    expect(shared.length * 2).toBeLessThan(b.length);
  });
});
