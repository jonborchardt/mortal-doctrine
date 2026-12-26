// The fixture match of the analysis tests: the combat move set, two plans and their options.
import {
  CHAIN_LIGHT,
  MOVE_SET_BACK_THROW,
  MOVE_SET_BURST,
  MOVE_SET_FIREBALL,
  MOVE_SET_GUARD_CANCEL,
  MOVE_SET_HEAVY,
  MOVE_SET_LUNGE,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  MOVE_SET_THROW,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { mirrorFrame } from '@mortal-doctrine/movement/testing';
import { InputBit, type FrameInputs, type InputFrame } from '@mortal-doctrine/sim-core';
import type { InitialStateOptions, SimulationState } from '@mortal-doctrine/simulation';
import { MATCH_ARENA, SHORT_MATCH_RULES, type Policy } from '@mortal-doctrine/simulation/testing';
import type { Perception } from '../src/index';

const { LEFT, RIGHT, DOWN, A1, A2, A3, A4, A5, A6 } = InputBit;

export const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_FIREBALL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_OVERHEAD,
  MOVE_SET_LUNGE,
  MOVE_SET_BACK_THROW,
  MOVE_SET_THROW,
  MOVE_SET_GUARD_CANCEL,
  MOVE_SET_BURST,
);
/** `FIGHTER` starting with `meter` (of 100). */
export const withMeter = (meter: number) => ({
  ...FIGHTER,
  resources: [
    { id: 'meter', max: 100, start: meter },
    { id: 'focus', max: 3, start: 1 },
  ],
});
export const COMMANDS = moveSetCommands(FIGHTER);
/** The fighters 7000 apart: every strike and the throw reach. */
export const CLOSE = {
  commands: COMMANDS,
  combat: [FIGHTER, FIGHTER],
  arena: MATCH_ARENA,
} as const;
/** The default arena: 48000 apart, out of reach of everything but the fireball. */
export const FAR = { commands: COMMANDS, combat: [FIGHTER, FIGHTER] } as const;
export const MATCH = {
  ...CLOSE,
  match: { ...SHORT_MATCH_RULES, roundsToWin: 2, timerFrames: 900 },
} satisfies InitialStateOptions;

/** A policy's frame written facing right, for the fighter's facing. */
const facing = (state: SimulationState, player: 0 | 1, frame: InputFrame) =>
  state.fighters[player].facing === 1 ? frame : mirrorFrame(frame);

/**
 * A fixture plan: its rotation of attacks (the fireball, the super, the special, a throw...)
 * when it attacks, and its guard (with the guard cancel and the burst) when it does not. It
 * attacks in the rounds `attacks` returns true for. With a `perception` it techs a throw when it
 * sees the opponent in it (with none: on the first tick it is thrown) and each answer of its
 * rotation or its neutral guard may be dropped.
 */
export function plan(
  attacks: (round: number) => boolean,
  rotation: readonly (readonly InputFrame[])[],
) {
  return (perception?: Perception): Policy => {
    let queue: InputFrame[] = [];
    let count = 0;
    return (state, player) => {
      if (state.match && state.match.phase !== 'fight') {
        queue = [];
        return 0;
      }
      const { action, resources } = state.combat[player];
      const seen = perception?.opponent(state, player).combat ?? state.combat[player === 0 ? 1 : 0];
      if (queue.length === 0) {
        if (action.kind === 'stun') {
          if (action.stun === 'thrown') queue = [seen.action.kind === 'throw' ? A5 : LEFT];
          else if (action.stun === 'blockstun' && (resources?.meter ?? 0) >= 25) queue = [A3 | A4];
          else if (action.stun === 'hitstun' && (resources?.focus ?? 0) >= 1) queue = [A4 | A6];
          else queue = [LEFT];
        } else if (action.kind === 'neutral') {
          queue = attacks(state.match?.round ?? 1)
            ? [...(rotation[count++ % rotation.length] ?? [0])]
            : [LEFT, LEFT, LEFT];
          if (perception?.drops()) queue = queue.map(() => 0);
        } else {
          queue = [0];
        }
      }
      return facing(state, player, queue.shift() ?? 0);
    };
  };
}
const QCF = [DOWN, DOWN | RIGHT, RIGHT] as const;
export const brawler = plan(
  (round) => round !== 2,
  [[A1], [A1, 0, 0, 0, A3], [...QCF, RIGHT | A3], [A5], [A2], [A4], [...QCF, RIGHT | A1], [A3]],
);
export const counterer = plan(
  (round) => round !== 1,
  [[A3], [...QCF, RIGHT | A3], [A4], [A2], [A1], [A5], [A3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, A3]],
);

/** `policies` recording the frames they return, by tick. */
export function recorded(policies: readonly [Policy, Policy]) {
  const inputs: FrameInputs[] = [];
  const wrap =
    (policy: Policy, player: 0 | 1): Policy =>
    (state, own) => {
      const frame = policy(state, own);
      const tick = (inputs[state.frame] ??= [0, 0]) as [InputFrame, InputFrame];
      tick[player] = frame;
      return frame;
    };
  return { inputs, policies: [wrap(policies[0], 0), wrap(policies[1], 1)] as const };
}
