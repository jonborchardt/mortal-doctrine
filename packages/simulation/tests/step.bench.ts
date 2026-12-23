import {
  CHAIN_LIGHT,
  combatBlockScript,
  MOVE_SET_HEAVY,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { test } from 'vitest';
import { createInitialState } from '../src/index';
import { runFrames, walkCycleScript } from '../src/testing';

// The moves `combatBlockScript`'s buttons reach (A1 light, A2 overhead, A3 heavy) and their cancel
// targets, in priority order.
const FIGHTER = moveSetFighter(
  MOVE_SET_SUPER,
  MOVE_SET_SPECIAL,
  MOVE_SET_HEAVY,
  CHAIN_LIGHT,
  MOVE_SET_OVERHEAD,
);
const COMMANDS = moveSetCommands(FIGHTER);

/** Both fighters with that fixture; `combatBlockScript` fights with hits and blocks. */
const COMBAT_OPTIONS = {
  commands: COMMANDS,
  combat: [FIGHTER, FIGHTER],
} as const;

// Headless throughput baseline. Compare runs on the same machine only; never gate CI on it.
test('simulation step throughput', async ({ bench }) => {
  await bench('3600 frames (one minute of gameplay)', () => {
    runFrames(createInitialState(), walkCycleScript, 3600);
  }).run();
  await bench('3600 frames of a move-set fight (hits, blocks, combos)', () => {
    runFrames(createInitialState(COMBAT_OPTIONS), combatBlockScript, 3600);
  }).run();
});
