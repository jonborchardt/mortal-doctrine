// Clip and constraint fixtures for tests and the Studio labs, for the rig fixtures in
// `@mortal-doctrine/rig/testing`. Angles are local bone rotations in degrees.
import type { RigData } from '@mortal-doctrine/rig';
import { defineClip, key, type ClipData } from './clip';
import type { ConstraintsData } from './constraint';
import type { MeshData } from './mesh';

/** Ease in and out. Its x is linear in the curve parameter, so y(u) = 3u² - 2u³ exactly. */
export const SMOOTH = { bezier: [1 / 3, 0, 2 / 3, 1] } as const;

const swing = (from: number, to: number, duration: number) => [
  key(0, from, SMOOTH),
  key(duration / 2, to, SMOOTH),
  key(duration, from),
];

/**
 * Looping 32-frame walk for `MANNEQUIN_RIG`: arms lowered from the T-pose and swinging, thighs
 * swinging in opposition, each shin bending while its leg comes forward, hips bobbing.
 *
 * `thigh-left` rotation: 205 at frame 0, 180 at frame 8 (smooth), 155 at frame 16, 205 at 32.
 */
export const WALK_CYCLE: ClipData = defineClip('walk-cycle', 32, {
  loop: true,
  bones: {
    hips: {
      translation: [
        key(0, { x: 0, y: 90 }),
        key(8, { x: 0, y: 87 }),
        key(16, { x: 0, y: 90 }),
        key(24, { x: 0, y: 87 }),
        key(32, { x: 0, y: 90 }),
      ],
    },
    'thigh-left': { rotation: swing(205, 155, 32) },
    'thigh-right': { rotation: swing(155, 205, 32) },
    'shin-left': { rotation: [key(0, 0), key(8, 30), key(16, 0)] },
    'shin-right': { rotation: [key(16, 0), key(24, -30), key(32, 0)] },
    'upper-arm-left': { rotation: swing(160, 200, 32) },
    'upper-arm-right': { rotation: swing(-200, -160, 32) },
    'forearm-left': { rotation: [key(0, -15)] },
    'forearm-right': { rotation: [key(0, 15)] },
  },
});

/**
 * Non-looping 20-frame clip for `MANNEQUIN_RIG`: the right arm rises, and at frame 10 the
 * forearm snaps up (`step`), the staff appears, the face turns angry and the staff's slot moves
 * behind the body. The head grows over the whole clip.
 */
export const RAISE_STAFF: ClipData = defineClip('raise-staff', 20, {
  bones: {
    'upper-arm-right': { rotation: [key(0, -90), key(10, 0)] },
    'forearm-right': { rotation: [key(0, 0, 'step'), key(10, 45)] },
    head: { scale: [key(0, { x: 1, y: 1 }), key(20, { x: 1.2, y: 1.2 })] },
  },
  attachments: {
    'held-right': [{ frame: 10, attachment: 'staff' }],
    face: [{ frame: 10, attachment: 'face-angry' }],
  },
  drawOrder: [{ frame: 10, slots: ['held-right', 'body', 'face'] }],
});

/** Looping 20-frame flap for `NON_HUMANOID_RIG`; the wings turn to membrane on the upstroke. */
export const WING_FLAP: ClipData = defineClip('wing-flap', 20, {
  loop: true,
  bones: {
    'wing-left-1': { rotation: swing(45, 90, 20) },
    'wing-right-1': { rotation: swing(-45, -90, 20) },
  },
  attachments: {
    'wing-left': [
      { frame: 0, attachment: 'wing-left-feathers' },
      { frame: 10, attachment: 'wing-left-membrane' },
    ],
    'wing-right': [
      { frame: 0, attachment: 'wing-right-feathers' },
      { frame: 10, attachment: 'wing-right-membrane' },
    ],
  },
});

const SMALL = defineClip('small', 10, {
  bones: { base: { rotation: [key(0, 0), key(10, 90)] } },
});
const rotationKeys = (...keys: readonly unknown[]) => ({
  ...SMALL,
  bones: { base: { rotation: keys } },
});

/**
 * Clips `loadClip` must reject: a small valid clip with one defect each. `message` is a fragment
 * of the expected error naming the problem.
 */
