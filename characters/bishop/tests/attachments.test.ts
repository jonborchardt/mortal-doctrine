// The Testament on the fighter: on every frame of every move clip, the prop slots and the face
// shown are the ones of the move's `requires`. New Testament (and both-Testament) moves carry the
// pole in the crook and the box at the belt with the smug face; Old Testament moves hold the pole
// in the left hand and the box in the right with the stern face; the two switches change over.
// A neutral Bishop (idle, walk, crouch, air) shows his Testament too (`clips.neutral`, #663).
import { sample, type Clip } from '@mortal-doctrine/animation';
import { moveFrames } from '@mortal-doctrine/combat';
import { clipFor } from '@mortal-doctrine/match-view';
import { evaluate } from '@mortal-doctrine/rig';
import type { InputFrame } from '@mortal-doctrine/sim-core';
import { step } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { A4, DOWN, LEFT, modeOf, MOVES, session, UP } from './harness';
import { CLIPS, framesOf, RIG } from './poses';

type Shown = { pole: string; box: string; head: string };

/** What `clip` shows on `frame`: which pole slot, which box slot, which face. */
function shownIn(clip: Clip, frame: number, at: string): Shown & { pelvis: string } {
  const { slots } = evaluate(RIG, sample(clip, frame));
  const of = (slot: string) => slots.find((entry) => entry.id === slot)!.attachment;
  const one = (a: string, b: string) => {
    expect((of(a) !== null) !== (of(b) !== null), `${at}: exactly one of ${a} and ${b}`).toBe(true);
    return of(a) !== null ? a : b;
  };
  return {
    pole: one('pole-held', 'pole-crook'),
    box: one('box-held', 'box-belt'),
    head: of('head')!,
    pelvis: of('pelvis')!,
  };
}

/** What the clip of move `id` shows on `frame`. */
const shownOn = (id: string, frame: number): Shown =>
  shownIn(CLIPS.moves.get(id)!, frame, `${id} ${frame}`);

const NEW: Shown = { pole: 'pole-crook', box: 'box-belt', head: 'head' };
const OLD: Shown = { pole: 'pole-held', box: 'box-held', head: 'head-stern' };

/** What the move `id` must show on `frame`, or the parts of it that are fixed there. */
function expected(id: string, frame: number): Partial<Shown> {
  switch (id) {
    case 'turn-old':
      if (frame === 0) return { head: 'head' };
      return frame >= 7 ? { pole: 'pole-held', head: 'head-stern' } : {};
    case 'turn-new':
      if (frame === 0) return { head: 'head-stern' };
      return frame >= 7 ? NEW : {};
    case 'collection':
      return { ...OLD, box: 'box-belt' };
    case 'chain-swing':
      return { ...OLD, box: frame <= 7 ? 'box-belt' : 'box-held' };
    default:
      return modeOf(id) === 'old' ? OLD : NEW;
  }
}

describe('the Testament on the fighter', () => {
  it('has 9 New, 11 Old and 7 both-Testament moves', () => {
    const count = (mode: string | undefined) => MOVES.filter(({ id }) => modeOf(id) === mode);
    expect([count('new').length, count('old').length, count(undefined).length]).toEqual([9, 11, 7]);
  });

  it.each(MOVES.map((move) => [move.id, move] as const))(
    'shows the props and face of its Testament on every frame: %s',
    (id, move) => {
      for (let frame = 0; frame < moveFrames(move); frame++) {
        const shown = shownOn(id, frame);
        expect(shown, `${id} ${frame}`).toMatchObject(expected(id, frame));
      }
    },
  );

  it.each(['turn-old', 'turn-new'])('changes the face inside the switch: %s', (id) => {
    const move = MOVES.find((entry) => entry.id === id)!;
    const faces = new Set(
      Array.from({ length: moveFrames(move) }, (_, frame) => shownOn(id, frame).head),
    );
    expect([...faces].sort()).toEqual(['head', 'head-stern']);
  });
});

const NEUTRAL = ['idle', 'walk', 'crouch', 'air'] as const;

