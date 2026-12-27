// The production camera's headroom (`CAMERA_CONFIG`, the framing the game and the labs use)
// against the Bishop: the mitre and the appeal pole stay below the HUD bars while he is on the
// ground and below the viewport top while he is in the air, standing, through a full jump and in
// his three air moves, in the New Testament and, with the pole in his hand, in the Old one (#663).
// Near a jump's apex the HUD may draw over the pole on purpose (ticket 0646, `CAMERA_DEFAULTS`).
import { visibleSpan } from '@mortal-doctrine/camera';
import { createPresenter, poseFor, sessionOptions } from '@mortal-doctrine/match-view';
import { CAMERA_CONFIG } from '@mortal-doctrine/match-view/testing';
import { worldToScreen } from '@mortal-doctrine/renderer';
import { evaluate } from '@mortal-doctrine/rig';
import { InputBit, SUBUNITS_PER_UNIT, type FrameInputs } from '@mortal-doctrine/sim-core';
import { createInitialState, step, type SimulationState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { CLIPS, LOADED, RIG } from './poses';

const fighterPose = (state: SimulationState, player: 0 | 1) => poseFor(CLIPS, state, player);
const PRESENTATION = {
  camera: CAMERA_CONFIG,
  initial: createInitialState(sessionOptions([LOADED, LOADED])),
  pose: fighterPose,
};

/** Both players in the Old Testament from the start: the neutral clips with the pole in hand. */
const OLD_INITIAL: SimulationState = {
  ...PRESENTATION.initial,
  combat: [
    { ...PRESENTATION.initial.combat[0], state: { testament: 1 } },
    { ...PRESENTATION.initial.combat[1], state: { testament: 1 } },
  ],
};

const { LEFT, RIGHT, UP, A1, A2, A3 } = InputBit;
// Floating-point slack, in pixels.
const SLACK = 1e-6;
/**
 * The bottom of the HUD bars band, in pixels (`packages/match-view/src/hud.ts`): the health bars
 * at y 20–38, then the first two 6 px rows under them at y 44 and 56 (each fighter's meter and
 * its second row), ending at 62, plus the frame stroke and slack.
 */
const HUD_BARS_BOTTOM = 66;
/** The highest a top may be drawn: under the HUD bars on the ground, in the viewport in the air. */
const lowestTop = (fighterY: number) => (fighterY === 0 ? HUD_BARS_BOTTOM : 0) - SLACK;
const { bounds, maxVisibleWidth, viewport } = CAMERA_CONFIG;
/** The tops that must stay in view: the mitre's tip and both ends of the pole that is shown. */
const TOPS = ['mitre', 'pole-crook', 'pole-held'];

describe('camera headroom over the Bishop', () => {
  it.each<{
    name: string;
    inputs: FrameInputs;
    attack?: FrameInputs;
    move?: string;
    /** Both in the Old Testament: the pole in the left hand is the one measured. */
    old?: boolean;
  }>([
    { name: 'standing', inputs: [0, 0] },
    { name: 'neutral jumps', inputs: [UP, UP] },
    // Toward each other: the closest framing a jump is seen at.
    { name: 'forward jumps', inputs: [UP | RIGHT, UP | LEFT] },
    { name: 'one neutral jump', inputs: [UP, 0] },
    { name: 'the air knee', inputs: [UP, 0], attack: [A1, 0], move: 'air-knee' },
    { name: 'the air kick', inputs: [UP, 0], attack: [A2, 0], move: 'air-kick' },
    { name: 'the air stomp', inputs: [UP, 0], attack: [A3, 0], move: 'air-stomp' },
    { name: 'standing, Old Testament', inputs: [0, 0], old: true },
    { name: 'neutral jumps, Old Testament', inputs: [UP, UP], old: true },
    { name: 'forward jumps, Old Testament', inputs: [UP | RIGHT, UP | LEFT], old: true },
  ])('keeps the mitre and the pole clear of the HUD bars: $name', (run) => {
    const { inputs, attack, move, old } = run;
    const initial = old ? OLD_INITIAL : PRESENTATION.initial;
    const presenter = createPresenter({
      ...PRESENTATION,
      initial,
      audio: { play: () => {} },
      draw: () => {},
    });
    let state = initial;
    let highest = 0;
    let widest = 0;
    const started = new Set<string>();
    const checked = new Set<string>();
    // Walk together first, so the jump starts from the closest zoom.
    for (let frame = 0; frame < 200; frame++) {
      const jumping = frame >= 120;
      const airborne = (frame === 132 && attack) || [0, 0];
      const tick = step(state, jumping ? (frame === 120 ? inputs : airborne) : [RIGHT, LEFT]);
      state = tick.state;
      const { steady } = presenter.present(state, [tick]);
      const visible = visibleSpan(steady, viewport.width);
      widest = Math.max(widest, visible.right - visible.left);
      const { action } = state.combat[0];
      if (action.kind === 'move') started.add(action.move);
      for (const player of [0, 1] as const) {
        const fighter = state.fighters[player];
        highest = Math.max(highest, fighter.y);
        const { slots } = evaluate(RIG, fighterPose(state, player));
        for (const { id, bone, attachment, transform } of slots) {
          if (attachment === null || !TOPS.includes(id)) continue;
          checked.add(id);
          const length = RIG.bones.find((candidate) => candidate.id === bone)?.length ?? 0;
          const top = Math.max(transform.ty, transform.ty + transform.b * length);
          const y = worldToScreen(steady, 0, fighter.y + top * SUBUNITS_PER_UNIT).y;
          expect(y, `${id} on frame ${state.frame}`).toBeGreaterThanOrEqual(lowestTop(fighter.y));
        }
      }
    }
    // The mitre and the pole he carries were measured; the run did what its name says.
    expect([...checked].sort()).toEqual(['mitre', old ? 'pole-held' : 'pole-crook']);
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

  it('keeps the planted pole of the Old Testament below the HUD bars', () => {
    // A4 from neutral: `turn-old` plants the pole in front of him, in his hands from frame 0.
    const presenter = createPresenter({
      ...PRESENTATION,
      audio: { play: () => {} },
      draw: () => {},
    });
    let state = PRESENTATION.initial;
    let held = 0;
    for (let frame = 0; frame < 160; frame++) {
      const tick = step(state, frame < 120 ? [RIGHT, LEFT] : [frame === 125 ? InputBit.A4 : 0, 0]);
      state = tick.state;
      const { steady } = presenter.present(state, [tick]);
      const pole = evaluate(RIG, fighterPose(state, 0)).slots.find(({ id }) => id === 'pole-held');
      if (!pole || pole.attachment === null) continue;
      held += 1;
      const { b, ty } = pole.transform;
      const length = RIG.bones.find(({ id }) => id === pole.bone)?.length ?? 0;
      const { y } = state.fighters[0];
      const top = y + Math.max(ty, ty + b * length) * SUBUNITS_PER_UNIT;
      expect(worldToScreen(steady, 0, top).y, `frame ${state.frame}`).toBeGreaterThanOrEqual(
        lowestTop(y),
      );
    }
    // The 15 frames of the switch and the 20 after it: since #663 the Old neutral clips keep the
    // pole in his hand, so it is held from the tick the switch starts (125) to the end (159).
    expect(held).toBe(35);
  });
});