export const INVALID_CLIPS: readonly {
  readonly name: string;
  readonly data: unknown;
  readonly message: string;
}[] = [
  {
    name: 'an unknown schemaVersion',
    data: { ...SMALL, schemaVersion: 2 },
    message: 'Unsupported clip schemaVersion 2; supported: 1',
  },
  {
    name: 'a non-integer key frame',
    data: rotationKeys(key(0, 0), key(2.5, 90)),
    message: 'clip.bones.base.rotation.1.frame',
  },
  {
    name: 'a negative key frame',
    data: rotationKeys(key(-1, 0), key(10, 90)),
    message: 'clip.bones.base.rotation.0.frame',
  },
  {
    name: 'a key frame beyond the duration',
    data: rotationKeys(key(0, 0), key(11, 90)),
    message: 'bone "base" rotation key frame 11 is beyond duration 10',
  },
  {
    name: 'unsorted key frames',
    data: rotationKeys(key(5, 0), key(2, 90)),
    message: 'bone "base" rotation key frames must be strictly ascending (2 follows 5)',
  },
  {
    name: 'duplicate key frames',
    data: rotationKeys(key(5, 0), key(5, 90)),
    message: 'bone "base" rotation key frames must be strictly ascending (5 follows 5)',
  },
  {
    name: 'an attachment key beyond the duration',
    data: { ...SMALL, attachments: { skin: [{ frame: 11, attachment: null }] } },
    message: 'slot "skin" attachment key frame 11 is beyond duration 10',
  },
  {
    name: 'unsorted draw-order keys',
    data: {
      ...SMALL,
      drawOrder: [
        { frame: 4, slots: ['skin'] },
        { frame: 3, slots: ['skin'] },
      ],
    },
    message: 'draw-order key frames must be strictly ascending (3 follows 4)',
  },
  {
    name: 'a draw-order key listing a slot twice',
    data: { ...SMALL, drawOrder: [{ frame: 0, slots: ['skin', 'skin'] }] },
    message: 'draw-order key at frame 0 lists a slot twice',
  },
  {
    name: 'a zero duration',
    data: { ...SMALL, duration: 0 },
    message: 'clip.duration',
  },
  {
    name: 'a negative duration',
    data: { ...SMALL, duration: -10 },
    message: 'clip.duration',
  },
  {
    name: 'an id that is not kebab-case',
    data: { ...SMALL, id: 'Walk_Cycle' },
    message: 'id "Walk_Cycle" must be kebab-case',
  },
  {
    name: 'a bezier x control outside [0, 1]',
    data: rotationKeys({ frame: 0, value: 0, interpolation: { bezier: [1.5, 0, 0.5, 1] } }),
    message: 'clip.bones.base.rotation.0.interpolation.bezier.0: Too big',
  },
  {
    name: 'an unknown interpolation mode',
    data: rotationKeys({ frame: 0, value: 0, interpolation: 'cubic' }),
    message: 'clip.bones.base.rotation.0.interpolation: interpolation must be "step", "linear" or',
  },
];

/**
 * For `MANNEQUIN_RIG`: the right arm (shoulder at (10, 146), segments 30 and 28) reaches for a
 * point in front of the body, the head aims at the same point, and limits keep the elbow from
 * folding flat and the head from turning more than 40 degrees. The head limit is in effect at
 * this target; the elbow limit is not, so the hand reaches it.
 */
export const MANNEQUIN_REACH: ConstraintsData = {
  schemaVersion: 1,
  id: 'mannequin-reach',
  constraints: [
    {
      type: 'two-bone-ik',
      parent: 'upper-arm-right',
      child: 'forearm-right',
      target: { x: 50, y: 120 },
      bend: 1,
      mix: 1,
    },
    { type: 'aim', bone: 'head', target: { x: 50, y: 120 }, mix: 1 },
    { type: 'limit', bone: 'forearm-right', min: -150, max: 150 },
    { type: 'limit', bone: 'head', min: -40, max: 40 },
  ],
};

/**
 * A two-bone chain whose joint is off the parent's +x axis: `lower` sits at (12, 9) in `upper`,
 * so the first segment is 15 long while `upper.length` is 20. The second segment is 10. The
 * chain root is at world (5, 10), under a `base` bone turned 30 degrees.
 */
export const OFFSET_CHAIN_RIG: RigData = {
  schemaVersion: 1,
  id: 'offset-chain',
  bones: [
    {
      id: 'base',
      translation: { x: 5, y: 10 },
      rotation: 30,
      scale: { x: 1, y: 1 },
      length: 0,
    },
    {
      id: 'upper',
      parent: 'base',
      translation: { x: 0, y: 0 },
      rotation: 20,
      scale: { x: 1, y: 1 },
      length: 20,
    },
    {
      id: 'lower',
      parent: 'upper',
      translation: { x: 12, y: 9 },
      rotation: -45,
      scale: { x: 1, y: 1 },
      length: 10,
    },
  ],
  slots: [],
  attachments: [],
  anchors: [],
};

const withConstraint = (constraint: unknown) => ({
  schemaVersion: 1,
  id: 'small',
  constraints: [constraint],
});
const TARGET = { x: 0, y: 0 };

/**
 * Constraint data `loadConstraints` must reject: one defect each. `message` is a fragment of the
 * expected error naming the problem.
 */
