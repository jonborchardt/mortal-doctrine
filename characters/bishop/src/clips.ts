// The Bishop's clips, for his rig (`rig.ts`), facing right (+x): blocked in (M4.09), the moves animated (M4.10).
// Every clip is a list of key poses; a move's key poses sit on the key frames of its data (its
// first startup, first active and first recovery frame), animated between them (M4.10, `move`).
//
// A pose is written in world angles, in degrees: 0 points forward (+x), 90 up, -90 down. `clip`
// turns them into the local bone rotations of the rig and bakes two channels a frame at a time
// (`grounded`): the hips' height, so the lowest part of the body stays on the ground line, and
// the skirt's length, so its hem stays above the feet in a crouch.
import { defineClip, key, loadClip, sample, type ClipData } from '@mortal-doctrine/animation';
import { evaluate, loadRig } from '@mortal-doctrine/rig';
import { COMBAT } from './moves';
import { LENGTHS, RIG, SLOT_ORDER } from './rig';

/** A two-bone limb: the world angles of its upper and lower bone. */
type Limb = readonly [upper: number, lower: number];

interface Pose {
  /** The hips' x, in front of (+) or behind the origin. */
  readonly x: number;
  /** How far the lowest body part is above the ground line: 0 standing, the body's own
   *  thickness lying down. In an `airborne` clip: the hips' height above the fighter's origin. */
  readonly lift: number;
  readonly hips: number;
  /** The torso: 90 upright, less leans forward. */
  readonly spine: number;
  /** The head, relative to the torso: negative nods forward. */
  readonly nod: number;
  /** The mitre, relative to the head. */
  readonly tilt: number;
  readonly cope: number;
  readonly skirt: number;
  readonly armL: Limb;
  readonly armR: Limb;
  readonly legL: Limb;
  readonly legR: Limb;
  /** The pole in the left hand (`pole-held`), butt to tip, and where the hand is along it. */
  readonly pole: number;
  readonly grip: number;
  /** The pole carried in the crook of the right arm (`pole-crook`), butt to tip. */
  readonly crook: number;
  /** The chain of the box in the right hand (`box-held`), hand to box. */
  readonly chain: number;
  /** The box hanging at the belt (`box-belt`). */
  readonly belt: number;
}

type Attachments = NonNullable<ClipData['attachments']>;
interface ClipOptions {
  readonly loop?: boolean;
  /** Off the ground: the hips stay at each pose's `lift` and nothing is put on the ground line. */
  readonly airborne?: boolean;
  readonly attachments?: Attachments;
  readonly drawOrder?: readonly string[];
}

const LOADED_RIG = loadRig(RIG);
/** The bones that stand or lie on the ground: the body, without the props, skirt and cope. */
const BODY = [
  ['torso', LENGTHS.spine],
  ['head', LENGTHS.head],
  ['mitre', LENGTHS.mitre],
  ['upper-arm-left', LENGTHS.upperArm],
  ['forearm-left', LENGTHS.forearm],
  ['upper-arm-right', LENGTHS.upperArm],
  ['forearm-right', LENGTHS.forearm],
  ['thigh-left', LENGTHS.thigh],
  ['shin-left', LENGTHS.shin],
  ['thigh-right', LENGTHS.thigh],
  ['shin-right', LENGTHS.shin],
] as const;
/** The skirt's hem stays this far above the ground line. */
const HEM = 14;
/** To a thousandth; `+ 0` turns a negative zero, which JSON would not keep, into zero. */
const round = (value: number) => Math.round(value * 1000) / 1000 + 0;

/**
 * The two baked channels of `draft` (whose hips carry `x` and `lift`), one key per frame: the
 * hips' translation that puts the lowest body bone `lift` above the ground line, and the
 * skirt's scale along its length (1 unless it would hang lower than `HEM`).
 */
function grounded(draft: ClipData, airborne: boolean) {
  const loaded = loadClip(draft);
  const translation = [];
  const scale = [];
  for (let frame = 0; frame <= loaded.duration; frame++) {
    const pose = sample(loaded, frame);
    const hips = pose.bones?.hips?.translation ?? { x: 0, y: 0 };
    if (airborne) {
      translation.push(key(frame, { x: round(hips.x), y: round(hips.y) }));
      scale.push(key(frame, { x: 1, y: 1 }));
      continue;
    }
    const { bones } = evaluate(LOADED_RIG, pose);
    const at = (id: string) => bones.find((entry) => entry.id === id)!.transform;
    const lowest = Math.min(
      ...BODY.flatMap(([id, length]) => {
        const { b, ty } = at(id);
        return [ty, ty + b * length];
      }),
    );
    // The hips were drawn `lift` up: the lowest bone should be there too.
    const shift = hips.y - lowest;
    translation.push(key(frame, { x: round(hips.x), y: round(hips.y + shift) }));
    const skirt = at('pelvis');
    const room = skirt.ty + shift - hips.y - HEM;
    const fit = skirt.b < -0.2 ? room / (-skirt.b * LENGTHS.pelvis) : 1;
    scale.push(key(frame, { x: round(Math.min(1, Math.max(0.35, fit))), y: 1 }));
  }
  return { translation, scale };
}

