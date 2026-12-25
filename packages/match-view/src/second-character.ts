// A throwaway second character for the M3 dry run (ticket 0549): not the mannequin, built only
// from public engine entry points. Its rig has a tail (an extra limb chain the mannequin lacks)
// and no hands; its commands, moves, movement and clips are its own. Test data, not a fighter.
import { defineClip, key, type ClipData } from '@mortal-doctrine/animation';
import type { RigData } from '@mortal-doctrine/rig';
import { InputBit } from '@mortal-doctrine/sim-core';
import type { InputProvider } from '@mortal-doctrine/simulation';
import type { FullCharacterDefinitionData } from './character';

const bone = (
  id: string,
  parent: string | undefined,
  x: number,
  y: number,
  rotation: number,
  length: number,
) => ({
  id,
  ...(parent === undefined ? {} : { parent }),
  translation: { x, y },
  rotation,
  scale: { x: 1, y: 1 },
  length,
});

/** The tail's two bones: the extra limb chain. */
export const TAIL_BONES = ['tail-base', 'tail-tip'] as const;

const RIG: RigData = {
  schemaVersion: 1,
  id: 'tailed',
  bones: [
    bone('root', undefined, 0, 0, 0, 0),
    bone('hips', 'root', 0, 80, 90, 20),
    bone('spine', 'hips', 20, 0, 0, 35),
    bone('head', 'spine', 35, 0, 0, 22),
    bone('arm-front', 'spine', 30, -8, -90, 28),
    bone('claw-front', 'arm-front', 28, 0, 0, 26),
    bone('arm-back', 'spine', 30, 8, 90, 28),
    bone('claw-back', 'arm-back', 28, 0, 0, 26),
    bone('leg-front', 'hips', 0, -6, 180, 40),
    bone('leg-back', 'hips', 0, 6, 180, 40),
    bone('tail-base', 'hips', 0, 4, 200, 30),
    bone('tail-tip', 'tail-base', 30, 0, 10, 30),
  ],
  slots: [
    { id: 'tail', bone: 'tail-base', drawOrder: -1, attachment: 'tail-plain' },
    { id: 'body', bone: 'spine', drawOrder: 0, attachment: 'body-plain' },
    { id: 'head', bone: 'head', drawOrder: 1, attachment: 'head-plain' },
  ],
  attachments: [
    { id: 'tail-plain', slot: 'tail' },
    { id: 'body-plain', slot: 'body' },
    { id: 'head-plain', slot: 'head' },
  ],
  anchors: [],
};

/** A hitbox reaction and guard of the fixture's moves; `damage` and the box differ. */
const strike = (x: number, y: number, width: number, height: number, damage: number) => ({
  x,
  y,
  width,
  height,
  group: 0,
  damage,
  hitstop: 3,
  hitstun: 10,
  pushback: 800,
  launch: { vx: 300, vy: 800 },
  level: 'mid' as const,
  blockstun: 5,
  blockPushback: 600,
  chip: 0,
});

/** Standing `claw` (A1): 4 / 2 / 6 (12 frames). */
const SWIPE = {
  id: 'swipe',
  command: 'claw',
  stance: 'standing',
  startup: 4,
  active: 2,
  recovery: 6,
  hitboxes: [{ from: 4, to: 5, boxes: [strike(2000, 9000, 6000, 3000, 40)] }],
  hurtboxes: [],
  cancels: [],
} as const;

/** Standing `lash` (A2): 6 / 3 / 11 (20 frames), a long tail reach. */
const TAIL_LASH = {
  id: 'tail-lash',
  command: 'lash',
  stance: 'standing',
  startup: 6,
  active: 3,
  recovery: 11,
  hitboxes: [{ from: 6, to: 8, boxes: [strike(1000, 3000, 9000, 3000, 60)] }],
  hurtboxes: [],
  cancels: [],
} as const;

/** Crouching `claw` (down + A1): 3 / 2 / 5 (10 frames), low. */
const LOW_SWIPE = {
  id: 'low-swipe',
  command: 'claw',
  stance: 'crouching',
  startup: 3,
  active: 2,
  recovery: 5,
  hitboxes: [{ from: 3, to: 4, boxes: [{ ...strike(2000, 0, 6000, 2500, 30), level: 'low' }] }],
  hurtboxes: [],
  cancels: [],
} as const;

const press = (id: string, button: 'A1' | 'A2') => ({
  id,
  trigger: { buttons: [button], edge: 'press' as const, chordWindow: 0 },
  maxFrames: 1,
});