export const INVALID_CONSTRAINTS: readonly {
  readonly name: string;
  readonly data: unknown;
  readonly message: string;
}[] = [
  {
    name: 'an unknown schemaVersion',
    data: { ...MANNEQUIN_REACH, schemaVersion: 2 },
    message: 'Unsupported constraints schemaVersion 2; supported: 1',
  },
  {
    name: 'a mix above 1',
    data: withConstraint({ type: 'aim', bone: 'tip', target: TARGET, mix: 1.5 }),
    message: 'constraints.constraints.0.mix: Too big',
  },
  {
    name: 'a negative mix',
    data: withConstraint({
      type: 'two-bone-ik',
      parent: 'base',
      child: 'tip',
      target: TARGET,
      bend: 1,
      mix: -0.1,
    }),
    message: 'constraints.constraints.0.mix: Too small',
  },
  {
    name: 'a limit with min above max',
    data: withConstraint({ type: 'limit', bone: 'tip', min: 10, max: -10 }),
    message: 'limit on "tip" has min 10 above max -10',
  },
  {
    name: 'a limit spanning a full turn',
    data: withConstraint({ type: 'limit', bone: 'tip', min: -180, max: 180 }),
    message: 'limit on "tip" spans a full turn or more',
  },
  {
    name: 'two limits on one bone',
    data: {
      schemaVersion: 1,
      id: 'small',
      constraints: [
        { type: 'limit', bone: 'tip', min: 0, max: 10 },
        { type: 'limit', bone: 'tip', min: 20, max: 30 },
      ],
    },
    message: 'bone "tip" has more than one limit',
  },
  {
    name: 'a bend that is not 1 or -1',
    data: withConstraint({
      type: 'two-bone-ik',
      parent: 'base',
      child: 'tip',
      target: TARGET,
      bend: 0,
      mix: 1,
    }),
    message: 'constraints.constraints.0.bend: bend must be 1 or -1',
  },
  {
    name: 'a bone id that is not kebab-case',
    data: withConstraint({ type: 'aim', bone: 'Upper_Arm', target: TARGET, mix: 1 }),
    message: 'id "Upper_Arm" must be kebab-case',
  },
  {
    name: 'an id that is not kebab-case',
    data: { ...MANNEQUIN_REACH, id: 'Mannequin Reach' },
    message: 'id "Mannequin Reach" must be kebab-case',
  },
  {
    name: 'an unknown constraint type',
    data: withConstraint({ type: 'spring', bone: 'tip' }),
    message: 'constraints.constraints.0.type',
  },
];

/**
 * A two-bone limb lying along +x at height 100: `upper` from (-60, 100) to the joint at (0, 100),
 * `lower` from the joint to (60, 100). Its one slot, `limb`, shows the mesh attachment
 * `limb-skin` ({@link LIMB_MESH}).
 */
export const LIMB_RIG: RigData = {
  schemaVersion: 1,
  id: 'limb',
  bones: [
    {
      id: 'upper',
      translation: { x: -60, y: 100 },
      rotation: 0,
      scale: { x: 1, y: 1 },
      length: 60,
    },
    {
      id: 'lower',
      parent: 'upper',
      translation: { x: 60, y: 0 },
      rotation: 0,
      scale: { x: 1, y: 1 },
      length: 60,
    },
  ],
  slots: [{ id: 'limb', bone: 'upper', drawOrder: 0, attachment: 'limb-skin' }],
  attachments: [{ id: 'limb-skin', slot: 'limb' }],
  anchors: [],
};

/** Columns of the limb strip: x, then the `upper` weight (`lower` gets the rest). */
const LIMB_COLUMNS = [
  [-60, 1],
  [-10, 0.75],
  [0, 0.5],
  [10, 0.25],
  [60, 0],
] as const;

const limbWeights = (upper: number) =>
  [
    ...(upper > 0 ? [{ bone: 'upper', weight: upper }] : []),
    ...(upper < 1 ? [{ bone: 'lower', weight: 1 - upper }] : []),
  ] as const;

/**
 * A quad strip 20 units thick along both `LIMB_RIG` bones, in rig space at rest: column `c` (see
 * the x values below) has vertex `2c` on top (y 110) and `2c + 1` below (y 90). Columns at
 * x -60, -10, 0, 10 and 60 are weighted to `upper` 1, 0.75, 0.5, 0.25 and 0; the rest goes to
 * `lower`. Eight triangles, two per gap between columns.
 */
export const LIMB_MESH: MeshData = {
  schemaVersion: 1,
  attachment: 'limb-skin',
  vertices: LIMB_COLUMNS.flatMap(([x, upper]) =>
    [110, 90].map((y) => ({
      position: { x, y },
      uv: { x: (x + 60) / 120, y: y === 110 ? 0 : 1 },
      weights: limbWeights(upper),
    })),
  ),
  triangles: LIMB_COLUMNS.slice(1).flatMap((_, c) => [
    [2 * c, 2 * c + 1, 2 * c + 2] as const,
    [2 * c + 1, 2 * c + 3, 2 * c + 2] as const,
  ]),
};

type MeshVertex = MeshData['vertices'][number];
const withVertex = (index: number, patch: Partial<MeshVertex>) => ({
  ...LIMB_MESH,
  vertices: LIMB_MESH.vertices.map((vertex, i) => (i === index ? { ...vertex, ...patch } : vertex)),
});
const withTriangle = (triangle: readonly unknown[]) => ({
  ...LIMB_MESH,
  triangles: [triangle, ...LIMB_MESH.triangles.slice(1)],
});

