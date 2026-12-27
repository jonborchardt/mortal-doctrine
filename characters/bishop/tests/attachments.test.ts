// The Testament on the fighter: on every frame of every move clip, the prop slots and the face
// shown are the ones of the move's `requires`. New Testament (and both-Testament) moves carry the
// pole in the crook and the box at the belt with the smug face; Old Testament moves hold the pole
// in the left hand and the box in the right with the stern face; the two switches change over.
// A neutral Bishop (idle, walk, crouch, air) shows his Testament too (`clips.neutral`, #663).
// In the match view (`poseFor`, `attachmentsByMode`, #659) he wears the stern face in every other
// pose too while his Testament is `old`: stuns, the guard, throws, match clips and the seven
// moves of both Testaments, `turn-old` from its first frame. The pole and the box stay as each
// clip keys them.
import { sample, type AnimatedPose, type Clip } from '@mortal-doctrine/animation';
import { moveFrames } from '@mortal-doctrine/combat';
import { clipFor, loadCharacter, poseFor } from '@mortal-doctrine/match-view';
import { mirrorFrame } from '@mortal-doctrine/movement/testing';
import { evaluate } from '@mortal-doctrine/rig';
import type { InputFrame } from '@mortal-doctrine/sim-core';
import {
  createInitialState,
  DEFAULT_MATCH_RULES,
  step,
  type SimulationState,
} from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { BISHOP } from '../src/index';
import { view } from '../src/testing';
import {
  A3,
  A4,
  DOWN,
  from,
  idle,
  LEFT,
  modeOf,
  MOVES,
  OPTIONS,
  run,
  scripted,
  session,
  START,
  UP,
  type Mode,
  type Setup,
} from './harness';
import { CLIPS, framesOf, RIG } from './poses';

type Shown = { pole: string; box: string; head: string };

