// The Match Flow Lab's session, headless: its options, its scripted inputs, its presentation
// options and its readouts. The lab component and the Node tests (`match-session.test.ts`,
// `match-replay.test.ts` in `apps/studio/tests`) run the same module.
import { TRAINING_HALL } from '@mortal-doctrine/arena-training-hall';
import type { CameraConfig } from '@mortal-doctrine/camera';
import type { MatchHudView, MatchStageOptions } from '@mortal-doctrine/match-view';
import { CAMERA_CONFIG, STAGE } from '@mortal-doctrine/match-view/testing';
import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
import type {
  InitialStateOptions,
  MatchRules,
  SimulationEvent,
  SimulationState,
} from '@mortal-doctrine/simulation';
import { CHARACTERS, SESSION } from '../fighters';

/** Short phases, so a round is watchable in seconds: half a second of intro, one of round end. */
export const MATCH_LAB_RULES: MatchRules = { roundsToWin: 2, introFrames: 30, roundEndFrames: 60 };

/** Lab-local health for short rounds: two 30-damage lights are a KO. */
export const MATCH_LAB_HEALTH = 60;

/**
 * The mannequin for both players (`../fighters`) with `MATCH_LAB_HEALTH`, in the Training Hall,
 * under `MATCH_LAB_RULES`. The lab starts from this state and Reset returns to it.
 */
export const MATCH_LAB_OPTIONS = {
  seed: 578,
  commands: SESSION.commands,
  movement: SESSION.movement,
  combat: [
    { ...SESSION.combat[0], maxHealth: MATCH_LAB_HEALTH },
    { ...SESSION.combat[1], maxHealth: MATCH_LAB_HEALTH },
  ],
  arena: TRAINING_HALL.rules,
  match: MATCH_LAB_RULES,
} satisfies InitialStateOptions;

/**
 * The production stage as `apps/game` builds it: the Training Hall (its manifest served by the
 * Studio's Vite config) and the mannequin for both players; the effects are the placeholder's.
 */
export const MATCH_LAB_STAGE: MatchStageOptions = {
  ...STAGE,
  arena: TRAINING_HALL.arena,
  arenaManifest: '/content/arena-training-hall/manifest.json',
  characters: CHARACTERS,
};
/** The placeholder camera, bounded by the Training Hall. */
export const MATCH_LAB_CAMERA: CameraConfig = {
  ...CAMERA_CONFIG,
  bounds: TRAINING_HALL.arena.visualBounds,
};
/** The HUD's names: each player's character's display name. */
export const MATCH_LAB_NAMES = [CHARACTERS[0].name, CHARACTERS[1].name] as const;

/** The lab's round timers: none, the default 99 s, and 60 frames to reach a time-out quickly. */
export const MATCH_LAB_TIMERS = {
  none: { label: 'No timer', frames: undefined },
  full: { label: '99 s', frames: 5940 },
  short: { label: '60 frames', frames: 60 },
} as const;
export type MatchLabTimer = keyof typeof MATCH_LAB_TIMERS;

/** `MATCH_LAB_RULES` with `timer`'s `timerFrames` (none: no time limit). */
export function matchLabRules(timer: MatchLabTimer): MatchRules {
  const { frames } = MATCH_LAB_TIMERS[timer];
  return frames === undefined ? MATCH_LAB_RULES : { ...MATCH_LAB_RULES, timerFrames: frames };
}

/** Who attacks: player 1, or both. */
export const MATCH_LAB_SCRIPTS = {
  p1: 'P1 wins every round',
  trade: 'Both attack: double KOs',
} as const;
export type MatchLabScript = keyof typeof MATCH_LAB_SCRIPTS;

const LIGHT_EVERY = 20;
/** Player 2's x minus player 1's (sub-units) at which both stop walking in: the light reaches. */
const REACH = 9000;

/**
 * The scripted inputs for the tick `state` is about to run: while the fighters are farther apart
 * than the light reaches, both walk toward each other; then the attacker presses the light (A1)
 * on every 20th frame. The simulation ignores them outside `fight`.
 */
export function matchLabInputs(script: MatchLabScript, state: SimulationState): FrameInputs {
  const [one, two] = state.fighters;
  if (two.x - one.x > REACH) return [InputBit.RIGHT, InputBit.LEFT];
  if (state.frame % LIGHT_EVERY !== 0) return [0, 0];
  return [InputBit.A1, script === 'trade' ? InputBit.A1 : 0];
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

/** The timer readout: displayed seconds (`ceil(timer / 60)`) and frames left, or `–` with none. */
export function timerReadout(state: SimulationState): string {
  const timer = state.match?.timer;
  return timer === undefined ? '–' : `${Math.ceil(timer / 60)} (${timer} frames)`;
}

/** The HUD's match view as the lab's readouts: the timer, the markers in words (`1 of 2` lit). */
export function hudReadout(view: MatchHudView | undefined): {
  readonly timer: string;
  readonly markers: string;
  readonly announcement: string;
} {
  if (!view) return { timer: '–', markers: '–', announcement: '' };
  const [one, two] = view.markers.map((lit) => `${lit.filter((on) => on).length} of ${lit.length}`);
  return {
    timer: view.timer ?? '–',
    markers: view.markers[0].length ? `P1 ${one} · P2 ${two}` : '–',
    announcement: view.announcement ?? '',
  };
}

const LOGGED = new Set(['round-start', 'fight', 'hit', 'ko', 'time-up', 'round-end', 'match-end']);
const named = (winner: 0 | 1 | null) => (winner === null ? 'no winner' : `P${winner + 1}`);

/** One line for the lab's event log, or `null` for an event the log leaves out. */
export function formatLogLine(event: SimulationEvent): string | null {
  if (!LOGGED.has(event.type)) return null;
  const detail =
    event.type === 'round-start' || event.type === 'fight' || event.type === 'time-up'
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