/** `LIMB_RIG` with a zero x scale on `lower`, so its rest world transform has no inverse. */
const FLAT_LOWER_RIG: RigData = {
  ...LIMB_RIG,
  bones: LIMB_RIG.bones.map((bone) =>
    bone.id === 'lower' ? { ...bone, scale: { x: 0, y: 1 } } : bone,
  ),
};

/**
 * Meshes `loadMesh(loadRig(rig), data)` must reject: `LIMB_MESH` with one defect each. `message`
 * is a fragment of the expected error naming the problem.
 */
export const INVALID_MESHES: readonly {
  readonly name: string;
  readonly rig: RigData;
  readonly data: unknown;
  readonly message: string;
}[] = [
  {
    name: 'an unknown schemaVersion',
    rig: LIMB_RIG,
    data: { ...LIMB_MESH, schemaVersion: 2 },
    message: 'Unsupported mesh schemaVersion 2; supported: 1',
  },
  {
    name: 'a mistyped field',
    rig: LIMB_RIG,
    data: withVertex(0, { position: { x: '-60', y: 110 } as unknown as MeshVertex['position'] }),
    message: 'mesh.vertices.0.position.x',
  },
  {
    name: 'a missing field',
    rig: LIMB_RIG,
    data: { schemaVersion: 1, attachment: 'limb-skin', vertices: LIMB_MESH.vertices },
    message: 'mesh.triangles',
  },
  {
    name: 'an unknown attachment',
    rig: LIMB_RIG,
    data: { ...LIMB_MESH, attachment: 'limb-scaly' },
    message: 'unknown attachment "limb-scaly" of rig "limb"',
  },
  {
    name: 'an unknown bone',
    rig: LIMB_RIG,
    data: withVertex(0, { weights: [{ bone: 'tail', weight: 1 }] }),
    message: 'vertex 0 names unknown bone "tail" of rig "limb"',
  },
  {
    name: 'a bone whose rest world transform is not invertible (zero rest scale)',
    rig: FLAT_LOWER_RIG,
    data: LIMB_MESH,
    message: 'vertex 2 is weighted to bone "lower", whose rest world transform is not invertible',
  },
  {
    name: 'a duplicate bone in one vertex',
    rig: LIMB_RIG,
    data: withVertex(4, {
      weights: [
        { bone: 'upper', weight: 0.5 },
        { bone: 'upper', weight: 0.5 },
      ],
    }),
    message: 'vertex 4 names bone "upper" twice',
  },
  {
    name: 'more than 4 influences',
    rig: LIMB_RIG,
    data: withVertex(4, {
      weights: [0.2, 0.2, 0.2, 0.2, 0.2].map((weight) => ({ bone: 'upper', weight })),
    }),
    message: 'vertex 4 has 5 weights, at most 4 allowed',
  },
  {
    name: 'a negative weight',
    rig: LIMB_RIG,
    data: withVertex(4, {
      weights: [
        { bone: 'upper', weight: 1.5 },
        { bone: 'lower', weight: -0.5 },
      ],
    }),
    message: 'vertex 4 weight -0.5 for bone "lower" is not positive',
  },
  {
    name: 'a zero weight',
    rig: LIMB_RIG,
    data: withVertex(0, {
      weights: [
        { bone: 'upper', weight: 1 },
        { bone: 'lower', weight: 0 },
      ],
    }),
    message: 'vertex 0 weight 0 for bone "lower" is not positive',
  },
  {
    name: 'unnormalized weights',
    rig: LIMB_RIG,
    data: withVertex(4, {
      weights: [
        { bone: 'upper', weight: 0.5 },
        { bone: 'lower', weight: 0.49 },
      ],
    }),
    message: 'vertex 4 weights sum to 0.99, not 1 (tolerance 0.000001)',
  },
  {
    name: 'a vertex with no weights',
    rig: LIMB_RIG,
    data: withVertex(3, { weights: [] }),
    message: 'vertex 3 has no weights',
  },
  {
    name: 'a uv outside [0, 1]',
    rig: LIMB_RIG,
    data: withVertex(9, { uv: { x: 1.25, y: 1 } }),
    message: 'vertex 9 uv (1.25, 1) is outside [0, 1]',
  },
  {
    name: 'an out-of-range triangle index',
    rig: LIMB_RIG,
    data: withTriangle([0, 1, 10]),
    message: 'triangle 0 index 10 is not a vertex index (integer in [0, 9])',
  },
  {
    name: 'a negative triangle index',
    rig: LIMB_RIG,
    data: withTriangle([0, -1, 2]),
    message: 'triangle 0 index -1 is not a vertex index',
  },
  {
    name: 'a non-integer triangle index',
    rig: LIMB_RIG,
    data: withTriangle([0, 1, 1.5]),
    message: 'triangle 0 index 1.5 is not a vertex index',
  },
  {
    name: 'a triangle that repeats an index',
    rig: LIMB_RIG,
    data: withTriangle([0, 1, 1]),
    message: 'triangle 0 repeats an index',
  },
  {
    name: 'fewer than 3 vertices',
    rig: LIMB_RIG,
    data: { ...LIMB_MESH, vertices: LIMB_MESH.vertices.slice(0, 2), triangles: [[0, 1, 0]] },
    message: 'has 2 vertices, needs at least 3',
  },
  {
    name: 'no triangles',
    rig: LIMB_RIG,
    data: { ...LIMB_MESH, triangles: [] },
    message: 'has no triangles',
  },
];

