// The plans under a perception (`@mortal-doctrine/analysis`: human error). A thrown plan techs
// with no perception and not when it sees the throw 12 ticks late; a dropped sequence is played
// as as many neutral frames, a dropped `follow` is that move instance's answer and a dropped
// `neutral` still advances the rotation.
import { createPerception, matchStats, type Perception } from '@mortal-doctrine/analysis';
import type { InputFrame } from '@mortal-doctrine/sim-core';
import type { Policy } from '@mortal-doctrine/simulation/testing';
import { describe, expect, it } from 'vitest';
import { createMission, planPolicy } from '../src/testing';
import { A1, A2, A5, from, idle, MOVES, RIGHT, run, scripted, session } from './harness';

const SLOW = { name: 'slow', reactionFrames: 12, dropRate: 0 };
/** Sees the opponent as it is and drops every sequence. */
const DROPS_ALL: Perception = {
  opponent: (state, player) => {
    const other = player === 0 ? 1 : 0;
    return { fighter: state.fighters[other], combat: state.combat[other] };
  },
  drops: () => true,
};

describe('a thrown plan', () => {
  // Player 1 throws on the first tick, point blank. The plan (player 0) watches from the first
  // tick and holds still until it is thrown.
  const thrown = (perception?: Perception) => {
    const plan = createMission(perception);
    const defender: Policy = (state, player) => {
      perception?.opponent(state, player);
      return state.combat[player].action.kind === 'stun' ? plan(state, player) : 0;
    };
    return run(session(), defender, scripted(from(0, [A5])), 60).events.map(({ type }) => type);
  };

  it('techs the throw with no perception', () => {
    expect(thrown()).toContain('throw-tech');
  });

  it('does not tech it when it sees the opponent 12 ticks late: the window is 8', () => {
    expect(MOVES.find(({ id }) => id === 'throw')?.throw?.tech.window).toBe(8);
    const events = thrown(createPerception(SLOW, 1));
    expect(events).toContain('throw');
    expect(events).not.toContain('throw-tech');
  });
});

describe('a perception that drops everything', () => {
  /**
   * Player 0 presses A1 on the first tick (`open-hand`, point blank, on a still opponent) and then
   * plays a plan that answers the connected `open-hand` with `usher` (a cancel) and, free, with
   * three frames of walking. What the plan was asked and what the policy returned, by tick.
   */
  function probe(perception?: Perception) {
    let now = 0;
    const follow = { asked: [] as number[], answered: [] as number[] };
    const neutral = { ticks: [] as number[], counts: [] as number[] };
    const returned: InputFrame[] = [];
    const answer: readonly InputFrame[] = [A2];
    const plan = planPolicy(() => ({
      guardCancels: false,
      follow(v) {
        follow.asked.push(now);
        if (v.move?.move !== 'open-hand' || v.move.connected.length === 0) return undefined;
        follow.answered.push(now);
        return answer;
      },
      neutral(_v, count) {
        neutral.ticks.push(now);
        neutral.counts.push(count);
        return [RIGHT, RIGHT, RIGHT];
      },
    }))(perception);
    const policy: Policy = (state, player) => {
      now = state.frame;
      if (now === 0) return A1;
      return (returned[now] = plan(state, player));
    };
    const { events, state } = run(session(), policy, idle, 90);
    const stats = matchStats([state.combat[0].data, state.combat[1].data], events);
    return { follow, neutral, returned, answer, moves: stats.players[0].moves };
  }

  it('without it, the connected open-hand is cancelled into usher', () => {
    const { moves, follow } = probe();
    expect(follow.answered).toHaveLength(1);
    expect(moves['usher']?.cancel['open-hand']).toBe(1);
  });

  it('never starts the cancel in that move instance, and is not asked again in it', () => {
    const { moves, follow, neutral, returned, answer } = probe(DROPS_ALL);
    expect(moves['open-hand']?.starts).toBe(1);
    expect(moves['open-hand']?.hit).toBe(1);
    expect(follow.answered).toHaveLength(1);
    const at = follow.answered[0]!;
    expect(moves['usher']?.cancel['open-hand']).toBe(0);
    expect(moves['usher']?.starts).toBe(0);
    // The dropped answer is played as as many neutral frames.
    expect(returned.slice(at, at + answer.length)).toEqual(answer.map(() => 0));
    // The link is missed, not delayed: `follow` is not asked for this instance again.
    expect(follow.asked.filter((tick) => tick > at)).toEqual([]);
    expect(neutral.ticks[0]).toBeGreaterThanOrEqual(at + answer.length);
  });

  it('plays a dropped neutral answer as as many neutral frames and advances the rotation', () => {
    const { neutral, returned } = probe(DROPS_ALL);
    expect(neutral.counts.length).toBeGreaterThan(2);
    expect(neutral.counts).toEqual(neutral.counts.map((_, index) => index));
    // Three frames each: the next answer is asked three ticks later.
    const gaps = neutral.ticks.slice(1).map((tick, index) => tick - neutral.ticks[index]!);
    expect(new Set(gaps)).toEqual(new Set([3]));
    expect(returned.slice(1).every((frame) => frame === 0)).toBe(true);
  });
});
