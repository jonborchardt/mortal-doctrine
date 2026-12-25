// The HUD's match part (M4.04, ticket 0580): `matchHud` on a scripted three-round match (a KO, a
// time-out, the final round deciding the match), the same after a restore and a continued run,
// the double KO and draws, the round winner from `match.roundWinner` (never from health), and
// free play.
import { FIXTURE_COMBAT_DATA, FIXTURE_COMMANDS } from '@mortal-doctrine/combat/testing';
import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  deserializeState,
  serializeState,
  simulationStateSchema,
  step,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { MATCH_ARENA } from '@mortal-doctrine/simulation/testing';
import { describe, expect, it } from 'vitest';
import { matchHud, type MatchHudView } from '../src/index';
import { fighterClip } from '../src/testing';

const { A1 } = InputBit;
/** Two rounds to win, 5 ticks of intro, 8 of round end and a 90-tick (2 s) timer. */
const RULES = { roundsToWin: 2, introFrames: 5, roundEndFrames: 8, timerFrames: 90 };
/** 100 health: two fixture jabs (50 each) are a KO. */
const STURDY = { ...FIXTURE_COMBAT_DATA, maxHealth: 100 };
const OPTIONS = {
  seed: 1,
  commands: FIXTURE_COMMANDS,
  combat: [STURDY, STURDY],
  arena: MATCH_ARENA,
  match: RULES,
} as const;

type Script = (state: SimulationState) => FrameInputs;
/**
 * Rounds 1 and 3: player 0 jabs on every 10th `fight` tick (a KO). Round 2: player 1 jabs once,
 * on the first, and the round times out with player 1 ahead.
 */
const THREE_ROUNDS: Script = ({ match }) => {
  if (match?.phase !== 'fight') return [0, 0];
  if (match.round === 2) return [0, match.elapsed === 0 ? A1 : 0];
  return [match.elapsed % 10 === 0 ? A1 : 0, 0];
};

interface Run {
  /** The state at each frame, from the initial one: `states[f].frame === f`. */
  readonly states: readonly SimulationState[];
  /** The events of the tick that ended on each frame (none for frame 0). */
  readonly events: readonly (readonly SimulationEvent[])[];
}
function play(script: Script, count: number, initial = createInitialState(OPTIONS)): Run {
  const states = [initial];
  const events: SimulationEvent[][] = [[]];
  for (let i = 0; i < count; i++) {
    const result = step(states.at(-1)!, script(states.at(-1)!));
    states.push(result.state);
    events.push([...result.events]);
  }
  return { states, events };
}
const at = (run: Run, frame: number) => run.states.find((state) => state.frame === frame)!;

const none = [false, false];
const one = [true, false];
const two = [true, true];
const view = (
  timer: string | null,
  markers: MatchHudView['markers'],
  announcement: string | null,
): MatchHudView => ({ timer, markers, announcement });

describe('matchHud over a three-round match', () => {
  const run = play(THREE_ROUNDS, 190);
  /** The frame table of the scripted match: what the HUD shows on each listed frame. */
  const TABLE: readonly [number, MatchHudView][] = [
    // Round 1: intro on 0..4, fight from 5, the KO on the tick that ends on frame 29.
    [0, view('2', [none, none], 'Round 1')],
    [4, view('2', [none, none], 'Round 1')],
    [5, view('2', [none, none], 'Fight')],
    [28, view('2', [none, none], 'Fight')],
    [29, view('2', [one, none], 'KO')],
    [32, view('2', [one, none], 'KO')],
    [33, view('2', [one, none], 'P1 wins')],
    [36, view('2', [one, none], 'P1 wins')],
    // Round 2: the timer counts from frame 42; 59 frames left is 1 second; no text after 60.
    [37, view('2', [one, none], 'Round 2')],
    [42, view('2', [one, none], 'Fight')],
    [101, view('1', [one, none], 'Fight')],
    [102, view('1', [one, none], null)],
    [131, view('1', [one, none], null)],
    // The time-out: player 2 is ahead on health, and the timer stops at 0.
    [132, view('0', [one, one], 'Time up')],
    [135, view('0', [one, one], 'Time up')],
    [136, view('0', [one, one], 'P2 wins')],
    // Round 3 at 1-1: the final round; player 1's KO decides the match.
    [140, view('2', [one, one], 'Final round')],
    [145, view('2', [one, one], 'Fight')],
    [169, view('2', [two, one], 'KO')],
    [173, view('2', [two, one], 'P1 wins the match')],
    [177, view('2', [two, one], 'P1 wins the match')],
    [185, view('2', [two, one], 'P1 wins the match')],
  ];

  it('shows the exact timer, markers and announcement on the listed frames', () => {
    expect(at(run, 177).match?.phase).toBe('match-end');
    for (const [frame, expected] of TABLE) {
      expect(matchHud(at(run, frame)), `frame ${frame}`).toEqual(expected);
    }
  });

  it('has the match events the table is written against', () => {
    const types = run.events.flatMap((events, frame) =>
      events
        .filter((event) => ['ko', 'time-up', 'round-end', 'match-end'].includes(event.type))
        .map((event) => `${frame} ${event.type}`),
    );
    expect(types).toEqual([
      '29 ko',
      '29 round-end',
      '132 time-up',
      '132 round-end',
      '169 ko',
      '169 round-end',
      '169 match-end',
    ]);
    // The time-out leaves both players standing, player 2 ahead.
    expect(at(run, 132).combat.map((fighter) => [fighter.health, fighter.ko])).toEqual([
      [50, undefined],
      [100, undefined],
    ]);
  });

  it("agrees with every round-end event's winner, in round-end and match-end", () => {
    let winner: 0 | 1 | null | undefined;
    run.states.forEach((state, frame) => {
      const ended = run.events[frame]!.find((event) => event.type === 'round-end');
      if (ended) winner = ended.winner;
      const { phase, roundWinner, elapsed } = state.match!;
      if (phase !== 'round-end' && phase !== 'match-end') return;
      expect(roundWinner, `frame ${frame}`).toBe(winner);
      if (phase === 'round-end' && elapsed >= RULES.roundEndFrames / 2 && !state.match!.result) {
        expect(matchHud(state).announcement).toBe(
          winner === null ? 'Draw' : `P${winner! + 1} wins`,
        );
      }
    });
    expect(winner).toBe(0);
  });

  it('is the same after a serialize and deserialize round trip on every listed frame', () => {
    for (const [frame] of TABLE) {
      const restored = deserializeState(serializeState(at(run, frame)));
      expect(matchHud(restored), `frame ${frame}`).toEqual(matchHud(at(run, frame)));
    }
  });

  it('is the same on every later frame of a run continued from a restored state', () => {
    for (const [frame] of TABLE) {
      const restored = deserializeState(serializeState(at(run, frame)));
      const rest = play(THREE_ROUNDS, run.states.length - 1 - frame, restored);
      rest.states.forEach((state) => {
        expect(matchHud(state), `from ${frame}, frame ${state.frame}`).toEqual(
          matchHud(at(run, state.frame)),
        );
      });
    }
  });

  it('follows roundWinner when the health share after a time-out favours the other player', () => {
    // Frame 136: round 2's time-out, won by player 2 (index 1). Health is patched by hand (nothing
    // connects after a time-out): here the share favours player 1, then ties.
    const timedOut = at(run, 136);
    expect(timedOut.match).toMatchObject({ phase: 'round-end', roundWinner: 1 });
    for (const health of [
      [100, 20],
      [70, 70],
    ]) {
      const state = simulationStateSchema.parse({
        ...timedOut,
        combat: timedOut.combat.map((fighter, player) => ({ ...fighter, health: health[player] })),
      });
      expect(matchHud(state).announcement, `health ${health.join('/')}`).toBe('P2 wins');
      expect(fighterClip(state, 1).clip.id).toBe('win');
      expect(fighterClip(state, 0).clip.id).toBe('time-out-loss');
    }
  });
});

