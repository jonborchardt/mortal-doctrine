// The scripted sessions of the M2b scenario and counterplay tests (`sandbox-m2b-scenarios`,
// `sandbox-counterplay`), shared with the coverage test (`sandbox-coverage`). Every session
// starts from the playground's initial state, so each one replays from its inputs: resources
// are earned in play (a lunge hit gains 20 meter), never set. Frames are counted from the
// session's start (after its walk-in); the positions are in sub-units.
//
// Starts: `right-corner` is the corner reset's walk-in, which leaves player 1 at 87000 and
// player 2 at 93000 against the right wall (6000 apart, pushboxes touching); `{ walk: 120 }`
// walks player 1 in for 120 ticks, which leaves them touching at 69000 and 75000; without a
// start they are at 24000 and 72000.
import {
  A1,
  A2,
  A3,
  A4,
  A5,
  A6,
  DOWN,
  LEFT,
  presses,
  RIGHT,
  UP,
  type Session,
} from './sandbox-session';

const WALK_IN = { walk: 120 } as const;
/** Player 2 (on the right) holds back. */
const HOLD_BACK = () => RIGHT;
/** Quarter-circle forward + heavy for player 1 from `frame`: the fireball starts on `frame + 3`. */
const fireball = (frame: number) => ({
  [frame]: DOWN,
  [frame + 1]: DOWN | RIGHT,
  [frame + 2]: RIGHT,
  [frame + 3]: RIGHT | A3,
});

/**
 * Lunge into throw, in the corner against player 2 holding back: player 1 steps back to 10000
 * apart (0..9), lunges on 20 (blocked on 24, player 2 free on 37 and throw-protected to 42),
 * throws on 43, the tick its lunge ends; the throw connects on 46 and deals 90 on 66.
 */
const LUNGE_THROW_PRESSES = presses({ 20: A4, 43: A5 });
const LUNGE_THROW_P1 = (frame: number) => (frame < 10 ? LEFT : LUNGE_THROW_PRESSES(frame));
export const LUNGE_THROW: Session = {
  start: 'right-corner',
  p1: LUNGE_THROW_P1,
  p2: HOLD_BACK,
  frames: 100,
};
/** The same, and player 2 presses throw (back + A5) on 48, two ticks into the tech window. */
export const LUNGE_THROW_TECH: Session = {
  ...LUNGE_THROW,
  p2: (frame) => (frame === 48 ? RIGHT | A5 : RIGHT),
  frames: 70,
};

/**
 * Sweep, knockdown and a meaty light, in the corner: the sweep (down on 0, down + A3 on 1) hits
 * on 7 and knocks player 2 down; it wakes up and is free on 54. Player 1's light on 51 is active
 * on 54 and 55, the first tick player 2 can act.
 */
const SWEEP_MEATY_P1 = presses({ 0: DOWN, 1: DOWN | A3, 51: A1 });
/** Player 2 presses its light on its first free tick. */
export const SWEEP_MEATY_PRESS: Session = {
  start: 'right-corner',
  p1: SWEEP_MEATY_P1,
  p2: (frame) => (frame === 54 ? A1 : 0),
  frames: 80,
};
/** Player 2 holds back throughout. */
export const SWEEP_MEATY_BLOCK: Session = { ...SWEEP_MEATY_PRESS, p2: HOLD_BACK };

/** The combo of `JUGGLE` starts on this frame. */
export const JUGGLE_START = 120;
/** The three lunges that earn `JUGGLE`'s meter, before its walk back (84..113). */
const JUGGLE_PRELUDE = presses({ 0: A4, 30: A4, 60: A4 });
const JUGGLE_COMBO = presses({
  0: A6,
  41: A1,
  59: DOWN,
  60: DOWN | A4,
  97: DOWN,
  98: DOWN | RIGHT,
  99: RIGHT,
  100: RIGHT | A1,
});
/**
 * Launcher, juggle, wall bounce and super, mid-screen. First player 1 earns the super's 50 meter
 * with three lunge hits (0, 30, 60: 20 each), which push player 2 toward the wall; then both walk
 * left (84..113) back to 69000 and 75000. From `JUGGLE_START` (offsets below): the launcher on 0
 * (hits on 6); a walk in (28..39) and the light on 41, which hits the falling player 2 on 44; a
 * walk in (55..58), down on 59 and the wall bounce (down + A4) on 60, which hits on 67 and sends
 * it into the right wall, off which it rebounds on 82; quarter-circle forward on 97..99 and the
 * super on 100, which hits the rebounding player 2 on 108. Player 2 stands.
 */
