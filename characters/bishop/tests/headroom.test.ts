// The production camera's headroom (`CAMERA_CONFIG`, the framing the game and the labs use)
// against the Bishop: the mitre and the appeal pole stay below the HUD bars while he is on the
// ground and below the viewport top while he is in the air, standing, through a full jump and in
// his three air moves, in the New Testament and, with the pole in his hand, in the Old one (#663).
// Standing, in the hoist and in every standing and neutral clip they stay below the HUD's meter
// and state rows too (#677). Near a jump's apex the HUD may draw over the pole on purpose (ticket
// 0646, `CAMERA_DEFAULTS`).
import { sample } from '@mortal-doctrine/animation';
import { visibleSpan } from '@mortal-doctrine/camera';
import { createPresenter, poseFor, sessionOptions } from '@mortal-doctrine/match-view';
import { CAMERA_CONFIG, CLOSEST_VIEW, hudRowsBottom } from '@mortal-doctrine/match-view/testing';
import { worldToScreen } from '@mortal-doctrine/renderer';
import { evaluate } from '@mortal-doctrine/rig';
import { InputBit, SUBUNITS_PER_UNIT, type FrameInputs } from '@mortal-doctrine/sim-core';
import { createInitialState, step, type SimulationState } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { CLIPS, drawnSpan, framesOf, GROUNDED_CLIPS, LOADED, RIG } from './poses';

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
 * The bottom of the HUD bars band, in pixels: the value measured for ticket 0646, not a constant
 * of `match-view/src/hud.ts`.
 */
const HUD_BARS_BOTTOM = 66;
/** The highest a top may be drawn: under the HUD bars on the ground, in the viewport in the air. */
const lowestTop = (fighterY: number) => (fighterY === 0 ? HUD_BARS_BOTTOM : 0) - SLACK;
const { bounds, maxVisibleWidth, viewport } = CAMERA_CONFIG;
// The bottom of the deepest HUD of the roster: the Dervish's three rows (content packages do not
// import each other, so the count is written here).
const HUD_BOTTOM = hudRowsBottom(3);
/** The standing and neutral clips, grounded, and the hoist: what the HUD rows must clear. */
const NEUTRAL_CLIPS = GROUNDED_CLIPS.filter(
  ([key]) => ['idle', 'walk', 'crouch', 'moves.hoist'].includes(key) || key.startsWith('neutral.'),
);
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
    /** On the ground throughout: the tops stay below the HUD rows, not only the viewport top. */
    hud?: boolean;
  }>([
    { name: 'standing', inputs: [0, 0], hud: true },
    { name: 'neutral jumps', inputs: [UP, UP] },
    // Toward each other: the closest framing a jump is seen at.
    { name: 'forward jumps', inputs: [UP | RIGHT, UP | LEFT] },
    { name: 'one neutral jump', inputs: [UP, 0] },
    { name: 'the air knee', inputs: [UP, 0], attack: [A1, 0], move: 'air-knee' },
    { name: 'the air kick', inputs: [UP, 0], attack: [A2, 0], move: 'air-kick' },
    { name: 'the air stomp', inputs: [UP, 0], attack: [A3, 0], move: 'air-stomp' },
    { name: 'standing, Old Testament', inputs: [0, 0], old: true, hud: true },
    { name: 'neutral jumps, Old Testament', inputs: [UP, UP], old: true },
    { name: 'forward jumps, Old Testament', inputs: [UP | RIGHT, UP | LEFT], old: true },
    // A3 from neutral after the walk-in: the pole hoisted overhead, his tallest neutral-tier pose.
    {
      name: 'the hoist, Old Testament',
      inputs: [0, 0],
      attack: [A3, 0],
      move: 'hoist',
      old: true,
      hud: true,
    },
  ])('keeps the mitre and the pole clear of the HUD bars: $name', (run) => {
    const { inputs, attack, move, old, hud } = run;
    // In the standing runs a fighter on the ground stays below the HUD rows; else below the bars
    // on the ground and below the viewport top in the air.
    const limit = (y: number) => (hud && y === 0 ? HUD_BOTTOM - SLACK : lowestTop(y));
    const initial = old ? OLD_INITIAL : PRESENTATION.initial;
    const presenter = createPresenter({
      ...PRESENTATION,
      initial,
      audio: { play: () => {} },
      draw: () => {},
    });
    let state = initial;
    let highest = 0;
    let ownHighest = 0;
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
      ownHighest = Math.max(ownHighest, state.fighters[0].y);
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
          expect(y, `${id} on frame ${state.frame}`).toBeGreaterThanOrEqual(limit(fighter.y));
        }
      }
    }
    // The mitre and the pole he carries were measured (the hoist shows both poles); the run did
    // what its name says.
    const carried =
      move === 'hoist' ? ['pole-crook', 'pole-held'] : [old ? 'pole-held' : 'pole-crook'];
    expect([...checked].sort()).toEqual(['mitre', ...carried]);
    expect([...started]).toEqual(move ? [move] : []);
    if (inputs[0] === 0) {
      // Standing (the hoist too): he never left the ground, at the closest framing the headroom
      // allows, so the jump checks below do not apply. Standing with no move, nobody left the
      // ground; in the hoist only player 0 is checked (it launches the other at point blank).
      expect(ownHighest).toBe(0);
      if (!move) expect(highest).toBe(0);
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

  it('keeps every standing and neutral pose, and the hoist, below the HUD rows', () => {
    // The clips the Decision of #677 covers: idle, walk, crouch, the grounded neutral clips of
    // each Testament and the hoist (the tall attack clips and the airborne poses are not).
    expect(NEUTRAL_CLIPS.map(([key]) => key)).toEqual(
      expect.arrayContaining(['idle', 'walk', 'crouch', 'moves.hoist', 'neutral.old.idle']),
    );
    for (const [key, clip] of NEUTRAL_CLIPS) {
      for (const frame of framesOf(clip)) {
        const { highest } = drawnSpan(sample(clip, frame));
        const { y } = worldToScreen(CLOSEST_VIEW, 0, highest * SUBUNITS_PER_UNIT);
        expect(y, `${key} frame ${frame}, top ${highest}`).toBeGreaterThanOrEqual(
          HUD_BOTTOM - SLACK,
        );
      }
    }
  });
});
