import { DEFAULT_FIGHTER_COMBAT_DATA, type FighterCombatData } from '@mortal-doctrine/combat';
import {
  combatBlockScript,
  combatBrawlScript,
  combatChainScript,
  combatCycleScript,
  CHAIN_COMBAT_DATA,
  CHAIN_COMMANDS,
  COMBAT_LAB_ARENA,
  FIXTURE_COMBAT_DATA,
  FIXTURE_COMMANDS,
} from '@mortal-doctrine/combat/testing';
import { commandCycleScript, GENERIC_COMMANDS } from '@mortal-doctrine/commands/testing';
import { DEFAULT_ARENA_RULES, DEFAULT_MOVEMENT_PARAMETERS } from '@mortal-doctrine/movement';
import { RAMPED_MOVEMENT_PARAMETERS } from '@mortal-doctrine/movement/testing';
import { InputBit, TICK_MS, type FrameInputs } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  createSimulationRunner,
  DEFAULT_HISTORY_CAPACITY,
  deserializeState,
  serializeState,
  type InitialStateOptions,
  type InputProvider,
  type SimulationEvent,
} from '@mortal-doctrine/simulation';
import { runFrames, SEEDED_OPTIONS, walkCycleScript } from '@mortal-doctrine/simulation/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  createReplayPlayer,
  createReplayRecorder,
  deserializeReplay,
  hashState,
  replaySchema,
  serializeReplay,
  type Replay,
  type ReplayPlayer,
} from '../src/index';

const MATCH_TICKS = 99 * 60;

const DEFAULT_COMBAT = [DEFAULT_FIGHTER_COMBAT_DATA, DEFAULT_FIGHTER_COMBAT_DATA] as const;

/** What the recorder stores for a session created without `movement`, `arena` and `combat`. */
const DEFAULT_MOVEMENT_AND_ARENA = {
  movement: [DEFAULT_MOVEMENT_PARAMETERS, DEFAULT_MOVEMENT_PARAMETERS],
  arena: DEFAULT_ARENA_RULES,
  combat: DEFAULT_COMBAT,
};

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

/**
 * Records `ticks` single steps of `script`; also returns the live serialized state per frame and
 * the events each live tick emitted.
 */
function record(ticks: number, script: InputProvider = walkCycleScript, checksumInterval = 60) {
  const runner = createSimulationRunner(SEEDED_OPTIONS);
  const recorder = createReplayRecorder({
    options: SEEDED_OPTIONS,
    checksumInterval,
    getState: () => runner.state,
  });
  const provider = recorder.provider(script);
  const live = [serializeState(runner.state)];
  const events: (readonly SimulationEvent[])[] = [];
  for (let i = 0; i < ticks; i++) {
    events.push(runner.stepOnce(provider));
    live.push(serializeState(runner.state));
  }
  return { replay: deepFreeze(recorder.finish()), live, events };
}

/** A JSON copy of `replay` with one tick's inputs replaced. */
function tamper(replay: Replay, tick: number, change: (inputs: FrameInputs) => FrameInputs) {
  const copy = deserializeReplay(serializeReplay(replay));
  return {
    ...copy,
    inputs: copy.inputs.map((inputs, i) => (i === tick ? change(inputs) : inputs)),
  };
}

/** `replay` as a mutable JSON value, for building malformed files. */
function asJson(replay: Replay) {
  return JSON.parse(serializeReplay(replay)) as {
    replayVersion: unknown;
    options: Record<string, unknown>;
    checksumInterval: unknown;
    inputs: unknown[];
    checksums: { frame: number; stateHash: string; inputsHash: string }[];
  };
}

describe('record and play back', () => {
  let replay: Replay;
  let live: string[];
  let events: (readonly SimulationEvent[])[];
  beforeAll(() => {
    ({ replay, live, events } = record(MATCH_TICKS));
  });

  it('reproduces a 99 second session byte for byte at every checksum frame', () => {
    expect(replay.inputs).toHaveLength(MATCH_TICKS);
    expect(replay.checksums.map((checksum) => checksum.frame)).toEqual(
      Array.from({ length: MATCH_TICKS / 60 }, (_, i) => (i + 1) * 60),
    );
    const player = createReplayPlayer(replay);
    expect(player.paused).toBe(true);
    expect(player.frame).toBe(0);
    expect(player.length).toBe(MATCH_TICKS);
    for (const { frame } of replay.checksums) {
      while (player.frame < frame) {
        const result = player.stepOnce();
        expect(result?.state).toBe(player.state);
      }
      expect(serializeState(player.state)).toBe(live[frame]);
    }
    expect(player.frame).toBe(MATCH_TICKS);
    expect(serializeState(player.state)).toBe(live[MATCH_TICKS]);
    expect(player.desync).toBeNull();
    expect(player.stepOnce()).toBeNull();
    expect(player.frame).toBe(MATCH_TICKS);
  });

  it('hands out the events the live run emitted, tick by tick', () => {
    const player = createReplayPlayer(replay);
    for (let frame = 0; frame < MATCH_TICKS; frame++) {
      const result = player.stepOnce();
      expect(result?.events).toEqual(events[frame]);
      for (const event of result?.events ?? []) expect(event.frame).toBe(frame);
    }
    // Not vacuous: the walk cycle emits events.
    expect(events.filter((tick) => tick.length > 0).length).toBeGreaterThan(0);
  });

  it('hands out the same ticks however playback is paced, after seeking back and forth', () => {
    const FROM = 1000;
    const reference = createReplayPlayer(replay);
    reference.seek(FROM);
    const expected: { frame: number; events: readonly SimulationEvent[] }[] = [];
    for (let result = reference.stepOnce(); result; result = reference.stepOnce())
      expected.push({ frame: result.state.frame - 1, events: result.events });

    for (const elapsedMs of [TICK_MS / 3, TICK_MS, TICK_MS * 2.5, 1000]) {
      const player = createReplayPlayer(replay);
      player.seek(3000);
      player.seek(500);
      player.seek(FROM);
      player.play();
      const played: typeof expected = [];
      while (!player.paused) {
        for (const result of player.advance(elapsedMs))
          played.push({ frame: result.state.frame - 1, events: result.events });
      }
      expect(player.frame).toBe(MATCH_TICKS);
      expect(played).toEqual(expected);
    }
  });

  it('seeks without handing out events, forwards and backwards', () => {
    const player = createReplayPlayer(replay);
    expect(player.seek(2000)).toBeUndefined();
    expect(player.seek(100)).toBeUndefined();
    expect(player.frame).toBe(100);
    // The next tick played is the one after the seek target, with that frame's live events.
    expect(player.stepOnce()?.events).toEqual(events[100]);
  });

  it('plays in whole 60 Hz ticks, only while playing, and stops at the end', () => {
    const player = createReplayPlayer(replay);
    expect(player.advance(1000)).toEqual([]);
    player.play();
    expect(player.paused).toBe(false);
    expect(player.advance(TICK_MS * 3).length).toBe(3);
    expect(player.advance(TICK_MS / 2).length).toBe(0);
    const [last] = player.advance(TICK_MS / 2);
    expect(last?.state).toBe(player.state);
    expect(serializeState(player.state)).toBe(live[4]);
    player.pause();
    expect(player.advance(1000)).toEqual([]);

    player.seek(MATCH_TICKS - 2);
    player.play();
    expect(player.advance(TICK_MS * 10).length).toBe(2);
    expect(player.frame).toBe(MATCH_TICKS);
    expect(player.paused).toBe(true);
    expect(player.desync).toBeNull();
    player.play();
    expect(player.paused).toBe(true);
  });

  it('serializes a 99 second replay to under 200 kB and round-trips it', () => {
    const json = serializeReplay(replay);
    expect(json.length).toBeLessThan(200_000);
    expect(deserializeReplay(json)).toEqual(replay);
  });

  it('seeks to the same state as stepping to the frame, in any order', () => {
    const player = createReplayPlayer(replay);
    for (const frame of [MATCH_TICKS, 0, 1, 120, 77, 3000, 2999, 60, MATCH_TICKS, 1, 0]) {
      player.seek(frame);
      const fresh = createReplayPlayer(replay);
      while (fresh.frame < frame) fresh.stepOnce();
      expect(player.frame).toBe(frame);
      expect(serializeState(player.state)).toBe(serializeState(fresh.state));
      expect(serializeState(player.state)).toBe(live[frame]);
      expect(player.desync).toBeNull();
    }
    for (const frame of [-1, MATCH_TICKS + 1, 1.5, Number.NaN]) {
      expect(() => player.seek(frame)).toThrow(/Seek frame must be an integer in \[0, 5940\]/);
    }
    expect(player.frame).toBe(0);
  });
});

