// The M2b mechanics together, in the Combat Sandbox's composition (`sandbox-session.ts`): each
// scenario's key events by frame and type, worked out from the move set's data (the combat
// README's tables), and the three equivalences (a second run, a restore mid-mechanic and a replay).
// The sessions and their timing are in `sandbox-sessions.ts`.
import { describe, expect, it } from 'vitest';
import {
  expectEquivalences,
  keyEvents,
  play,
  stateAt,
  type Played,
  type Session,
} from './sandbox-session';
import {
  FIREBALL_CLASH,
  FIREBALL_COUNTER,
  JUGGLE,
  JUGGLE_START,
  LUNGE_THROW,
  LUNGE_THROW_TECH,
  PROXIMITY,
  SWEEP_MEATY_BLOCK,
  SWEEP_MEATY_PRESS,
} from './sandbox-sessions';

// Each test plays whole sessions (several times for the equivalences); generous under load.
const TIMEOUT = 30_000;

/** Plays `session`, checks the equivalences with a restore after `restoreAt`, returns the run. */
function scenario(session: Session, restoreAt: number): Played {
  const played = play(session);
  expectEquivalences(session, played, restoreAt);
  return played;
}

const health = (played: Played, frame: number, player: 0 | 1) =>
  stateAt(played, frame).combat[player].health;
const meter = (played: Played, frame: number) => stateAt(played, frame).combat[0].resources?.meter;

describe('(a) lunge into throw', { timeout: TIMEOUT }, () => {
  it('a blocked lunge, then a throw on the tick it ends: thrown through the guard', () => {
    const played = scenario(LUNGE_THROW, 56);
    expect(stateAt(played, 56).combat[1].action).toMatchObject({ kind: 'stun', stun: 'thrown' });
    expect(keyEvents(played)).toEqual([
      '20 P1 lunge',
      '24 P1 lunge block 5',
      '24 P2 blockstun',
      // Player 2 is free on 37 and throw-protected on 37..42; player 1's lunge ends on 43.
      '43 P1 throw',
      '46 P1 throw connects',
      '46 P2 thrown',
      '66 P1 throw hit 90',
      '66 P1 combo-end 1 90',
      '86 P2 down',
    ]);
    // 90 off on the damage tick; refilled on the same tick, when its one-hit combo ends.
    expect(health(played, 65, 1)).toBe(995);
    expect(health(played, 66, 1)).toBe(1000);
  });

  it('the same throw teched: throw-tech, both in blockstun, no damage', () => {
    const played = scenario(LUNGE_THROW_TECH, 47);
    expect(stateAt(played, 47).combat[0].action).toMatchObject({ kind: 'throw', move: 'throw' });
    expect(keyEvents(played)).toEqual([
      '20 P1 lunge',
      '24 P1 lunge block 5',
      '24 P2 blockstun',
      '43 P1 throw',
      '46 P1 throw connects',
      '46 P2 thrown',
      // Back + A5 on 48, the second tick of the 8-tick window, fires both throw commands: one tech.
      '48 P2 throw-tech',
      '48 P1 blockstun',
      '48 P2 blockstun',
    ]);
    // Only the lunge's chip: the tech deals nothing.
    expect(health(played, 69, 1)).toBe(995);
  });
});

describe('(b) sweep, knockdown, then a meaty attack on the wake-up', { timeout: TIMEOUT }, () => {
  /** Player 2 is free (its wake-up `stun-end`) on 54, when player 1's light is on active frame 3. */
  function expectMeaty(played: Played) {
    const stunEnds = played.ticks
      .slice(played.start)
      .flatMap(({ events }) =>
        events.flatMap((event) =>
          event.type === 'stun-end' && event.player === 1 ? [event.frame - played.start] : [],
        ),
      );
    expect(stunEnds[0]).toBe(54);
    expect(stateAt(played, 53).combat[1].action).toMatchObject({ stun: 'wakeup', frames: 0 });
    expect(stateAt(played, 53).combat[0].action).toMatchObject({ move: 'light', frame: 2 });
  }

  it('pressing a button on the first free tick: the meaty counter-hits it', () => {
    const played = scenario(SWEEP_MEATY_PRESS, 30);
    expect(stateAt(played, 30).combat[1].action).toMatchObject({ stun: 'down' });
    expectMeaty(played);
    expect(keyEvents(played)).toEqual([
      '1 P1 sweep',
      '7 P1 sweep hit 70',
      '7 P2 down',
      '7 P1 combo-end 1 70',
      '42 P2 wakeup',
      '51 P1 light',
      '54 P2 light',
      '54 P1 light hit 30 counter',
      '54 P2 hitstun',
      '70 P1 combo-end 1 30',
    ]);
  });

  it('holding back on the first free tick: the meaty is blocked', () => {
    const played = scenario(SWEEP_MEATY_BLOCK, 45);
    expect(stateAt(played, 45).combat[1].action).toMatchObject({ stun: 'wakeup' });
    expectMeaty(played);
    expect(keyEvents(played)).toEqual([
      '1 P1 sweep',
      '7 P1 sweep hit 70',
      '7 P2 down',
      '7 P1 combo-end 1 70',
      '42 P2 wakeup',
      '51 P1 light',
      '54 P1 light block 2',
      '54 P2 blockstun',
    ]);
  });
});

