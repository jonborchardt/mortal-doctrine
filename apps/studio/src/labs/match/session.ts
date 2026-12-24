// The Match Flow Lab's session, headless: its options, its scripted inputs and its readouts.
// The lab component and `apps/studio/tests/match-session.test.ts` run the same module.
import { FIXTURE_COMBAT_DATA, FIXTURE_COMMANDS } from '@mortal-doctrine/combat/testing';
import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
import type {
  InitialStateOptions,
  MatchRules,
  SimulationEvent,
  SimulationState,
} from '@mortal-doctrine/simulation';
import { MATCH_ARENA } from '@mortal-doctrine/simulation/testing';

/** Short phases, so a round is watchable in seconds: half a second of intro, one of round end. */
export const MATCH_LAB_RULES: MatchRules = { roundsToWin: 2, introFrames: 30, roundEndFrames: 60 };

/**
 * The fixture fighters with 100 health (two 50-damage jabs are a KO), 7000 apart, under
 * `MATCH_LAB_RULES`. The lab starts from this state and Reset returns to it.
 */
export const MATCH_LAB_OPTIONS = {
  seed: 578,
  commands: FIXTURE_COMMANDS,
  combat: [
    { ...FIXTURE_COMBAT_DATA, maxHealth: 100 },
    { ...FIXTURE_COMBAT_DATA, maxHealth: 100 },
  ],
  arena: MATCH_ARENA,
  match: MATCH_LAB_RULES,
} satisfies InitialStateOptions;

/** Who jabs: player 1 every round, the players in turn (odd rounds player 1), or both. */
export const MATCH_LAB_SCRIPTS = {
  p1: 'P1 wins every round',
  alternate: 'P1 and P2 win in turn',
  trade: 'Both attack: double KOs',
} as const;
export type MatchLabScript = keyof typeof MATCH_LAB_SCRIPTS;

const JAB_EVERY = 20;

/**
 * The scripted inputs for the tick `state` is about to run: the round's attacker presses the jab
 * (A1) on every 20th frame. The simulation ignores it outside `fight`.
 */
export function matchLabInputs(script: MatchLabScript, state: SimulationState): FrameInputs {
  if (state.frame % JAB_EVERY !== 0) return [0, 0];
  const round = state.match?.round ?? 1;
  const attacks = (player: 0 | 1) =>
    script === 'trade' || (script === 'p1' ? 0 : (round - 1) % 2) === player;
  return [attacks(0) ? InputBit.A1 : 0, attacks(1) ? InputBit.A1 : 0];
}

export interface MatchReadout {
  readonly phase: string;
  readonly round: string;
  /** Player 1's and player 2's round wins, e.g. `1–0`. */
  readonly wins: string;
  readonly health: string;
  readonly result: string;
}

/** What the lab shows of a state; `–` everywhere for a state without a match. */
export function matchReadout(state: SimulationState): MatchReadout {
  const { match, combat } = state;
  const health = `${combat[0].health} / ${combat[1].health}`;
  if (!match) return { phase: '–', round: '–', wins: '–', health, result: '–' };
  const winner = match.result?.winner;
  return {
    phase: match.phase,
    round: String(match.round),
    wins: `${match.wins[0]}–${match.wins[1]}`,
    health,
    result: winner === undefined ? 'undecided' : winner === null ? 'draw' : `P${winner + 1} wins`,
  };
}

const LOGGED = new Set(['round-start', 'fight', 'hit', 'ko', 'round-end', 'match-end']);
const named = (winner: 0 | 1 | null) => (winner === null ? 'no winner' : `P${winner + 1}`);

/** One line for the lab's event log, or `null` for an event the log leaves out. */
export function formatMatchEvent(event: SimulationEvent): string | null {
  if (!LOGGED.has(event.type)) return null;
  const detail =
    event.type === 'round-start' || event.type === 'fight'
      ? ` round ${event.round}`
      : event.type === 'hit'
        ? ` P${event.attacker + 1} hits P${event.defender + 1} for ${event.damage}`
        : event.type === 'ko'
          ? ` P${event.player + 1}`
          : event.type === 'round-end'
            ? ` round ${event.round}: ${named(event.winner)}`
            : event.type === 'match-end'
              ? `: ${named(event.winner)}`
              : '';
  return `frame ${event.frame}: ${event.type}${detail}`;
}
