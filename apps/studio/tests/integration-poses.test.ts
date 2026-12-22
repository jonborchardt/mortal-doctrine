import type { AnimatedPose } from '@mortal-doctrine/animation';
import { SEED } from '@mortal-doctrine/match-view/testing';
import { createReplayPlayer } from '@mortal-doctrine/replay';
import {
  createInitialState,
  deserializeState,
  serializeState,
  step,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { expect, it } from 'vitest';
import { characterClip, characterPose, SESSION } from '../src/labs/fighters';
import { createSession, scriptedInputs } from '../src/labs/integration/session';

// 100 simulated seconds of the lab's scripted fight.
const FRAMES = 6000;

const posesOf = (state: SimulationState): [AnimatedPose, AnimatedPose] => [
  characterPose(state, 0),
  characterPose(state, 1),
];

// Four passes over the fight with deep comparisons: longer than Vitest's 5 s default on a loaded
// runner.
it(
  'the poses of a scripted fight are the same live, replayed, restored and computed twice',
  {
    timeout: 60_000,
  },
  () => {
    const script = scriptedInputs(SEED);
    const session = createSession(script);
    session.record();
    const live: [AnimatedPose, AnimatedPose][] = [];
    const clips = new Set<string>();
    let frozen = 0;
    for (let frame = 0; frame < FRAMES; frame++) {
      session.step();
      const { state } = session;
      const poses = posesOf(state);
      // The same snapshot twice and, every 25 frames, a copy of it through its serialized form.
      expect(posesOf(state)).toEqual(poses);
      if (frame % 25 === 0) expect(posesOf(deserializeState(serializeState(state)))).toEqual(poses);
      live.push(poses);
      for (const player of [0, 1] as const) clips.add(characterClip(state, player).clip.id);
      if (state.combat[0].hitstop > 0) frozen += 1;
    }
    session.stop();

    // The fight showed every move (the burst and the guard cancel out of stun and the fireball
    // included), every hit reaction (knockdown and wake-up included), both throws' sequences and
    // the thrown pose, both blocks and every movement clip, and froze for hits.
    expect([...clips].sort()).toEqual([
      'back-throw',
      'back-throw-sequence',
      'blockstun-crouching',
      'blockstun-standing',
      'burst',
      'crouch',
      'down',
      'falling',
      'fireball',
      'ground-bounce',
      'guard-cancel',
      'heavy',
      'hitstun-air',
      'hitstun-crouching',
      'hitstun-standing',
      'idle',
      'jump-attack',
      'landing',
      'launcher',
      'light',
      'low',
      'lunge',
      'overhead',
      'raise-staff',
      'special',
      'super',
      'sweep',
      'throw',
      'throw-sequence',
      'thrown',
      'wakeup',
      'walk-cycle',
      'wall-bounce',
    ]);
    expect(frozen).toBeGreaterThan(50);

    // Replayed from the recording.
    const replay = session.replay;
    if (!replay) throw new Error('the session kept no recording');
    const player = createReplayPlayer(replay);
    const replayed: [AnimatedPose, AnimatedPose][] = [];
    for (let tick = player.stepOnce(); tick; tick = player.stepOnce()) {
      replayed.push(posesOf(tick.state));
    }
    expect(player.desync).toBeNull();
    expect(replayed).toEqual(live);

    // A seek into the middle of the match, then on from there.
    const middle = FRAMES / 2;
    player.seek(middle);
    expect(posesOf(player.state)).toEqual(live[middle - 1]);

    // Stepped directly and restored from its serialized form every 500 frames.
    let state = createInitialState(SESSION);
    for (let frame = 0; frame < FRAMES; frame++) {
      if (frame % 500 === 250) state = deserializeState(serializeState(state));
      state = step(state, script(frame)).state;
      if (JSON.stringify(posesOf(state)) !== JSON.stringify(live[frame])) {
        expect(posesOf(state), `poses after tick ${frame}`).toEqual(live[frame]);
      }
    }
  },
);
