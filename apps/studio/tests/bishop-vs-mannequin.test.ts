// The Bishop's two scripted plans (bishop.md, "Playstyles"), each playing a full match (default
// rules) against the mannequin. It lives here because a content package may not depend on
// another one, even in its tests. Headless: the session is built from the two parsed gameplay
// parts, with the command lists merged by hand (the Sandbox's drawn match of the two is in
// `e2e/studio-sandbox.spec.ts`).
import { BISHOP } from '@mortal-doctrine/character-bishop';
import { createMission, createPulpit, planReport } from '@mortal-doctrine/character-bishop/testing';
import { MANNEQUIN } from '@mortal-doctrine/character-mannequin';
import { InputBit } from '@mortal-doctrine/sim-core';
import {
  DEFAULT_MATCH_RULES,
  parseCharacterDefinition,
  type InitialStateOptions,
} from '@mortal-doctrine/simulation';
import { coreMoves, playMatch, type Policy } from '@mortal-doctrine/simulation/testing';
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
    const { state, events } = playMatch(MATCH, [plan, walkInAndPress]);
    const report = planReport(events, 0, bishop.combat.moves);
    return { name, state, events, report };
  };
  const pulpit = play('Pulpit', createPulpit());
  const mission = play('Mission', createMission());

  it.each([pulpit, mission])('$name plays the match to its end and reports', (run) => {
    expect(run.state.match?.phase).toBe('match-end');
    expect(run.state.match?.rules).toEqual(DEFAULT_MATCH_RULES);
    expect(run.events.filter(({ type }) => type === 'match-end')).toHaveLength(1);
    console.log(
      `${run.name} against the mannequin: rounds won ${JSON.stringify(run.state.match?.wins)}, ` +
        `starts ${JSON.stringify(run.report.starts)}, meter spent ${JSON.stringify(run.report.spent)}`,
    );
  });

  it('Pulpit never pays for a switch and never goes back to New', () => {
    const { report, events } = pulpit;
    expect(report.spent.testamentCancel).toBe(0);
    expect(report.starts['turn-new']).toBeUndefined();
    expect(report.switches.length).toBeGreaterThan(0);
    // One raw turn-old a round, after its `fight`: the round reset returns the Testament to New.
    for (const { move, costed, round, frame } of report.switches) {
      expect(move).toBe('turn-old');
      expect(costed).toBe(false);
      expect(report.switches.filter((other) => other.round === round)).toHaveLength(1);
      const fight = events.find((event) => event.type === 'fight' && event.round === round);
      expect(frame).toBeGreaterThanOrEqual(fight?.frame ?? Infinity);
    }
  });

  it('Mission takes at least one costed switch', () => {
    expect(mission.report.switches.filter(({ costed }) => costed).length).toBeGreaterThanOrEqual(1);
    expect(mission.report.spent.testamentCancel).toBeGreaterThanOrEqual(25);
  });

  it('the moves that make up 80% of each plan share fewer than half with the other', () => {
    const [a, b] = [coreMoves(pulpit.report), coreMoves(mission.report)];
    const both = a.filter((move) => b.includes(move));
    expect(both.length * 2).toBeLessThan(a.length);
    expect(both.length * 2).toBeLessThan(b.length);
  });
});
