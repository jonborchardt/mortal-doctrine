// Replay and restore equivalence for ticket 0325: one scripted session with the proximity guard,
// air blocks, landing inside air blockstun and an air-unblockable hit gives the same state hash
// on every frame when it runs live, when it is restored from serialized state mid-run and when
// its recording is played back.
import type { FighterCombatData } from '@mortal-doctrine/combat';
import {
  MOVE_SET_HEAVY,
  MOVE_SET_OVERHEAD,
  MOVE_SET_SPECIAL,
  MOVE_SET_SUPER,
  moveSetCommands,
  moveSetFighter,
} from '@mortal-doctrine/combat/testing';
import { DEFAULT_MOVEMENT_PARAMETERS } from '@mortal-doctrine/movement';
import { InputBit } from '@mortal-doctrine/sim-core';
import {
  createSimulationRunner,
  deserializeState,
  serializeState,
  step,
  type InitialStateOptions,
  type InputProvider,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  createReplayPlayer,
  createReplayRecorder,
  deserializeReplay,
  hashState,
  serializeReplay,
} from '../src/index';

// This file's fixture fighter: only the moves its inputs reach and their cancel targets, in
// priority order.
const FIGHTER = moveSetFighter(MOVE_SET_SUPER, MOVE_SET_SPECIAL, MOVE_SET_HEAVY, MOVE_SET_OVERHEAD);
const COMMANDS = moveSetCommands(FIGHTER);

const { LEFT, RIGHT, UP, A2, A3 } = InputBit;

const AIR_BLOCK: FighterCombatData = { ...FIGHTER, airBlock: true };
/** A 20000-wide arena starts the fighters 10000 apart: inside the overhead's proximity box. */
const OPTIONS = {
  seed: 325,
  commands: COMMANDS,
  // Friction below the walk speed, so a guard started while walking slides.
  movement: [DEFAULT_MOVEMENT_PARAMETERS, { ...DEFAULT_MOVEMENT_PARAMETERS, groundFriction: 150 }],
  arena: { width: 20_000 },
  combat: [AIR_BLOCK, AIR_BLOCK],
} satisfies InitialStateOptions;

/**
 * A 240-frame loop. Player 1 holds back (RIGHT) and jumps on 60, 120 and 180; player 0 walks in
 * on 30..59 and presses: the overhead on 2 (player 1, still sliding from its walk, guards and
 * then blocks on the ground), the heavy on 94 (air-blocked low on 98, so player 1 lands in air
 * blockstun), the heavy on 118 (air-blocked on the way up on 122; that blockstun ends in the
 * air) and the overhead on 172 (air-unblockable: it hits the jumping player 1 on 184).
 */
const script: InputProvider = (frame) => {
  const c = frame % 240;
  const p0 = { 2: A2, 94: A3, 118: A3, 172: A2 }[c] ?? (c >= 30 && c < 60 ? RIGHT : 0);
  const p1 = c === 60 || c === 120 || c === 180 ? UP | RIGHT : c >= 200 ? LEFT : RIGHT;
  return [p0, p1];
};
const TICKS = 720;

interface Live {
  readonly states: SimulationState[];
  readonly events: SimulationEvent[];
}

function live(): Live & { replay: ReturnType<ReturnType<typeof createReplayRecorder>['finish']> } {
  const runner = createSimulationRunner(OPTIONS);
  const recorder = createReplayRecorder({
    options: OPTIONS,
    checksumInterval: 1,
    getState: () => runner.state,
  });
  const provider = recorder.provider(script);
  const states = [runner.state];
  const events: SimulationEvent[] = [];
  for (let i = 0; i < TICKS; i++) {
    events.push(...runner.stepOnce(provider));
    states.push(runner.state);
  }
  return { states, events, replay: recorder.finish() };
}

describe('proximity guard and air blocking', () => {
  const run = live();
  const hashes = run.states.map(hashState);

  it('the session covers the guard, both air blocks, the landing and the unblockable hit', () => {
    const stuns = run.events.flatMap((event) => (event.type === 'stun-start' ? [event.kind] : []));
    for (const kind of ['blockstun', 'air-blockstun', 'landing', 'air'] as const) {
      expect(stuns, kind).toContain(kind);
    }
    expect(run.states.some(({ combat }) => combat[1].guarding === true)).toBe(true);
    // A guard that slides: guarding with a non-zero vx.
    expect(
      run.states.some(({ combat, fighters }) => combat[1].guarding && fighters[1].vx !== 0),
    ).toBe(true);
    // Landing straight out of air blockstun, and the air-unblockable overhead hitting in the air.
    const landedBlocking = run.states.some((state, index) => {
      const before = run.states[index - 1]?.combat[1].action;
      const { action } = state.combat[1];
      return (
        before?.kind === 'stun' &&
        before.stun === 'air-blockstun' &&
        action.kind === 'stun' &&
        action.stun === 'landing'
      );
    });
    expect(landedBlocking).toBe(true);
    const moves = (type: 'hit' | 'block') =>
      new Set(run.events.flatMap((event) => (event.type === type ? [event.move] : [])));
    expect([...moves('block')].sort()).toEqual(['heavy', 'overhead']);
    expect([...moves('hit')]).toEqual(['overhead']);
  });

  // 720 serialize/parse/step ticks take about 2 s idle and over 5 s under full-suite load.
  it(
    'restored from serialized state on every tick, the hashes are the live ones',
    { timeout: 30_000 },
    () => {
      let state = run.states[0];
      if (!state) throw new Error('no initial state');
      const restored = [hashState(state)];
      for (let i = 0; i < TICKS; i++) {
        state = deserializeState(serializeState(state));
        state = step(state, script(state.frame)).state;
        restored.push(hashState(state));
      }
      expect(restored).toEqual(hashes);
    },
  );

  it('restored once mid-run, in each of the new states, the rest of the run is the live one', () => {
    const picks = {
      guarding: run.states.findIndex(({ combat }) => combat[1].guarding === true),
      'air-blockstun': run.states.findIndex(
        ({ combat: [, { action }] }) => action.kind === 'stun' && action.stun === 'air-blockstun',
      ),
      landing: run.states.findIndex(
        ({ combat: [, { action }] }) => action.kind === 'stun' && action.stun === 'landing',
      ),
    };
    for (const [name, index] of Object.entries(picks)) {
      expect(index, name).toBeGreaterThan(0);
      const middle = run.states[index];
      if (!middle) throw new Error(`no state ${index}`);
      let state = deserializeState(serializeState(middle));
      expect(state, name).toEqual(middle);
      for (let i = index; i < TICKS; i++) state = step(state, script(state.frame)).state;
      expect(hashState(state), name).toBe(hashes[TICKS]);
    }
  });

  it('replayed from its exported recording, every frame has the live hash', () => {
    expect(run.replay.checksums.map(({ stateHash }) => stateHash)).toEqual(hashes.slice(1));
    const player = createReplayPlayer(deserializeReplay(serializeReplay(run.replay)));
    const replayed = [hashState(player.state)];
    while (player.stepOnce()) replayed.push(hashState(player.state));
    expect(replayed).toEqual(hashes);
    expect(player.desync).toBeNull();
  });
});
