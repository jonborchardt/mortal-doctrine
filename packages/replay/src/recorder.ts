import { parseCommandList } from '@mortal-doctrine/commands';
import { arenaRulesSchema, DEFAULT_ARENA_RULES } from '@mortal-doctrine/movement';
import { parseFrameInputs, type FrameInputs } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  DEFAULT_HISTORY_CAPACITY,
  matchRulesSchema,
  serializeState,
  type InitialStateOptions,
  type InputProvider,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import {
  combatPairSchema,
  DEFAULT_COMBAT_PAIR,
  DEFAULT_MOVEMENT_PAIR,
  movementPairSchema,
  replayCharactersSchema,
  REPLAY_VERSION,
  type Replay,
  type ReplayChecksum,
} from './format';
import { digestInputs, EMPTY_INPUTS_DIGEST, formatHash, hashState } from './hash';

const DEFAULT_CHECKSUM_INTERVAL = 60;

export interface ReplayRecorderConfig {
  /** The options the recorded session was created with. */
  readonly options?: InitialStateOptions;
  /** Player 0's and player 1's character ids, written to the replay. Default none. */
  readonly characters?: readonly [string, string];
  /** Ticks between checksums, an integer >= 1. Default 60. */
  readonly checksumInterval?: number;
  /** The live state of the recorded session, e.g. `() => runner.state`. */
  readonly getState: () => SimulationState;
}

export interface ReplayRecorder {
  /** Ticks recorded so far. */
  readonly length: number;
  /** Wraps the host's provider; pass the result to the runner for every tick of the session. */
  provider(inner: InputProvider): InputProvider;
  /** Ends the recording and returns the replay. Later provider calls throw. */
  finish(): Replay;
}

/**
 * Records the inputs a session is stepped with, plus periodic checksums of its live state.
 * Throws unless `getState()` is currently `createInitialState(options)`.
 */
export function createReplayRecorder(config: ReplayRecorderConfig): ReplayRecorder {
  const { getState, checksumInterval = DEFAULT_CHECKSUM_INTERVAL } = config;
  if (!Number.isInteger(checksumInterval) || checksumInterval < 1) {
    throw new RangeError(`checksumInterval must be an integer >= 1, got ${checksumInterval}`);
  }
  const options = {
    seed: config.options?.seed ?? 0,
    historyCapacity: config.options?.historyCapacity ?? DEFAULT_HISTORY_CAPACITY,
    // Validated copies, so the replay does not alias the caller's objects.
    commands: parseCommandList(config.options?.commands ?? []),
    movement: movementPairSchema.parse(config.options?.movement ?? DEFAULT_MOVEMENT_PAIR),
    arena: arenaRulesSchema.parse(config.options?.arena ?? DEFAULT_ARENA_RULES),
    combat: combatPairSchema.parse(config.options?.combat ?? DEFAULT_COMBAT_PAIR),
    // Written only for a session with match rules: a replay without them plays as free play.
    ...(config.options?.match && { match: matchRulesSchema.parse(config.options.match) }),
  };
  const characters =
    config.characters === undefined ? undefined : replayCharactersSchema.parse(config.characters);
  if (serializeState(getState()) !== serializeState(createInitialState(options))) {
    throw new Error('Replay recording must start from createInitialState(options)');
  }

  const inputs: FrameInputs[] = [];
  const checksums: ReplayChecksum[] = [];
  let digest = EMPTY_INPUTS_DIGEST;
  let finished = false;

  const takeChecksum = (state: SimulationState) => {
    checksums.push({
      frame: state.frame,
      stateHash: hashState(state),
      inputsHash: formatHash(digest),
    });
  };

  return {
    get length() {
      return inputs.length;
    },
    provider: (inner) => (frame) => {
      if (finished) throw new Error('Replay recorder is finished');
      const state = getState();
      if (frame !== inputs.length || state.frame !== frame) {
        throw new Error(
          `Replay recording is non-contiguous: provider called for frame ${frame} with ` +
            `${inputs.length} ticks recorded and the state at frame ${state.frame}`,
        );
      }
      // Validated before anything is saved: a throwing or invalid inner provider leaves no
      // checksum behind for a later retry or `finish()` to duplicate.
      const frameInputs = parseFrameInputs(inner(frame));
      if (frame > 0 && frame % checksumInterval === 0) takeChecksum(state);
      inputs.push(frameInputs);
      digest = digestInputs(digest, frameInputs);
      return frameInputs;
    },
    finish() {
      if (finished) throw new Error('Replay recorder is finished');
      const state = getState();
      if (state.frame !== inputs.length) {
        throw new Error(
          `Cannot finish replay: the state is at frame ${state.frame} but ${inputs.length} ` +
            'ticks were recorded',
        );
      }
      finished = true;
      takeChecksum(state);
      return {
        replayVersion: REPLAY_VERSION,
        options,
        ...(characters && { characters }),
        checksumInterval,
        inputs,
        checksums,
      };
    },
  };
}