export const JUGGLE: Session = {
  start: WALK_IN,
  p1: (frame) => {
    if (frame < 84) return JUGGLE_PRELUDE(frame);
    if (frame < 114) return LEFT;
    const t = frame - JUGGLE_START;
    // Every combo input is non-zero; the walk-ins fill the frames between them.
    return JUGGLE_COMBO(t) || ((t >= 28 && t < 40) || (t >= 55 && t < 59) ? RIGHT : 0);
  },
  p2: (frame) => (frame >= 84 && frame < 114 ? LEFT : 0),
  frames: 290,
};

/** Quarter-circle forward + heavy for player 2 (on the right, so forward is LEFT) on 0..3. */
const P2_FIREBALL = [DOWN, DOWN | LEFT, LEFT, LEFT | A3];
/** A fireball each from the start positions on the same frames: the projectiles clash on 42. */
export const FIREBALL_CLASH: Session = {
  p1: presses(fireball(0)),
  p2: (frame) => P2_FIREBALL[frame] ?? 0,
  frames: 60,
};
/**
 * Player 1's fireball from the start positions (it spawns on 15 and reaches player 2 on 79);
 * player 2 starts its overhead (12 frames of startup) on 72, so it is hit in that startup.
 */
export const FIREBALL_COUNTER: Session = {
  p1: presses(fireball(0)),
  p2: (frame) => (frame === 72 ? A2 : 0),
  frames: 110,
};

/**
 * The proximity guard against each attack type, player 2 holding back throughout. From touching
 * (6000 apart): the overhead (the one move with a `proximity` box) on 0, the heavy (a mid) on 0,
 * the low (down on 0, down + A1 on 1) and the throw on 0; the jump attack, a high, from a
 * forward jump on 0 with A2 on 25; and from the start positions the fireball.
 */
export const PROXIMITY = {
  overhead: { start: WALK_IN, p1: presses({ 0: A2 }), p2: HOLD_BACK, frames: 30 },
  mid: { start: WALK_IN, p1: presses({ 0: A3 }), p2: HOLD_BACK, frames: 30 },
  low: { start: WALK_IN, p1: presses({ 0: DOWN, 1: DOWN | A1 }), p2: HOLD_BACK, frames: 30 },
  'airborne high': {
    start: WALK_IN,
    p1: presses({ 0: UP | RIGHT, 25: A2 }),
    p2: HOLD_BACK,
    frames: 50,
  },
  projectile: { p1: presses(fireball(0)), p2: HOLD_BACK, frames: 130 },
  throw: { start: WALK_IN, p1: presses({ 0: A5 }), p2: HOLD_BACK, frames: 30 },
} as const satisfies Record<string, Session>;

// Counterplay: in each, the option's user ends worse off through the opponent's choice.

/** Player 1's heavy, blocked on 4 (-4); player 2 presses its light on 20, its first free tick. */
export const STRIKE_PRESSURE: Session = {
  start: WALK_IN,
  p1: presses({ 0: A3, 24: A1 }),
  p2: (frame) => (frame < 10 ? RIGHT : frame === 20 ? A1 : 0),
  frames: 45,
};
/** Player 2 walks back out of reach (0..7); player 1's throw on 4 whiffs; player 2 lunges on 10. */
export const THROW_WHIFF: Session = {
  start: WALK_IN,
  p1: presses({ 4: A5 }),
  p2: (frame) => (frame < 8 ? RIGHT : frame === 10 ? A4 : 0),
  frames: 40,
};
/** Player 2 holds back; player 1 throws on 0. */
export const GUARD_THROWN: Session = {
  start: WALK_IN,
  p1: presses({ 0: A5 }),
  p2: HOLD_BACK,
  frames: 75,
};
/** Player 2 jumps straight up on 0 and holds back in the air; player 1's heavy on 34. */
export const AIR_GUARD_HEAVY: Session = {
  start: WALK_IN,
  p1: presses({ 34: A3 }),
  p2: (frame) => (frame === 0 ? UP : RIGHT),
  frames: 60,
};
/** The same jump; player 1's overhead (`airUnblockable`) on 22, active from 34. */
export const AIR_GUARD_OVERHEAD: Session = { ...AIR_GUARD_HEAVY, p1: presses({ 22: A2 }) };
/**
 * Player 2 retreats from the start positions, holding back throughout; player 1 walks in (0..159)
 * and throws on 160.
 */
