// The M3 second-character dry run (ticket 0549): a character that is not the mannequin, with a
// rig of its own (a tail, no hands), loads, plays a scripted fight headless and is posed by the
// match view, with no engine change.
import type { AnimatedPose } from '@mortal-doctrine/animation';
import { evaluate } from '@mortal-doctrine/rig';
import { MANNEQUIN_RIG } from '@mortal-doctrine/rig/testing';
import {
  createInitialState,
  deserializeState,
  serializeState,
  step,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import {
  checkCharacterTextures,
  createPresenter,
  loadCharacter,
  poseFor,
  sessionOptions,
  type DrawFrame,
} from '../src/index';
import { CAMERA_CONFIG } from '../src/testing';
import {
  SECOND_CHARACTER,
  SECOND_FRAMES,
  SECOND_MOVES,
  SECOND_SCRIPT,
  TAIL_BONES,
} from './second-character';

const character = loadCharacter(SECOND_CHARACTER);
const options = sessionOptions([character, character]);

interface Tick {
  readonly state: SimulationState;
  readonly events: readonly SimulationEvent[];
}

/** `SECOND_SCRIPT` from the initial state; restores the state through its JSON on `restoreAt`. */
function run(restoreAt?: number): Tick[] {
  let state = createInitialState(options);
  const ticks: Tick[] = [];
  for (let frame = 0; frame < SECOND_FRAMES; frame++) {
    if (frame === restoreAt) state = deserializeState(serializeState(state));
    const result = step(state, SECOND_SCRIPT(frame));
    state = result.state;
    ticks.push(result);
  }
  return ticks;
}

const ticks = run();
const events = ticks.flatMap((tick) => tick.events);

describe('second character dry run', () => {
  it('is its own character: not the mannequin, another bone count, a tail', () => {
    expect(SECOND_CHARACTER.id).not.toBe('mannequin');
    expect(character.rig.bones.length).not.toBe(MANNEQUIN_RIG.bones.length);
    const mannequinBones = new Set(MANNEQUIN_RIG.bones.map(({ id }) => id));
    for (const id of TAIL_BONES) {
      expect(character.rig.bones.map((bone) => bone.id)).toContain(id);
      expect(mannequinBones.has(id)).toBe(false);
    }
    // A chain: the tail's tip hangs from its base.
    expect(character.rig.bones.find(({ id }) => id === 'tail-tip')?.parent).toBe('tail-base');
    expect(character.gameplay.combat.moves).toHaveLength(3);
    expect(options.commands.map(({ id }) => id)).toEqual(['claw', 'lash']);
  });

  it('loads the same from JSON text', () => {
    expect(loadCharacter(JSON.parse(JSON.stringify(SECOND_CHARACTER)))).toEqual(character);
  });

  it('starts every one of its moves and lands a hit in a scripted run', () => {
    const started = events.flatMap((event) => (event.type === 'move-start' ? [event.move] : []));
    expect([...new Set(started)].sort()).toEqual([...SECOND_MOVES].sort());
    expect(events.some((event) => event.type === 'hit')).toBe(true);
  });

  it('runs again, and restored mid-move, to the same per-tick states', () => {
    const serialized = ticks.map(({ state }) => serializeState(state));
    expect(run().map(({ state }) => serializeState(state))).toEqual(serialized);
    // Restore on a frame whose state has player 0 inside its tail lash.
    const lashStart = ticks.findIndex(({ events }) =>
      events.some((event) => event.type === 'move-start' && event.move === 'tail-lash'),
    );
    const restoreAt = lashStart + 3;
    const before = ticks[restoreAt - 1]!.state.combat[0].action;
    expect(before).toMatchObject({ kind: 'move', move: 'tail-lash' });
    const restored = run(restoreAt);
    expect(restored.map(({ state }) => serializeState(state))).toEqual(serialized);
    expect(restored.map(({ events }) => events)).toEqual(ticks.map(({ events }) => events));
  });

  it('is posed on every tick, for both players, over every bone of its rig', () => {
    const boneIds = character.rig.bones.map(({ id }) => id);
    const rest = evaluate(character.rig, {});
    const tipAtRest = rest.bones.find(({ id }) => id === 'tail-tip')!.transform;
    let tailMoved = false;

    const drawn: DrawFrame['poses'][] = [];
    const presenter = createPresenter({
      camera: CAMERA_CONFIG,
      initial: createInitialState(options),
      pose: (state, player) => poseFor(character.clips, state, player),
      audio: { play() {} },
      draw: ({ poses }) => drawn.push(poses),
    });

    for (const tick of ticks) {
      presenter.present(tick.state, [tick]);
      const poses: [AnimatedPose, AnimatedPose] = [
        poseFor(character.clips, tick.state, 0),
        poseFor(character.clips, tick.state, 1),
      ];
      for (const pose of poses) {
        const evaluated = evaluate(character.rig, pose);
        expect(evaluated.bones.map(({ id }) => id)).toEqual(boneIds);
        const tip = evaluated.bones.find(({ id }) => id === 'tail-tip')!.transform;
        if (JSON.stringify(tip) !== JSON.stringify(tipAtRest)) tailMoved = true;
      }
      expect(drawn.at(-1)).toEqual(poses);
    }
    expect(drawn).toHaveLength(ticks.length);
    expect(tailMoved).toBe(true);
  });

  it('passes the texture check with one texture per attachment', () => {
    const textures = Object.fromEntries(
      character.rig.attachments.map(({ id }) => [id, `${id}.png`]),
    );
    expect(Object.keys(textures)).toHaveLength(3);
    expect(() => checkCharacterTextures(character, textures)).not.toThrow();
  });
});
