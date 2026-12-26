import { SEED } from '@mortal-doctrine/match-view/testing';
import {
  createReplayPlayer,
  deserializeReplay,
  hashState,
  serializeReplay,
} from '@mortal-doctrine/replay';
import { createRngState, nextBelow } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  deserializeState,
  serializeState,
  step,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { expect, it } from 'vitest';
import { SESSION } from '../src/labs/fighters';
import { createSession, scriptedInputs } from '../src/labs/integration/session';

// Ten simulated minutes at 60 Hz, and a little more so the run does not end on a checksum frame.
const FRAMES = 36_000 + 37;
const RESTORES = 24;

/** `count` distinct frames in [1, FRAMES), drawn from the seeded simulation RNG. */
function restoreFrames(count: number): Set<number> {
  const frames = new Set<number>();
  let rng = createRngState(SEED);
  while (frames.size < count) {
    const draw = nextBelow(rng, FRAMES - 1);
    rng = draw.rng;
    frames.add(draw.value + 1);
  }
  return frames;
}

/** Whether a fighter of `state` has a running timed mode (a non-empty `stateTimers`). */
const runningTimers = (state: SimulationState): boolean =>
  state.combat.some(({ stateTimers }) => Object.keys(stateTimers ?? {}).length > 0);

// The run is simulated three times (live, restored, replayed) with a state hash per tick, which
// takes longer than Vitest's 5 s default on a loaded CI runner.
it(
  'ten simulated minutes of scripted input are deterministic under restore and replay',
  { timeout: 120_000 },
  () => {
    const script = scriptedInputs(SEED);

    // The uninterrupted run, recorded through the session the lab uses.
    const session = createSession(script);
    session.record();
    const hashes: string[] = [];
    const events: (readonly SimulationEvent[])[] = [];
    // The first frame whose state (after the previous tick) has a timed mode running.
    let timed: number | undefined;
    for (let frame = 0; frame < FRAMES; frame++) {
      const [tick] = session.step();
      if (!tick) throw new Error(`no tick ran at frame ${frame}`);
      hashes.push(hashState(tick.state));
      events.push(tick.events);
      if (timed === undefined && runningTimers(tick.state)) timed = frame + 1;
    }
    session.stop();
    const finalHash = hashes.at(-1);
    expect(session.recorded).toEqual({ frame: FRAMES, hash: finalHash });

    // The script exercises every subsystem that emits events: commands, movement and, with the
    // fixture move set (ticket 0248), every combat event (throws, a throw tech, a rebound and
    // projectiles and, since ticket 0542, named-state changes included; since ticket 0635 the
    // resource changes).
    const types = new Set(events.flat().map((event) => event.type));
    expect([...types].sort()).toEqual([
      'block',
      'bounce',
      'combo',
      'combo-end',
      'command',
      'hit',
      'jump',
      'land',
      'move-end',
      'move-start',
      'projectile-remove',
      'projectile-spawn',
      'resource-change',
      'state-change',
      'stun-end',
      'stun-start',
      'throw',
      'throw-tech',
      'wall-contact',
    ]);
    // Every move of the mannequin starts at least once, for one player or the other: the fixture
    // move set and, since ticket 0547, its `fury-jab` (A1 in the overhead's fury stance). The
    // expected ids come from the fixture, not the session under test.
    const started = new Set(
      events.flat().flatMap((event) => (event.type === 'move-start' ? [event.move] : [])),
    );
    const expected = SESSION.combat[0].moves.map(({ id }) => id);
    expect(expected).toHaveLength(18);
    expect(expected).toContain('fury-jab');
    expect([...started].sort()).toEqual(expected.sort());

    // The same run again, serialized and restored at seeded random frames and, since ticket 0549,
    // on the first frame a timed mode (a `stateTimers` entry) runs.
    const seeded = restoreFrames(RESTORES);
    if (timed === undefined) throw new Error('no timed mode ran in the soak');
    const restores = new Set([...seeded, timed]);
    let timedRestores = 0;
    let state = createInitialState(SESSION);
    for (let frame = 0; frame < FRAMES; frame++) {
      if (restores.has(frame)) {
        const restored = deserializeState(serializeState(state));
        if (runningTimers(state)) {
          timedRestores++;
          expect(restored.combat.map((fighter) => fighter.stateTimers)).toEqual(
            state.combat.map((fighter) => fighter.stateTimers),
          );
        }
        state = restored;
      }
      const result = step(state, script(frame));
      state = result.state;
      if (hashState(state) !== hashes[frame]) {
        expect.fail(`state diverged from the uninterrupted run after tick ${frame}`);
      }
      // The deep comparison runs only to report a difference: 36,000 of them are slow.
      if (JSON.stringify(result.events) !== JSON.stringify(events[frame])) {
        expect(result.events, `events of tick ${frame}`).toEqual(events[frame]);
      }
    }
    expect(timedRestores).toBeGreaterThan(0);

    // The recording, through its export format, replays without a desync to the same state.
    const recording = session.replay;
    if (!recording) throw new Error('the session kept no recording');
    const replay = deserializeReplay(serializeReplay(recording));
    expect(replay.inputs).toHaveLength(FRAMES);
    const player = createReplayPlayer(replay);
    player.seek(player.length);
    expect(player.desync).toBeNull();
    expect(player.frame).toBe(FRAMES);
    expect(hashState(player.state)).toBe(finalHash);

    console.log(
      `integration soak: ${FRAMES} frames, ${events.flat().length} events, ` +
        `${RESTORES} restores at frames ${[...seeded].sort((a, b) => a - b).join(' ')}, ` +
        `${timedRestores} restores in a timed mode (the added one at frame ${timed}), ` +
        `${replay.checksums.length} replay checksums, final hash ${finalHash}`,
    );
  },
);
