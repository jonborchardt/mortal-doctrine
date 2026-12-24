// The Match Flow Lab's session module, headless: the scripted rounds the lab plays, through the
// production runner, and the readouts the lab shows (`e2e/studio-match.spec.ts` reads the same
// values in the browser). Since M4.04 (ticket 0580) the fighters are the mannequin with 60
// health in the Training Hall: both walk in, then player 1 lights (30 damage) every 20th frame.
import {
  createSimulationRunner,
  type InitialStateOptions,
  type SimulationEvent,
} from '@mortal-doctrine/simulation';
import { matchHud } from '@mortal-doctrine/match-view';
import { describe, expect, it } from 'vitest';
import {
  formatLogLine,
  hudReadout,
  MATCH_LAB_OPTIONS,
  MATCH_LAB_RULES,
  matchLabInputs,
  matchLabRules,
  matchReadout,
  timerReadout,
  type MatchLabScript,
} from '../src/labs/match/session';

function run(
  script: MatchLabScript,
  ticks: number,
  options: InitialStateOptions = MATCH_LAB_OPTIONS,
) {
  const runner = createSimulationRunner(options);
  const events: SimulationEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    events.push(...runner.stepOnce(() => matchLabInputs(script, runner.state)));
  }
  return { runner, events, log: events.flatMap((event) => formatLogLine(event) ?? []) };
}

describe('the match lab session', () => {
  it('starts in the intro of round 1 with no wins', () => {
    expect(matchReadout(run('p1', 0).runner.state)).toEqual({
      phase: 'intro',
      round: '1',
      wins: '0–0',
      health: '60 / 60',
      result: 'undecided',
    });
    expect(MATCH_LAB_RULES).toEqual({ roundsToWin: 2, introFrames: 30, roundEndFrames: 60 });
  });

  it('plays the scripted round to a KO on frame 103: 1–0 after 110 ticks', () => {
    // Intro on 0..29 (inputs ignored); both walk in from 30 until the light reaches; the lights
    // pressed on 80 and 100 hit 3 ticks later.
    const { runner, log } = run('p1', 110);
    expect(log).toEqual([
      'frame 0: round-start round 1',
      'frame 30: fight round 1',
      'frame 83: hit P1 hits P2 for 30',
      'frame 103: hit P1 hits P2 for 30',
      'frame 103: ko P2',
      'frame 103: round-end round 1: P1',
    ]);
    expect(matchReadout(runner.state)).toEqual({
      phase: 'round-end',
      round: '1',
      wins: '1–0',
      health: '60 / 0',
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

  it('trades to a 2–2 draw', () => {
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
      health: '60 / 60',
      result: '–',
    });
    expect(hudReadout(matchHud(runner.state))).toEqual({
      timer: '–',
      markers: '–',
      announcement: '',
    });
  });

  it("reads the HUD's match view: the timer, the lit markers and the announcement", () => {
    expect(hudReadout(undefined)).toEqual({ timer: '–', markers: '–', announcement: '' });
    expect(hudReadout(matchHud(run('p1', 0).runner.state))).toEqual({
      timer: '–',
      markers: 'P1 0 of 2 · P2 0 of 2',
      announcement: 'Round 1',
    });
    expect(hudReadout(matchHud(run('p1', 104).runner.state))).toEqual({
      timer: '–',
      markers: 'P1 1 of 2 · P2 0 of 2',
      announcement: 'KO',
    });
  });
});

describe('the match lab timer (M4.03)', () => {
  const timed = (timer: 'full' | 'short') => ({
    ...MATCH_LAB_OPTIONS,
    match: matchLabRules(timer),
  });

  it('ends round 1 by time-out on frame 89 with the 60-frame timer: P1 wins on health', () => {
    // Fight from frame 30: the 60th fight tick is frame 89. The light of frame 80 hits on 83.
    const { runner, log } = run('p1', 90, timed('short'));
    expect(log).toEqual([
      'frame 0: round-start round 1',
      'frame 30: fight round 1',
      'frame 83: hit P1 hits P2 for 30',
      'frame 89: time-up round 1',
      'frame 89: round-end round 1: P1',
    ]);
    expect(matchReadout(runner.state)).toMatchObject({ phase: 'round-end', wins: '1–0' });
    expect(timerReadout(runner.state)).toBe('0 (0 frames)');
  });

  it('draws round 1 by time-out with the trade script', () => {
    const { log } = run('trade', 90, timed('short'));
    expect(log.slice(-2)).toEqual([
      'frame 89: time-up round 1',
      'frame 89: round-end round 1: no winner',
    ]);
  });

  it('reads – with no timer and 99 at the start with the 99 s timer', () => {
    expect(timerReadout(run('p1', 0).runner.state)).toBe('–');
    expect(timerReadout(run('p1', 0, timed('full')).runner.state)).toBe('99 (5940 frames)');
    // One fight tick later: 5939 frames is still 99 displayed seconds.
    expect(timerReadout(run('p1', 31, timed('full')).runner.state)).toBe('99 (5939 frames)');
    expect(matchLabRules('none')).toBe(MATCH_LAB_RULES);
  });
});