// Combat clips for `MANNEQUIN_RIG`, facing right (+x). The mannequin strikes with the staff in
// its right hand: with the spine upright, `upper-arm-right` -90 points forward and -180 down.
const STAFF = { 'held-right': [{ frame: 0, attachment: 'staff' }] };
const ANGRY = { face: [{ frame: 0, attachment: 'face-angry' }] };
const CROUCHED = { scale: [key(0, { x: 1, y: 0.6 })] };
const at = (x: number, y: number) => ({ x, y });

/**
 * 3 / 2 / 20: a throw's whiff, both hands grabbing forward at chest height (the staff with
 * them), held through the active frames, then a slow return. The forward and back throws share it.
 */
const throwWhiff = (id: string) =>
  defineClip(id, 25, {
    bones: {
      spine: { rotation: [key(0, 0), key(3, -20), key(4, -20), key(25, 0)] },
      'upper-arm-left': { rotation: [key(0, -170), key(3, -100), key(4, -100), key(25, -170)] },
      'upper-arm-right': { rotation: [key(0, -150), key(3, -105), key(4, -105), key(25, -150)] },
      'hand-right': { rotation: [key(0, 60), key(3, 30), key(4, 30), key(25, 60)] },
    },
    attachments: STAFF,
  });

/**
 * One clip per move of the combat fixtures' move set, by move id, each as long as its move. The
 * strike pose is reached on the move's first active frame and held through the active frames.
 */