describe('recorder', () => {
  it('records exactly what the inner provider returned, beyond the gameplay history', () => {
    const runner = createSimulationRunner(SEEDED_OPTIONS);
    const recorder = createReplayRecorder({
      options: SEEDED_OPTIONS,
      getState: () => runner.state,
    });
    const returned: FrameInputs[] = [];
    const provider = recorder.provider((frame) => {
      const inputs = walkCycleScript(frame);
      returned.push(inputs);
      return inputs;
    });
    for (let i = 0; i < 40; i++) {
      runner.stepOnce(provider);
      expect(runner.advance(TICK_MS * 5, provider).ticks).toBe(5);
    }
    runner.pause();
    expect(runner.advance(1000, provider).ticks).toBe(0);
    expect(recorder.length).toBe(240);
    runner.stepOnce(provider);

    const replay = recorder.finish();
    expect(replay.inputs).toHaveLength(241);
    expect(replay.inputs.length).toBeGreaterThan(runner.state.input.capacity);
    expect(replay.inputs).toEqual(returned);
    expect(replay.options).toEqual({
      ...SEEDED_OPTIONS,
      commands: [],
      ...DEFAULT_MOVEMENT_AND_ARENA,
    });
    expect(replaySchema.parse(replay)).toEqual(replay);
  });

  it('takes checksums at exact interval frames however ticks are batched', () => {
    const runner = createSimulationRunner(SEEDED_OPTIONS);
    const recorder = createReplayRecorder({
      options: SEEDED_OPTIONS,
      checksumInterval: 50,
      getState: () => runner.state,
    });
    const provider = recorder.provider(walkCycleScript);
    const batches = new Set<number>();
    for (let i = 0; i < 100; i++)
      batches.add(runner.advance(((i * 7) % 16) * TICK_MS, provider).ticks);
    expect(Math.min(...batches)).toBe(0);
    expect(Math.max(...batches)).toBe(15);
    const replay = recorder.finish();
    const ticks = runner.state.frame;

    expect(ticks % 50).not.toBe(0);
    expect(replay.checksums.map((checksum) => checksum.frame)).toEqual([
      ...Array.from({ length: Math.floor(ticks / 50) }, (_, i) => (i + 1) * 50),
      ticks,
    ]);
    expect(replay).toEqual(record(ticks, walkCycleScript, 50).replay);
  });

  it('stores explicit default options', () => {
    const runner = createSimulationRunner();
    const replay = createReplayRecorder({ getState: () => runner.state }).finish();
    expect(replay.options).toEqual({
      seed: 0,
      historyCapacity: DEFAULT_HISTORY_CAPACITY,
      commands: [],
      movement: [DEFAULT_MOVEMENT_PARAMETERS, DEFAULT_MOVEMENT_PARAMETERS],
      arena: DEFAULT_ARENA_RULES,
      combat: [
        {
          maxHealth: 1000,
          buffer: 0,
          moves: [],
          hurtboxes: { standing: [], crouching: [], airborne: [] },
        },
        {
          maxHealth: 1000,
          buffer: 0,
          moves: [],
          hurtboxes: { standing: [], crouching: [], airborne: [] },
        },
      ],
    });
    expect(replay.checksumInterval).toBe(60);
  });

  it('finishes a zero-tick recording with one checksum at frame 0 that plays back', () => {
    const { replay } = record(0);
    expect(replay.inputs).toEqual([]);
    expect(replay.checksums.map((checksum) => checksum.frame)).toEqual([0]);
    const player = createReplayPlayer(deserializeReplay(serializeReplay(replay)));
    player.play();
    expect(player.advance(1000)).toEqual([]);
    expect(player.stepOnce()).toBeNull();
    player.seek(0);
    expect(player.desync).toBeNull();
    expect(serializeState(player.state)).toBe(serializeState(createInitialState(SEEDED_OPTIONS)));
  });

  it('rejects a session that is not at its initial state', () => {
    const state = runFrames(createInitialState(SEEDED_OPTIONS), walkCycleScript, 1).state;
    expect(() => createReplayRecorder({ options: SEEDED_OPTIONS, getState: () => state })).toThrow(
      /must start from createInitialState/,
    );
    // Right frame, wrong options.
    const runner = createSimulationRunner();
    expect(() =>
      createReplayRecorder({ options: SEEDED_OPTIONS, getState: () => runner.state }),
    ).toThrow(/must start from createInitialState/);
    expect(() =>
      createReplayRecorder({ checksumInterval: 0, getState: () => runner.state }),
    ).toThrow(/checksumInterval must be an integer >= 1/);
  });

  it('rejects non-contiguous frames, invalid inner results and a mismatched finish', () => {
    const runner = createSimulationRunner(SEEDED_OPTIONS);
    const recorder = createReplayRecorder({
      options: SEEDED_OPTIONS,
      getState: () => runner.state,
    });
    const provider = recorder.provider(walkCycleScript);
    expect(() => provider(1)).toThrow(/non-contiguous.*frame 1 with 0 ticks recorded/);
    runner.stepOnce(provider);
    // Stepping the session without the recorder leaves the recording behind the state.
    runner.stepOnce(walkCycleScript);
    expect(() => provider(1)).toThrow(/non-contiguous.*state at frame 2/);
    expect(() => recorder.finish()).toThrow(/state is at frame 2 but 1 ticks were recorded/);

    const other = createSimulationRunner(SEEDED_OPTIONS);
    const strict = createReplayRecorder({ options: SEEDED_OPTIONS, getState: () => other.state });
    const bad = strict.provider(() => [0, 1 << 10]);
    expect(() => other.stepOnce(bad)).toThrow(/Invalid FrameInputs/);
    expect(strict.length).toBe(0);
    expect(other.state.frame).toBe(0);
    strict.finish();
    expect(() => other.stepOnce(strict.provider(walkCycleScript))).toThrow(/finished/);
    expect(() => strict.finish()).toThrow(/finished/);
  });

  it('leaves no checksum behind when the inner provider fails on a checksum frame', () => {
    const runner = createSimulationRunner(SEEDED_OPTIONS);
    const recorder = createReplayRecorder({
      options: SEEDED_OPTIONS,
      checksumInterval: 3,
      getState: () => runner.state,
    });
    let failure: 'throw' | 'invalid' | null = null;
    const provider = recorder.provider((frame) => {
      if (failure === 'throw') throw new Error('device lost');
      return failure === 'invalid' ? [0, 1 << 10] : walkCycleScript(frame);
    });
    for (let i = 0; i < 3; i++) runner.stepOnce(provider);
    // Frame 3 is a checksum frame; both failures leave the session and the recording at it.
    failure = 'throw';
    expect(() => runner.stepOnce(provider)).toThrow('device lost');
    failure = 'invalid';
    expect(() => runner.stepOnce(provider)).toThrow(/Invalid FrameInputs/);
    expect(recorder.length).toBe(3);
    // A retry records the tick with one checksum for frame 3.
    failure = null;
    runner.stepOnce(provider);
    failure = 'throw';
    for (let i = 0; i < 2; i++) runner.stepOnce(recorder.provider(walkCycleScript));
    // Finishing straight after a failure on checksum frame 6 takes that checksum once.
    expect(() => runner.stepOnce(provider)).toThrow('device lost');
    const replay = recorder.finish();
    expect(replay.checksums.map((checksum) => checksum.frame)).toEqual([3, 6]);
    expect(replaySchema.parse(replay)).toEqual(replay);
    expect(replay).toEqual(record(6, walkCycleScript, 3).replay);
  });

  it('never mutates the states it reads', () => {
    let state = deepFreeze(createInitialState(SEEDED_OPTIONS));
    const recorder = createReplayRecorder({
      options: SEEDED_OPTIONS,
      checksumInterval: 2,
      getState: () => state,
    });
    const provider = recorder.provider(walkCycleScript);
    for (let i = 0; i < 5; i++) {
      state = deepFreeze(runFrames(state, (frame) => provider(frame), 1).state);
    }
    expect(recorder.finish().checksums.map((checksum) => checksum.frame)).toEqual([2, 4, 5]);
  });
});

