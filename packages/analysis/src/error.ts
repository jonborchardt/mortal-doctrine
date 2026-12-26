// Human error for scripted policies: a perception that shows a policy its opponent some ticks
// late and drops some of the input sequences it issues. Its randomness is its own seeded
// generator, never the match's. Character-independent.
import { createRngState, nextUint32, type InputFrame } from '@mortal-doctrine/sim-core';
import type { SimulationState } from '@mortal-doctrine/simulation';

/** One player's input for the tick about to run, read from the state before it. */
export type Policy = (state: SimulationState, player: 0 | 1) => InputFrame;

/** How a policy errs. `name` is printed in reports. */
export interface ErrorModel {
  readonly name: string;
  /** The policy sees its opponent as it was this many ticks ago (its own fighter as it is now). */
  readonly reactionFrames: number;
  /** The probability, 0 to 1, that an input sequence it issues is played as neutral instead. */
  readonly dropRate: number;
}

/**
 * Rough stand-ins, not measurements of people: `perfect` errs nowhere, `strong` reacts in 12
 * ticks (200 ms) and drops one sequence in fifty, `average` reacts in 18 (300 ms) and drops one
 * in ten.
 */
export const ERROR_PRESETS = {
  perfect: { name: 'perfect', reactionFrames: 0, dropRate: 0 },
  strong: { name: 'strong', reactionFrames: 12, dropRate: 0.02 },
  average: { name: 'average', reactionFrames: 18, dropRate: 0.1 },
} as const satisfies Record<string, ErrorModel>;

/** The opponent as a policy sees it: its fighter and combat entries of some state. */
export interface SeenOpponent {
  readonly fighter: SimulationState['fighters'][number];
  readonly combat: SimulationState['combat'][number];
}

/**
 * What a policy reads its opponent and issues its sequences through. A policy calls `opponent`
 * on every tick it decides on, and `drops` once for each sequence it answers with.
 */
export interface Perception {
  /** `player`'s opponent as seen on `state`'s tick. */
  opponent(state: SimulationState, player: 0 | 1): SeenOpponent;
  /** Whether the sequence just answered is dropped: played as as many neutral frames. */
  drops(): boolean;
}

/**
 * A perception that errs as `error` says, its drops drawn from a generator seeded with `seed`
 * (an integer in [0, 2^32 - 1]). `opponent` returns the opponent of the oldest tick it was
 * called on within the last `reactionFrames` ticks: before that much history exists (the first
 * ticks of a round, the policy not being asked outside `fight`) the oldest seen. `drops` draws
 * once per call, also at `dropRate` 0 and 1.
 */
export function createPerception(
  { reactionFrames, dropRate }: ErrorModel,
  seed: number,
): Perception {
  let rng = createRngState(seed);
  let history: { readonly frame: number; readonly seen: SeenOpponent }[] = [];
  return {
    opponent(state, player) {
      const other = player === 0 ? 1 : 0;
      const last = history.at(-1)?.frame ?? -1;
      // An earlier tick than the last one seen: another run, start over.
      if (last > state.frame) history = [];
      if (last !== state.frame) {
        const seen = { fighter: state.fighters[other], combat: state.combat[other] };
        history.push({ frame: state.frame, seen });
      }
      while ((history[0]?.frame ?? state.frame) < state.frame - reactionFrames) history.shift();
      return history[0]!.seen;
    },
    drops() {
      const draw = nextUint32(rng);
      rng = draw.rng;
      return draw.value < dropRate * 0x1_0000_0000;
    },
  };
}