describe('(c) launcher, juggle, wall bounce and super as one combo', { timeout: TIMEOUT }, () => {
  it('four hits, 340 damage, the wall rebound inside it and the super paid for', () => {
    const played = scenario(JUGGLE, JUGGLE_START + 50);
    const at = (offset: number) => JUGGLE_START + offset;
    // Mid-juggle: player 2 in the air after the light.
    expect(stateAt(played, at(50)).combat[1].action).toMatchObject({ stun: 'air' });
    expect(stateAt(played, at(50)).fighters[1].grounded).toBe(false);
    // The prelude: three lunge hits, each its own combo, 20 meter each.
    expect(keyEvents(played).slice(0, 12)).toEqual([
      '0 P1 lunge',
      '4 P1 lunge hit 60',
      '4 P2 hitstun',
      '23 P1 combo-end 1 60',
      '30 P1 lunge',
      '34 P1 lunge hit 60',
      '34 P2 hitstun',
      '53 P1 combo-end 1 60',
      '60 P1 lunge',
      '64 P1 lunge hit 60',
      '64 P2 hitstun',
      '83 P1 combo-end 1 60',
    ]);
    expect(keyEvents(played).slice(12)).toEqual([
      `${at(0)} P1 launcher`,
      `${at(6)} P1 launcher hit 60`,
      `${at(6)} P2 falling`,
      `${at(41)} P1 light`,
      `${at(44)} P1 light hit 30`,
      `${at(44)} P2 air`,
      `${at(60)} P1 wall-bounce`,
      `${at(67)} P1 wall-bounce hit 50`,
      `${at(67)} P2 falling`,
      `${at(82)} P2 bounce wall`,
      `${at(100)} P1 super`,
      `${at(108)} P1 super hit 200`,
      `${at(108)} P2 air`,
      `${at(152)} P2 landing`,
      `${at(159)} P1 combo-end 4 340`,
    ]);
    // One live combo throughout: hit count and total after each hit. The move set has no
    // `scaling`, so each hit deals its hitbox's damage: 60 + 30 + 50 + 200.
    const combo = (offset: number) => stateAt(played, at(offset)).combat[0].combo;
    expect(combo(6)).toMatchObject({ hits: 1, damage: 60, airHits: 0 });
    expect(combo(44)).toMatchObject({ hits: 2, damage: 90, airHits: 1 });
    expect(combo(67)).toMatchObject({ hits: 3, damage: 140, airHits: 2 });
    expect(combo(82)).toMatchObject({ hits: 3, bounces: { wall: 1 } });
    expect(combo(108)).toMatchObject({ hits: 4, damage: 340, airHits: 3 });
    // The super's 50 meter, spent on the tick it starts.
    expect(meter(played, at(99))).toBe(60);
    expect(meter(played, at(100))).toBe(10);
    expect(health(played, at(158), 1)).toBe(1000 - 340);
    expect(health(played, at(159), 1)).toBe(1000);
  });
});

