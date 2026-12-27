// The Integration Lab's session, without React, DOM or Pixi objects: a scripted input generator
// and the record / playback session. The presentation order and the stage are
// `@mortal-doctrine/match-view`; the fighters are the mannequin character (`../fighters`). The
// lab and the Node tests in `apps/studio/tests` both run this module, so the tests exercise the
// session the lab shows.
import { MANNEQUIN } from '@mortal-doctrine/character-mannequin';
import { createTickSource, type Tick } from '@mortal-doctrine/match-view';
import {
  createReplayPlayer,
  createReplayRecorder,
  hashState,
  type Replay,
  type ReplayDesync,
  type ReplayPlayer,
  type ReplayRecorder,
} from '@mortal-doctrine/replay';
import { InputBit, type InputFrame } from '@mortal-doctrine/sim-core';
import {
  createSimulationRunner,
  type InputProvider,
  type SimulationRunner,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { SESSION } from '../fighters';

const { LEFT, RIGHT, UP, DOWN, A1, A2, A3, A4, A5, A6 } = InputBit;
const SEGMENT_FRAMES = 12;
/**
 * One held input per segment; the motions are spelled out over a segment's frames. The buttons
 * are the fixture move set's: A1 light (low when crouching), A2 overhead (jumping attack in the
 * air), A3 heavy (sweep when crouching), A4 lunge, A6 launcher, A5 throw (with left held, the
 * back throw for a fighter facing right), down + A4 the wall bounce, down + A6 the ground bounce,
 * a quarter circle with A1 on the first forward frame, the super for a fighter facing right with
 * 50 meter (the low without), a quarter circle with A3 on the first forward frame, the fireball
 * for a fighter facing right (each held to the first standing tick, ticket 0633), and a quarter circle with A2 one frame after the first forward
 * frame, the special for a fighter facing right. The A4 segment also taps A6 on its first frame
 * and the A3 segment A4: the chords of the burst and the guard cancel, which start only for a
 * fighter in hitstun with 1 focus or in a standing blockstun with 25 meter (a neutral fighter
 * starts the lunge or the heavy as without the tap; the second button is not held, so the next
 * segment's press of it is a new press). The order picks each segment's action from the
 * seeded mix: it was chosen so the seeded fight (`SEED`) shows every clip (the super's, the
 * burst's, the guard cancel's and the fireball's included), a hit and a block in its first 6000
 * frames, and only even contact intersections in the mirror run (the `integration-*` tests).
 * A change to the commands' windows, to the moves or to selection changes the fight and may need
 * another search of this order for the `integration-*` tests (the last, for ticket 0633's hold,
 * swapped the fireball's and the ground bounce's entries).
 */
const ACTIONS: readonly (InputFrame | ((phase: number) => InputFrame))[] = [
  LEFT | A5,
  DOWN,
  (phase) => (phase === 3 ? DOWN | A4 : DOWN),
  0,
  (phase) => (phase === 3 ? DOWN | A6 : DOWN),
  RIGHT,
  (phase) => (phase < 3 ? DOWN : phase < 6 ? DOWN | RIGHT : phase === 6 ? RIGHT | A1 : RIGHT),
  (phase) => (phase === 3 ? DOWN | A1 : DOWN),
  (phase) => (phase < 3 ? DOWN : phase < 6 ? DOWN | RIGHT : phase === 7 ? RIGHT | A2 : RIGHT),
  A2,
  A1,
  UP,
  (phase) => (phase < 3 ? DOWN : phase < 6 ? DOWN | RIGHT : phase === 6 ? RIGHT | A3 : RIGHT),
  UP | RIGHT,
  LEFT,
  A5,
  (phase) => (phase === 0 ? A3 | A4 : A3),
  A6,
  UP | LEFT,
  (phase) => (phase === 0 ? A4 | A6 : A4),
];

/** FNV-1a with a final avalanche, over numbers. Audio and effects keep the same mix private. */
function mix(...values: number[]): number {
  let h = 0x811c9dc5;
  for (const value of values) h = Math.imul(h ^ value, 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Seeded inputs for both players: walks, jumps, crouches, attacks and quarter circles in
 * 12-frame segments. A pure function of the seed and the frame, so a restored run can ask for
 * any frame's inputs again.
 */
export function scriptedInputs(seed: number): InputProvider {
  const player = (index: number, frame: number): InputFrame => {
    const segment = Math.floor(frame / SEGMENT_FRAMES);
    const action = ACTIONS[mix(seed, index, segment) % ACTIONS.length]!;
    return typeof action === 'function' ? action(frame % SEGMENT_FRAMES) : action;
  };
  return (frame) => [player(0, frame), player(1, frame)];
}

/** The last frame of a recording, or of its playback. */
export interface FinalFrame {
  readonly frame: number;
  readonly hash: string;
}

export interface Session {
  readonly mode: 'live' | 'recording' | 'playback';
  readonly state: SimulationState;
  readonly paused: boolean;
  /** The finished recording, until Record or Reset. */
  readonly replay: Replay | null;
  /** Where the recording ended. */
  readonly recorded: FinalFrame | null;
  /** Where the playback ended; null until it reaches the last frame. */
  readonly played: FinalFrame | null;
  readonly desync: ReplayDesync | null;
  setPaused(paused: boolean): void;
  /** Feeds host display time; returns the ticks run, oldest first. */
  advance(elapsedMs: number): readonly Tick[];
  /** Runs one tick regardless of pause. */
  step(): readonly Tick[];
  /** Restarts from the fixture, running, recording every tick. */
  record(): void;
  /** Ends the recording and pauses on its last frame. */
  stop(): void;
  /** Plays the recording from frame 0. */
  playReplay(): void;
  /** Back to the fixture, paused, with no recording. */
  reset(): void;
}

/** A live, recordable and replayable simulation session. `inputs` is asked once per live tick. */
export function createSession(inputs: InputProvider): Session {
  let runner: SimulationRunner = createSimulationRunner(SESSION);
  runner.pause();
  let recorder: ReplayRecorder | null = null;
  let replay: Replay | null = null;
  let recorded: FinalFrame | null = null;
  let player: ReplayPlayer | null = null;
  let played: FinalFrame | null = null;

  const live = createTickSource(() => runner.state, inputs);
  const sampled = live.inputs;
  let provider = sampled;
  const start = (record: boolean) => {
    runner = createSimulationRunner(SESSION);
    recorder = record
      ? createReplayRecorder({
          options: SESSION,
          characters: [MANNEQUIN.id, MANNEQUIN.id],
          getState: () => runner.state,
        })
      : null;
    provider = recorder ? recorder.provider(sampled) : sampled;
    replay = null;
    recorded = null;
    player = null;
    played = null;
  };
  const final = (state: SimulationState): FinalFrame => ({
    frame: state.frame,
    hash: hashState(state),
  });

  const playback = (current: ReplayPlayer, ticks: readonly Tick[]): readonly Tick[] => {
    if (!played && current.frame === current.length && !current.desync)
      played = final(current.state);
    return ticks;
  };

  return {
    get mode() {
      return player ? 'playback' : recorder ? 'recording' : 'live';
    },
    get state() {
      return player?.state ?? runner.state;
    },
    get paused() {
      return player?.paused ?? runner.paused;
    },
    get replay() {
      return replay;
    },
    get recorded() {
      return recorded;
    },
    get played() {
      return played;
    },
    get desync() {
      return player?.desync ?? null;
    },
    setPaused(paused) {
      const target = player ?? runner;
      if (paused) target.pause();
      else if (player) player.play();
      else runner.resume();
    },
    advance(elapsedMs) {
      const current = player;
      return current
        ? playback(current, current.advance(elapsedMs))
        : live.run(() => runner.advance(elapsedMs, provider).events);
    },
    step() {
      if (!player) return live.run(() => runner.stepOnce(provider));
      const tick = player.stepOnce();
      return playback(player, tick ? [tick] : []);
    },
    record: () => start(true),
    stop() {
      if (!recorder) return;
      // Dropped before `finish` can throw: an unfinishable recording cannot be continued either.
      const finished = recorder;
      recorder = null;
      provider = sampled;
      runner.pause();
      replay = finished.finish();
      recorded = final(runner.state);
    },
    playReplay() {
      if (!replay) return;
      player = createReplayPlayer(replay);
      played = null;
      player.play();
    },
    reset() {
      start(false);
      runner.pause();
    },
  };
}