export const MOVE_CLIPS: Readonly<Record<string, ClipData>> = {
  /** 3 / 2 / 6: a poke at hip height. Active: the staff lies from (25, 90) to (81, 90). */
  light: defineClip('light', 11, {
    bones: {
      'upper-arm-right': { rotation: [key(0, -195), key(3, -165), key(4, -165), key(11, -150)] },
      'hand-right': { rotation: [key(0, 105), key(3, 75), key(4, 75), key(11, 60)] },
    },
    attachments: STAFF,
  }),
  /** 4 / 3 / 12: a leaning thrust at thigh height. Active: about (40, 78) to (96, 78). */
  heavy: defineClip('heavy', 19, {
    bones: {
      hips: {
        translation: [key(0, at(0, 90)), key(4, at(0, 85)), key(6, at(0, 85)), key(19, at(0, 90))],
      },
      spine: { rotation: [key(0, 10), key(4, -25), key(6, -25), key(19, 0)] },
      'upper-arm-right': { rotation: [key(0, -200), key(4, -139), key(6, -139), key(19, -150)] },
      'hand-right': { rotation: [key(0, 100), key(4, 74), key(6, 74), key(19, 60)] },
    },
    attachments: STAFF,
  }),
  /** 6 / 3 / 20: a lunge. Active: about (62, 69) to (118, 69), the face angry throughout. */
  special: defineClip('special', 29, {
    bones: {
      hips: {
        translation: [
          key(0, at(-10, 88)),
          key(6, at(25, 80)),
          key(8, at(25, 80)),
          key(29, at(0, 90)),
        ],
      },
      spine: { rotation: [key(0, 15), key(6, -30), key(8, -30), key(29, 0)] },
      'upper-arm-right': { rotation: [key(0, -210), key(6, -140), key(8, -140), key(29, -150)] },
      'hand-right': { rotation: [key(0, 105), key(6, 80), key(8, 80), key(29, 60)] },
    },
    attachments: { ...STAFF, ...ANGRY },
  }),
  /**
   * 8 / 4 / 24: a two-handed overhead swing, wound up behind the head and brought down level at
   * chest height through the active frames, the face angry throughout.
   */
  super: defineClip('super', 36, {
    bones: {
      hips: {
        translation: [
          key(0, at(-15, 90)),
          key(8, at(20, 82)),
          key(11, at(20, 82)),
          key(36, at(0, 90)),
        ],
      },
      spine: { rotation: [key(0, 20), key(8, -30), key(11, -30), key(36, 0)] },
      'upper-arm-left': { rotation: [key(0, -10), key(8, -95), key(11, -95), key(36, -170)] },
      'upper-arm-right': { rotation: [key(0, -10), key(8, -100), key(11, -100), key(36, -150)] },
      'hand-right': { rotation: [key(0, 40), key(8, 85), key(11, 85), key(36, 60)] },
    },
    attachments: { ...STAFF, ...ANGRY },
  }),
  /**
   * 4 / 3 / 12: a forward lunge (the move carries the fighter), leaning in with a poke at hip
   * height like the light's. Active: about (30, 85) to (86, 85).
   */
  lunge: defineClip('lunge', 19, {
    bones: {
      hips: {
        translation: [
          key(0, at(0, 90)),
          key(4, at(10, 85)),
          key(6, at(10, 85)),
          key(19, at(0, 90)),
        ],
      },
      spine: { rotation: [key(0, 5), key(4, -15), key(6, -15), key(19, 0)] },
      'upper-arm-right': { rotation: [key(0, -200), key(4, -160), key(6, -160), key(19, -150)] },
      'hand-right': { rotation: [key(0, 105), key(4, 75), key(6, 75), key(19, 60)] },
    },
    attachments: STAFF,
  }),
  /** 5 / 3 / 8, crouched: a sweep along the ground. Active: about (34, 22) to (89, 17). */
  low: defineClip('low', 16, {
    bones: {
      root: CROUCHED,
      hips: {
        translation: [key(0, at(0, 90)), key(5, at(0, 60)), key(7, at(0, 60)), key(16, at(0, 90))],
      },
      spine: { rotation: [key(0, 0), key(5, -50), key(7, -50), key(16, 0)] },
      'upper-arm-right': { rotation: [key(0, -160), key(5, -130), key(7, -130), key(16, -150)] },
      'hand-right': { rotation: [key(0, 60), key(5, 80), key(7, 80), key(16, 60)] },
    },
    attachments: STAFF,
  }),
  /**
   * 5 / 10 / 10, from the raised staff of the airborne pose: the staff swings forward and down.
   * Active: about (39, 96) to (58, 43).
   */
  'jump-attack': defineClip('jump-attack', 25, {
    bones: {
      'upper-arm-right': { rotation: [key(0, 0), key(5, -150), key(14, -150), key(25, -120)] },
      'forearm-right': { rotation: [key(0, 45), key(5, 0)] },
      'hand-right': { rotation: [key(0, 0), key(5, -10)] },
      head: { scale: [key(0, { x: 1.2, y: 1.2 })] },
    },
    attachments: { ...STAFF, ...ANGRY },
  }),
  /**
   * 12 / 3 / 15: the staff rises over the head, then chops down. Active: about (63, 121) to
   * (102, 82).
   */
  overhead: defineClip('overhead', 30, {
    bones: {
      'upper-arm-right': {
        rotation: [key(0, -90), key(8, 20, SMOOTH), key(12, -115), key(14, -115), key(30, -120)],
      },
      'hand-right': { rotation: [key(0, 0), key(8, 0), key(12, -20), key(14, -20), key(30, 0)] },
    },
    attachments: STAFF,
  }),
  /**
   * 6 / 3 / 18, crouched: a low sweep, the staff swung flat along the ground. Active: about
   * (30, 15) to (95, 10).
   */
  sweep: defineClip('sweep', 27, {
    bones: {
      root: CROUCHED,
      hips: {
        translation: [key(0, at(0, 90)), key(6, at(5, 55)), key(8, at(5, 55)), key(27, at(0, 90))],
      },
      spine: { rotation: [key(0, 0), key(6, -60), key(8, -60), key(27, 0)] },
      'upper-arm-right': { rotation: [key(0, -150), key(6, -110), key(8, -110), key(27, -150)] },
      'hand-right': { rotation: [key(0, 60), key(6, 95), key(8, 95), key(27, 60)] },
    },
    attachments: STAFF,
  }),
  /**
   * 6 / 3 / 14: a rising upward swing from low to over the head. Active: about (40, 60) to
   * (70, 120), the face angry.
   */
  launcher: defineClip('launcher', 23, {
    bones: {
      hips: {
        translation: [key(0, at(0, 90)), key(6, at(5, 95)), key(8, at(5, 95)), key(23, at(0, 90))],
      },
      spine: { rotation: [key(0, -20), key(6, 15), key(8, 15), key(23, 0)] },
      'upper-arm-right': { rotation: [key(0, -170), key(6, -40), key(8, -40), key(23, -150)] },
      'hand-right': { rotation: [key(0, 80), key(6, 30), key(8, 30), key(23, 60)] },
    },
    attachments: { ...STAFF, ...ANGRY },
  }),
  /** 3 / 2 / 20: the forward throw's whiff (`throwWhiff`). */
  throw: throwWhiff('throw'),
  /** 3 / 2 / 20: the back throw's whiff (`throwWhiff`), the same as the forward throw's. */
  'back-throw': throwWhiff('back-throw'),
  /**
   * 7 / 3 / 20, crouched: a shoulder-high shove from the crouch, the staff thrust flat at waist
   * height to drive the opponent back, the face angry.
   */
  'wall-bounce': defineClip('wall-bounce', 30, {
    bones: {
      root: CROUCHED,
      hips: {
        translation: [
          key(0, at(0, 90)),
          key(7, at(15, 70)),
          key(9, at(15, 70)),
          key(30, at(0, 90)),
        ],
      },
      spine: { rotation: [key(0, 0), key(7, -35), key(9, -35), key(30, 0)] },
      'upper-arm-right': { rotation: [key(0, -160), key(7, -125), key(9, -125), key(30, -150)] },
      'hand-right': { rotation: [key(0, 60), key(7, 95), key(9, 95), key(30, 60)] },
    },
    attachments: { ...STAFF, ...ANGRY },
  }),
  /**
   * 8 / 3 / 16, crouched: an upward swing out of the crouch, the staff rising forward at chest
   * height.
   */
  'ground-bounce': defineClip('ground-bounce', 27, {
    bones: {
      root: CROUCHED,
      hips: {
        translation: [key(0, at(0, 90)), key(8, at(5, 80)), key(10, at(5, 80)), key(27, at(0, 90))],
      },
      spine: { rotation: [key(0, -25), key(8, 20), key(10, 20), key(27, 0)] },
      'upper-arm-right': { rotation: [key(0, -160), key(8, -115), key(10, -115), key(27, -150)] },
      'hand-right': { rotation: [key(0, 80), key(8, 50), key(10, 50), key(27, 60)] },
    },
    attachments: STAFF,
  }),
  /**
   * 4 / 3 / 20: a shove out of the guard, the staff thrust level at waist height. Active: about
   * (35, 80) to (91, 80).
   */
  'guard-cancel': defineClip('guard-cancel', 27, {
    bones: {
      hips: {
        translation: [key(0, at(-5, 90)), key(4, at(8, 86)), key(6, at(8, 86)), key(27, at(0, 90))],
      },
      spine: { rotation: [key(0, 15), key(4, -20), key(6, -20), key(27, 0)] },
      'upper-arm-right': { rotation: [key(0, -120), key(4, -150), key(6, -150), key(27, -150)] },
      'hand-right': { rotation: [key(0, 30), key(4, 70), key(6, 70), key(27, 60)] },
    },
    attachments: STAFF,
  }),
  /**
   * 3 / 3 / 24: the fighter springs upright out of the recoil and throws both arms wide, the
   * staff raised, the face angry; the blast is all around it.
   */
  burst: defineClip('burst', 30, {
    bones: {
      hips: {
        translation: [key(0, at(0, 85)), key(3, at(0, 97)), key(5, at(0, 97)), key(30, at(0, 90))],
      },
      spine: { rotation: [key(0, 20), key(3, -5), key(5, -5), key(30, 0)] },
      'upper-arm-left': { rotation: [key(0, -150), key(3, -20), key(5, -20), key(30, -170)] },
      'upper-arm-right': { rotation: [key(0, -150), key(3, -60), key(5, -60), key(30, -150)] },
      'hand-right': { rotation: [key(0, 60), key(3, 20), key(5, 20), key(30, 60)] },
    },
    attachments: { ...STAFF, ...ANGRY },
  }),
  /**
   * 12 / 2 / 28: both hands drawn back to the hip, then pushed out together at chest height on
   * frame 12, when the projectile leaves them; held through the active frames, then a slow return.
   */
  fireball: defineClip('fireball', 42, {
    bones: {
      hips: {
        translation: [
          key(0, at(0, 90)),
          key(8, at(-8, 86)),
          key(12, at(10, 84)),
          key(14, at(10, 84)),
          key(42, at(0, 90)),
        ],
      },
      spine: { rotation: [key(0, 0), key(8, 15), key(12, -20), key(14, -20), key(42, 0)] },
      'upper-arm-left': {
        rotation: [key(0, -170), key(8, -200), key(12, -95), key(14, -95), key(42, -170)],
      },
      'upper-arm-right': {
        rotation: [key(0, -150), key(8, -200), key(12, -95), key(14, -95), key(42, -150)],
      },
      'hand-right': { rotation: [key(0, 60), key(8, 90), key(12, 20), key(14, 20), key(42, 60)] },
    },
    attachments: { ...STAFF, ...ANGRY },
  }),
};