describe('a session with command definitions', () => {
  // SEEDED_OPTIONS keeps 8 history frames, too few for GENERIC_COMMANDS.
  const COMMAND_OPTIONS = {
    seed: 0x9e37_79b9,
    historyCapacity: 60,
    commands: GENERIC_COMMANDS,
  } satisfies InitialStateOptions;
  // More than one 112-frame cycle of the command scripts; checksums at 60, 120 and 150.
  const TICKS = 150;
  let replay: Replay;
  let live: string[];
  let events: SimulationEvent[];
  beforeAll(() => {
    const runner = createSimulationRunner(COMMAND_OPTIONS);
    const recorder = createReplayRecorder({
      options: COMMAND_OPTIONS,
      getState: () => runner.state,
    });
    const provider = recorder.provider(commandCycleScript);
    live = [serializeState(runner.state)];
    events = [];
    for (let i = 0; i < TICKS; i++) {
      events.push(...runner.stepOnce(provider));
      live.push(serializeState(runner.state));
    }
    replay = deepFreeze(recorder.finish());
  });
  const without = (mutate: (options: Record<string, unknown>) => void) => {
    const json = asJson(replay);
    mutate(json.options);
    return JSON.stringify(json);
  };

  it('records the definitions and plays back identically on every frame', () => {
    expect(replay.options).toEqual({ ...COMMAND_OPTIONS, ...DEFAULT_MOVEMENT_AND_ARENA });
    // Not vacuous: commands were recognized and the definitions are in the state.
    expect(events.some((event) => event.type === 'command')).toBe(true);
    expect(deserializeState(live[TICKS]!).commands.definitions).toEqual(GENERIC_COMMANDS);

    const imported = deserializeReplay(serializeReplay(replay));
    expect(imported).toEqual(replay);
    const player = createReplayPlayer(imported);
    for (let frame = 0; frame <= TICKS; frame++) {
      expect(player.frame).toBe(frame);
      expect(serializeState(player.state)).toBe(live[frame]);
      expect(player.stepOnce() !== null).toBe(frame < TICKS);
    }
    expect(player.desync).toBeNull();
  });

  it('seeks forwards and backwards to the live state and steps on from there', () => {
    const player = createReplayPlayer(deserializeReplay(serializeReplay(replay)));
    for (const frame of [70, TICKS, 45, 0, 119]) {
      player.seek(frame);
      expect(serializeState(player.state)).toBe(live[frame]);
      for (let next = frame + 1; next <= Math.min(frame + 20, TICKS); next++) {
        expect(player.stepOnce()).not.toBeNull();
        expect(serializeState(player.state)).toBe(live[next]);
      }
      expect(player.desync).toBeNull();
    }
  });

  it.each([
    ['dropped', (options: Record<string, unknown>) => delete options.commands],
    ['emptied', (options: Record<string, unknown>) => (options.commands = [])],
  ])('reports a desync at the first checksum when the definitions are %s', (_name, mutate) => {
    const stripped = deserializeReplay(without(mutate));
    expect(stripped.options.commands).toEqual([]);
    for (const reach of [
      (player: ReplayPlayer) => player.seek(TICKS),
      (player: ReplayPlayer) => {
        player.play();
        for (let i = 0; i < 100; i++) player.advance(TICK_MS * 10);
      },
    ]) {
      const player = createReplayPlayer(stripped);
      reach(player);
      expect(player.frame).toBe(60);
      expect(player.desync?.frame).toBe(60);
      expect(player.desync?.actual.stateHash).not.toBe(player.desync?.expected.stateHash);
    }
  });

  it('refuses to record when the options omit the session definitions', () => {
    const runner = createSimulationRunner(COMMAND_OPTIONS);
    const { seed, historyCapacity } = COMMAND_OPTIONS;
    expect(() =>
      createReplayRecorder({ options: { seed, historyCapacity }, getState: () => runner.state }),
    ).toThrow('Replay recording must start from createInitialState(options)');
    runner.stepOnce(commandCycleScript);
    expect(() =>
      createReplayRecorder({ options: COMMAND_OPTIONS, getState: () => runner.state }),
    ).toThrow('Replay recording must start from createInitialState(options)');
  });

  it('rejects malformed definitions on import, naming the path', () => {
    const importing = (commands: unknown) => () =>
      deserializeReplay(without((options) => (options.commands = commands)));
    const [first, second] = GENERIC_COMMANDS;
    expect(importing('none')).toThrow(/Invalid replay: replay\.options\.commands: /);
    expect(importing([{ ...first, id: undefined }])).toThrow(/replay\.options\.commands\.0\.id: /);
    expect(importing([first, { ...second, id: first?.id }])).toThrow(
      /replay\.options\.commands\.1\.id: duplicate id "quarter-circle"/,
    );
    // GENERIC_COMMANDS[3] is the spin: a 30-frame window, more than 20 frames of history.
    expect(() => deserializeReplay(without((options) => (options.historyCapacity = 20)))).toThrow(
      /replay\.options\.commands\.3: needs 30 history frames, more than historyCapacity 20/,
    );
  });
});