/** One clip of `frames` frames swinging `bones` by `angle` degrees and back. */
const swing = (id: string, frames: number, bones: readonly string[], angle: number): ClipData =>
  defineClip(id, frames, {
    bones: Object.fromEntries(
      bones.map((id) => [
        id,
        { rotation: [key(0, 0), key(Math.floor(frames / 2), angle), key(frames, 0)] },
      ]),
    ),
  });
const still = (id: string): ClipData => defineClip(id, 1, {});

/**
 * The second character's full definition (`loadCharacter` accepts it): three moves on two
 * commands of its own, a 12-bone rig with a tail, and a clip for every `ClipTable` key, the match
 * clips included (no throw move, so `throws` is empty; `thrown`, `down` and `wakeup` are still
 * required).
 */
export const SECOND_CHARACTER = {
  schemaVersion: 1,
  id: 'tailed',
  name: 'Tailed',
  gameplay: {
    combat: {
      maxHealth: 800,
      buffer: 3,
      moves: [SWIPE, TAIL_LASH, LOW_SWIPE],
      hurtboxes: {
        standing: [{ x: -1800, y: 0, width: 3600, height: 15_000 }],
        crouching: [{ x: -1800, y: 0, width: 3600, height: 9000 }],
        airborne: [{ x: -1200, y: 2000, width: 2400, height: 13_000 }],
      },
    },
    commands: [press('claw', 'A1'), press('lash', 'A2')],
    movement: {
      walkForwardSpeed: 500,
      walkBackSpeed: 350,
      walkAcceleration: 250,
      groundFriction: 250,
      jumpVelocity: 1800,
      jumpForwardSpeed: 450,
      jumpBackSpeed: 450,
      gravity: 90,
      pushboxes: {
        standing: { width: 5000, height: 11_000 },
        crouching: { width: 5000, height: 6500 },
        airborne: { width: 3600, height: 7000 },
      },
    },
  },
  presentation: {
    rig: RIG,
    clips: {
      moves: {
        swipe: swing('swipe', 12, ['arm-front', 'claw-front'], 60),
        'tail-lash': swing('tail-lash', 20, TAIL_BONES, -70),
        'low-swipe': swing('low-swipe', 10, ['arm-front'], 40),
      },
      hitstun: {
        standing: swing('hitstun', 10, ['spine'], -15),
        crouching: swing('hitstun-crouching', 10, ['spine'], -10),
      },
      blockstun: {
        standing: swing('blockstun', 5, ['arm-front'], 20),
        crouching: swing('blockstun-crouching', 5, ['arm-front'], 15),
      },
      airStun: still('air-stun'),
      landing: swing('landing', 4, ['leg-front', 'leg-back'], 10),
      falling: still('falling'),
      down: still('down'),
      wakeup: swing('wakeup', 20, ['spine'], 30),
      throws: {},
      thrown: still('thrown'),
      idle: swing('idle', 40, ['tail-tip'], 15),
      walk: swing('walk', 30, ['leg-front', 'leg-back'], 25),
      crouch: defineClip('crouch', 1, {
        bones: { root: { scale: [key(0, { x: 1, y: 0.65 })] } },
      }),
      air: still('air'),
      intro: swing('intro', 20, TAIL_BONES, 30),
      win: swing('win', 20, ['arm-front', 'claw-front'], -60),
      timeOutLoss: swing('time-out-loss', 20, ['spine'], 25),
      ko: still('ko'),
    },
  },
} as const satisfies FullCharacterDefinitionData;

/** The ids of its moves, in data order. */
export const SECOND_MOVES = SECOND_CHARACTER.gameplay.combat.moves.map(({ id }) => id);

const { RIGHT, DOWN, A1, A2 } = InputBit;

/**
 * Player 0 walks in for 100 frames (into contact), then swipes (A1) on 110, lashes (A2) on 150
 * and low-swipes (down + A1) on 190, crouched from 185 to 205; player 1 stands still. A function
 * of the frame.
 */
export const SECOND_SCRIPT: InputProvider = (frame) => {
  if (frame < 100) return [RIGHT, 0];
  if (frame === 110) return [A1, 0];
  if (frame === 150) return [A2, 0];
  if (frame >= 185 && frame <= 205) return [frame === 190 ? DOWN | A1 : DOWN, 0];
  return [0, 0];
};

/** Frames `SECOND_SCRIPT` covers: every move has ended by then. */
export const SECOND_FRAMES = 240;