describe('(d) fireballs', { timeout: TIMEOUT }, () => {
  it('two fireballs on the same frames clash in the middle: both removed, nobody hit', () => {
    const played = scenario(FIREBALL_CLASH, 30);
    const flying = stateAt(played, 30).combat.map(({ projectiles = [] }) => projectiles.length);
    expect(flying).toEqual([1, 1]);
    expect(keyEvents(played)).toEqual([
      '3 P1 fireball',
      '3 P2 fireball',
      '15 P1 projectile-spawn fireball',
      '15 P2 projectile-spawn fireball',
      '42 P1 projectile-remove clash',
      '42 P2 projectile-remove clash',
    ]);
  });

  it('a fireball that reaches a defender in the startup of its move counter-hits it', () => {
    const played = scenario(FIREBALL_COUNTER, 50);
    expect(stateAt(played, 50).combat[0].projectiles).toHaveLength(1);
    expect(stateAt(played, 78).combat[1].action).toMatchObject({ move: 'overhead', frame: 6 });
    expect(keyEvents(played)).toEqual([
      '3 P1 fireball',
      '15 P1 projectile-spawn fireball',
      '72 P2 overhead',
      '79 P1 fireball hit 60 counter',
      '79 P2 hitstun',
      '79 P1 projectile-remove hit',
      '108 P1 combo-end 1 60',
    ]);
  });
});

describe(
  '(e) the proximity guard against each attack type, player 2 holding back',
  { timeout: TIMEOUT },
  () => {
    /** Player 2's `guarding` flag and `x` after each frame up to `frame`. */
    const guardOf = (played: Played, frame: number) =>
      Array.from({ length: frame }, (_, f) => stateAt(played, f).combat[1].guarding ?? false);
    const xOf = (played: Played, frame: number) => stateAt(played, frame).fighters[1].x;
    const START_X = 75_000;

    it('overhead (has a proximity box): guards in place on every startup tick, then blocks', () => {
      const played = scenario(PROXIMITY.overhead, 6);
      expect(guardOf(played, 12)).toEqual(Array.from({ length: 12 }, () => true));
      expect(xOf(played, 11)).toBe(START_X);
      expect(keyEvents(played)).toEqual([
        '0 P1 overhead',
        '12 P1 overhead block 6',
        '12 P2 blockstun',
      ]);
    });

    it('mid (no proximity box): walks back until it blocks', () => {
      const played = scenario(PROXIMITY.mid, 2);
      expect(guardOf(played, 4)).toEqual([false, false, false, false]);
      expect(xOf(played, 3)).toBe(START_X + 4 * 400);
      expect(keyEvents(played)).toEqual(['0 P1 heavy', '4 P1 heavy block 5', '4 P2 blockstun']);
    });

    it('low (no proximity box): walks back standing and is hit', () => {
      const played = scenario(PROXIMITY.low, 3);
      expect(guardOf(played, 6).some(Boolean)).toBe(false);
      expect(xOf(played, 5)).toBe(START_X + 6 * 400);
      expect(keyEvents(played)).toEqual([
        '1 P1 low',
        '6 P1 low hit 40',
        '6 P2 hitstun',
        '25 P1 combo-end 1 40',
      ]);
    });

    it('airborne high (no proximity box): walks back and blocks it standing', () => {
      const played = scenario(PROXIMITY['airborne high'], 15);
      expect(guardOf(played, 30).some(Boolean)).toBe(false);
      expect(stateAt(played, 30).fighters[0].grounded).toBe(false);
      expect(xOf(played, 29)).toBeGreaterThan(START_X);
      expect(keyEvents(played)).toEqual([
        '25 P1 jump-attack',
        '30 P1 jump-attack block 4',
        '30 P2 blockstun',
      ]);
    });

    it('projectile (no proximity box): walks back to the wall and blocks it there', () => {
      const played = scenario(PROXIMITY.projectile, 50);
      expect(stateAt(played, 50).combat[0].projectiles).toHaveLength(1);
      expect(guardOf(played, 130).some(Boolean)).toBe(false);
      const block = keyEvents(played).find((line) => line.includes('block'));
      expect(block).toMatch(/^\d+ P1 fireball block 6$/);
      const frame = Number(block?.split(' ')[0]);
      expect(xOf(played, frame)).toBe(93_000);
    });

    it('throw (no proximity box): holding back does not matter, it is thrown', () => {
      const played = scenario(PROXIMITY.throw, 10);
      expect(guardOf(played, 3).some(Boolean)).toBe(false);
      expect(keyEvents(played)).toEqual([
        '0 P1 throw',
        '3 P1 throw connects',
        '3 P2 thrown',
        '23 P1 throw hit 90',
        '23 P1 combo-end 1 90',
      ]);
    });
  },
);