describe('a session with movement parameters and arena rules', () => {
  const { LEFT, RIGHT, UP } = InputBit;
  const OPTIONS = {
    seed: 0x9e37_79b9,
    historyCapacity: 30,
    commands: [],
    movement: [RAMPED_MOVEMENT_PARAMETERS, DEFAULT_MOVEMENT_PARAMETERS],
    arena: { width: 80_000, maxSeparation: 50_000 },
    // No moves: what the recorder stores for a session created without `combat`.
    combat: DEFAULT_COMBAT,
  } satisfies InitialStateOptions;
  // Player one jumps forward every 50 frames and walks back in between; player two walks to the
  // right wall, so the pushboxes, the separation limit and the arena width all matter.
  const script: InputProvider = (frame) => [frame % 50 === 0 ? UP | RIGHT : LEFT, RIGHT];
  // Checksums at 60, 120 and 150.
  const TICKS = 150;
  let replay: Replay;
  let live: string[];
  let events: SimulationEvent[];
  beforeAll(() => {
    const runner = createSimulationRunner(OPTIONS);
    const recorder = createReplayRecorder({ options: OPTIONS, getState: () => runner.state });
    const provider = recorder.provider(script);
    live = [serializeState(runner.state)];
    events = [];
    for (let i = 0; i < TICKS; i++) {
      events.push(...runner.stepOnce(provider));
      live.push(serializeState(runner.state));
    }
    replay = deepFreeze(recorder.finish());
  });
  const importing = (mutate: (options: Record<string, unknown>) => void) => () => {
    const json = asJson(replay);
    mutate(json.options);
    return deserializeReplay(JSON.stringify(json));
  };

  it('records the options and plays back identically on every frame', () => {
    expect(replay.options).toEqual(OPTIONS);
    // Not vacuous: the session jumped, landed and reached a wall.
    for (const type of ['jump', 'land', 'wall-contact'])
      expect(events.some((event) => event.type === type)).toBe(true);
    expect(replay.checksums.map((checksum) => checksum.frame)).toEqual([60, 120, TICKS]);

    const imported = deserializeReplay(serializeReplay(replay));
    expect(imported).toEqual(replay);
    const player = createReplayPlayer(imported);
    for (let frame = 0; frame <= TICKS; frame++) {
      expect(player.frame).toBe(frame);
      expect(serializeState(player.state)).toBe(live[frame]);
      expect(player.stepOnce() !== null).toBe(frame < TICKS);
    }
    expect(player.desync).toBeNull();
  });

  it('seeks forwards and backwards to the live state and steps on from there', () => {
    const player = createReplayPlayer(deserializeReplay(serializeReplay(replay)));
    for (const frame of [70, TICKS, 45, 0, 119, TICKS, 0]) {
      player.seek(frame);
      expect(serializeState(player.state)).toBe(live[frame]);
      for (let next = frame + 1; next <= Math.min(frame + 20, TICKS); next++) {
        expect(player.stepOnce()).not.toBeNull();
        expect(serializeState(player.state)).toBe(live[next]);
      }
      expect(player.desync).toBeNull();
    }
  });

  it.each(['movement', 'arena'] as const)(
    'reports a desync at the first checksum when %s falls back to the default',
    (key) => {
      const stripped = importing((options) => delete options[key])();
      expect(stripped.options).toEqual({ ...OPTIONS, [key]: DEFAULT_MOVEMENT_AND_ARENA[key] });
      const player = createReplayPlayer(stripped);
      player.seek(TICKS);
      expect(player.frame).toBe(60);
      expect(player.desync?.frame).toBe(60);
      expect(player.desync?.actual.stateHash).not.toBe(player.desync?.expected.stateHash);
    },
  );

  it('stores copies, so later changes to the caller objects do not reach the replay', () => {
    const options = JSON.parse(JSON.stringify(OPTIONS)) as typeof OPTIONS;
    const runner = createSimulationRunner(options);
    const recorder = createReplayRecorder({ options, getState: () => runner.state });
    Object.assign(options.movement[0], { walkForwardSpeed: 1 });
    Object.assign(options.movement[0].pushboxes.standing, { width: 2 });
    Object.assign(options.movement, { 1: RAMPED_MOVEMENT_PARAMETERS });
    Object.assign(options.arena, { width: 1, maxSeparation: 1 });
    expect(recorder.finish().options).toEqual(OPTIONS);
  });

  it('refuses to record when the options omit the session movement or arena', () => {
    const runner = createSimulationRunner(OPTIONS);
    const { movement, arena, ...rest } = OPTIONS;
    for (const options of [rest, { ...rest, movement }, { ...rest, arena }]) {
      expect(() => createReplayRecorder({ options, getState: () => runner.state })).toThrow(
        'Replay recording must start from createInitialState(options)',
      );
    }
  });

  it('rejects malformed movement and arena on import, naming the path', () => {
    const [ramped, standard] = OPTIONS.movement;
    const movement = (value: unknown) => importing((options) => (options.movement = value));
    expect(movement([{ ...ramped, walkForwardSpeed: 0 }, standard])).toThrow(
      /Invalid replay: replay\.options\.movement\.0\.walkForwardSpeed: /,
    );
    const odd = { ...standard.pushboxes, airborne: { width: 4001, height: 8000 } };
    expect(movement([ramped, { ...standard, pushboxes: odd }])).toThrow(
      /replay\.options\.movement\.1\.pushboxes\.airborne\.width: must be even/,
    );
    expect(movement([ramped, { ...standard, gravity: undefined }])).toThrow(
      /replay\.options\.movement\.1\.gravity: /,
    );
    // Not a 2-tuple.
    expect(movement([ramped])).toThrow(/replay\.options\.movement/);
    expect(movement([ramped, standard, standard])).toThrow(/replay\.options\.movement/);
    expect(movement('fast')).toThrow(/replay\.options\.movement: /);

    const arena = (value: unknown) => importing((options) => (options.arena = value));
    expect(arena({ width: 0 })).toThrow(/replay\.options\.arena\.width: /);
    expect(arena({ width: 80_000.5 })).toThrow(/replay\.options\.arena\.width: /);
    expect(arena({})).toThrow(/replay\.options\.arena\.width: /);
    expect(arena({ width: 80_000, maxSeparation: 80_001 })).toThrow(
      /replay\.options\.arena\.maxSeparation: must be at most the arena width 80000/,
    );
    // Combinations `createInitialState` rejects: the widest pushboxes are 8000 and 6000 wide.
    expect(arena({ width: 13_998 })).toThrow(
      /replay\.options\.arena: .*arena\.width: must be at least 14000/,
    );
    expect(arena({ width: 80_000, maxSeparation: 7000 })).toThrow(
      /replay\.options\.arena: .*arena\.maxSeparation: must be greater than 7000/,
    );
    expect(arena({ width: 14_000, maxSeparation: 7001 })).not.toThrow();
  });
});

