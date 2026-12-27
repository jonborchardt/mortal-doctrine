// The placeholder camera's headroom (`CAMERA_CONFIG`, the framing the game and the labs use)
// against the mannequin: the crown, the raised hand and the staff's far end stay below the HUD
// bars while it is on the ground and below the viewport top while it is in the air. Near a jump's
// apex the HUD may draw over the staff on purpose (ticket 0646, `CAMERA_DEFAULTS`).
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
/**
 * The bottom of the HUD bars band, in pixels (`packages/match-view/src/hud.ts`): the health bars
 * at y 20–38, then the first two 6 px rows under them at y 44 and 56 (each fighter's meter and
 * its second gauge), ending at 62, plus the frame stroke and slack.
 */
const HUD_BARS_BOTTOM = 66;
/** The highest a top may be drawn: under the HUD bars on the ground, in the viewport in the air. */
const lowestTop = (fighterY: number) => (fighterY === 0 ? HUD_BARS_BOTTOM : 0) - SLACK;
/** The staff sprite's length in world units, from the hand pivot to the head (`art/staff.svg`). */
const STAFF_LENGTH = 56;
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
  ])('keeps the mannequins clear of the HUD bars: $name', ({ inputs, attack }) => {
    const presenter = createPresenter({
      ...PRESENTATION,
      audio: { play: () => {} },
      draw: () => {},
    });
    let state = PRESENTATION.initial;
    let highest = 0;
    let widest = 0;
    let attacked = false;
    let staffAirborne = 0;
    let groundedAtBars = 0;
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
        const { anchors, slots } = evaluate(LOADED.rig, fighterPose(state, player));
        const tops = ['crown', 'grip-right'].map((id) => {
          const anchor = anchors.find((a) => a.id === id);
          if (!anchor) throw new Error(`No anchor ${id}`);
          return { id, height: anchor.position.y };
        });
        // The staff's far end: the end of its sprite along the held slot's transform.
        const held = slots.find(({ id }) => id === 'held-right');
        if (held?.attachment === 'staff') {
          const { b, ty } = held.transform;
          tops.push({ id: 'staff', height: ty + b * STAFF_LENGTH });
          if (fighter.y > 0) staffAirborne += 1;
        }
        if (fighter.y === 0) groundedAtBars += 1;
        for (const { id, height } of tops) {
          const top = worldToScreen(steady, 0, fighter.y + height * SUBUNITS_PER_UNIT).y;
          expect(top, `${id} on frame ${state.frame}`).toBeGreaterThanOrEqual(lowestTop(fighter.y));
        }
      }
    }
    // The run did jump, the view did widen for it, and the fit was not cut short by the limits.
    expect(attacked).toBe(attack !== undefined);
    // The staff was measured in the air, and grounded frames were measured at the HUD bars line.
    expect(staffAirborne).toBeGreaterThan(0);
    expect(groundedAtBars).toBeGreaterThan(0);
    expect(highest).toBeGreaterThan(15_000);
    expect(widest).toBeGreaterThan(CAMERA_CONFIG.minVisibleWidth);
    expect(widest).toBeLessThan(Math.min(maxVisibleWidth, bounds.right - bounds.left));
  });
});