/** What `pose` shows: which pole slot, which box slot, which face, which skirt. */
function shownBy(pose: AnimatedPose, at: string): Shown & { pelvis: string } {
  const { slots } = evaluate(RIG, pose);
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

/** What `clip` shows on `frame`. */
const shownIn = (clip: Clip, frame: number, at: string) => shownBy(sample(clip, frame), at);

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

describe('the Old Testament on the fighter in every pose (#659)', () => {
  it('is told by clip-table data: the mode, its value and the slot with its attachment', () => {
    expect(loadCharacter(BISHOP).clips.attachmentsByMode).toEqual(CLIPS.attachmentsByMode);
    expect(CLIPS.attachmentsByMode).toEqual({
      state: 'testament',
      values: { old: { head: 'head-stern' } },
    });
  });

  const FACE = { old: 'head-stern', new: 'head' } as const;
  const testament = (state: SimulationState, player: 0 | 1): Mode => view(state, player).testament;
  /** What `player`'s pose in the match view shows. */
  const posed = (state: SimulationState, player: 0 | 1, at: string) =>
    shownBy(poseFor(CLIPS, state, player), at);
  /** What the clip `player` is shown in shows, as sampled: without the clip table's entry. */
  const sampled = (state: SimulationState, player: 0 | 1, at: string) => {
    const { clip, frame } = clipFor(CLIPS, state, player);
    return shownIn(clip, frame, at);
  };
  /** What player 0 is in: `move:<id>`, `throw:<id>`, `stun:<kind>`, `guard` or `neutral`. */
  const doing = (state: SimulationState): string => {
    const { action, guarding } = state.combat[0];
    if (action.kind === 'move' || action.kind === 'throw') return `${action.kind}:${action.move}`;
    if (action.kind === 'stun') return `stun:${action.stun}`;
    return guarding ? 'guard' : 'neutral';
  };
  /**
   * Steps `ticks` ticks of player 0's and player 1's inputs (both written facing right; nothing
   * once they run out). On every tick `check` runs; returns what player 0 was in.
   */
  const watch = (
    start: SimulationState,
    ticks: number,
    inputs: readonly [readonly InputFrame[], readonly InputFrame[]],
    check: (state: SimulationState) => void,
  ): Set<string> => {
    let state = start;
    const seen = new Set<string>();
    for (let tick = 0; tick < ticks; tick++) {
      state = step(state, [inputs[0][tick] ?? 0, mirrorFrame(inputs[1][tick] ?? 0)]).state;
      check(state);
      seen.add(doing(state));
    }
    return seen;
  };
  const held = (input: InputFrame, ticks: number) => Array<InputFrame>(ticks).fill(input);
  const start = (id: string) => START[id]!;
  /**
   * A scripted session: its setup, player 1's Testament, its ticks, both players' inputs and what
   * player 0 must be in.
   */
  type Script = readonly [
    name: string,
    setup: Setup,
    opponent: Mode,
    ticks: number,
    inputs: readonly [readonly InputFrame[], readonly InputFrame[]],
    reached: readonly string[],
  ];
  const own = (id: string, reached: readonly string[] = [`move:${id}`]): Script => [
    `his own ${id}`,
    { gap: 30_000 },
    'new',
    90,
    [start(id), []],
    reached,
  ];
  const blocking = { kind: 'stun', stun: 'blockstun', frames: 12, velocity: null } as const;
  const SCRIPTS: readonly Script[] = [
    ["hit by the opponent's open-hand", {}, 'new', 40, [[], start('open-hand')], ['stun:hitstun']],
    [
      'guarding, then blocking it',
      {},
      'new',
      40,
      [held(LEFT, 40), [0, 0, 0, ...start('open-hand')]],
      ['guard', 'stun:blockstun'],
    ],
    // The open-hand is pressed as he comes down, 31 ticks after the jump.
    [
      'hit out of a jump',
      {},
      'new',
      80,
      [[UP], [...held(0, 31), ...start('open-hand')]],
      ['stun:air', 'stun:landing'],
    ],
    [
      'launched out of a jump',
      {},
      'old',
      120,
      [[UP], start('hoist')],
      ['stun:falling', 'stun:down', 'stun:wakeup'],
    ],
    ['thrown', {}, 'old', 110, [[], start('throw')], ['stun:thrown', 'stun:down', 'stun:wakeup']],
    ['his own throw', {}, 'new', 60, [start('throw'), []], ['move:throw', 'throw:throw']],
    [
      'his own back-throw',
      {},
      'old',
      60,
      [start('back-throw'), []],
      ['move:back-throw', 'throw:back-throw'],
    ],
    own('air-knee'),
    own('air-kick'),
    own('air-stomp'),
    [
      'his own guard-cancel',
      { gap: 30_000, meter: [50, 0], action: blocking },
      'new',
      40,
      [[A3 | A4], []],
      ['move:guard-cancel'],
    ],
    [
      'his own guard-cancel-low',
      { gap: 30_000, meter: [50, 0], action: blocking, crouching: true },
      'new',
      40,
      [held(DOWN | A3 | A4, 1).concat(held(DOWN, 39)), []],
      ['move:guard-cancel-low'],
    ],
  ];

  describe.each(['old', 'new'] as const)('player 0 in %s', (mode) => {
    it.each(SCRIPTS)('shows the face of each Testament on every tick: %s', (...script) => {
      const [, setup, opponent, ticks, inputs, reached] = script;
      const initial = session({ ...setup, testament: [mode, opponent] });
      const seen = watch(initial, ticks, inputs, (state) => {
        const at = `${state.frame} ${doing(state)}`;
        expect([testament(state, 0), testament(state, 1)], at).toEqual([mode, opponent]);
        const was = sampled(state, 0, at);
        // Outside neutral (`clips.neutral`) no clip here keys the stern face: only the entry
        // shows it.
        if (doing(state) !== 'neutral') expect(was.head, at).toBe('head');
        // The entry changes the face only: the pole, the box and the skirt are the clip's.
        expect(posed(state, 0, at), at).toEqual({ ...was, head: FACE[mode] });
        expect(posed(state, 1, `opponent ${at}`), `opponent ${at}`).toEqual({
          ...sampled(state, 1, `opponent ${at}`),
          head: FACE[opponent],
        });
      });
      expect([...seen]).toEqual(expect.arrayContaining([...reached]));
    });

    it.each([
      ['win', 0],
      ['timeOutLoss', 1],
    ] as const)('shows it after the round ends: %s', (key, roundWinner) => {
      const clip = CLIPS[key]!;
      const match = createInitialState({ ...OPTIONS, match: DEFAULT_MATCH_RULES }).match!;
      for (let elapsed = 0; elapsed <= clip.duration; elapsed++) {
        const state: SimulationState = {
          ...session({ testament: [mode, 'new'], gap: 30_000 }),
          match: { ...match, phase: 'round-end', elapsed, roundWinner },
        };
        const at = `${key} ${elapsed}`;
        expect(clipFor(CLIPS, state, 0)).toEqual({ clip, frame: elapsed });
        expect(sampled(state, 0, at).head, at).toBe('head');
        expect(posed(state, 0, at).head, at).toBe(FACE[mode]);
        expect(posed(state, 1, at).head, `opponent ${at}`).toBe('head');
      }
    });
  });

  /** The face of player 0's pose and of his clip as sampled, by move frame, through `id`. */
  const through = (id: 'turn-old' | 'turn-new', mode: Mode) => {
    const faces: { posed: string; sampled: string }[] = [];
    const initial = session({ testament: [mode, 'new'], gap: 30_000 });
    const seen = watch(initial, 30, [start(id), []], (state) => {
      const at = `${id} ${state.frame}`;
      const shown = posed(state, 0, at).head;
      const { action } = state.combat[0];
      if (action.kind !== 'move') {
        expect(shown, at).toBe(FACE[testament(state, 0)]);
        return;
      }
      expect(action.move).toBe(id);
      // The Testament changes on the move's start tick.
      expect(testament(state, 0), at).toBe(id === 'turn-old' ? 'old' : 'new');
      faces[action.frame] = { posed: shown, sampled: sampled(state, 0, at).head };
    });
    expect([...seen]).toEqual(expect.arrayContaining([`move:${id}`, 'neutral']));
    expect(faces.length).toBe(15);
    return faces;
  };

  it('wears the stern face from the first frame of `turn-old` in a session', () => {
    // The Testament is `old` from the start tick, before the clip's own key on frame 7.
    const faces = through('turn-old', 'new');
    expect(faces.map((face) => face.posed)).toEqual(Array(15).fill('head-stern'));
    expect(faces.map((face) => face.sampled)).toEqual([
      ...Array<string>(7).fill('head'),
      ...Array<string>(8).fill('head-stern'),
    ]);
  });

  it('changes back inside `turn-new` as its clip keys it, on frame 7', () => {
    const faces = through('turn-new', 'old');
    expect(faces.map((face) => face.posed)).toEqual(faces.map((face) => face.sampled));
    expect(faces.map((face) => face.posed)).toEqual([
      ...Array<string>(7).fill('head-stern'),
      ...Array<string>(8).fill('head'),
    ]);
  });

  it('shows the smug face again after a round reset', () => {
    // A short match: 5 ticks of intro, a 60-tick round. He switches to Old and the round ends
    // on time; the reset is on the last tick of the round end.
    const initial = createInitialState({
      ...OPTIONS,
      match: { roundsToWin: 2, introFrames: 5, roundEndFrames: 7, timerFrames: 60 },
    });
    const { events, states } = run(initial, scripted(from(30, [A4])), idle, 90);
    const end = events.find(({ type }) => type === 'round-end')!;
    const next = events.find((e) => e.type === 'round-start' && e.round === 2)!;
    const before = states[end.frame]!;
    expect(testament(before, 0)).toBe('old');
    expect(posed(before, 0, 'round end').head).toBe('head-stern');
    const reset = states[next.frame - 1]!;
    expect(reset.match?.round).toBe(2);
    expect(testament(reset, 0)).toBe('new');
    expect(posed(reset, 0, 'reset').head).toBe('head');
  });
});