/** A clip of `duration` frames through `keys`: one key per bone rotation on each key frame. */
function clip(
  id: string,
  duration: number,
  keys: readonly (readonly [frame: number, pose: Pose])[],
  { loop, airborne = false, attachments, drawOrder }: ClipOptions = {},
): ClipData {
  const rotation = (of: (pose: Pose) => number) => ({
    rotation: keys.map(([frame, pose]) => key(frame, of(pose))),
  });
  const bones = {
    torso: rotation((p) => p.spine - p.hips),
    head: rotation((p) => p.nod),
    mitre: rotation((p) => p.tilt),
    'cope-tail': rotation((p) => p.cope - p.spine),
    'upper-arm-left': rotation((p) => p.armL[0] - p.spine),
    'forearm-left': rotation((p) => p.armL[1] - p.armL[0]),
    'hand-left': rotation((p) => p.pole - p.armL[1]),
    'pole-held': { translation: keys.map(([frame, p]) => key(frame, { x: -p.grip, y: 0 })) },
    'upper-arm-right': rotation((p) => p.armR[0] - p.spine),
    'forearm-right': rotation((p) => p.armR[1] - p.armR[0]),
    'box-held': rotation((p) => p.chain - p.armR[1]),
    'crook-right': rotation((p) => p.crook - p.armR[0]),
    'thigh-left': rotation((p) => p.legL[0] - p.hips),
    'shin-left': rotation((p) => p.legL[1] - p.legL[0]),
    'thigh-right': rotation((p) => p.legR[0] - p.hips),
    'shin-right': rotation((p) => p.legR[1] - p.legR[0]),
    'box-belt': rotation((p) => p.belt - p.hips),
  };
  const hips = rotation((p) => p.hips);
  const pelvis = rotation((p) => p.skirt - p.hips);
  const content = {
    ...(loop && { loop }),
    ...(attachments && { attachments }),
    ...(drawOrder && { drawOrder: [{ frame: 0, slots: drawOrder }] }),
  };
  const baked = grounded(
    defineClip(id, duration, {
      ...content,
      bones: {
        ...bones,
        hips: {
          ...hips,
          translation: keys.map(([frame, p]) => key(frame, { x: p.x, y: p.lift })),
        },
        pelvis,
      },
    }),
    airborne,
  );
  return defineClip(id, duration, {
    ...content,
    bones: {
      ...bones,
      hips: { ...hips, translation: baked.translation },
      pelvis: { ...pelvis, scale: baked.scale },
    },
  });
}

// The stances every pose is written against.

/** Standing, New Testament: the pole in the crook of the right arm, the left hand free. */
const STAND: Pose = {
  x: 0,
  lift: 0,
  hips: 90,
  spine: 92,
  nod: 0,
  tilt: 0,
  cope: -93,
  skirt: -90,
  armL: [-100, -65],
  armR: [-80, 20],
  legL: [-83, -90],
  legR: [-96, -90],
  pole: 88,
  grip: 110,
  crook: 97,
  chain: -90,
  belt: -90,
};
/** Standing, Old Testament: the pole planted in the left hand, the box hanging from the right. */
const STAND_OLD: Pose = { ...STAND, spine: 90, armL: [-50, 10], armR: [-95, -80] };
/** A deep crouch: sitting back on his heels, the torso hunched forward. */
const CROUCH: Pose = {
  ...STAND,
  x: -30,
  hips: 75,
  spine: 55,
  nod: 22,
  cope: -100,
  armL: [-70, -20],
  armR: [-35, 40],
  legL: [0, -105],
  legR: [-3, -107],
  crook: 95,
};
/** The crouch of the Old Testament: the pole planted in front, the box resting on the floor. */
const CROUCH_OLD: Pose = { ...CROUCH, armL: [-30, 30], grip: 78, armR: [-100, -60], chain: -10 };
/** Airborne: knees drawn up, the cope and the mitre trailing. */
const AIR: Pose = {
  ...STAND,
  lift: 72,
  spine: 86,
  tilt: 6,
  cope: -140,
  armL: [-120, -40],
  legL: [-50, -115],
  legR: [-75, -125],
};
/** Lying on his back, head away from the opponent, everything along the floor. */
const LYING: Pose = {
  ...STAND,
  x: -20,
  lift: 9,
  hips: 180,
  spine: 180,
  nod: -8,
  tilt: 4,
  cope: 0,
  skirt: 0,
  belt: 0,
  armL: [-4, 6],
  armR: [6, -2],
  legL: [4, -2],
  legR: [-2, 3],
  crook: 183,
};

const pose = (base: Pose, over: Partial<Pose>): Pose => ({ ...base, ...over });

// What a clip shows: the props are pose data.
const show = (attachment: string | null) => [{ frame: 0, attachment }];
/** Old Testament: the pole and the box in his hands, the stern face. */
const OLD: Attachments = {
  'pole-held': show('appeal-pole'),
  'pole-crook': show(null),
  'box-held': show('collection-box'),
  'box-belt': show(null),
  head: show('head-stern'),
};
const CROUCHED: Attachments = { pelvis: show('pelvis-crouch') };
/** The legs in front of the skirt, for a kick: everything from the skirt forward, re-listed. */
const LEGS_OVER_SKIRT = [
  'pelvis',
  'thigh-right',
  'shin-right',
  'thigh-left',
  'shin-left',
  ...SLOT_ORDER.slice(SLOT_ORDER.indexOf('torso')),
];

/**
 * The pose `t` of the way from `a` to `b`, every value on its own; `t` below 0 or above 1 carries
 * on past either end. The hand stays on the pole: `grip` is kept inside its length.
 */
