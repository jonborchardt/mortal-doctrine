import {
  combatBlockScript,
  MOVE_SET_COMBAT_DATA,
  MOVE_SET_COMMANDS,
} from '@mortal-doctrine/combat/testing';
import { test } from 'vitest';
import { createInitialState } from '../src/index';
import { runFrames, walkCycleScript } from '../src/testing';

/** Both fighters with the fixture move set; `combatBlockScript` fights with hits and blocks. */
const COMBAT_OPTIONS = {
  commands: MOVE_SET_COMMANDS,
  combat: [MOVE_SET_COMBAT_DATA, MOVE_SET_COMBAT_DATA],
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
