// The Combat Sandbox's move list (`moves.ts`, ticket 0662): rows built from each loaded
// character, and each row's live status from `moveAvailability` over the real simulation.
import { moveAvailability, setResource } from '@mortal-doctrine/combat';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import { createInitialState, step, type SimulationState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { reasonText } from '../src/labs/character/review';
import { playground, SANDBOX_FIGHTERS } from '../src/labs/sandbox/fighters';
import {
  buttonKeys,
  buttonNames,
  moveListRows,
  moveStatuses,
  PAD_BUTTONS,
} from '../src/labs/sandbox/moves';

const { A2, A4 } = InputBit;
const [mannequin, bishop, dervish] = SANDBOX_FIGHTERS;
const row = (rows: ReturnType<typeof moveListRows>, id: string) =>
  rows.find((candidate) => candidate.id === id);

describe('the sandbox move list rows', () => {
  it.each(SANDBOX_FIGHTERS)('$id: one row per move, in data order', (character) => {
    const ids = character.gameplay.combat.moves.map(({ id }) => id);
    for (const player of [0, 1] as const) {
      const rows = moveListRows(character, player);
      expect(rows.map(({ id }) => id)).toEqual(ids);
      // Every move has a button, and a key for it.
      for (const { id, buttons, keys } of rows) {
        expect(buttons, id).not.toBe('');
        expect(keys, id).not.toBe('');
      }
    }
  });

  it("the Bishop's outreach: the motion as arrows, medium with each player's key, its Testament", () => {
    expect(row(moveListRows(bishop, 0), 'outreach')).toEqual({
      id: 'outreach',
      motion: '↓ ↘ →',
      buttons: 'medium',
      keys: 'I',
      stance: 'standing',
      requires: 'testament = new',
      cost: '',
      fromStun: '',
    });
    expect(row(moveListRows(bishop, 1), 'outreach')).toMatchObject({
      buttons: 'medium',
      keys: '2',
    });
  });

  it("the Bishop's final appeal costs 50 meter; his guard cancel is a chord out of blockstun", () => {
    const rows = moveListRows(bishop, 0);
    expect(row(rows, 'final-appeal')).toMatchObject({
      motion: '← ↙ ↓ ↘ →',
      buttons: 'heavy',
      keys: 'O',
      requires: 'testament = old',
      cost: '50 meter',
    });
    expect(row(rows, 'guard-cancel')).toMatchObject({
      motion: '',
      buttons: 'heavy + testament',
      keys: 'O + J',
      stance: 'standing',
      cost: '',
      fromStun: 'from blockstun for 50 meter',
    });
    expect(row(rows, 'back-throw')).toMatchObject({ motion: '←', buttons: 'throw', keys: 'K' });
  });

  it("the Dervish's follow-ups show their whirl condition", () => {
    const rows = moveListRows(dervish, 0);
    expect(row(rows, 'over-turn')?.requires).toContain('whirl >= 1');
    expect(row(rows, 'enter-trance')).toMatchObject({
      motion: '↓ ↙ ←',
      buttons: 'whirl',
      keys: 'J',
      requires: 'whirl = 3 and trance = off',
    });
  });

  it("the mannequin's burst and guard cancel show their stun and its cost", () => {
    const rows = moveListRows(mannequin, 1);
    expect(row(rows, 'burst')).toMatchObject({
      buttons: 'lunge + launcher',
      keys: '4 + 6',
      stance: 'standing',
      fromStun: 'from hitstun for 1 focus',
    });
    expect(row(rows, 'guard-cancel')).toMatchObject({
      buttons: 'heavy + lunge',
      keys: '3 + 4',
      fromStun: 'from blockstun for 25 meter',
    });
  });

  it('names each button by the plain press command of the character, else by its id', () => {
    expect(buttonNames(mannequin)).toEqual({
      A1: 'punch',
      A2: 'kick',
      A3: 'heavy',
      A4: 'lunge',
      A5: 'throw',
      A6: 'launcher',
    });
    expect(buttonNames(bishop)).toMatchObject({ A2: 'medium', A4: 'testament', A6: 'A6' });
    expect(buttonNames(dervish)).toMatchObject({ A4: 'whirl', A6: 'A6' });
    expect(buttonKeys(0)).toEqual({ A1: 'U', A2: 'I', A3: 'O', A4: 'J', A5: 'K', A6: 'L' });
    expect(buttonKeys(1)).toEqual({ A1: '1', A2: '2', A3: '3', A4: '4', A5: '5', A6: '6' });
    expect(PAD_BUTTONS).toEqual({ A1: 'X', A2: 'Y', A3: 'RB', A4: 'A', A5: 'B', A6: 'RT' });
  });
});

describe('the sandbox move list status', () => {
  const { session } = playground(['bishop', 'mannequin']);
  const ids = bishop.gameplay.combat.moves.map(({ id }) => id);
  /** The Bishop's (player 1's) status by move id. */
  const statuses = (state: SimulationState) => {
    const list = moveStatuses(state, 0);
    expect(list.map(({ id }) => id)).toEqual(ids);
    return Object.fromEntries(list.map(({ id, text }) => [id, text]));
  };
  /** `state` after the Bishop's `frames`, then `idle` ticks of nothing. */
  const after = (state: SimulationState, frames: readonly InputFrame[], idle = 0) => {
    const script = [...frames, ...Array.from({ length: idle }, () => 0)];
    for (const frame of script) ({ state } = step(state, [frame, 0]));
    return state;
  };
  const initial = createInitialState(session);

  it('in neutral, reads the Testament: New Testament moves ok, Old ones name their condition', () => {
    const status = statuses(initial);
    expect(status.outreach).toBe('ok');
    expect(status['pole-jab']).toBe('no: requires testament = old');
    // No meter at the start: both the Testament and the cost are named.
    expect(status['final-appeal']).toBe('no: requires testament = old; cost: not enough meter');
    // Not his stance: he stands.
    expect(status['air-knee']).toBe('no: stance: needs airborne');
  });

  it('after the Testament switch the two swap, and final appeal names the missing meter', () => {
    const old = after(initial, [A4], 30);
    expect(old.combat[0].action.kind).toBe('neutral');
    const status = statuses(old);
    expect(status.outreach).toBe('no: requires testament = new');
    expect(status['pole-jab']).toBe('ok');
    expect(status['final-appeal']).toBe('no: cost: not enough meter');
    const funded = { ...old, combat: setResource(old.combat, 0, 'meter', 50) };
    expect(statuses(funded)['final-appeal']).toBe('ok');
  });

  it('during a move, shows what moveAvailability reports through its cancels', () => {
    // The tick after his standing medium starts: `usher` cancels into `outreach` on 8..15 only.
    const state = after(initial, [A2]);
    expect(state.combat[0].action).toMatchObject({ kind: 'move', move: 'usher' });
    const status = statuses(state);
    const { moves } = moveAvailability(state.combat, state.fighters, 0);
    const data = bishop.gameplay.combat.moves;
    moves.forEach(({ move, reasons }, index) => {
      const text = reasons.map((reason) => reasonText(reason, data[index]!)).join('; ');
      expect(status[move], move).toBe(reasons.length ? `no: ${text}` : 'ok');
    });
    expect(moves.find(({ move }) => move === 'outreach')?.reasons).toContainEqual({
      kind: 'window',
    });
    expect(status.outreach).toContain('outside the cancel window');
    expect(status['open-hand']).toContain('no cancel into it');
    // Inside the window only the whiff is left: the cancel needs a hit or a block.
    const inWindow = after(state, [], 8);
    expect(inWindow.combat[0].action).toMatchObject({ kind: 'move', move: 'usher' });
    expect(statuses(inWindow).outreach).toBe('no: cancel condition (on) not met');
  });
});