export const RETREAT: Session = {
  p1: (frame) => (frame < 160 ? RIGHT : frame === 160 ? A5 : 0),
  p2: HOLD_BACK,
  frames: 200,
};
/** Player 1's fireball from touching (it starts on 3); player 2 lunges on 3. */
export const FIREBALL_LUNGED: Session = {
  start: WALK_IN,
  p1: presses(fireball(0)),
  p2: (frame) => (frame === 3 ? A4 : 0),
  frames: 40,
};
/** Player 1's launcher on 0, blocked on 6 (-6); player 2 lunges on 22, its first free tick. */
export const LAUNCHER_BLOCKED: Session = {
  start: WALK_IN,
  p1: presses({ 0: A6 }),
  p2: (frame) => (frame < 12 ? RIGHT : frame === 22 ? A4 : 0),
  frames: 50,
};
/**
 * In the corner: player 1's light hits on 3 (player 2 in hitstun until 19) and player 1 stops,
 * holding back from 14 when its light ends; player 2 bursts (A4 + A6) late, on 12; player 1
 * blocks it, is free on 30 and its heavy on 30 hits the burst's recovery.
 */
export const BURST_BLOCKED: Session = {
  start: 'right-corner',
  p1: (frame) => (frame === 0 ? A1 : frame >= 14 && frame < 30 ? LEFT : frame === 30 ? A3 : 0),
  p2: (frame) => (frame === 12 ? A4 | A6 : 0),
  frames: 60,
};
/** The guard cancel session's light, on this frame. */
export const GUARD_CANCEL_LIGHT = 100;
/**
 * In the corner: player 2 earns 40 meter with two lunge hits (0, 40), which push player 1 out to
 * 79000; player 1 walks back in (70..94). Then (offsets from `GUARD_CANCEL_LIGHT`) player 1's light
 * on 0 is blocked on 3 (player 2 holding back from -5); player 2's guard cancel (A3 + A4) on 11,
 * out of the blockstun, is active on 15; player 1, holding back from 14 when its light ends,
 * blocks it, is free on 29 and its heavy on 29 hits the guard cancel's recovery.
 */
export const GUARD_CANCEL_BLOCKED: Session = {
  start: 'right-corner',
  p1: (frame) => {
    const t = frame - GUARD_CANCEL_LIGHT;
    if (frame >= 70 && frame < 95) return RIGHT;
    return t === 0 ? A1 : t >= 14 && t < 29 ? LEFT : t === 29 ? A3 : 0;
  },
  p2: (frame) => {
    const t = frame - GUARD_CANCEL_LIGHT;
    if (frame === 0 || frame === 40) return A4;
    return t === 11 ? A3 | A4 : t >= -5 && t < 11 ? RIGHT : 0;
  },
  frames: 160,
};
/**
 * In the corner: player 1 earns 60 meter with three lunge hits (0, 40, 80), then supers on 120
 * (quarter-circle forward on 117..119); player 2 holds back from 110 and blocks it on 128, is
 * free on 155 and its light on 155 hits the super's recovery.
 */
export const SUPER_BLOCKED: Session = {
  start: 'right-corner',
  p1: presses({ 0: A4, 40: A4, 80: A4, 117: DOWN, 118: DOWN | RIGHT, 119: RIGHT, 120: RIGHT | A1 }),
  p2: (frame) => (frame >= 110 && frame < 140 ? RIGHT : frame === 155 ? A1 : 0),
  frames: 180,
};

/** Every named session above, by name: the coverage test plays them all. */
export const SESSIONS: readonly (readonly [string, Session])[] = [
  ['LUNGE_THROW', LUNGE_THROW],
  ['LUNGE_THROW_TECH', LUNGE_THROW_TECH],
  ['SWEEP_MEATY_PRESS', SWEEP_MEATY_PRESS],
  ['SWEEP_MEATY_BLOCK', SWEEP_MEATY_BLOCK],
  ['JUGGLE', JUGGLE],
  ['FIREBALL_CLASH', FIREBALL_CLASH],
  ['FIREBALL_COUNTER', FIREBALL_COUNTER],
  ...Object.entries(PROXIMITY).map(([name, session]) => [`PROXIMITY ${name}`, session] as const),
  ['STRIKE_PRESSURE', STRIKE_PRESSURE],
  ['THROW_WHIFF', THROW_WHIFF],
  ['GUARD_THROWN', GUARD_THROWN],
  ['AIR_GUARD_HEAVY', AIR_GUARD_HEAVY],
  ['AIR_GUARD_OVERHEAD', AIR_GUARD_OVERHEAD],
  ['RETREAT', RETREAT],
  ['FIREBALL_LUNGED', FIREBALL_LUNGED],
  ['LAUNCHER_BLOCKED', LAUNCHER_BLOCKED],
  ['BURST_BLOCKED', BURST_BLOCKED],
  ['GUARD_CANCEL_BLOCKED', GUARD_CANCEL_BLOCKED],
  ['SUPER_BLOCKED', SUPER_BLOCKED],
];