function mix(a: Pose, b: Pose, t: number): Pose {
  const at = (from: number, to: number) => round(from + (to - from) * t);
  const limb = (from: Limb, to: Limb): Limb => [at(from[0], to[0]), at(from[1], to[1])];
  return {
    x: at(a.x, b.x),
    lift: at(a.lift, b.lift),
    hips: at(a.hips, b.hips),
    spine: at(a.spine, b.spine),
    nod: at(a.nod, b.nod),
    tilt: at(a.tilt, b.tilt),
    cope: at(a.cope, b.cope),
    skirt: at(a.skirt, b.skirt),
    armL: limb(a.armL, b.armL),
    armR: limb(a.armR, b.armR),
    legL: limb(a.legL, b.legL),
    legR: limb(a.legR, b.legR),
    pole: at(a.pole, b.pole),
    grip: Math.min(LENGTHS.pole - 20, Math.max(20, at(a.grip, b.grip))),
    crook: at(a.crook, b.crook),
    chain: at(a.chain, b.chain),
    belt: at(a.belt, b.belt),
  };
}

/** How far the wind-up draws back past the startup pose, away from the strike. */
const ANTICIPATION = 0.15;
/** How far the breakdown, a frame before the strike, is on the way to it: most of it. */
const BREAKDOWN = 0.7;
/** How far the strike carries on past its pose by the last active frame. */
const FOLLOW_THROUGH = 0.1;
/** How far the recovery has settled toward the stance halfway through: most of it. */
const SETTLE = 0.75;

/** A move's key poses. `mid` is a second startup pose, for a startup that changes on the way. */
interface MovePoses {
  /** Frame 0: the startup pose. */
  readonly startup: Pose;
  /**
   * The end of the wind-up, a third of the startup before the strike (four frames before `mid`).
   * By default the startup pose drawn a little further back, away from what comes next.
   */
  readonly windup?: Pose;
  readonly mid?: readonly [frame: number, pose: Pose];
  /** The first active frame. */
  readonly active: Pose;
  /** A multi-hit move's later hits: a pose on the first frame of each later hit group. */
  readonly hits?: readonly Pose[];
  /** The first recovery frame. Unused by a move with no recovery. */
  readonly recovery: Pose;
  /**
   * How many frames, from the first recovery frame, the recovery pose is held still: a special's
   * finishing pose (docs/content-conventions.md, "Specials and normals"). By default 1: a normal
   * settles at once.
   */
  readonly hold?: number;
  /** The stance the move ends in. */
  readonly end: Pose;
}

/** The first frame of each hit group of `data`, in order. */
function hitFrames(data: (typeof COMBAT.moves)[number]): number[] {
  const first = new Map<number, number>();
  for (const { from, boxes } of data.hitboxes) {
    for (const { group } of boxes) first.set(group, Math.min(first.get(group) ?? from, from));
  }
  return [...first.values()].sort((a, b) => a - b);
}

/**
 * The clip of move `id`, as long as the move, its key poses on the key frames of its data:
 * `startup` on frame 0, `active` on the first active frame, each of `hits` on the first frame of
 * its hit group and `recovery` on the first recovery frame. Between them, in-betweens: the
 * anticipation (the wind-up, through `mid` when there is one), a breakdown a frame before the
 * strike, so the strike snaps in; the follow-through, the last strike carried on to the last
 * active frame; and the recovery settling into the stance, fast first, after its `hold` (a
 * special's finishing pose). A move with no recovery ends on its active pose.
 */
function move(id: string, poses: MovePoses, options?: ClipOptions): ClipData {
  const data = COMBAT.moves.find((entry) => entry.id === id);
  if (!data) throw new Error(`No move "${id}"`);
  const { startup, active, recovery } = data;
  const total = startup + active + recovery;
  const later = hitFrames(data).slice(1);
  if (later.length !== (poses.hits?.length ?? 0)) {
    throw new Error(`Move "${id}" has ${later.length} later hits`);
  }
  const keys: [number, Pose][] = [[0, poses.startup]];
  const windup = poses.windup ?? mix(poses.startup, poses.mid?.[1] ?? poses.active, -ANTICIPATION);
  keys.push(poses.mid ? [poses.mid[0] - 4, windup] : [startup - Math.ceil(startup / 3), windup]);
  if (poses.mid) keys.push([...poses.mid]);
  const [drawn, back] = keys.at(-1)!;
  if (startup - 1 > drawn) keys.push([startup - 1, mix(back, poses.active, BREAKDOWN)]);
  keys.push([startup, poses.active]);
  let from = back;
  let strike = poses.active;
  (poses.hits ?? []).forEach((hit, index) => {
    keys.push([later[index]!, hit]);
    from = strike;
    strike = hit;
  });
  const last = startup + active - 1;
  if (last > keys.at(-1)![0]) keys.push([last, mix(from, strike, 1 + FOLLOW_THROUGH)]);
  if (recovery === 0) return clip(id, total, [...keys, [total, strike]], options);
  keys.push([startup + active, poses.recovery]);
  const held = startup + active + (poses.hold ?? 1) - 1;
  if (held >= total) throw new Error(`Move "${id}" holds its recovery pose past its end`);
  if (held > startup + active) keys.push([held, poses.recovery]);
  const settled = held + Math.ceil((total - held) / 2);
  if (settled < total) keys.push([settled, mix(poses.recovery, poses.end, SETTLE)]);
  return clip(id, total, [...keys, [total, poses.end]], options);
}

/**
 * How many frames a special holds its finishing pose, the first recovery pose, before it settles
 * (docs/content-conventions.md, "Specials and normals"): longer than any normal holds a pose.
 */
const FINISH = 10;

// New Testament: unarmed strikes with the left hand, the near one. The right hand wears the
// ring (costume only) and carries the pole.

/** Both hands shoved out at chest height, palms first. */
const SHOVE: Partial<Pose> = { x: 10, spine: 78, armL: [-25, -15], armR: [-20, -10], cope: -110 };

