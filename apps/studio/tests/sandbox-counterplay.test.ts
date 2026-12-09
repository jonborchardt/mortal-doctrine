// Counterplay for each core option of the mannequin move set, in the Combat Sandbox's
// composition (`sandbox-session.ts`): in every test the option's user ends worse off through the
// opponent's scripted choice, asserted on an observable (a hit taken, often during recovery;
// a resource spent for no hit; position lost to the corner). Each title names the counterplay
// kind (positioning, anticipation, timing, commitment, resource, punishment). The sessions and
// their timing are in `sandbox-sessions.ts`.
import { describe, expect, it } from 'vitest';
import { keyEvents, play, stateAt, type Played } from './sandbox-session';
import {
  AIR_GUARD_HEAVY,
  AIR_GUARD_OVERHEAD,
  BURST_BLOCKED,
  FIREBALL_LUNGED,
  GUARD_CANCEL_BLOCKED,
  GUARD_CANCEL_LIGHT,
  GUARD_THROWN,
  LAUNCHER_BLOCKED,
  RETREAT,
  STRIKE_PRESSURE,
  SUPER_BLOCKED,
  THROW_WHIFF,
} from './sandbox-sessions';

// Each test plays whole sessions (several times for the equivalences); generous under load.
const TIMEOUT = 30_000;

const action = (played: Played, frame: number, player: 0 | 1) =>
  stateAt(played, frame).combat[player].action;
const resources = (played: Played, frame: number, player: 0 | 1) =>
  stateAt(played, frame).combat[player].resources;

describe('strike pressure', { timeout: TIMEOUT }, () => {
  it('punishment: a blocked heavy is -4, and the defender light hits its recovery', () => {
    const played = play(STRIKE_PRESSURE);
    expect(keyEvents(played)).toEqual([
      '0 P1 heavy',
      '4 P1 heavy block 5',
      '4 P2 blockstun',
      '20 P2 light',
      '23 P2 light hit 30',
      '23 P1 hitstun',
      '39 P2 combo-end 1 30',
    ]);
    // Player 1 is still in the heavy's recovery (move frames 7..18) when it is hit.
    expect(action(played, 22, 0)).toMatchObject({ move: 'heavy', frame: 17 });
  });
});

describe('throw', { timeout: TIMEOUT }, () => {
  it('positioning: stepping back out of reach makes the throw whiff, and its recovery is hit', () => {
    const played = play(THROW_WHIFF);
    // At the throw's first active tick player 2 is 8000 or more away: no connect.
    const [p1, p2] = stateAt(played, 7).fighters;
    expect(p2.x - p1.x).toBeGreaterThanOrEqual(8000);
    expect(keyEvents(played)).toEqual([
      '4 P1 throw',
      '10 P2 lunge',
      '14 P2 lunge hit 60',
      '14 P1 hitstun',
      '33 P2 combo-end 1 60',
    ]);
    // In the throw's recovery (move frames 5..24).
    expect(action(played, 13, 0)).toMatchObject({ move: 'throw', frame: 9 });
  });
});

describe('blocking', { timeout: TIMEOUT }, () => {
  it('anticipation: a held guard is thrown (a throw cannot be blocked)', () => {
    const played = play(GUARD_THROWN);
    expect(keyEvents(played)).toEqual([
      '0 P1 throw',
      '3 P1 throw connects',
      '3 P2 thrown',
      '23 P1 throw hit 90',
      '23 P1 combo-end 1 90',
      '43 P2 down',
      '74 P2 wakeup',
    ]);
  });

  it('anticipation: an air guard blocks the heavy but not the air-unblockable overhead', () => {
    const blocked = play(AIR_GUARD_HEAVY);
    expect(keyEvents(blocked)).toEqual([
      '34 P1 heavy',
      '38 P1 heavy block 5',
      '38 P2 air-blockstun',
      '50 P2 landing',
    ]);
    const hit = play(AIR_GUARD_OVERHEAD);
    expect(stateAt(hit, 34).fighters[1].grounded).toBe(false);
    expect(keyEvents(hit)).toEqual(['22 P1 overhead', '34 P1 overhead hit 80', '34 P2 air']);
  });
});

describe('retreat and spacing', { timeout: TIMEOUT }, () => {
  it('positioning: a retreat ends at the wall, where the guard is thrown', () => {
    const played = play(RETREAT);
    // Player 2 reaches the right wall on 52 and loses all room to retreat.
    expect(stateAt(played, 51).fighters[1].x).toBeLessThan(93_000);
    expect(stateAt(played, 52).fighters[1].x).toBe(93_000);
    expect(keyEvents(played)).toEqual([
      '160 P1 throw',
      '163 P1 throw connects',
      '163 P2 thrown',
      '183 P1 throw hit 90',
      '183 P1 combo-end 1 90',
    ]);
  });
});