describe('matchHud: double KO and draws', () => {
  const both: Script = ({ match }) => {
    const press = match?.phase === 'fight' && match.elapsed % 10 === 0 ? A1 : 0;
    return [press, press];
  };

  it('announces a double KO, then a drawn round, and from 1-1 a drawn match', () => {
    const run = play(both, 80);
    const ko = run.events.findIndex((events) => events.some((event) => event.type === 'ko'));
    expect(run.events[ko]!.filter((event) => event.type === 'ko')).toHaveLength(2);
    expect(matchHud(at(run, ko))).toEqual(view('2', [one, one], 'Double KO'));
    expect(matchHud(at(run, ko + 4))).toEqual(view('2', [one, one], 'Draw'));
    // Round 2 is the final round at 1-1, and its double KO a drawn match.
    const start = ko + RULES.roundEndFrames;
    expect(matchHud(at(run, start)).announcement).toBe('Final round');
    const second = run.events.findIndex(
      (events, frame) => frame > ko && events.some((event) => event.type === 'match-end'),
    );
    expect(matchHud(at(run, second))).toEqual(view('2', [two, two], 'Double KO'));
    expect(matchHud(at(run, second + 4))).toEqual(view('2', [two, two], 'Draw'));
    expect(at(run, second + 8).match?.phase).toBe('match-end');
    expect(matchHud(at(run, second + 8))).toEqual(view('2', [two, two], 'Draw'));
  });

  it('announces a drawn time-out as Time up, then Draw, with both fighters in timeOutLoss', () => {
    const run = play(() => [0, 0], 100);
    const up = RULES.introFrames + RULES.timerFrames;
    expect(run.events[up]!.map((event) => event.type)).toEqual(['time-up', 'round-end']);
    expect(matchHud(at(run, up))).toEqual(view('0', [one, one], 'Time up'));
    expect(matchHud(at(run, up + 4))).toEqual(view('0', [one, one], 'Draw'));
    expect([0, 1].map((p) => fighterClip(at(run, up + 4), p as 0 | 1).clip.id)).toEqual([
      'time-out-loss',
      'time-out-loss',
    ]);
  });
});

describe('matchHud without a match or a timer', () => {
  it('shows no timer, no markers and no announcement in free play', () => {
    const free = createInitialState({ commands: FIXTURE_COMMANDS, combat: [STURDY, STURDY] });
    expect(matchHud(free)).toEqual(view(null, [[], []], null));
    expect(matchHud(play(THREE_ROUNDS, 30, free).states.at(-1)!)).toEqual(
      view(null, [[], []], null),
    );
  });

  it('shows no timer without timerFrames, and a marker per round to win', () => {
    const rules = { roundsToWin: 3, introFrames: 5, roundEndFrames: 8 };
    const state = createInitialState({ ...OPTIONS, match: rules });
    expect(matchHud(state)).toEqual(
      view(
        null,
        [
          [false, false, false],
          [false, false, false],
        ],
        'Round 1',
      ),
    );
  });
});