describe('the Testament on the neutral fighter', () => {
  const neutral = CLIPS.neutral!;
  const old = neutral.values.old!;
  const bones = (clip: Clip, frame: number) => evaluate(RIG, sample(clip, frame)).bones;

  it('picks the neutral clips by the Testament, for `old` only', () => {
    expect(neutral.state).toBe('testament');
    expect(Object.keys(neutral.values)).toEqual(['old']);
    expect(Object.keys(old).sort()).toEqual([...NEUTRAL].sort());
  });

  it.each(NEUTRAL)('shows the props and face of each Testament on every frame: %s', (key) => {
    const pelvis = key === 'crouch' ? 'pelvis-crouch' : 'pelvis';
    expect(old[key]).not.toBe(CLIPS[key]);
    for (const frame of framesOf(CLIPS[key])) {
      expect(shownIn(CLIPS[key], frame, `${key} ${frame}`)).toEqual({ ...NEW, pelvis });
    }
    for (const frame of framesOf(old[key])) {
      expect(shownIn(old[key], frame, `old ${key} ${frame}`)).toEqual({ ...OLD, pelvis });
    }
  });

  it('walks in the Old Testament over the same 32 looping frames', () => {
    expect([CLIPS.walk.duration, CLIPS.walk.loop]).toEqual([32, true]);
    expect([old.walk.duration, old.walk.loop]).toEqual([32, true]);
    // A seamless loop: the last frame is the first.
    expect(bones(old.walk, 32)).toEqual(bones(old.walk, 0));
  });

  // No pop after an Old move: its clip ends in the pose of the Old neutral clip that follows.
  // `turn-old` ends in the Old Testament; `turn-new` (an Old move) ends in the New one.
  const INTO_OLD = MOVES.filter(({ id }) => modeOf(id) === 'old' && id !== 'turn-new');
  it.each([...INTO_OLD, MOVES.find(({ id }) => id === 'turn-old')!].map((move) => [move.id, move]))(
    'ends in the pose of the Old neutral clip: %s',
    (id, move) => {
      const clip = CLIPS.moves.get(id)!;
      const next = move.stance === 'crouching' ? old.crouch : old.idle;
      expect(bones(clip, clip.duration)).toEqual(bones(next, 0));
    },
  );

  it('holds 7 standing and 3 crouching Old moves, and `turn-old`, to the Old stance', () => {
    expect(INTO_OLD.map(({ stance }) => stance).sort()).toEqual([
      ...Array<string>(3).fill('crouching'),
      ...Array<string>(7).fill('standing'),
    ]);
  });

  it('is shown in a session by the Testament of each player, through both switches', () => {
    // Apart: player 0 in the Old Testament, player 1 in the New one.
    let state = session({ testament: ['old', 'new'], gap: 30_000 });
    const free = (player: 0 | 1) =>
      state.combat[player].action.kind === 'neutral' && state.fighters[player].grounded;
    /** Steps both players through `inputs`; player 0 also presses `button` on the first tick. */
    const play = (inputs: readonly InputFrame[], button: InputFrame = 0) => {
      inputs.forEach((input, index) => {
        state = step(state, [index === 0 ? input | button : input, input]).state;
      });
    };
    const settle = () => {
      for (let tick = 0; tick < 120 && !(free(0) && free(1)); tick++) play([0]);
      expect([free(0), free(1)]).toEqual([true, true]);
    };
    const hold = (input: InputFrame, ticks: number) => Array<InputFrame>(ticks).fill(input);
    /** Both players stand, walk, crouch and jump: the clip each is shown in, in that order. */
    const tour = () => {
      const seen: [Clip[], Clip[]] = [[], []];
      const look = (activity: (typeof NEUTRAL)[number]) => {
        for (const player of [0, 1] as const) {
          expect(state.combat[player].action.kind, `${activity} ${player}`).toBe('neutral');
          seen[player].push(clipFor(CLIPS, state, player).clip);
        }
      };
      play([0, 0]);
      look('idle');
      play(hold(LEFT, 4));
      expect(state.fighters.map(({ vx }) => vx !== 0)).toEqual([true, true]);
      look('walk');
      play(hold(DOWN, 4));
      expect(state.fighters.map(({ crouching }) => crouching)).toEqual([true, true]);
      look('crouch');
      play([0, 0, UP, 0, 0, 0]);
      expect(state.fighters.map(({ grounded }) => grounded)).toEqual([false, false]);
      look('air');
      settle();
      return seen;
    };
    const plain = NEUTRAL.map((key) => CLIPS[key]);
    const olds = NEUTRAL.map((key) => old[key]);
    expect(new Set([...plain, ...olds]).size).toBe(8);

    expect(tour()).toEqual([olds, plain]);

    play([0], A4);
    expect(state.combat[0].action).toMatchObject({ kind: 'move', move: 'turn-new' });
    settle();
    expect(tour()).toEqual([plain, plain]);

    play([0], A4);
    expect(state.combat[0].action).toMatchObject({ kind: 'move', move: 'turn-old' });
    settle();
    expect(tour()).toEqual([olds, plain]);
  });
});