const NEW_MOVES: Record<string, ClipData> = {
  /** 4 / 2 / 7: the left palm cocked up beside the ear, then pushed straight out at chest height. */
  'open-hand': move('open-hand', {
    startup: pose(STAND, { spine: 94, armL: [150, 60] }),
    active: pose(STAND, { spine: 82, armL: [-30, -20] }),
    recovery: pose(STAND, { spine: 86, armL: [-60, -10] }),
    end: STAND,
  }),
  /** 5 / 2 / 8, crouched: the left fist drawn back to the hip, then rapped forward low. */
  'knuckle-rap': move(
    'knuckle-rap',
    {
      startup: pose(CROUCH, { armL: [-140, -20] }),
      active: pose(CROUCH, { x: -24, spine: 50, armL: [-35, -15] }),
      recovery: pose(CROUCH, { armL: [-70, -20] }),
      end: CROUCH,
    },
    { attachments: CROUCHED },
  ),
  /** 7 / 3 / 11: the left forearm raised across the chest, then pushed out as a bar. */
  usher: move('usher', {
    startup: pose(STAND, { spine: 96, armL: [-120, 60] }),
    active: pose(STAND, { x: 8, spine: 78, armL: [-50, 10] }),
    recovery: pose(STAND, { x: 4, spine: 84, armL: [-70, 30] }),
    end: STAND,
  }),
  /** 8 / 3 / 12, crouched: the left knee lifted, then the foot kicked out along the floor. */
  'shin-kick': move(
    'shin-kick',
    {
      startup: pose(CROUCH, { legL: [25, -120] }),
      active: pose(CROUCH, { spine: 62, legL: [-22, -12] }),
      recovery: pose(CROUCH, { legL: [-10, -80] }),
      end: CROUCH,
    },
    { attachments: CROUCHED, drawOrder: LEGS_OVER_SKIRT },
  ),
  /** 11 / 3 / 17: both hands drawn back at chest height, leaning away, then the shove. */
  'glad-hand': move('glad-hand', {
    startup: pose(STAND, { x: -6, spine: 99, armL: [-160, 10], armR: [-150, 15] }),
    active: pose(STAND, SHOVE),
    recovery: pose(STAND, { x: 5, spine: 85, armL: [-50, -20], armR: [-60, 0] }),
    end: STAND,
  }),
  /** 11 / 3 / 24, crouched: the left leg coiled, then swept flat along the floor. */
  'leg-sweep': move(
    'leg-sweep',
    {
      startup: pose(CROUCH, { x: -20, legL: [30, -130] }),
      active: pose(CROUCH, {
        x: -6,
        hips: 100,
        spine: 80,
        nod: 5,
        cope: -125,
        legL: [-12, -12],
        legR: [15, -125],
        armL: [-110, -80],
        armR: [-15, 40],
        crook: 110,
      }),
      recovery: pose(CROUCH, { x: -14, legL: [-15, -60] }),
      end: CROUCH,
    },
    { attachments: CROUCHED, drawOrder: LEGS_OVER_SKIRT },
  ),
  /** 22 / 3 / 15: the left hand raised high, a long warning, then chopped down. */
  'finger-wag': move('finger-wag', {
    startup: pose(STAND, { spine: 96, nod: 4, armL: [80, 95] }),
    active: pose(STAND, { x: 6, spine: 78, armL: [10, -15] }),
    recovery: pose(STAND, { x: 4, spine: 80, armL: [-40, -40] }),
    end: STAND,
  }),
  /** 13 / 5 / 18: the shoulder dropped and the head down, then driven forward, and a held finish. */
  outreach: move('outreach', {
    startup: pose(STAND, {
      x: -8,
      spine: 60,
      nod: -20,
      armL: [-100, 20],
      legL: [-60, -100],
      legR: [-105, -85],
    }),
    active: pose(STAND, {
      x: 14,
      spine: 40,
      nod: -15,
      cope: -150,
      armL: [-110, 10],
      legL: [-45, -95],
      legR: [-125, -110],
    }),
    // The finish, held: still in the lunge, the left hand reaching far out in front, palm open,
    // the pole tipped back over his shoulder and the cope flying behind him.
    recovery: pose(STAND, {
      x: 12,
      spine: 72,
      nod: 6,
      cope: -160,
      armL: [-4, 8],
      armR: [-110, 30],
      crook: 160,
      legL: [-48, -95],
      legR: [-128, -112],
    }),
    hold: FINISH,
    end: STAND,
  }),
  /**
   * 15 frames, no hitbox: leaning in, he plants the pole out in front of him, tipped forward,
   * with both hands on it, the left one above the right; then he pulls it upright and stands
   * square behind it, the face stern from then on. The arms' angles put both hands on the shaft.
   */
  'turn-old': move(
    'turn-old',
    {
      startup: pose(STAND, {
        x: 6,
        spine: 78,
        armL: [-42, 32],
        pole: 78,
        grip: 125,
        armR: [-53, -26],
      }),
      active: pose(STAND_OLD, { x: 4, spine: 87, armL: [-22, 46], grip: 140, armR: [-40, -11] }),
      recovery: pose(STAND_OLD, { x: 4, spine: 89, armL: [-27, 39], grip: 134, armR: [-38, -12] }),
      end: STAND_OLD,
    },
    {
      attachments: {
        'pole-held': show('appeal-pole'),
        'pole-crook': show(null),
        head: [
          { frame: 0, attachment: 'head' },
          { frame: 7, attachment: 'head-stern' },
        ],
      },
    },
  ),
};

// Old Testament: the appeal pole in the left hand, the collection box in the right.

/** The reach back to the belt that `collection` and `chain-swing` share: the one deliberate
 *  look-alike startup of the design. */
