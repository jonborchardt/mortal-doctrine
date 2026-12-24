// The Match Flow Lab's session module, headless: the scripted rounds the lab plays, through the
// production runner, and the readouts the lab shows (`e2e/studio-match.spec.ts` reads the same
// values in the browser).
import { createSimulationRunner, type SimulationEvent } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  formatMatchEvent,
  MATCH_LAB_OPTIONS,
  MATCH_LAB_RULES,
  matchLabInputs,
  matchReadout,
  type MatchLabScript,
} from '../src/labs/match/session';

function run(script: MatchLabScript, ticks: number) {
  const runner = createSimulationRunner(MATCH_LAB_OPTIONS);
  const events: SimulationEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    events.push(...runner.stepOnce(() => matchLabInputs(script, runner.state)));
  }
  return { runner, events, log: events.flatMap((event) => formatMatchEvent(event) ?? []) };
}

describe('the match lab session', () => {
  it('starts in the intro of round 1 with no wins', () => {
    expect(matchReadout(run('p1', 0).runner.state)).toEqual({
      phase: 'intro',
      round: '1',
      wins: '0–0',
      health: '100 / 100',
      result: 'undecided',
    });
    expect(MATCH_LAB_RULES).toEqual({ roundsToWin: 2, introFrames: 30, roundEndFrames: 60 });
  });

  it('plays the scripted round to a KO on frame 63: 1–0 after 70 ticks', () => {
    // Intro on 0..29; jabs on 40 and 60 (the press on 20 is in the intro and ignored), each
    // hitting 3 ticks later.
    const { runner, log } = run('p1', 70);
    expect(log).toEqual([
      'frame 0: round-start round 1',
      'frame 30: fight round 1',
      'frame 43: hit P1 hits P2 for 50',
      'frame 63: hit P1 hits P2 for 50',
      'frame 63: ko P2',
      'frame 63: round-end round 1: P1',
    ]);
    expect(matchReadout(runner.state)).toEqual({
      phase: 'round-end',
      round: '1',
      wins: '1–0',
      health: '100 / 0',
      result: 'undecided',
    });
  });

  it('resets the round and ends the match 2–0, and Reset starts it again', () => {
    const { runner, events } = run('p1', 400);
    expect(matchReadout(runner.state)).toMatchObject({
      phase: 'match-end',
      round: '2',
      wins: '2–0',
      result: 'P1 wins',
    });
    expect(events.filter((event) => event.type === 'round-start')).toHaveLength(2);
    runner.reset();
    expect(matchReadout(runner.state)).toMatchObject({ phase: 'intro', round: '1', wins: '0–0' });
  });

  it('alternates winners to 2–1 and trades to a 2–2 draw', () => {
    expect(matchReadout(run('alternate', 600).runner.state)).toMatchObject({
      phase: 'match-end',
      round: '3',
      wins: '2–1',
      result: 'P1 wins',
    });
    const trade = run('trade', 600);
    expect(matchReadout(trade.runner.state)).toMatchObject({
      phase: 'match-end',
      round: '2',
      wins: '2–2',
      health: '0 / 0',
      result: 'draw',
    });
    expect(trade.log.at(-1)).toMatch(/^frame \d+: match-end: no winner$/);
  });

  it('reads a free-play state as having no match', () => {
    const { commands, combat } = MATCH_LAB_OPTIONS;
    const runner = createSimulationRunner({ commands, combat });
    expect(matchReadout(runner.state)).toEqual({
      phase: '–',
      round: '–',
      wins: '–',
      health: '100 / 100',
      result: '–',
    });
  });
});
