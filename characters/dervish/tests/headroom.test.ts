// The production camera's headroom (`CAMERA_CONFIG`, the framing the game and the labs use)
// against the Dervish: the hat, the wand and the ribbon stay below the viewport top standing,
// through a full jump, in his four air moves, and in the two grounded moves that reach highest
// (`updraft`, which rises, and `streamer-lash`, which draws the wand back over his shoulder).
// Standing and in every standing and neutral clip they stay below the HUD's meter and state rows
// too (#677).
import { sample } from '@mortal-doctrine/animation';
import { visibleSpan } from '@mortal-doctrine/camera';
import { moveFrames } from '@mortal-doctrine/combat';
import { createPresenter, poseFor, sessionOptions } from '@mortal-doctrine/match-view';
import { CAMERA_CONFIG, hudRowsBottom } from '@mortal-doctrine/match-view/testing';
import { worldToScreen, type View } from '@mortal-doctrine/renderer';
import { evaluate } from '@mortal-doctrine/rig';
import {
  InputBit,
  SUBUNITS_PER_UNIT,
  type FrameInputs,
  type InputFrame,
} from '@mortal-doctrine/sim-core';
import { createInitialState, step, type SimulationState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { SPECIAL_INPUTS } from '../src/testing';
import { CLIPS, drawnSpan, framesOf, GROUNDED_CLIPS, LOADED, RIG } from './poses';

const fighterPose = (state: SimulationState, player: 0 | 1) => poseFor(CLIPS, state, player);
const PRESENTATION = {
  camera: CAMERA_CONFIG,
  initial: createInitialState(sessionOptions([LOADED, LOADED])),
  pose: fighterPose,
};
const presenter = () =>
  createPresenter({ ...PRESENTATION, audio: { play: () => {} }, draw: () => {} });

const { LEFT, RIGHT, UP, A1, A2, A3, A4 } = InputBit;
// Floating-point slack, in pixels.
const SLACK = 1e-6;
const { bounds, maxVisibleWidth, viewport } = CAMERA_CONFIG;
// The bottom of the deepest HUD of the roster: the Dervish's own three rows (content packages do
// not import each other, so the count is written here).
const HUD_BOTTOM = hudRowsBottom(3);
/** The closest production framing: the fit for a highest fighter at y 0. */
const CLOSEST: View = {
  scale:
    (viewport.width * SUBUNITS_PER_UNIT) /
    Math.max(
      CAMERA_CONFIG.minVisibleWidth,
      (CAMERA_CONFIG.headroom * viewport.width) / (viewport.height - CAMERA_CONFIG.groundMargin),
    ),
  originX: 0,
  originY: viewport.height - CAMERA_CONFIG.groundMargin,
};
/** The standing and neutral clips, grounded: what the HUD rows must clear. */
const NEUTRAL_CLIPS = GROUNDED_CLIPS.filter(
  ([key]) => ['idle', 'walk', 'crouch'].includes(key) || key.startsWith('neutral.'),
);
/** The tops that must stay in view: the hat and every bone of the streamer, at both ends. */
const TOPS = [
  'hat',
  'streamer-wand',
  'streamer-ribbon',
  'streamer-ribbon-mid',
  'streamer-ribbon-tip',
];
type Camera = ReturnType<ReturnType<typeof presenter>['present']>['steady'];

/**
 * Expects every top of `player`'s drawn pose inside the view, and below the HUD rows when `hud`
 * is set and he is on the ground, and returns the ids measured.
 */
function expectBelowTop(
  state: SimulationState,
  steady: Camera,
  player: 0 | 1,
  hud = false,
): string[] {
  const fighter = state.fighters[player];
  const measured: string[] = [];
  for (const { id, bone, attachment, transform } of evaluate(RIG, fighterPose(state, player))
    .slots) {
    if (attachment === null || !TOPS.includes(id)) continue;
    measured.push(id);
    const length = RIG.bones.find((candidate) => candidate.id === bone)?.length ?? 0;
    const top = Math.max(transform.ty, transform.ty + transform.b * length);
    const y = worldToScreen(steady, 0, fighter.y + top * SUBUNITS_PER_UNIT).y;
    const limit = hud && fighter.y === 0 ? HUD_BOTTOM : 0;
    expect(y, `${id} on frame ${state.frame}`).toBeGreaterThanOrEqual(limit - SLACK);
  }
  return measured;
}

describe('camera headroom over the Dervish', () => {
  it.each<{ name: string; inputs: FrameInputs; attack?: FrameInputs; move?: string }>([
    { name: 'standing', inputs: [0, 0] },
    { name: 'neutral jumps', inputs: [UP, UP] },
    // Toward each other: the closest framing a jump is seen at.
    { name: 'forward jumps', inputs: [UP | RIGHT, UP | LEFT] },
    { name: 'one neutral jump', inputs: [UP, 0] },
    { name: 'the air knee', inputs: [UP, 0], attack: [A1, 0], move: 'air-knee' },
    { name: 'the air heel', inputs: [UP, 0], attack: [A2, 0], move: 'air-heel' },
    { name: 'the air lash', inputs: [UP, 0], attack: [A3, 0], move: 'air-lash' },
    { name: 'the air spin', inputs: [UP, 0], attack: [A4, 0], move: 'air-spin' },
  ])('keeps the hat and the streamer below the viewport top: $name', ({ inputs, attack, move }) => {
    const view = presenter();
    let state = PRESENTATION.initial;
    let highest = 0;
    let widest = 0;
    const started = new Set<string>();
    const checked = new Set<string>();
    // Walk together first, so the jump starts from the closest zoom: 120 frames bring them there.
    const JUMP_FRAME = 120;
    // Early in the rise, so the air move's whole clip plays before he lands.
    const ATTACK_FRAME = JUMP_FRAME + 12;
    for (let frame = 0; frame < 200; frame++) {
      const jumping = frame >= JUMP_FRAME;
      const attackInput = (frame === ATTACK_FRAME && attack) || [0, 0];
      const tick = step(
        state,
        jumping ? (frame === JUMP_FRAME ? inputs : attackInput) : [RIGHT, LEFT],
      );
      state = tick.state;
      const { steady } = view.present(state, [tick]);
      const visible = visibleSpan(steady, viewport.width);
      widest = Math.max(widest, visible.right - visible.left);
      const { action } = state.combat[0];
      if (action.kind === 'move') started.add(action.move);
      for (const player of [0, 1] as const) {
        highest = Math.max(highest, state.fighters[player].y);
        // Standing, under the HUD rows too.
        for (const id of expectBelowTop(state, steady, player, inputs[0] === 0)) checked.add(id);
      }
    }
    // The hat and the whole streamer were measured; the run did what its name says.
    expect([...checked].sort()).toEqual([...TOPS].sort());
    expect([...started]).toEqual(move ? [move] : []);
    if (inputs[0] === 0) {
      // Standing: nobody left the ground, at the closest framing the headroom allows.
      expect(highest).toBe(0);
      return;
    }
    // The run did jump, the view did widen for it, and the fit was not cut short by the limits.
    expect(highest).toBeGreaterThan(15_000);
    expect(widest).toBeGreaterThan(CAMERA_CONFIG.minVisibleWidth);
    expect(widest).toBeLessThan(Math.min(maxVisibleWidth, bounds.right - bounds.left));
  });

  it.each<{ move: string; inputs: readonly InputFrame[]; rises: boolean }>([
    // Forward, down, down-forward + A3: its `motion` lifts him off the ground.
    { move: 'updraft', inputs: SPECIAL_INPUTS.updraft, rises: true },
    { move: 'streamer-lash', inputs: [A3], rises: false },
  ])('keeps the hat and the streamer below the viewport top: $move', ({ move, inputs, rises }) => {
    const view = presenter();
    let state = PRESENTATION.initial;
    const shown = new Set<number>();
    let highest = 0;
    for (let frame = 0; frame < 240; frame++) {
      // Walk together to the closest zoom, stand, then the move's input.
      const input = frame < 120 ? RIGHT : (inputs[frame - 125] ?? 0);
      const tick = step(state, [input, frame < 120 ? LEFT : 0]);
      state = tick.state;
      const { steady } = view.present(state, [tick]);
      const { action } = state.combat[0];
      if (action.kind === 'move') {
        expect(action.move).toBe(move);
        shown.add(action.frame);
      }
      highest = Math.max(highest, state.fighters[0].y);
      expect(expectBelowTop(state, steady, 0).sort()).toEqual([...TOPS].sort());
    }
    // Every frame of the move was shown (hitstop repeats some: he is at point blank), and
    // only `updraft` left the ground.
    const data = LOADED.gameplay.combat.moves.find(({ id }) => id === move)!;
    expect(shown.size).toBe(moveFrames(data));
    if (rises) expect(highest).toBeGreaterThan(0);
    else expect(highest).toBe(0);
  });

  it('keeps every standing and neutral pose below the HUD rows', () => {
    // The clips the Decision of #677 covers: idle, walk, crouch and the grounded neutral clips of
    // the trance (the attack clips and the airborne poses are not).
    expect(NEUTRAL_CLIPS.map(([key]) => key)).toEqual(
      expect.arrayContaining(['idle', 'walk', 'crouch', 'neutral.on.idle']),
    );
    for (const [key, clip] of NEUTRAL_CLIPS) {
      for (const frame of framesOf(clip)) {
        const { highest } = drawnSpan(sample(clip, frame));
        const { y } = worldToScreen(CLOSEST, 0, highest * SUBUNITS_PER_UNIT);
        expect(y, `${key} frame ${frame}, top ${highest}`).toBeGreaterThanOrEqual(
          HUD_BOTTOM - SLACK,
        );
      }
    }
  });
});