const REACH_BACK: Pose = pose(STAND_OLD, { spine: 95, nod: -6, armR: [-110, -130] });
/** The end of that reach, on frame 7: the hand at the belt, the shoulder turned away. */
const REACH_DEEP: Pose = pose(STAND_OLD, { x: -2, spine: 98, nod: -9, armR: [-125, -150] });
const BELT_REACH: Attachments = {
  ...OLD,
  'box-held': show(null),
  'box-belt': show('collection-box-belt'),
};

const OLD_MOVES: Record<string, ClipData> = {
  /**
   * 15 frames, no hitbox: the pole already tucked into the right arm and tipped back over his
   * shoulder, the banner behind him, and the left hand opened low in front; then the pole comes
   * upright and the open hand rises.
   */
  'turn-new': move(
    'turn-new',
    {
      startup: pose(STAND, { spine: 97, armL: [-55, -20], armR: [-110, 20], crook: 122 }),
      active: pose(STAND, { spine: 96, armL: [-30, 30] }),
      recovery: pose(STAND, { spine: 94, armL: [-50, 15] }),
      end: STAND,
    },
    {
      attachments: {
        head: [
          { frame: 0, attachment: 'head-stern' },
          { frame: 7, attachment: 'head' },
        ],
      },
    },
  ),
  /** 7 / 3 / 13: the pole drawn back level, then its butt end thrust straight out. */
  'pole-jab': move(
    'pole-jab',
    {
      startup: pose(STAND_OLD, { spine: 95, armL: [-140, -10], pole: 180, grip: 62 }),
      active: pose(STAND_OLD, { x: 6, spine: 80, armL: [-40, -10], pole: 180, grip: 62 }),
      recovery: pose(STAND_OLD, { x: 3, spine: 85, armL: [-80, -10], pole: 170, grip: 70 }),
      end: STAND_OLD,
    },
    { attachments: OLD },
  ),
  /** 10 / 3 / 15, crouched: the pole drawn back, then slid out along the floor. */
  'pole-skim': move(
    'pole-skim',
    {
      startup: pose(CROUCH_OLD, { armL: [-130, -40], pole: 172, grip: 60 }),
      active: pose(CROUCH_OLD, { x: -26, armL: [-60, -30], pole: 165, grip: 95 }),
      recovery: pose(CROUCH_OLD, { armL: [-60, 0], pole: 150, grip: 50 }),
      end: CROUCH_OLD,
    },
    { attachments: { ...OLD, ...CROUCHED } },
  ),
  /** 12 / 4 / 18: the pole drawn back level behind him, then its banner end swung to the front. */
  'banner-swing': move(
    'banner-swing',
    {
      startup: pose(STAND_OLD, { x: -4, spine: 96, armL: [-130, -30], pole: 175, grip: 30 }),
      active: pose(STAND_OLD, { x: 6, spine: 82, armL: [-35, -5], pole: 5, grip: 105 }),
      recovery: pose(STAND_OLD, { x: 4, spine: 80, armL: [-60, -20], pole: -10, grip: 100 }),
      end: STAND_OLD,
    },
    { attachments: OLD },
  ),
  /** 11 / 4 / 18, crouched: the pole pulled back low, then prodded up and forward. */
  'pole-prod': move(
    'pole-prod',
    {
      startup: pose(CROUCH_OLD, { armL: [-100, 0], pole: 20, grip: 90 }),
      active: pose(CROUCH_OLD, { x: -24, spine: 62, armL: [20, 35], pole: 45, grip: 70 }),
      recovery: pose(CROUCH_OLD, { armL: [-30, 20], pole: 50, grip: 70 }),
      end: CROUCH_OLD,
    },
    { attachments: { ...OLD, ...CROUCHED } },
  ),
  /** 10 / 4 / 28: the pole's tip dipped low in front, then swung up over his head. */
  hoist: move(
    'hoist',
    {
      startup: pose(STAND_OLD, { spine: 80, armL: [-70, -40], pole: -30, grip: 100 }),
      active: pose(STAND_OLD, { spine: 94, nod: 8, armL: [60, 80], pole: 80, grip: 135 }),
      recovery: pose(STAND_OLD, { spine: 97, nod: 6, armL: [30, 60], pole: 100, grip: 125 }),
      end: STAND_OLD,
    },
    { attachments: OLD },
  ),
  /** 13 / 4 / 20, crouched: the box lowered to the floor at his feet, then slung out along it. */
  'box-drag': move(
    'box-drag',
    {
      startup: pose(CROUCH_OLD, { spine: 70, armR: [-110, -70], chain: -5 }),
      active: pose(CROUCH_OLD, { x: -15, spine: 45, armR: [-40, -25], chain: -40, grip: 70 }),
      recovery: pose(CROUCH_OLD, { x: -22, armR: [-70, -40], chain: -25 }),
      end: CROUCH_OLD,
    },
    { attachments: { ...OLD, ...CROUCHED } },
  ),
  /** 22 / 3 / 24: the box swung up behind his head on its chain, then dropped in front. */
  'box-drop': move(
    'box-drop',
    {
      startup: pose(STAND_OLD, { spine: 97, nod: 5, armR: [60, 95], chain: 150 }),
      active: pose(STAND_OLD, { x: 6, spine: 80, armR: [20, -10], chain: -80 }),
      recovery: pose(STAND_OLD, { x: 4, spine: 76, armR: [-30, -40], chain: -88 }),
      end: STAND_OLD,
    },
    { attachments: OLD },
  ),
  /**
   * 16 / 2 / 30: the reach back to the belt (shared with `chain-swing` for its first 8 frames),
   * the arm cocked high behind the head, then the purse thrown from chest height on frame 16,
   * and a held finish.
   */
  collection: move(
    'collection',
    {
      startup: REACH_BACK,
      windup: REACH_DEEP,
      mid: [11, pose(STAND_OLD, { spine: 97, armR: [150, 70] })],
      active: pose(STAND_OLD, { x: 5, spine: 80, armR: [-40, -20] }),
      // The finish, held: the throwing hand left out in front, palm up, the pole swung back in the
      // other, slanting up behind him.
      recovery: pose(STAND_OLD, {
        x: 6,
        spine: 82,
        nod: 6,
        armR: [-12, 4],
        armL: [-115, -125],
        pole: 150,
        grip: 28,
      }),
      hold: FINISH,
      end: STAND_OLD,
    },
    { attachments: BELT_REACH },
  ),
  /**
   * 18 / 7 / 24: the reach back to the belt (shared with `collection` for its first 8 frames),
   * the box drawn out behind him on its chain, then swung to the front at chest height (the
   * first hit, frame 18) and on, up over the front in a high arc (the second, frame 22), and a
   * held finish.
   */
  'chain-swing': move(
    'chain-swing',
    {
      startup: REACH_BACK,
      windup: REACH_DEEP,
      mid: [11, pose(STAND_OLD, { x: -4, spine: 97, armR: [-160, -170], chain: 185 })],
      active: pose(STAND_OLD, { x: 6, spine: 82, armR: [-30, -10], chain: -15 }),
      hits: [pose(STAND_OLD, { x: 8, spine: 86, nod: 4, armR: [0, 25], chain: 70 })],
      // The finish, held: the box dangled out at arm's length in front of him on its chain.
      recovery: pose(STAND_OLD, { x: 8, spine: 84, nod: 4, armR: [0, 6], chain: -30 }),
      hold: FINISH,
      end: STAND_OLD,
    },
    {
      attachments: {
        ...OLD,
        'box-held': [
          { frame: 0, attachment: null },
          { frame: 8, attachment: 'collection-box' },
        ],
        'box-belt': [
          { frame: 0, attachment: 'collection-box-belt' },
          { frame: 8, attachment: null },
        ],
      },
    },
  ),
  /**
   * 10 / 14 / 38: both props raised behind him, the pole chopped down to the front on the first
   * hit (frame 10), swung back up in front on the second (frame 15), and the box brought down
   * over it on the third (frame 20); after it he holds a bow over the dropped box.
   */
  'final-appeal': move(
    'final-appeal',
    {
      startup: pose(STAND_OLD, {
        x: -6,
        spine: 100,
        armL: [165, 120],
        pole: 135,
        grip: 140,
        armR: [150, 100],
        chain: 160,
      }),
      active: pose(STAND_OLD, {
        x: 8,
        spine: 80,
        armL: [-30, -5],
        pole: 15,
        grip: 110,
        armR: [120, 100],
        chain: 170,
      }),
      hits: [
        pose(STAND_OLD, {
          x: 10,
          spine: 88,
          nod: 4,
          armL: [30, 55],
          pole: 60,
          grip: 120,
          armR: [135, 110],
          chain: 175,
        }),
        pose(STAND_OLD, {
          x: 12,
          spine: 74,
          nod: -6,
          armL: [-50, -30],
          pole: 10,
          grip: 105,
          armR: [10, -20],
          chain: -75,
        }),
      ],
      recovery: pose(STAND_OLD, {
        x: 6,
        spine: 70,
        nod: -10,
        grip: 100,
        armR: [-40, -50],
        chain: -80,
      }),
      hold: FINISH,
      end: STAND_OLD,
    },
    { attachments: OLD },
  ),
};