describe('a session with combat options', () => {
  const OPTIONS = {
    seed: 0x9e37_79b9,
    historyCapacity: 30,
    commands: FIXTURE_COMMANDS,
    movement: [DEFAULT_MOVEMENT_PARAMETERS, RAMPED_MOVEMENT_PARAMETERS],
    arena: DEFAULT_ARENA_RULES,
    combat: [FIXTURE_COMBAT_DATA, { ...FIXTURE_COMBAT_DATA, moves: [] }],
  } satisfies InitialStateOptions;
  // Fifteen 240-frame loops of the combat script; a checksum every 60 frames.
  const TICKS = 3600;
  let replay: Replay;
  let finalState: string;
  let events: SimulationEvent[];
  beforeAll(() => {
    const runner = createSimulationRunner(OPTIONS);
    const recorder = createReplayRecorder({ options: OPTIONS, getState: () => runner.state });
    const provider = recorder.provider(combatCycleScript);
    events = [];
    for (let i = 0; i < TICKS; i++) events.push(...runner.stepOnce(provider));
    finalState = serializeState(runner.state);
    replay = deepFreeze(recorder.finish());
  });
  const importing = (mutate: (options: Record<string, unknown>) => void) => () => {
    const json = asJson(replay);
    mutate(json.options);
    return deserializeReplay(JSON.stringify(json));
  };
  const combat = (value: unknown) => importing((options) => (options.combat = value));
  /** Player 0's data with one move changed. */
  const withMove = (index: number, change: object): FighterCombatData => ({
    ...FIXTURE_COMBAT_DATA,
    moves: FIXTURE_COMBAT_DATA.moves.map((move, i) =>
      i === index ? { ...move, ...change } : move,
    ),
  });

  it('records the options and plays to the end with the live hash, also after export', () => {
    expect(replay.options).toEqual(OPTIONS);
    // Not vacuous: moves in all three stances started, and ended both ways.
    const started = events.flatMap((event) => (event.type === 'move-start' ? [event.move] : []));
    expect([...new Set(started)].sort()).toEqual(
      ['air-jab', 'air-kick', 'flick', 'jab', 'sweep', 'two-hit'].sort(),
    );
    const reasons = events.flatMap((event) => (event.type === 'move-end' ? [event.reason] : []));
    expect([...new Set(reasons)].sort()).toEqual(['completed', 'landed']);
    expect(events.every((event) => event.type !== 'move-start' || event.player === 0)).toBe(true);

    const imported = deserializeReplay(serializeReplay(replay));
    expect(imported).toEqual(replay);
    for (const source of [replay, imported]) {
      const player = createReplayPlayer(source);
      const played: SimulationEvent[] = [];
      let result;
      while ((result = player.stepOnce())) played.push(...result.events);
      expect(player.frame).toBe(TICKS);
      expect(player.desync).toBeNull();
      expect(serializeState(player.state)).toBe(finalState);
      expect(hashState(player.state)).toBe(replay.checksums.at(-1)?.stateHash);
      expect(played).toEqual(events);
    }
  });

  it('reports a desync at the first checksum when combat falls back to the default', () => {
    // The moves' commands stay defined, so only the missing moves differ.
    const stripped = importing((options) => delete options.combat)();
    expect(stripped.options).toEqual({ ...OPTIONS, combat: DEFAULT_COMBAT });
    const player = createReplayPlayer(stripped);
    player.seek(TICKS);
    expect(player.frame).toBe(60);
    expect(player.desync?.frame).toBe(60);
    expect(player.desync?.actual.stateHash).not.toBe(player.desync?.expected.stateHash);
  });

  it('stores copies, so later changes to the caller objects do not reach the replay', () => {
    const options = JSON.parse(JSON.stringify(OPTIONS)) as typeof OPTIONS;
    const runner = createSimulationRunner(options);
    const recorder = createReplayRecorder({ options, getState: () => runner.state });
    const stored = recorder.finish().options.combat;
    expect(stored).toEqual(OPTIONS.combat);
    expect(stored).not.toBe(options.combat);
    expect(stored[0]).not.toBe(options.combat[0]);
    expect(stored[0].moves[0]).not.toBe(options.combat[0].moves[0]);
    Object.assign(options.combat[0].moves[0] ?? {}, { startup: 99 });
    Object.assign(options.combat[0].hurtboxes, { standing: [] });
    Object.assign(options.combat, { 1: FIXTURE_COMBAT_DATA });
    expect(stored).toEqual(OPTIONS.combat);
  });

  it('refuses to record when the options omit the session combat data', () => {
    const runner = createSimulationRunner(OPTIONS);
    const { combat: recorded, ...rest } = OPTIONS;
    expect(() => createReplayRecorder({ options: rest, getState: () => runner.state })).toThrow(
      'Replay recording must start from createInitialState(options)',
    );
    expect(() =>
      createReplayRecorder({
        options: { ...rest, combat: [recorded[0], recorded[0]] },
        getState: () => runner.state,
      }),
    ).toThrow('Replay recording must start from createInitialState(options)');
  });

  it('rejects malformed combat data on import, naming the path', () => {
    const [first, second] = OPTIONS.combat;
    expect(combat('none')).toThrow(/Invalid replay: replay\.options\.combat: /);
    expect(combat([first])).toThrow(/replay\.options\.combat/);
    expect(combat([first, second, second])).toThrow(/replay\.options\.combat/);
    expect(combat([withMove(1, { startup: 1.5 }), second])).toThrow(
      /replay\.options\.combat\.0\.moves\.1\.startup: /,
    );
    expect(combat([withMove(0, { active: 0 }), second])).toThrow(
      /replay\.options\.combat\.0\.moves\.0\.active: /,
    );
    expect(combat([withMove(2, { id: 'jab' }), second])).toThrow(
      /replay\.options\.combat\.0\.moves\.2\.id: duplicate id "jab"/,
    );
    expect(combat([first, { ...second, hurtboxes: { standing: [], crouching: [] } }])).toThrow(
      /replay\.options\.combat\.1\.hurtboxes\.airborne: /,
    );
    expect(combat([first, { ...second, extra: true }])).toThrow(/replay\.options\.combat\.1: /);
    // The hit reaction fields of a hitbox (M2.03) are required and non-negative.
    const jabBox = (change: object) =>
      withMove(0, {
        hitboxes: FIXTURE_COMBAT_DATA.moves[0]?.hitboxes.map((range) => ({
          ...range,
          boxes: range.boxes.map((box) => ({ ...box, ...change })),
        })),
      });
    for (const field of ['hitstop', 'hitstun', 'pushback']) {
      expect(combat([jabBox({ [field]: -1 }), second])).toThrow(
        `replay.options.combat.0.moves.0.hitboxes.0.boxes.0.${field}: `,
      );
      expect(combat([first, jabBox({ [field]: undefined })])).toThrow(
        `replay.options.combat.1.moves.0.hitboxes.0.boxes.0.${field}: `,
      );
    }
  });

  it('rejects a move whose command is not among options.commands, never blaming the arena', () => {
    const failing = (attempt: () => unknown): string => {
      try {
        attempt();
      } catch (cause) {
        return cause instanceof Error ? cause.message : String(cause);
      }
      throw new Error('expected the import to throw');
    };
    const renamed = failing(combat([withMove(0, { command: 'taunt' }), OPTIONS.combat[1]]));
    expect(renamed).toContain('replay.options.combat.0.moves.0.command: unknown command "taunt"');
    expect(renamed).not.toContain('options.arena');

    const second = failing(combat([OPTIONS.combat[0], withMove(3, { command: 'taunt' })]));
    expect(second).toContain('replay.options.combat.1.moves.3.command');
    expect(second).not.toContain('options.arena');

    // Dropping the definitions leaves every move without its command: one issue per move.
    const dropped = failing(importing((options) => delete options.commands));
    for (let move = 0; move < FIXTURE_COMBAT_DATA.moves.length; move++) {
      expect(dropped).toContain(`replay.options.combat.0.moves.${move}.command`);
    }
    expect(dropped).not.toContain('options.arena');
    // An arena that is too small is still reported under the arena.
    expect(importing((options) => (options.arena = { width: 12_000 }))).toThrow(
      /replay\.options\.arena: .*arena\.width: must be at least 14000/,
    );
  });
});

