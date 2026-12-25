// Pixi-free: the match part of the HUD (M4.04): the round timer, the round-win markers and the
// announcement, as a pure function of the snapshot. `hud.ts` draws it.
import type { SimulationState } from '@mortal-doctrine/simulation';

/** Frames of `fight` the `Fight` announcement shows for. */
const FIGHT_FRAMES = 60;

/** What the HUD shows of a snapshot's `match` slice. */
export interface MatchHudView {
  /** Displayed seconds left, `ceil(timer / 60)`; `null` without a round timer or a match. */
  readonly timer: string | null;
  /** Per player, `roundsToWin` markers, the first `wins[p]` lit; empty without a match. */
  readonly markers: readonly [readonly boolean[], readonly boolean[]];
  /** The announcement (`Round 2`, `Fight`, `KO`, `P1 wins`, ...), or `null`. */
  readonly announcement: string | null;
}

const NONE: MatchHudView = { timer: null, markers: [[], []], announcement: null };

const winnerText = (winner: 0 | 1 | null, suffix = '') =>
  winner === null ? 'Draw' : `P${winner + 1} wins${suffix}`;

/**
 * The timer, markers and announcement of `state`. A function of the snapshot only, so it is the
 * same after a restore or a seek; it never recomputes a winner from health (`match.roundWinner`
 * and `match.result` say who won). A state with no `match` slice shows nothing.
 *
 * Announcements: `intro`, `Round N` (`Final round` when both players have `roundsToWin − 1`
 * wins); the first 60 frames of `fight`, `Fight`; the first half of `round-end`, `Double KO`
 * (both fighters `ko`), `KO` or `Time up` (`timer` 0, nobody `ko`); its second half, the round's
 * winner (`P1 wins`, `P2 wins`, `Draw`), or the match's once decided (`P1 wins the match`,
 * `P2 wins the match`, `Draw`); `match-end`, the match's.
 */
export function matchHud(state: SimulationState): MatchHudView {
  const { match, combat } = state;
  if (!match) return NONE;
  const { rules, phase, elapsed, wins, timer, round, roundWinner, result } = match;
  const lit = (won: number) => Array.from({ length: rules.roundsToWin }, (_, i) => i < won);
  const matchLine = result && winnerText(result.winner, ' the match');
  let announcement: string | null = null;
  if (phase === 'intro') {
    const last = rules.roundsToWin - 1;
    announcement = wins[0] === last && wins[1] === last ? 'Final round' : `Round ${round}`;
  } else if (phase === 'fight') {
    if (elapsed < FIGHT_FRAMES) announcement = 'Fight';
  } else if (phase === 'match-end') {
    announcement = matchLine ?? null;
  } else if (elapsed < rules.roundEndFrames / 2) {
    const out = combat.filter((fighter) => fighter.ko).length;
    announcement = out === 2 ? 'Double KO' : out === 1 ? 'KO' : timer === 0 ? 'Time up' : null;
  } else {
    announcement = matchLine ?? (roundWinner === undefined ? null : winnerText(roundWinner));
  }
  return {
    timer: timer === undefined ? null : String(Math.ceil(timer / 60)),
    markers: [lit(wins[0]), lit(wins[1])],
    announcement,
  };
}