// Both Testaments: the air normals, the throws, the guard cancels. New Testament look.

const BOTH_MOVES: Record<string, ClipData> = {
  /** 5, then active until he lands: the left knee driven up and forward, the right leg tucked. */
  'air-knee': move(
    'air-knee',
    {
      startup: pose(AIR, { legL: [-60, -110], legR: [-80, -120] }),
      active: pose(AIR, { spine: 80, legL: [10, -110], legR: [-40, -170] }),
      recovery: AIR,
      end: AIR,
    },
    { airborne: true, drawOrder: LEGS_OVER_SKIRT },
  ),
  /** 8 / 7 / 25: the left leg chambered, then kicked out forward and down. */
  'air-kick': move(
    'air-kick',
    {
      startup: pose(AIR, { legL: [20, -110] }),
      active: pose(AIR, { x: -12, spine: 96, legL: [-30, -35], legR: [-60, -160] }),
      recovery: pose(AIR, { legL: [-70, -100], legR: [-90, -110] }),
      end: AIR,
    },
    { airborne: true, drawOrder: LEGS_OVER_SKIRT },
  ),
  /** 11 / 5 / 25: both knees pulled up high, then both heels driven down. */
  'air-stomp': move(
    'air-stomp',
    {
      startup: pose(AIR, { spine: 80, legL: [30, -100], legR: [25, -105] }),
      active: pose(AIR, { spine: 98, legL: [-50, -60], legR: [-55, -65] }),
      recovery: pose(AIR, { legL: [-80, -95], legR: [-95, -100] }),
      end: AIR,
    },
    { airborne: true, drawOrder: LEGS_OVER_SKIRT },
  ),
  /** 5 / 2 / 22, the whiff: both arms opened wide, then closed on the grab in front of him. */
  throw: move('throw', {
    startup: pose(STAND, { spine: 93, armL: [-100, 20], armR: [-80, 30] }),
    active: pose(STAND, { x: 5, spine: 80, armL: [-40, -10], armR: [-45, -5] }),
    recovery: pose(STAND, { x: 3, spine: 85, armL: [-60, -30], armR: [-65, -20] }),
    end: STAND,
  }),
  /** 5 / 2 / 22, the whiff: his weight on the back foot and the left arm drawn back, then the
   *  grab, leaning away. */
  'back-throw': move('back-throw', {
    startup: pose(STAND, { x: -8, spine: 102, armL: [-150, -60], armR: [-40, 0] }),
    active: pose(STAND, { x: -2, spine: 95, armL: [-35, -10], armR: [-40, -5] }),
    recovery: pose(STAND, { x: -6, spine: 104, armL: [-70, -20], armR: [-70, -10] }),
    end: STAND,
  }),
  /** 4 / 3 / 20: out of the guard, forearms up, into a shove with both palms. */
  'guard-cancel': move('guard-cancel', {
    startup: pose(STAND, { spine: 96, armL: [-60, 70], armR: [-55, 75] }),
    active: pose(STAND, { ...SHOVE, x: 14, spine: 74, armL: [-35, -15], armR: [-30, -10] }),
    recovery: pose(STAND, { x: 6, spine: 82, armL: [-60, -30], armR: [-60, -10] }),
    end: STAND,
  }),
  /** 4 / 3 / 20, crouched: the same shove out of the crouching guard. */
  'guard-cancel-low': move(
    'guard-cancel-low',
    {
      startup: pose(CROUCH, { spine: 62, armL: [-40, 70], armR: [-35, 75] }),
      active: pose(CROUCH, { x: -10, spine: 48, armL: [-20, -5], armR: [-15, 0], cope: -120 }),
      recovery: pose(CROUCH, { x: -22, armL: [-50, -20], armR: [-50, 0] }),
      end: CROUCH,
    },
    { attachments: CROUCHED },
  ),
};

