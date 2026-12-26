// The game's session headless, for the M4.16 tests (ticket 0592): what `apps/game/src/match.ts`
// builds for a match (`SEED`, `sessionOptions` of the two loaded characters, the church's arena
// rules, `DEFAULT_MATCH_RULES`), a match played to its end by two policies with the inputs it
// used recorded, and the recording replayed through the replay export format.
import { CHURCH } from '@mortal-doctrine/arena-church';
import { BISHOP } from '@mortal-doctrine/character-bishop';
import { createMission } from '@mortal-doctrine/character-bishop/testing';
import { DERVISH } from '@mortal-doctrine/character-dervish';
import { createCaravan, createWhirlwind } from '@mortal-doctrine/character-dervish/testing';
import { loadCharacter, SEED, sessionOptions } from '@mortal-doctrine/match-view';
import {
  createReplayPlayer,
  createReplayRecorder,
  deserializeReplay,
  hashState,
  serializeReplay,
} from '@mortal-doctrine/replay';
import { InputBit, type FrameInputs } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  createSimulationRunner,
  DEFAULT_MATCH_RULES,
  step,
  type InitialStateOptions,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { idle, play, type Policy } from '@mortal-doctrine/simulation/testing';

export type FighterId = 'bishop' | 'dervish';

const LOADED = { bishop: loadCharacter(BISHOP), dervish: loadCharacter(DERVISH) } as const;

/** The options the game creates a match of `one` (player 0) against `two` with. */
export function gameSession(
  one: FighterId,
  two: FighterId,
  seed: number = SEED,
): InitialStateOptions {
  return { ...freePlay(one, two), seed, match: DEFAULT_MATCH_RULES };
}

/** The game's session without match rules: free play, for an exchange from a crafted state. */
export const freePlay = (one: FighterId, two: FighterId): InitialStateOptions => ({
  seed: SEED,
  ...sessionOptions([LOADED[one], LOADED[two]]),
  arena: CHURCH.rules,
});

/** A policy per round: `rounds[0]` in round 1, and so on (the last for any later round). */
export const byRound =
  (...rounds: readonly Policy[]): Policy =>
  (state, player) => {
    const policy = rounds[Math.min(state.match?.round ?? 1, rounds.length) - 1];
    return policy ? policy(state, player) : 0;
  };

/**
 * Walks in to arm's length, presses A1 (the light) once, then does nothing: a round that runs to
 * time-out, won on health by one hit.
 */
export function jabOnce(): Policy {
  let pressed = false;
  return (state, player) => {
    if (pressed || state.match?.phase !== 'fight') return 0;
    const me = state.fighters[player];
    const other = state.fighters[player === 0 ? 1 : 0];
    if (Math.abs(other.x - me.x) > 7500) return me.facing === 1 ? InputBit.RIGHT : InputBit.LEFT;
    pressed = true;
    return InputBit.A1;
  };
}

/** A match played to its end: every tick's inputs, state hash, events and match phase. */
export interface PlayedMatch {
  readonly inputs: readonly FrameInputs[];
  /** The hash after each tick; `undefined` where `hashAt` skipped it (never the last tick). */
  readonly hashes: readonly (string | undefined)[];
  readonly events: readonly (readonly SimulationEvent[])[];
  readonly phases: readonly string[];
}

/**
 * Plays `options` to `match-end` (at most `maxTicks`), each tick's frames from the two policies,
 * optionally passed through `alter` (the soak's noise), hashing the ticks `hashAt` accepts (all
 * by default) and the last. Throws if the match does not end.
 */
export function playToEnd(
  options: InitialStateOptions,
  policies: readonly [Policy, Policy],
  {
    alter = (frame) => frame,
    hashAt = () => true,
    maxTicks = 40_000,
  }: {
    readonly alter?: (frame: FrameInputs) => FrameInputs;
    readonly hashAt?: (tick: number) => boolean;
    readonly maxTicks?: number;
  } = {},
): PlayedMatch {
  let state = createInitialState(options);
  const inputs: FrameInputs[] = [];
  const hashes: (string | undefined)[] = [];
  const events: (readonly SimulationEvent[])[] = [];
  const phases: string[] = [];
  while (state.match?.phase !== 'match-end') {
    if (inputs.length >= maxTicks) throw new Error(`no match-end within ${maxTicks} ticks`);
    const frame = alter([policies[0](state, 0), policies[1](state, 1)]);
    const result = step(state, frame);
    state = result.state;
    const phase = state.match?.phase ?? 'none';
    hashes.push(hashAt(inputs.length) || phase === 'match-end' ? hashState(state) : undefined);
    inputs.push(frame);
    events.push(result.events);
    phases.push(phase);
  }
  return { inputs, hashes, events, phases };
}

/** The state after tick `tick` of `inputs` (the state `play` restarts from). */
export const stateAfter = (
  options: InitialStateOptions,
  inputs: readonly FrameInputs[],
  tick: number,
): SimulationState =>
  play(inputs.slice(0, tick + 1), createInitialState(options)).at(-1)?.state ??
  createInitialState(options);

/**
 * Records `inputs` through the production runner and the replay recorder, sends the recording
 * through its export format and plays it back to its end: the player's desync, frame and hash.
 */
export function replayed(
  options: InitialStateOptions,
  characters: readonly [FighterId, FighterId],
  inputs: readonly FrameInputs[],
) {
  const runner = createSimulationRunner(options);
  const recorder = createReplayRecorder({ options, characters, getState: () => runner.state });
  const provider = recorder.provider((frame) => inputs[frame] ?? [0, 0]);
  for (let tick = 0; tick < inputs.length; tick++) runner.stepOnce(provider);
  const player = createReplayPlayer(deserializeReplay(serializeReplay(recorder.finish())));
  player.seek(player.length);
  return { desync: player.desync, frame: player.frame, hash: hashState(player.state) };
}

/**
 * The three scripted matches of the M4.16 acceptance, each over exactly three rounds. Bishop v
 * Dervish: Mission against Whirlwind as they play (player 1, player 0, player 1 win by KO).
 * Bishop v Bishop: Mission against a fighter who does nothing, then the other way round, then
 * Mission against Mission: the match is mirror-symmetric in round 3, which ends in a double KO
 * (a draw). Dervish v Dervish: Whirlwind against nothing, then nothing against Caravan, then one
 * light and the timer: a time-out won on health.
 */
export const MATCHES = [
  {
    name: 'Bishop v Dervish',
    fighters: ['bishop', 'dervish'],
    policies: (): [Policy, Policy] => [createMission(), createWhirlwind()],
  },
  {
    name: 'Bishop v Bishop',
    fighters: ['bishop', 'bishop'],
    policies: (): [Policy, Policy] => [
      byRound(createMission(), idle, createMission()),
      byRound(idle, createMission(), createMission()),
    ],
  },
  {
    name: 'Dervish v Dervish',
    fighters: ['dervish', 'dervish'],
    policies: (): [Policy, Policy] => [
      byRound(createWhirlwind(), idle, jabOnce()),
      byRound(idle, createCaravan(), idle),
    ],
  },
] as const satisfies readonly {
  readonly name: string;
  readonly fighters: readonly [FighterId, FighterId];
  readonly policies: () => [Policy, Policy];
}[];