describe('tamper detection', () => {
  let replay: Replay;
  let live: string[];
  beforeAll(() => {
    ({ replay, live } = record(300));
  });
  const { A2, RIGHT } = InputBit;

  it.each([
    [100, 120],
    [119, 120],
    [120, 180],
    [299, 300],
  ])('a changed movement input at tick %i desyncs at checksum frame %i', (tick, frame) => {
    const tampered = tamper(replay, tick, ([p1, p2]) => [p1 ^ RIGHT, p2]);

    const player = createReplayPlayer(tampered);
    player.play();
    for (let i = 0; i < 100; i++) player.advance(TICK_MS * 10);
    expect(player.desync?.frame).toBe(frame);
    expect(player.desync?.actual.stateHash).not.toBe(player.desync?.expected.stateHash);
    const recorded = replay.checksums.find((checksum) => checksum.frame === frame);
    expect(recorded).toBeDefined();
    expect(player.desync?.expected).toEqual({
      stateHash: recorded?.stateHash,
      inputsHash: recorded?.inputsHash,
    });
    expect(player.frame).toBe(frame);
    expect(player.paused).toBe(true);
    // Nothing moves past the desync frame.
    player.play();
    expect(player.paused).toBe(true);
    expect(player.advance(1000)).toEqual([]);
    expect(player.stepOnce()).toBeNull();
    player.seek(300);
    expect(player.frame).toBe(frame);

    const seeker = createReplayPlayer(tampered);
    seeker.seek(300);
    expect(seeker.frame).toBe(frame);
    expect(seeker.desync).toEqual(player.desync);
    // Frames before the changed tick still play, and seeking back clears the report.
    seeker.seek(tick);
    expect(seeker.desync).toBeNull();
    expect(serializeState(seeker.state)).toBe(live[tick]);
  });

  it('a changed input with no lasting state effect is detected by the inputs hash alone', () => {
    // SEEDED_OPTIONS keeps 8 history frames, so tick 100 has left the state by frame 120.
    const tampered = tamper(replay, 100, ([p1, p2]) => [p1 ^ A2, p2]);
    for (const reach of [
      (player: ReplayPlayer) => player.seek(300),
      (player: ReplayPlayer) => {
        while (player.stepOnce());
      },
    ]) {
      const player = createReplayPlayer(tampered);
      reach(player);
      expect(player.frame).toBe(120);
      expect(player.desync?.frame).toBe(120);
      expect(player.desync?.actual.stateHash).toBe(player.desync?.expected.stateHash);
      expect(player.desync?.actual.inputsHash).not.toBe(player.desync?.expected.inputsHash);
      expect(serializeState(player.state)).toBe(live[120]);
    }
  });
});

describe('deserializeReplay', () => {
  let replay: Replay;
  beforeAll(() => {
    ({ replay } = record(130));
  });
  /** Expectation on importing the fixture replay after `mutate` changed its JSON value. */
  const reject = (mutate: (json: ReturnType<typeof asJson>) => void) => {
    const json = asJson(replay);
    mutate(json);
    return expect(() => deserializeReplay(JSON.stringify(json)));
  };

  it('reads a replay exported without options.commands, movement, arena and combat as the defaults', () => {
    const json = asJson(replay);
    delete json.options.commands;
    delete json.options.movement;
    delete json.options.arena;
    delete json.options.combat;
    expect(json.options).toEqual(SEEDED_OPTIONS);
    const imported = deserializeReplay(JSON.stringify(json));
    expect(imported.options).toEqual({
      ...SEEDED_OPTIONS,
      commands: [],
      ...DEFAULT_MOVEMENT_AND_ARENA,
    });
    expect(imported).toEqual(replay);
    const player = createReplayPlayer(imported);
    player.seek(player.length);
    expect(player.frame).toBe(130);
    expect(player.desync).toBeNull();
  });

  it('rejects text that is not JSON', () => {
    expect(() => deserializeReplay('{"replayVersion":1,')).toThrow(/^Replay is not valid JSON: /);
    expect(() => deserializeReplay('')).toThrow(/^Replay is not valid JSON: /);
  });

  it('rejects missing and unknown versions, naming found and supported', () => {
    reject((json) => {
      json.replayVersion = 2;
    }).toThrow('Unsupported replayVersion 2; supported: 1');
    reject((json) => {
      json.replayVersion = '1';
    }).toThrow('Unsupported replayVersion "1"; supported: 1');
    reject((json) => {
      delete json.replayVersion;
    }).toThrow('Unsupported replayVersion undefined; supported: 1');
    expect(() => deserializeReplay('[1,2]')).toThrow(
      'Unsupported replayVersion undefined; supported: 1',
    );
    expect(() => deserializeReplay('"replay"')).toThrow(
      'Unsupported replayVersion undefined; supported: 1',
    );
  });

  it('rejects schema failures, naming the failing path', () => {
    reject((json) => {
      json.inputs[7] = [0, 1024];
    }).toThrow(/Invalid replay: replay\.inputs\.7\.1: /);
    reject((json) => {
      json.inputs[3] = [0];
    }).toThrow(/replay\.inputs\.3: /);
    reject((json) => {
      json.inputs[3] = [0, 1.5];
    }).toThrow(/replay\.inputs\.3\.1: /);
    reject((json) => {
      delete json.checksumInterval;
    }).toThrow(/replay\.checksumInterval: /);
    reject((json) => {
      json.checksumInterval = 0;
    }).toThrow(/replay\.checksumInterval: /);
    reject((json) => {
      delete (json as Partial<typeof json>).inputs;
    }).toThrow(/replay\.inputs: /);
    reject((json) => {
      json.options.seed = -1;
    }).toThrow(/replay\.options\.seed: /);
    reject((json) => {
      json.options.seed = 2 ** 32;
    }).toThrow(/replay\.options\.seed: /);
    reject((json) => {
      delete json.options.seed;
    }).toThrow(/replay\.options\.seed: /);
    reject((json) => {
      json.options.historyCapacity = 0;
    }).toThrow(/replay\.options\.historyCapacity: /);
    reject((json) => {
      json.options.historyCapacity = 601;
    }).toThrow(/replay\.options\.historyCapacity: /);
    reject((json) => {
      json.checksums[0]!.stateHash = 'XYZ';
    }).toThrow(/replay\.checksums\.0\.stateHash: expected 8 lowercase hex digits/);
  });

  it('rejects checksum frames that are empty, unordered, out of range or not final', () => {
    // The fixture has checksums at frames 60, 120 and 130.
    reject((json) => {
      json.checksums = [];
    }).toThrow(/replay\.checksums: needs at least one checksum/);
    reject((json) => {
      json.checksums[1]!.frame = 60;
    }).toThrow(/replay\.checksums\.1\.frame: frame 60 does not ascend from 60/);
    reject((json) => {
      json.checksums.reverse();
    }).toThrow(/does not ascend from/);
    reject((json) => {
      json.checksums[2]!.frame = 131;
    }).toThrow(/replay\.checksums\.2\.frame: frame 131 is outside 0\.\.130/);
    reject((json) => {
      json.checksums[0]!.frame = -1;
    }).toThrow(/replay\.checksums\.0\.frame: /);
    reject((json) => {
      json.checksums.pop();
    }).toThrow(
      /replay\.checksums\.1\.frame: last checksum frame 120 must equal the input count 130/,
    );
    reject((json) => {
      json.inputs.push([0, 0]);
    }).toThrow(/must equal the input count 131/);
  });
});