/**
 * The paired sequence of each throw, by move id, each as long as the throw's `frames` (40): from
 * the hold he lifts the opponent until the damage frame (20), throws it, and is back in his
 * stance on frame 40. The forward throw shoves it away in front; the back throw turns it over
 * his shoulder to behind.
 */
const HOLD = pose(STAND, { x: 5, spine: 80, armL: [-40, -10], armR: [-45, -5] });
const THROWS: Record<string, ClipData> = {
  throw: clip('throw-sequence', 40, [
    [0, HOLD],
    [20, pose(STAND, { spine: 98, armL: [-10, 30], armR: [-15, 35] })],
    [26, pose(STAND, { ...SHOVE, x: 12, spine: 72 })],
    [40, STAND],
  ]),
  'back-throw': clip('back-throw-sequence', 40, [
    [0, pose(HOLD, { x: -2, spine: 95 })],
    [20, pose(STAND, { x: -6, spine: 106, armL: [30, 60], armR: [-20, 30] })],
    [26, pose(STAND, { x: -10, spine: 118, nod: 8, armL: [120, 150], armR: [-40, 10] })],
    [40, STAND],
  ]),
};

// Stuns. A stun counts down, so each is sampled at `duration - frames left`: it starts at the
// reaction pose and ends at the stance, and a short stun shows only its end.

const RECOIL: Partial<Pose> = { x: -6, spine: 112, nod: 14, tilt: 8, armL: [-60, 10], cope: -80 };
const GUARD: Partial<Pose> = { x: -4, spine: 97, nod: -8, armL: [-60, 70], armR: [-55, 75] };

/** 12 frames, as long as the wake-up (`WAKE_UP_FRAMES` in combat): up from the floor. */
const WAKE_UP = clip('wakeup', 12, [
  [0, LYING],
  [
    4,
    pose(CROUCH, {
      x: -24,
      lift: 4,
      hips: 140,
      spine: 120,
      nod: -20,
      skirt: -40,
      legL: [10, -50],
      legR: [5, -45],
      armL: [-120, -100],
      armR: [-150, -90],
      crook: 165,
      cope: -20,
    }),
  ],
  [8, CROUCH],
  [12, STAND],
]);

/** Airborne, Old Testament: the pole held upright in front of him, the box trailing on its chain. */
const AIR_OLD: Pose = pose(AIR, { armL: STAND_OLD.armL, armR: STAND_OLD.armR, chain: -110 });

/**
 * The neutral clips of the Old Testament (`clips.neutral`, #663): the stances the Old moves end
 * in, with the pole and the box in his hands and the stern face.
 */
const NEUTRAL_OLD = {
  idle: clip('idle-old', 1, [[0, STAND_OLD]], { attachments: OLD }),
  /** The plain walk's legs over 32 looping frames; the pole carried upright, the box swaying. */
  walk: clip(
    'walk-old',
    32,
    [
      [0, pose(STAND_OLD, { legL: [-62, -85], legR: [-112, -100], chain: -84 })],
      [8, pose(STAND_OLD, { legL: [-85, -95], legR: [-88, -125] })],
      [16, pose(STAND_OLD, { legL: [-112, -100], legR: [-62, -85], chain: -96 })],
      [24, pose(STAND_OLD, { legL: [-88, -125], legR: [-85, -95] })],
      [32, pose(STAND_OLD, { legL: [-62, -85], legR: [-112, -100], chain: -84 })],
    ],
    { loop: true, attachments: OLD },
  ),
  crouch: clip('crouch-old', 1, [[0, CROUCH_OLD]], { attachments: { ...OLD, ...CROUCHED } }),
  /** One held pose, as the plain `air`. */
  air: clip('air-old', 1, [[0, AIR_OLD]], { airborne: true, attachments: OLD }),
};