/**
 * The paired sequence of each throw of the move set, by move id, each as long as the throw's
 * `frames` (40): from the hold, the arms lift the opponent until the damage frame (20), swing it
 * away, and return by frame 40. The forward throw swings it down in front, the back throw over
 * the head to behind.
 */
export const THROW_CLIPS: Readonly<Record<string, ClipData>> = {
  throw: defineClip('throw-sequence', 40, {
    bones: {
      spine: { rotation: [key(0, -20), key(20, 10, SMOOTH), key(26, -25), key(40, 0)] },
      'upper-arm-left': {
        rotation: [key(0, -100), key(20, -60, SMOOTH), key(26, -130), key(40, -170)],
      },
      'upper-arm-right': {
        rotation: [key(0, -105), key(20, -60, SMOOTH), key(26, -130), key(40, -150)],
      },
      'hand-right': { rotation: [key(0, 30), key(20, 20), key(40, 60)] },
    },
    attachments: { ...STAFF, ...ANGRY },
  }),
  'back-throw': defineClip('back-throw-sequence', 40, {
    bones: {
      spine: { rotation: [key(0, -20), key(20, 20, SMOOTH), key(26, 30), key(40, 0)] },
      'upper-arm-left': {
        rotation: [key(0, -100), key(20, -10, SMOOTH), key(26, 80), key(40, -170)],
      },
      'upper-arm-right': {
        rotation: [key(0, -105), key(20, -10, SMOOTH), key(26, 80), key(40, -150)],
      },
      'hand-right': { rotation: [key(0, 30), key(20, 0), key(40, 60)] },
    },
    attachments: { ...STAFF, ...ANGRY },
  }),
};

