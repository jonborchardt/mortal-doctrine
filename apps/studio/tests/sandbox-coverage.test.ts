// The Combat Sandbox handles everything the M2b sessions do: together the scenario and
// counterplay sessions (`sandbox-sessions.ts`) visit every combat action kind, every stun kind,
// the proximity `guarding` flag and a projectile in flight, and on every tick of every one `play`
// checks the clips, the overlay's boxes, the HUD view and the readouts. The training dummy's
// guarding behaviours and its playback run against the throw, the sweep, the launcher and the
// fireball.
import type { InputFrame } from '@mortal-doctrine/sim-core';
import type { SimulationState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { A1, A3, A5, A6, DOWN, LEFT, play, presses, RIGHT, type Session } from './sandbox-session';
import * as sessions from './sandbox-sessions';

type Action = SimulationState['combat'][0]['action'];
type StunKind = Extract<Action, { kind: 'stun' }>['stun'];
// Records, so that a new kind fails to compile here until it is covered.
const ACTION_KINDS: Record<Action['kind'], true> = {
  neutral: true,
  move: true,
  throw: true,
  stun: true,
};
const STUN_KINDS: Record<StunKind, true> = {
  hitstun: true,
  blockstun: true,
  'air-blockstun': true,
  air: true,
  landing: true,
  falling: true,
  down: true,
  wakeup: true,
  thrown: true,
};

/** Every session of the scenario and counterplay tests, by name. */
const ALL: readonly (readonly [string, Session])[] = [
  ...Object.entries(sessions).filter(
    (entry): entry is [string, Session] => typeof entry[1] === 'object' && 'p1' in entry[1],
  ),
  ...Object.entries(sessions.PROXIMITY).map(
    ([name, session]) => [`PROXIMITY ${name}`, session] as const,
  ),
];
// Long sessions under a loaded test run.
const TIMEOUT = 30_000;

describe('the M2b sessions in the sandbox', () => {
  const actions = new Set<string>();
  const stuns = new Set<string>();
  let guarding = false;
  let projectile = false;

  // `play` checks the clips, boxes, HUD and readouts on every tick.
  it.each(ALL)(
    '%s plays through the sandbox',
    (_name, session) => {
      for (const { state } of play(session).ticks) {
        for (const { action, guarding: guard, projectiles = [] } of state.combat) {
          actions.add(action.kind);
          if (action.kind === 'stun') stuns.add(action.stun);
          guarding ||= guard === true;
          projectile ||= projectiles.length > 0;
        }
      }
    },
    TIMEOUT,
  );

  // Tests in a file run in order: this one sees every session above.
  it('together they visit every action and stun kind, the guarding flag and a projectile in flight', () => {
    // Seven scenario sessions, six proximity cases and eleven counterplay sessions.
    expect(ALL).toHaveLength(24);
    expect([...actions].sort()).toEqual(Object.keys(ACTION_KINDS).sort());
    expect([...stuns].sort()).toEqual(Object.keys(STUN_KINDS).sort());
    expect(guarding).toBe(true);
    expect(projectile).toBe(true);
  });
});

describe('the training dummy against the M2b attacks', () => {
  /** A recorded player 2 sequence for playback: a walk in, a crouch, a light and a throw. */
  const RECORDING: readonly InputFrame[] = [LEFT, LEFT, LEFT, DOWN, DOWN | A1, 0, A5, 0];
  const ATTACKS = {
    throw: { start: { walk: 120 }, p1: presses({ 0: A5 }), frames: 90 },
    sweep: { start: { walk: 120 }, p1: presses({ 0: DOWN, 1: DOWN | A3 }), frames: 90 },
    launcher: { start: { walk: 120 }, p1: presses({ 0: A6 }), frames: 90 },
    fireball: {
      p1: presses({ 0: DOWN, 1: DOWN | RIGHT, 2: RIGHT, 3: RIGHT | A3 }),
      frames: 160,
    },
  } as const satisfies Record<string, Session>;

  it.each(
    (['block', 'block-after-first-hit', 'playback'] as const).flatMap((dummy) =>
      Object.entries(ATTACKS).map(([attack, session]) => [dummy, attack, session] as const),
    ),
  )(
    '%s against the %s',
    (dummy, _attack, session) => {
      const played = play({ ...session, p2: { dummy, recording: RECORDING } });
      expect(played.ticks).toHaveLength(played.start + session.frames);
    },
    TIMEOUT,
  );
});