describe('projectile', { timeout: TIMEOUT }, () => {
  it('anticipation: a lunge into the fireball startup counter-hits it before it spawns', () => {
    const played = play(FIREBALL_LUNGED);
    expect(keyEvents(played)).toEqual([
      '3 P1 fireball',
      '3 P2 lunge',
      '7 P2 lunge hit 60 counter',
      '7 P1 hitstun',
      '26 P2 combo-end 1 60',
    ]);
    expect(stateAt(played, 39).combat[0].projectiles).toBeUndefined();
  });
});

describe('launcher and knockdown pressure', { timeout: TIMEOUT }, () => {
  it('punishment: a blocked launcher is -6, and the defender lunge hits its recovery', () => {
    const played = play(LAUNCHER_BLOCKED);
    expect(keyEvents(played)).toEqual([
      '0 P1 launcher',
      '6 P1 launcher block 5',
      '6 P2 blockstun',
      '22 P2 lunge',
      '26 P2 lunge hit 60',
      '26 P1 hitstun',
      '45 P2 combo-end 1 60',
    ]);
    // In the launcher's recovery (move frames 9..22).
    expect(action(played, 25, 0)).toMatchObject({ move: 'launcher', frame: 20 });
  });
});

describe('the action out of stun', { timeout: TIMEOUT }, () => {
  it('timing: a late burst is blocked by an attacker that stopped, and its recovery is hit', () => {
    const played = play(BURST_BLOCKED);
    expect(keyEvents(played)).toEqual([
      '0 P1 light',
      '3 P1 light hit 30',
      '3 P2 hitstun',
      '12 P1 combo-end 1 30',
      '12 P2 burst',
      '15 P2 burst block 0',
      '15 P1 blockstun',
      '30 P1 heavy',
      '34 P1 heavy hit 70',
      '34 P2 hitstun',
      '56 P1 combo-end 1 70',
    ]);
    // The burst's focus is spent and gone.
    expect(resources(played, 11, 1)).toMatchObject({ focus: 1 });
    expect(resources(played, 59, 1)).toMatchObject({ focus: 0 });
    // Hit in its recovery (move frames 6..29; the block's hitstop froze it).
    expect(action(played, 33, 1)).toMatchObject({ move: 'burst', frame: 15 });
  });

  it('timing: a guard cancel against an attacker that stopped is blocked, and its recovery is hit', () => {
    const played = play(GUARD_CANCEL_BLOCKED);
    const at = (offset: number) => GUARD_CANCEL_LIGHT + offset;
    expect(keyEvents(played).slice(8)).toEqual([
      `${at(0)} P1 light`,
      `${at(3)} P1 light block 2`,
      `${at(3)} P2 blockstun`,
      `${at(11)} P2 guard-cancel`,
      `${at(15)} P2 guard-cancel block 2`,
      `${at(15)} P1 blockstun`,
      `${at(29)} P1 heavy`,
      `${at(33)} P1 heavy hit 70`,
      `${at(33)} P2 hitstun`,
      `${at(55)} P1 combo-end 1 70`,
    ]);
    // Two lunge hits earned 40 meter; the guard cancel spent 25 of it.
    expect(resources(played, at(10), 1)).toMatchObject({ meter: 40 });
    expect(resources(played, at(11), 1)).toMatchObject({ meter: 15 });
    // Hit in its recovery (move frames 7..26).
    expect(action(played, at(32), 1)).toMatchObject({ move: 'guard-cancel', frame: 16 });
  });
});

describe('spending a resource', { timeout: TIMEOUT }, () => {
  it('resource: a blocked super spends 50 meter for no hit, and its recovery is hit', () => {
    const played = play(SUPER_BLOCKED);
    expect(keyEvents(played).slice(12)).toEqual([
      '120 P1 super',
      '128 P1 super block 20',
      '128 P2 blockstun',
      '155 P2 light',
      '158 P2 light hit 30',
      '158 P1 hitstun',
      '174 P2 combo-end 1 30',
    ]);
    expect(resources(played, 119, 0)).toMatchObject({ meter: 60 });
    expect(resources(played, 120, 0)).toMatchObject({ meter: 10 });
    // Hit in its recovery (move frames 12..35).
    expect(action(played, 157, 0)).toMatchObject({ move: 'super', frame: 27 });
  });
});