/**
 * The Bishop's clip table, as authored data: a clip per move and per throw sequence by move id,
 * the stun clips, the neutral clips and the match clips. One `walk` serves both directions. The
 * plain neutral clips show the New Testament (pole in the crook of his arm, box at his belt);
 * `neutral` gives the Old Testament its own four (#663). The stun clips and the other single
 * clips are keyed with the New Testament whatever the Testament: the clip table has one of each
 * (#599). `attachmentsByMode` sets the stern face on every pose of the match view while the
 * Testament is `old` (#659); the pole and the box stay as each clip keys them.
 */
export const CLIPS = {
  moves: { ...NEW_MOVES, ...OLD_MOVES, ...BOTH_MOVES },
  hitstun: {
    standing: clip('hitstun-standing', 20, [
      [0, pose(STAND, RECOIL)],
      [20, STAND],
    ]),
    crouching: clip(
      'hitstun-crouching',
      20,
      [
        [0, pose(CROUCH, { x: -36, spine: 82, nod: 14, tilt: 8, armL: [-40, 20] })],
        [20, CROUCH],
      ],
      { attachments: CROUCHED },
    ),
  },
  blockstun: {
    standing: clip('blockstun-standing', 12, [
      [0, pose(STAND, GUARD)],
      [12, pose(STAND, { armL: [-60, 70], armR: [-55, 75] })],
    ]),
    crouching: clip(
      'blockstun-crouching',
      12,
      [
        [0, pose(CROUCH, { x: -34, spine: 62, armL: [-40, 70], armR: [-35, 75] })],
        [12, pose(CROUCH, { spine: 60, armL: [-40, 70], armR: [-35, 75] })],
      ],
      { attachments: CROUCHED },
    ),
  },
  /** One held pose: an air stun has no frame count and ends by landing. */
  airStun: clip(
    'hitstun-air',
    1,
    [
      [
        0,
        pose(AIR, { hips: 105, spine: 122, nod: 12, tilt: 8, armL: [-30, 30], legL: [-40, -80] }),
      ],
    ],
    { airborne: true },
  ),
  /** 6 frames, as long as the landing recovery (`LANDING_RECOVERY` in combat): up from a squat. */
  landing: clip('landing', 6, [
    [0, pose(STAND, { spine: 78, legL: [-45, -105], legR: [-50, -110], cope: -80, tilt: -5 })],
    [6, STAND],
  ]),
  /** One held pose: falling with a knockdown pending, tipped back further than the air stun. */
  falling: clip(
    'falling',
    1,
    [
      [
        0,
        pose(AIR, {
          lift: 60,
          hips: 140,
          spine: 155,
          nod: 10,
          tilt: 8,
          skirt: -50,
          belt: -70,
          cope: -70,
          armL: [20, 50],
          armR: [10, 60],
          legL: [-10, -60],
          legR: [-25, -70],
          crook: 150,
        }),
      ],
    ],
    { airborne: true },
  ),
  /** One held pose: knocked down, lying on his back. */
  down: clip('down', 1, [[0, LYING]]),
  wakeup: WAKE_UP,
  throws: THROWS,
  /** One held pose: held in the opponent's throw, lifted off his feet and tipped back. */
  thrown: clip(
    'thrown',
    1,
    [
      [
        0,
        pose(AIR, {
          lift: 85,
          hips: 110,
          spine: 122,
          nod: 12,
          armL: [30, 60],
          armR: [20, 70],
          legL: [-70, -100],
          legR: [-95, -115],
          crook: 125,
        }),
      ],
    ],
    { airborne: true },
  ),
  idle: clip('idle', 1, [[0, STAND]]),
  /** A looping 32-frame walk: the legs swing in opposition, the free left arm against them. */
  walk: clip(
    'walk',
    32,
    [
      [0, pose(STAND, { legL: [-62, -85], legR: [-112, -100], armL: [-110, -75] })],
      [8, pose(STAND, { legL: [-85, -95], legR: [-88, -125], armL: [-100, -65] })],
      [16, pose(STAND, { legL: [-112, -100], legR: [-62, -85], armL: [-88, -50] })],
      [24, pose(STAND, { legL: [-88, -125], legR: [-85, -95], armL: [-100, -65] })],
      [32, pose(STAND, { legL: [-62, -85], legR: [-112, -100], armL: [-110, -75] })],
    ],
    { loop: true },
  ),
  crouch: clip('crouch', 1, [[0, CROUCH]], { attachments: CROUCHED }),
  /** One held pose: the match view samples the air clip at its last frame. */
  air: clip('air', 1, [[0, AIR]], { airborne: true }),
  neutral: { state: 'testament', values: { old: NEUTRAL_OLD } },
  attachmentsByMode: { state: 'testament', values: { old: { head: 'head-stern' } } },
  /**
   * The match clips (M4.04). The intro: 30 frames, a shallow, self-satisfied bow with the left
   * hand smoothing his robe, upright again by frame 30.
   */
  intro: clip('intro', 30, [
    [0, STAND],
    [15, pose(STAND, { spine: 72, nod: -12, armL: [-80, 60] })],
    [30, STAND],
  ]),
  /** The round's winner: 20 frames, the left hand held out, palm up, for the collection. */
  win: clip('win', 20, [
    [0, STAND],
    [20, pose(STAND, { spine: 97, nod: 8, armL: [-50, -5] })],
  ]),
  /** A loser still standing after a time-out: 20 frames, slumping forward, the left arm hanging. */
  timeOutLoss: clip('time-out-loss', 20, [
    [0, STAND],
    [20, pose(STAND, { spine: 72, nod: -28, tilt: -6, armL: [-92, -88] })],
  ]),
  /** One held pose: knocked out, lying on his back as in `down`, the left arm flung out. */
  ko: clip('ko', 1, [[0, pose(LYING, { nod: -2, armL: [176, 184] })]]),
};
