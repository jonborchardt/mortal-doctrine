// Public test fixtures (`@mortal-doctrine/simulation/testing`). For tests, benchmarks and labs;
// production code must not import this entry point.
import {
  CHAIN_LIGHT,
  MOVE_SET_BACK_THROW,
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  MOVE_SET_JUMP_ATTACK,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_THROW,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { GENERIC_COMMANDS } from '@mortal-doctrine/commands/testing';
import { DEFAULT_MOVEMENT_PARAMETERS, type ArenaRules } from '@mortal-doctrine/movement';
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import type { CharacterDefinitionData } from './character';
import type { MatchRules } from './match';
import type { InputProvider } from './runner';
import type { InitialStateOptions, SimulationState } from './state';
import { step, type SimulationEvent } from './step';

/** ORs `InputBit`s into a raw frame: `held(InputBit.LEFT, InputBit.A1)`. */
export function held(...bits: number[]): InputFrame {
  return bits.reduce((frame, bit) => frame | bit, 0);
}

export const IDLE: FrameInputs = [0, 0];
export const P1_RIGHT: FrameInputs = [InputBit.RIGHT, 0];
export const P1_LEFT: FrameInputs = [InputBit.LEFT, 0];

/** Short non-default match rules: best of three, 5 ticks of intro and 7 of round end. */
export const SHORT_MATCH_RULES: MatchRules = { roundsToWin: 2, introFrames: 5, roundEndFrames: 7 };

/**
 * A narrow arena whose fighters start (and stay within) 7000 apart: in reach of the combat
 * fixtures' strikes and throw from the first `fight` tick of every round.
 */
export const MATCH_ARENA: ArenaRules = { width: 40_000, maxSeparation: 7000 };

/** Non-default seed and capacity, so tests notice anything that ignores the options. */
export const SEEDED_OPTIONS: InitialStateOptions = { seed: 0x9e37_79b9, historyCapacity: 8 };

const PLACEHOLDER_FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_JUMP_ATTACK,
  MOVE_SET_OVERHEAD,
  MOVE_SET_BACK_THROW,
  MOVE_SET_THROW,
);

/**
 * A gameplay-only character definition (no `presentation`), the placeholder fighter of the engine
 * tests: nine move-set pieces (the light, heavy, special and super chain, the fireball, the jump
 * attack, the overhead and the two throws) on `moveSetFighter`, their commands after the generic
 * ones, and the default movement parameters. No character package's data: the mannequin is
 * `@mortal-doctrine/character-mannequin`.
 */
export const GAMEPLAY_CHARACTER = {
  schemaVersion: 1,
  id: 'placeholder',
  name: 'Placeholder',
  gameplay: {
    combat: PLACEHOLDER_FIGHTER,
    commands: [...GENERIC_COMMANDS, ...moveSetCommands(PLACEHOLDER_FIGHTER)],
    movement: DEFAULT_MOVEMENT_PARAMETERS,
  },
} as const satisfies CharacterDefinitionData;

/**
 * 90-frame cycle, left/right only (no jumps, crouches or collisions). Player one walks right 40
 * frames, idles 10, walks left 40. Player two walks right 60 frames (reaching the right wall
 * every cycle, so `wall-contact` events occur), holds left + right for 10 (no movement) and
 * walks left 20; it presses A1 every third frame.
 */
export const walkCycleScript: InputProvider = (frame) => {
  const phase = frame % 90;
  const a1 = frame % 3 === 0 ? InputBit.A1 : 0;
  const p2 =
    phase < 60
      ? held(InputBit.RIGHT, a1)
      : phase < 70
        ? held(InputBit.LEFT, InputBit.RIGHT, a1)
        : held(InputBit.LEFT, a1);
  if (phase < 40) return [InputBit.RIGHT, p2];
  if (phase < 50) return [0, p2];
  return [InputBit.LEFT, p2];
};

/** Steps `count` frames, feeding the script the absolute frame number of each tick. */
export function runFrames(
  state: SimulationState,
  script: InputProvider,
  count: number,
): { state: SimulationState; events: SimulationEvent[] } {
  const events: SimulationEvent[] = [];
  for (let i = 0; i < count; i++) {
    const result = step(state, script(state.frame));
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}

export {
  compareFrameDataTable,
  cells,
  frameDataTable,
  HEADER,
  measure,
  measureAll,
  measuringRun,
  type Defence,
  type FrameData,
  type FrameDataComparison,
  type FrameDataOptions,
} from './testing-frame-data';
export {
  coreMoves,
  from,
  guardFrom,
  hold,
  idle,
  mirrorCombat,
  mirrorOf,
  play,
  playMatch,
  route,
  run,
  scripted,
  sorted,
  starts,
  type Frames,
  type MatchRun,
  type Policy,
  type RouteOptions,
  type Run,
} from './testing-play';