describe('character ids', () => {
  /** A short recording of `SEEDED_OPTIONS` with the given character ids. */
  const recordWith = (characters: readonly [string, string]) => {
    const runner = createSimulationRunner(SEEDED_OPTIONS);
    const recorder = createReplayRecorder({
      options: SEEDED_OPTIONS,
      characters,
      getState: () => runner.state,
    });
    const provider = recorder.provider(walkCycleScript);
    for (let i = 0; i < 130; i++) runner.stepOnce(provider);
    return { replay: recorder.finish(), hash: hashState(runner.state) };
  };

  it('are written by the recorder and survive serializeReplay and deserializeReplay', () => {
    const { replay, hash } = recordWith(['mannequin', 'mannequin']);
    expect(replay.characters).toEqual(['mannequin', 'mannequin']);
    const imported = deserializeReplay(serializeReplay(replay));
    expect(imported.characters).toEqual(['mannequin', 'mannequin']);
    expect(imported).toEqual(replay);
    const player = createReplayPlayer(imported);
    player.seek(player.length);
    expect(player.desync).toBeNull();
    expect(hashState(player.state)).toBe(hash);
  });

  it('are absent from a recording made without them, which imports and plays', () => {
    const { replay } = record(130);
    expect('characters' in replay).toBe(false);
    const json = serializeReplay(replay);
    expect(json).not.toContain('characters');
    const player = createReplayPlayer(deserializeReplay(json));
    player.seek(player.length);
    expect(player.frame).toBe(130);
    expect(player.desync).toBeNull();
  });

  it('reject an id that breaks the character id rule, naming replay.characters', () => {
    const { replay } = recordWith(['mannequin', 'mannequin']);
    const json = JSON.parse(serializeReplay(replay)) as { characters: unknown };
    json.characters = ['mannequin', 'Monk_One'];
    expect(() => deserializeReplay(JSON.stringify(json))).toThrow(
      'Invalid replay: replay.characters.1: id "Monk_One" must be kebab-case',
    );
    json.characters = ['mannequin'];
    expect(() => deserializeReplay(JSON.stringify(json))).toThrow(/replay\.characters/);
    expect(() => recordWith(['mannequin', 'Monk_One'])).toThrow('must be kebab-case');
  });
});

describe('hashState', () => {
  const initial = createInitialState(SEEDED_OPTIONS);
  const later = runFrames(initial, walkCycleScript, 200).state;

  it('is equal for equal states and differs between frames', () => {
    expect(hashState(later)).toBe(hashState(runFrames(initial, walkCycleScript, 200).state));
    expect(hashState(later)).toBe(hashState(deserializeState(serializeState(later))));
    expect(hashState(later)).not.toBe(hashState(initial));
    expect(hashState(later)).not.toBe(hashState(runFrames(later, walkCycleScript, 1).state));
    expect(hashState(later)).toMatch(/^[0-9a-f]{8}$/);
  });

  it('does not mutate its argument', () => {
    const before = serializeState(later);
    hashState(deepFreeze(later));
    expect(serializeState(later)).toBe(before);
  });

  it('matches the pinned value, so a change to state serialization is noticed', () => {
    // Re-pinned for M1.05: state gained `arena` and the full fighter movement state.
    // Re-pinned for M2.01: state gained the `combat` slice (per-fighter data and action).
    // Re-pinned for M2.02: combat data gained `maxHealth` and each fighter's entry `health`.
    // Re-pinned for M2.03: each fighter's combat entry gained `hitstop`.
    // Re-pinned for M2.05: combat data gained `buffer` and `cancels`, each fighter's entry
    // `buffered`, and the move action `blocked`.
    // Re-pinned for M2.06: each fighter's combat entry gained `combo`.
    // Re-pinned for M2b.05: `schemaVersion` is 2 (the hashed text is `serializeState`'s); these
    // two states themselves did not change.
    // Re-pinned for M2b.02: `schemaVersion` is 3; the two states again did not change.
    // Re-pinned for M2b.03: `schemaVersion` is 4; the two states again did not change.
    // Re-pinned for M2b.04: `schemaVersion` is 5; the two states again did not change (with
    // version 4 in the text they still hash to e4d3dc44 and 904ed4e7).
    // Re-pinned for M2b.06: `schemaVersion` is 6; the two states again did not change (they
    // declare no resources, so they have no `resources` entry; with version 5 in the text they
    // still hash to 07dc2c5d and 3aa12e60).
    // Re-pinned for M2b.09: `schemaVersion` is 7; the two states again did not change (no move
    // of theirs has `fromStun`; with version 6 in the text they still hash to efaaa0ce and
    // 976cc761).
    // Re-pinned for M2b.07: `schemaVersion` is 8; the two states again did not change (no move
    // of theirs has a `projectile`; with version 7 in the text they still hash to 7bcbf0f7 and
    // 4c70556a).
    // Re-pinned for M3.02: `schemaVersion` is 9; the two states again did not change (their
    // data declares no `state`, so they have no `state` entry; with version 8 in the text they
    // still hash to 6eb76238 and 5279a9fb).
    // Re-pinned for M4.02: `schemaVersion` is 10; the two states again did not change (they
    // are free play, created without match rules, so they have no `match` key; with version 9
    // in the text they still hash to 61ce57a1 and 255eafd4).
    // Re-pinned for M4.03: `schemaVersion` is 11; the two states again did not change (free
    // play has no `match` slice, so no `timer`; with version 10 in the text they still hash to
    // 97abb151 and c76ee884).
    // Re-pinned for M4.04: `schemaVersion` is 12; the two states again did not change (free
    // play has no `match` slice, so no `roundWinner`; with version 11 in the text they still
    // hash to e45038a8 and 549d412b).
    // Re-pinned for ticket 0692: `schemaVersion` is 13; the two states again did not change
    // (no fighter is `thrown`, so no `untechable`; with version 12 in the text they still hash
    // to 77f2c24b and 1604126e).
    expect(hashState(initial)).toBe('8b362d42');
    expect(hashState(later)).toBe('eed862d5');
  });

  it('makes a replay recorded before a SCHEMA_VERSION bump report a desync (ADR 0009)', () => {
    // 7bcbf0f7 is the version 7 hash of this unchanged initial state (see the pinned test above).
    const json = asJson(record(0).replay);
    json.checksums[0]!.stateHash = '7bcbf0f7';
    const old = deserializeReplay(JSON.stringify(json));
    const { desync } = createReplayPlayer(old);
    expect(desync?.frame).toBe(0);
    expect(desync?.expected.stateHash).toBe('7bcbf0f7');
    expect(desync?.actual.stateHash).toBe(hashState(initial));
    expect(desync?.actual.stateHash).not.toBe('7bcbf0f7');
    expect(desync?.actual.inputsHash).toBe(desync?.expected.inputsHash);
  });
});