/** One held pose: held in the opponent's throw (`thrown` stun), lifted and tipped back, arms up. */
export const THROWN: ClipData = defineClip('thrown', 1, {
  bones: {
    hips: { translation: [key(0, at(0, 105))], rotation: [key(0, 120)] },
    'upper-arm-left': { rotation: [key(0, 30)] },
    'upper-arm-right': { rotation: [key(0, -30)] },
    head: { rotation: [key(0, 25)] },
  },
  attachments: ANGRY,
});

/** Spine and head thrown back by `lean` degrees, easing upright over the 20 frames. */
const recoil = (lean: number) => ({
  spine: { rotation: [key(0, lean, SMOOTH), key(20, 0)] },
  head: { rotation: [key(0, lean, SMOOTH), key(20, 0)] },
});
/** The staff held upright in front of the body. */
const GUARD = {
  spine: { rotation: [key(0, 10, SMOOTH), key(12, 0)] },
  'upper-arm-right': { rotation: [key(0, -120)] },
  'hand-right': { rotation: [key(0, 120)] },
};

/**
 * Stun clips for `MANNEQUIN_RIG`. A stun counts down, so each is sampled at
 * `duration - frames left`: it starts at the reaction pose and ends at the stance, and a short
 * stun shows only its end. The hitstuns lean back from the hit, the blockstuns hold the staff
 * upright in front of the body, the landing rises from a squat.
 */
export const HITSTUN_STANDING: ClipData = defineClip('hitstun-standing', 20, {
  bones: recoil(30),
  attachments: ANGRY,
});
export const HITSTUN_CROUCHING: ClipData = defineClip('hitstun-crouching', 20, {
  bones: { root: CROUCHED, ...recoil(30) },
  attachments: ANGRY,
});
/** One held pose: an air stun has no frame count and ends by landing. */
export const HITSTUN_AIR: ClipData = defineClip('hitstun-air', 1, {
  bones: {
    spine: { rotation: [key(0, 40)] },
    head: { rotation: [key(0, 30)] },
  },
  attachments: ANGRY,
});
export const BLOCKSTUN_STANDING: ClipData = defineClip('blockstun-standing', 12, {
  bones: GUARD,
  attachments: STAFF,
});
export const BLOCKSTUN_CROUCHING: ClipData = defineClip('blockstun-crouching', 12, {
  bones: { root: CROUCHED, ...GUARD },
  attachments: STAFF,
});
/** 6 frames, as long as the landing recovery (`LANDING_RECOVERY` in combat). */
export const LANDING: ClipData = defineClip('landing', 6, {
  bones: {
    hips: { translation: [key(0, at(0, 70), SMOOTH), key(6, at(0, 90))] },
    spine: { rotation: [key(0, -20, SMOOTH), key(6, 0)] },
  },
});

/**
 * Lying on the back, head away from the attacker: the hips low and turned to point back, the
 * arms along the body.
 */
const LYING = {
  hips: { translation: at(0, 23), rotation: 180 },
  'upper-arm-left': 170,
  'upper-arm-right': -170,
};

/**
 * One held pose: falling with a knockdown pending (`falling` stun), tipped back further than the
 * air stun.
 */
export const FALLING: ClipData = defineClip('falling', 1, {
  bones: {
    hips: { rotation: [key(0, 135)] },
    head: { rotation: [key(0, 30)] },
  },
  attachments: ANGRY,
});
/** One held pose: knocked down (`down` stun), lying on the back. */
export const KNOCKED_DOWN: ClipData = defineClip('down', 1, {
  bones: {
    hips: {
      translation: [key(0, LYING.hips.translation)],
      rotation: [key(0, LYING.hips.rotation)],
    },
    'upper-arm-left': { rotation: [key(0, LYING['upper-arm-left'])] },
    'upper-arm-right': { rotation: [key(0, LYING['upper-arm-right'])] },
  },
  attachments: ANGRY,
});
/**
 * 12 frames, as long as the wake-up (`WAKE_UP_FRAMES` in combat): from lying on the back up to
 * standing in the rest pose. The hips rise as they turn, a little past standing height at frame
 * 9, so the feet never sink below the floor.
 */
export const WAKE_UP: ClipData = defineClip('wakeup', 12, {
  bones: {
    hips: {
      translation: [
        key(0, LYING.hips.translation),
        key(3, at(0, 44)),
        key(6, at(0, 72)),
        key(9, at(0, 92)),
        key(12, at(0, 90)),
      ],
      rotation: [key(0, LYING.hips.rotation), key(12, 90)],
    },
    'upper-arm-left': { rotation: [key(0, LYING['upper-arm-left'], SMOOTH), key(12, 90)] },
    'upper-arm-right': { rotation: [key(0, LYING['upper-arm-right'], SMOOTH), key(12, -90)] },
  },
});
