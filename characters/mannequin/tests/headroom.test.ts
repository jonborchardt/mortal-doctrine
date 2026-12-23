// The placeholder camera's headroom (`CAMERA_CONFIG`, the framing the game and the labs use)
// against the mannequin: its airborne poses stay below the viewport top.
import { visibleSpan } from '@mortal-doctrine/camera';
import {
  createPresenter,
  loadCharacter,
  poseFor,
  sessionOptions,
} from '@mortal-doctrine/match-view';
import { CAMERA_CONFIG } from '@mortal-doctrine/match-view/testing';
import { worldToScreen } from '@mortal-doctrine/renderer';
import { evaluate } from '@mortal-doctrine/rig';
import { InputBit, SUBUNITS_PER_UNIT, type FrameInputs } from '@mortal-doctrine/sim-core';
import { createInitialState, step, type SimulationState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { MANNEQUIN } from '../src/index';

const LOADED = loadCharacter(MANNEQUIN);
const fighterPose = (state: SimulationState, player: 0 | 1) => poseFor(LOADED.clips, state, player);
const PRESENTATION = {
  camera: CAMERA_CONFIG,
  initial: createInitialState(sessionOptions([LOADED, LOADED])),
  pose: fighterPose,
};

const { LEFT, RIGHT, UP, A2 } = InputBit;
// Floating-point slack, in pixels.
const SLACK = 1e-6;
const { bounds, maxVisibleWidth, viewport } = CAMERA_CONFIG;

describe('placeholder camera headroom', () => {
  it('does not override the closest zoom of the camera fixture', () => {
    expect(CAMERA_CONFIG.minVisibleWidth).toBe(48_000);
  });

  it.each<{ name: string; inputs: FrameInputs; attack?: FrameInputs }>([
    { name: 'neutral jumps', inputs: [UP, UP] },
    // Toward each other: the closest framing a jump is seen at.
    { name: 'forward jumps', inputs: [UP | RIGHT, UP | LEFT] },
    { name: 'one neutral jump', inputs: [UP, 0] },
    // The jumping attack starts from the raised staff, 8 ticks before the apex.
    { name: 'a jumping attack', inputs: [UP, 0], attack: [A2, 0] },
  ])('keeps the airborne mannequins below the viewport top: $name', ({ inputs, attack }) => {
    const presenter = createPresenter({
      ...PRESENTATION,
      audio: { play: () => {} },
      draw: () => {},
    });
    let state = PRESENTATION.initial;
    let highest = 0;
    let widest = 0;
    let attacked = false;
    // Walk together first, so the jump starts from the closest zoom.
    for (let frame = 0; frame < 200; frame++) {
      const jumping = frame >= 120;
      const airborne = (frame === 132 && attack) || [0, 0];
      const tick = step(state, jumping ? (frame === 120 ? inputs : airborne) : [RIGHT, LEFT]);
      state = tick.state;
      const { steady } = presenter.present(state, [tick]);
      const visible = visibleSpan(steady, viewport.width);
      widest = Math.max(widest, visible.right - visible.left);
      attacked ||= state.combat[0].action.kind === 'move';
      for (const player of [0, 1] as const) {
        const fighter = state.fighters[player];
        highest = Math.max(highest, fighter.y);
        const { anchors } = evaluate(LOADED.rig, fighterPose(state, player));
        for (const id of ['crown', 'grip-right']) {
          const anchor = anchors.find((a) => a.id === id);
          if (!anchor) throw new Error(`No anchor ${id}`);
          const top = worldToScreen(steady, 0, fighter.y + anchor.position.y * SUBUNITS_PER_UNIT).y;
          expect(top, `${id} on frame ${state.frame}`).toBeGreaterThanOrEqual(-SLACK);
        }
      }
    }
    // The run did jump, the view did widen for it, and the fit was not cut short by the limits.
    expect(attacked).toBe(attack !== undefined);
    expect(highest).toBeGreaterThan(15_000);
    expect(widest).toBeGreaterThan(CAMERA_CONFIG.minVisibleWidth);
    expect(widest).toBeLessThan(Math.min(maxVisibleWidth, bounds.right - bounds.left));
  });
});
