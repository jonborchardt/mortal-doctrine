// The mannequin's clips, for its rig (`rig.ts`), facing right (+x). Angles are local bone
// rotations in degrees. The mannequin strikes with the staff in its right hand: with the spine
// upright, `upper-arm-right` -90 points forward and -180 down.
import { defineClip, key, type ClipData } from '@mortal-doctrine/animation';

/** Ease in and out. Its x is linear in the curve parameter, so y(u) = 3u² - 2u³ exactly. */
const SMOOTH = { bezier: [1 / 3, 0, 2 / 3, 1] } as const;

const swing = (from: number, to: number, duration: number) => [
  key(0, from, SMOOTH),
  key(duration / 2, to, SMOOTH),
  key(duration, from),
];

/**
 * Looping 32-frame walk for the mannequin rig: arms lowered from the T-pose and swinging, thighs
 * swinging in opposition, each shin bending while its leg comes forward, hips bobbing.
 *
 * `thigh-left` rotation: 205 at frame 0, 180 at frame 8 (smooth), 155 at frame 16, 205 at 32.
 */
const WALK_CYCLE: ClipData = defineClip('walk-cycle', 32, {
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
 * Non-looping 20-frame clip for the mannequin rig: the right arm rises, and at frame 10 the
 * forearm snaps up (`step`), the staff appears, the face turns angry and the staff's slot moves
 * behind the body. The head grows over the whole clip.
 */
const RAISE_STAFF: ClipData = defineClip('raise-staff', 20, {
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

// its right hand: with the spine upright, `upper-arm-right` -90 points forward and -180 down.
const STAFF = { 'held-right': [{ frame: 0, attachment: 'staff' }] };
const ANGRY = { face: [{ frame: 0, attachment: 'face-angry' }] };
const CROUCHED = { scale: [key(0, { x: 1, y: 0.6 })] };
const at = (x: number, y: number) => ({ x, y });

/**
 * How many frames a special holds its finishing pose, the first recovery pose, before it settles
 * (docs/content-conventions.md, "Specials and normals"): longer than any normal holds a pose.
 */
const FINISH = 10;
/** The two equal keys of a special's finishing pose: on frame `from` and `FINISH - 1` later. */
const finish = <T>(from: number, value: T) => [key(from, value), key(from + FINISH - 1, value)];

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
 * One clip per move, by move id, each as long as its move. The
 * strike pose is reached on the move's first active frame and held through the active frames.
 */
const MOVES: Record<string, ClipData> = {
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
  /**
   * 6 / 3 / 20: a lunge. Active: about (62, 69) to (118, 69), the face angry throughout. Its
   * finish, held: risen out of the lunge on the front leg, the staff still level, the left arm thrown up and
   * the back leg trailing off the floor.
   */
  special: defineClip('special', 29, {
    bones: {
      hips: {
        translation: [
          key(0, at(-10, 88)),
          key(6, at(25, 80)),
          key(8, at(25, 80)),
          ...finish(9, at(25, 90)),
          key(29, at(0, 90)),
        ],
      },
      spine: { rotation: [key(0, 15), key(6, -30), key(8, -30), ...finish(9, -10), key(29, 0)] },
      // At rest (90, 180) up to the last active frame: only the finish moves them.
      'upper-arm-left': { rotation: [key(0, 90), key(8, 90), ...finish(9, 10), key(29, 90)] },
      'thigh-left': { rotation: [key(0, 180), key(8, 180), ...finish(9, 140), key(29, 180)] },
      'upper-arm-right': {
        rotation: [key(0, -210), key(6, -140), key(8, -140), ...finish(9, -80), key(29, -150)],
      },
      'hand-right': {
        rotation: [key(0, 105), key(6, 80), key(8, 80), ...finish(9, 0), key(29, 60)],
      },
    },
    attachments: { ...STAFF, ...ANGRY },
  }),
  /**
   * 8 / 4 / 24: a two-handed overhead swing, wound up behind the head and brought down level at
   * chest height through the active frames, the face angry throughout. Its finish, held: the
   * left arm thrown up and back, the staff swung on down to the floor in front.
   */
  super: defineClip('super', 36, {
    bones: {
      hips: {
        translation: [
          key(0, at(-15, 90)),
          key(8, at(20, 82)),
          key(11, at(20, 82)),
          ...finish(12, at(25, 78)),
          key(36, at(0, 90)),
        ],
      },
      spine: { rotation: [key(0, 20), key(8, -30), key(11, -30), ...finish(12, -35), key(36, 0)] },
      'upper-arm-left': {
        rotation: [key(0, -10), key(8, -95), key(11, -95), ...finish(12, 70), key(36, -170)],
      },
      'upper-arm-right': {
        rotation: [key(0, -10), key(8, -100), key(11, -100), ...finish(12, -75), key(36, -150)],
      },
      'hand-right': {
        rotation: [key(0, 40), key(8, 85), key(11, 85), ...finish(12, 20), key(36, 60)],
      },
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
   * frame 12, when the projectile leaves them; held through the active frames. Its finish, held:
   * the arms thrown wide, the left up and back, the staff up and forward.
   */
  fireball: defineClip('fireball', 42, {
    bones: {
      hips: {
        translation: [
          key(0, at(0, 90)),
          key(8, at(-8, 86)),
          key(12, at(10, 84)),
          key(13, at(10, 84)),
          ...finish(14, at(14, 86)),
          key(42, at(0, 90)),
        ],
      },
      spine: {
        rotation: [
          key(0, 0),
          key(8, 15),
          key(12, -20),
          key(13, -20),
          ...finish(14, -10),
          key(42, 0),
        ],
      },
      'upper-arm-left': {
        rotation: [
          key(0, -170),
          key(8, -200),
          key(12, -95),
          key(13, -95),
          ...finish(14, 80),
          key(42, -170),
        ],
      },
      'upper-arm-right': {
        rotation: [
          key(0, -150),
          key(8, -200),
          key(12, -95),
          key(13, -95),
          ...finish(14, -50),
          key(42, -150),
        ],
      },
      'hand-right': {
        rotation: [key(0, 60), key(8, 90), key(12, 20), key(13, 20), ...finish(14, 0), key(42, 60)],
      },
    },
    attachments: { ...STAFF, ...ANGRY },
  }),
};

/**
 * The paired sequence of each throw, by move id, each as long as the throw's
 * `frames` (40): from the hold, the arms lift the opponent until the damage frame (20), swing it
 * away, and return by frame 40. The forward throw swings it down in front, the back throw over
 * the head to behind.
 */
const THROWS: Record<string, ClipData> = {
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
const THROWN: ClipData = defineClip('thrown', 1, {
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
 * Stun clips for the mannequin rig. A stun counts down, so each is sampled at
 * `duration - frames left`: it starts at the reaction pose and ends at the stance, and a short
 * stun shows only its end. The hitstuns lean back from the hit, the blockstuns hold the staff
 * upright in front of the body, the landing rises from a squat.
 */
const HITSTUN_STANDING: ClipData = defineClip('hitstun-standing', 20, {
  bones: recoil(30),
  attachments: ANGRY,
});
const HITSTUN_CROUCHING: ClipData = defineClip('hitstun-crouching', 20, {
  bones: { root: CROUCHED, ...recoil(30) },
  attachments: ANGRY,
});
/** One held pose: an air stun has no frame count and ends by landing. */
const HITSTUN_AIR: ClipData = defineClip('hitstun-air', 1, {
  bones: {
    spine: { rotation: [key(0, 40)] },
    head: { rotation: [key(0, 30)] },
  },
  attachments: ANGRY,
});
const BLOCKSTUN_STANDING: ClipData = defineClip('blockstun-standing', 12, {
  bones: GUARD,
  attachments: STAFF,
});
const BLOCKSTUN_CROUCHING: ClipData = defineClip('blockstun-crouching', 12, {
  bones: { root: CROUCHED, ...GUARD },
  attachments: STAFF,
});
/** 6 frames, as long as the landing recovery (`LANDING_RECOVERY` in combat). */
const LANDING: ClipData = defineClip('landing', 6, {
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
const FALLING: ClipData = defineClip('falling', 1, {
  bones: {
    hips: { rotation: [key(0, 135)] },
    head: { rotation: [key(0, 30)] },
  },
  attachments: ANGRY,
});
/** One held pose: knocked down (`down` stun), lying on the back. */
const KNOCKED_DOWN: ClipData = defineClip('down', 1, {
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
const WAKE_UP: ClipData = defineClip('wakeup', 12, {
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

/**
 * The match clips (M4.04). The intro: 30 frames, a bow with the staff in hand, back upright by
 * frame 30 (sampled at the intro's elapsed frame, held at its end).
 */
const INTRO: ClipData = defineClip('intro', 30, {
  bones: {
    spine: { rotation: [key(0, 0, SMOOTH), key(15, -25, SMOOTH), key(30, 0)] },
    head: { rotation: [key(0, 0, SMOOTH), key(15, -15, SMOOTH), key(30, 0)] },
  },
  attachments: STAFF,
});
/** The round's winner: 20 frames, the staff raised in front, under the HUD announcement. */
const WIN: ClipData = defineClip('win', 20, {
  bones: {
    'upper-arm-right': { rotation: [key(0, -90, SMOOTH), key(20, -100)] },
    'forearm-right': { rotation: [key(0, 0, SMOOTH), key(20, 30)] },
    head: { rotation: [key(0, 0, SMOOTH), key(20, 10)] },
  },
  attachments: STAFF,
});
/** A loser still standing after a time-out: 20 frames, slumping forward, arms hanging. */
const TIME_OUT_LOSS: ClipData = defineClip('time-out-loss', 20, {
  bones: {
    spine: { rotation: [key(0, 0, SMOOTH), key(20, -20)] },
    head: { rotation: [key(0, 0, SMOOTH), key(20, -30)] },
    'upper-arm-left': { rotation: [key(0, 90, SMOOTH), key(20, 170)] },
    'upper-arm-right': { rotation: [key(0, -90, SMOOTH), key(20, -170)] },
  },
});
/** One held pose: knocked out (`down` with `ko`), lying on the back as `down` does, face blank. */
const KNOCKED_OUT: ClipData = defineClip('ko', 1, {
  bones: { ...KNOCKED_DOWN.bones, head: { rotation: [key(0, 20)] } },
});

/**
 * The mannequin's clip table, as authored data: a clip per move and per throw sequence by move
 * id, the stun clips, the neutral clips and the match clips. The `fury-jab` shares the light's
 * clip.
 */
export const CLIPS = {
  moves: { ...MOVES, 'fury-jab': MOVES.light! } as Record<string, ClipData>,
  hitstun: { standing: HITSTUN_STANDING, crouching: HITSTUN_CROUCHING },
  blockstun: { standing: BLOCKSTUN_STANDING, crouching: BLOCKSTUN_CROUCHING },
  airStun: HITSTUN_AIR,
  landing: LANDING,
  falling: FALLING,
  down: KNOCKED_DOWN,
  wakeup: WAKE_UP,
  throws: THROWS,
  thrown: THROWN,
  idle: defineClip('idle', 1, {}),
  walk: WALK_CYCLE,
  crouch: defineClip('crouch', 1, { bones: { root: CROUCHED } }),
  air: RAISE_STAFF,
  intro: INTRO,
  win: WIN,
  timeOutLoss: TIME_OUT_LOSS,
  ko: KNOCKED_OUT,
};
