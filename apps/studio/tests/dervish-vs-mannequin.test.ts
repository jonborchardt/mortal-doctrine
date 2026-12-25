// The Dervish's two scripted plans (dervish.md, "Playstyles"), each playing a full match (default
// rules) against the mannequin. It lives here because a content package may not depend on
// another one, even in its tests. The Dervish has no `presentation` yet, so this is headless:
// the session is built from the two parsed gameplay parts, with the command lists merged by
// hand (`sessionOptions` needs loaded characters).
import { DERVISH } from '@mortal-doctrine/character-dervish';
import {
  createCaravan,
  createWhirlwind,
  planReport,
} from '@mortal-doctrine/character-dervish/testing';
import { MANNEQUIN } from '@mortal-doctrine/character-mannequin';
import { InputBit } from '@mortal-doctrine/sim-core';
import {
  DEFAULT_MATCH_RULES,
  parseCharacterDefinition,
  type InitialStateOptions,
} from '@mortal-doctrine/simulation';
import { coreMoves, playMatch, type Policy } from '@mortal-doctrine/simulation/testing';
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
    const { state, events } = playMatch(MATCH, [plan, walkInAndPress]);
    const report = planReport(events, 0, dervish.combat.moves);
    return { name, state, events, report };
  };
  const caravan = play('Caravan', createCaravan());
  const whirlwind = play('Whirlwind', createWhirlwind());

  it.each([caravan, whirlwind])('$name plays the match to its end and reports', (run) => {
    expect(run.state.match?.phase).toBe('match-end');
    expect(run.state.match?.rules).toEqual(DEFAULT_MATCH_RULES);
    expect(run.events.filter(({ type }) => type === 'match-end')).toHaveLength(1);
    console.log(
      `${run.name} against the mannequin: rounds won ${JSON.stringify(run.state.match?.wins)}, ` +
        `${run.state.frame} ticks, starts ${JSON.stringify(run.report.starts)}, meter spent ` +
        `${JSON.stringify(run.report.spent)}, whirl spent on follow-ups ${run.report.whirlSpent}, ` +
        `trances ${JSON.stringify(run.report.trances)}`,
    );
  });

  it('Caravan enters a trance and spends no whirl on a plain follow-up', () => {
    const { report } = caravan;
    expect(report.trances.length).toBeGreaterThan(0);
    expect(report.starts['enter-trance']).toBe(report.trances.length);
    expect(report.whirlSpent).toBe(0);
    expect(report.starts['over-turn']).toBeUndefined();
    expect(report.starts['under-turn']).toBeUndefined();
  });

  it('Whirlwind never enters a trance', () => {
    expect(whirlwind.report.trances).toEqual([]);
    expect(whirlwind.report.starts['enter-trance']).toBeUndefined();
  });

  it('the moves that make up 80% of each plan share fewer than half with the other', () => {
    const [a, b] = [coreMoves(caravan.report), coreMoves(whirlwind.report)];
    const both = a.filter((move) => b.includes(move));
    expect(both.length * 2).toBeLessThan(a.length);
    expect(both.length * 2).toBeLessThan(b.length);
  });
});