describe('a session with hits', () => {
  it('records and plays back hits, trades and health at zero without a desync', () => {
    const options = {
      commands: FIXTURE_COMMANDS,
      combat: [FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA],
    } satisfies InitialStateOptions;
    const runner = createSimulationRunner(options);
    const recorder = createReplayRecorder({ options, getState: () => runner.state });
    const provider = recorder.provider(combatBrawlScript);
    const events: SimulationEvent[] = [];
    for (let i = 0; i < 1200; i++) events.push(...runner.stepOnce(provider));
    // Not vacuous: both fighters hit, and both ended at zero health; the hits stunned, froze
    // (hitstop) and interrupted moves.
    const attackers = events.flatMap((event) => (event.type === 'hit' ? [event.attacker] : []));
    expect(new Set(attackers)).toEqual(new Set([0, 1]));
    const count = (type: string) => events.filter((event) => event.type === type).length;
    expect(count('stun-start')).toBe(count('hit'));
    expect(count('stun-end')).toBeGreaterThan(20);
    expect(
      events.some((event) => event.type === 'move-end' && event.reason === 'interrupted'),
    ).toBe(true);
    expect(runner.state.combat.map((fighter) => fighter.health)).toEqual([0, 0]);

    const player = createReplayPlayer(deserializeReplay(serializeReplay(recorder.finish())));
    const played: SimulationEvent[] = [];
    let result;
    while ((result = player.stepOnce())) played.push(...result.events);
    expect(player.desync).toBeNull();
    expect(serializeState(player.state)).toBe(serializeState(runner.state));
    expect(played).toEqual(events);
  });
});

describe('a session with blocks', () => {
  it('records and plays back blocks, blockstun and chip without a desync', () => {
    const options = {
      commands: FIXTURE_COMMANDS,
      combat: [FIXTURE_COMBAT_DATA, FIXTURE_COMBAT_DATA],
    } satisfies InitialStateOptions;
    const runner = createSimulationRunner(options);
    const recorder = createReplayRecorder({ options, getState: () => runner.state });
    const provider = recorder.provider(combatBlockScript);
    const events: SimulationEvent[] = [];
    for (let i = 0; i < 1080; i++) events.push(...runner.stepOnce(provider));
    // Not vacuous: blocks with chip, blockstun, and hits.
    const blocks = events.filter((event) => event.type === 'block');
    expect(blocks.some((event) => event.damage > 0)).toBe(true);
    expect(events.some((event) => event.type === 'stun-start' && event.kind === 'blockstun')).toBe(
      true,
    );
    expect(events.some((event) => event.type === 'hit')).toBe(true);

    const player = createReplayPlayer(deserializeReplay(serializeReplay(recorder.finish())));
    const played: SimulationEvent[] = [];
    let result;
    while ((result = player.stepOnce())) played.push(...result.events);
    expect(player.desync).toBeNull();
    expect(serializeState(player.state)).toBe(serializeState(runner.state));
    expect(played).toEqual(events);
  });
});

describe('a session with buffered commands and cancels', () => {
  it('records and plays back the chain without a desync', () => {
    const options = {
      commands: CHAIN_COMMANDS,
      combat: [CHAIN_COMBAT_DATA, CHAIN_COMBAT_DATA],
      arena: COMBAT_LAB_ARENA,
    } satisfies InitialStateOptions;
    const runner = createSimulationRunner(options);
    const recorder = createReplayRecorder({ options, getState: () => runner.state });
    const provider = recorder.provider(combatChainScript);
    const events: SimulationEvent[] = [];
    let buffered = 0;
    for (let i = 0; i < 600; i++) {
      events.push(...runner.stepOnce(provider));
      if (runner.state.combat[0].buffered.length > 0) buffered++;
    }
    // Not vacuous: two cancels and three ticks with a buffered command in each of the 5 loops.
    const cancels = events.filter(
      (event) => event.type === 'move-end' && event.reason === 'cancelled',
    );
    expect(cancels).toHaveLength(10);
    expect(buffered).toBe(15);

    const player = createReplayPlayer(deserializeReplay(serializeReplay(recorder.finish())));
    const played: SimulationEvent[] = [];
    let result;
    while ((result = player.stepOnce())) played.push(...result.events);
    expect(player.desync).toBeNull();
    expect(serializeState(player.state)).toBe(serializeState(runner.state));
    expect(played).toEqual(events);
  });
});

describe('a session with combos', () => {
  it('records and plays back scaled combos with a juggle limit without a desync', () => {
    const data: FighterCombatData = { ...CHAIN_COMBAT_DATA, scaling: [100, 50], maxAirHits: 1 };
    const options = {
      commands: CHAIN_COMMANDS,
      combat: [data, data],
      arena: COMBAT_LAB_ARENA,
    } satisfies InitialStateOptions;
    const runner = createSimulationRunner(options);
    const recorder = createReplayRecorder({ options, getState: () => runner.state });
    const provider = recorder.provider(combatChainScript);
    const events: SimulationEvent[] = [];
    for (let i = 0; i < 600; i++) events.push(...runner.stepOnce(provider));
    // Not vacuous: the three-hit chain in each of the 5 loops, scaled: 30 + 35 + 60.
    const ends = events.flatMap((event) =>
      event.type === 'combo-end' ? [[event.hits, event.damage]] : [],
    );
    expect(ends).toEqual(Array.from({ length: 5 }, () => [3, 125]));

    const player = createReplayPlayer(deserializeReplay(serializeReplay(recorder.finish())));
    const played: SimulationEvent[] = [];
    let result;
    while ((result = player.stepOnce())) played.push(...result.events);
    expect(player.desync).toBeNull();
    expect(serializeState(player.state)).toBe(serializeState(runner.state));
    expect(played).toEqual(events);
  });
});
