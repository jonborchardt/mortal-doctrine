// The Dervish's clips, for his rig (`rig.ts`), facing right (+x): blocked in (M4.12), the moves
// animated (M4.13). Every clip is a list of key poses; a move's key poses sit on the key frames of
// its data (its first startup, first active and first recovery frame), animated between them
// (`move`).
//
// A pose is written in world angles, in degrees: 0 points forward (+x), 90 up, -90 down. `clip`
// turns them into the local bone rotations of the rig and bakes three things a frame at a time
// (`grounded`): the hips' height, so the lowest part of the body stays on the ground line; the
// skirt's length, so its hem stays above the feet in a crouch; and the streamer's angles, so the
// wand and the ribbon lie on the floor instead of passing through it.
import { defineClip, key, loadClip, sample, type ClipData } from '@mortal-doctrine/animation';
import { evaluate, loadRig } from '@mortal-doctrine/rig';
import { COMBAT } from './moves';
import { LENGTHS, RIG, SLOT_ORDER, STREAMER, WHIRL_SLOT, WHIRL_TAILS } from './rig';

/** Two world angles: a limb's upper and lower bone, or the skirt's front and back panel. */
type Pair = readonly [first: number, second: number];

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
  /** The hat, relative to the head. */
  readonly tilt: number;
  /** The skirt's front (`skirt-left`) and back (`skirt-right`) panel: -90 hangs straight down. */
  readonly skirt: Pair;
  readonly armL: Pair;
  readonly armR: Pair;
  readonly legL: Pair;
  readonly legR: Pair;
  /** The wand in the right hand, grip to tip. */
  readonly wand: number;
  /** The ribbon's three bones, from the wand's tip to its free end. */
  readonly ribbon: readonly [number, number, number];
}

type Attachments = NonNullable<ClipData['attachments']>;
interface ClipOptions {
  readonly loop?: boolean;
  /** Off the ground: the hips stay at each pose's `lift` and nothing is put on the ground line. */
  readonly airborne?: boolean;
  readonly attachments?: Attachments;
  readonly drawOrder?: readonly string[];
  /** The frame `drawOrder` starts on: before it, the rig's own order. */
  readonly drawOrderFrom?: number;
}

const LOADED_RIG = loadRig(RIG);
/** The bones that stand or lie on the ground: the body, without the skirt and the streamer. */
const BODY = [
  ['torso', LENGTHS.spine],
  ['head', LENGTHS.head],
  ['hat', LENGTHS.hat],
  ['upper-arm-left', LENGTHS.upperArm],
  ['forearm-left', LENGTHS.forearm],
  ['upper-arm-right', LENGTHS.upperArm],
  ['forearm-right', LENGTHS.forearm],
  ['thigh-left', LENGTHS.thigh],
  ['shin-left', LENGTHS.shin],
  ['thigh-right', LENGTHS.thigh],
  ['shin-right', LENGTHS.shin],
] as const;
/** The skirt: its panels and the waist's drape between them, each shortened to stay off the floor. */
const SKIRT = [
  ['pelvis', LENGTHS.pelvis],
  ['skirt-left', LENGTHS.skirt],
  ['skirt-right', LENGTHS.skirt],
] as const;
const SKIRT_IDS = SKIRT.map(([id]) => id);
const STREAMER_LENGTHS = [LENGTHS.wand, LENGTHS.ribbon, LENGTHS.ribbon, LENGTHS.ribbon];
/** The skirt's hem stays this far above the ground line. */
const HEM = 10;
/** The streamer's bones end no lower than this: the ribbon lies on the floor, not in it. */
const FLOOR = 2;
/** To a thousandth; `+ 0` turns a negative zero, which JSON would not keep, into zero. */
const round = (value: number) => Math.round(value * 1000) / 1000 + 0;
const DEGREES = 180 / Math.PI;
/** An angle in degrees, as the same direction in (-180, 180]. */
const turn = (degrees: number) => degrees - 360 * Math.ceil((degrees - 180) / 360);

/**
 * The baked channels of `draft` (whose hips carry `x` and `lift`), one key per frame: the hips'
 * translation that puts the lowest body bone `lift` above the ground line; each skirt part's
 * scale along its length (1 unless it would hang lower than `HEM`); and, on the ground, the
 * streamer's local rotations, each bone turned level where it would end below `FLOOR`.
 */
function grounded(draft: ClipData, airborne: boolean) {
  type Keys<T> = ReturnType<typeof key<T>>[];
  const loaded = loadClip(draft);
  const translation = [];
  const scale = SKIRT.map((): Keys<{ x: number; y: number }> => []);
  const streamer = STREAMER.map((): Keys<number> => []);
  for (let frame = 0; frame <= loaded.duration; frame++) {
    const pose = sample(loaded, frame);
    const hips = pose.bones?.hips?.translation ?? { x: 0, y: 0 };
    if (airborne) {
      translation.push(key(frame, { x: round(hips.x), y: round(hips.y) }));
      continue;
    }
    const { bones } = evaluate(LOADED_RIG, pose);
    const at = (id: string) => bones.find((entry) => entry.id === id)!.transform;
    const angle = (id: string) => Math.atan2(at(id).b, at(id).a) * DEGREES;
    const lowest = Math.min(
      ...BODY.flatMap(([id, length]) => {
        const { b, ty } = at(id);
        return [ty, ty + b * length];
      }),
    );
    // The hips were drawn `lift` up: the lowest bone should be there too.
    const shift = hips.y - lowest;
    translation.push(key(frame, { x: round(hips.x), y: round(hips.y + shift) }));
    SKIRT.forEach(([id, length], index) => {
      const { b, ty } = at(id);
      const fit = b < -0.2 ? (ty + shift - HEM) / (-b * length) : 1;
      scale[index]!.push(key(frame, { x: round(Math.min(1, Math.max(0.35, fit))), y: 1 }));
    });
    // Down the streamer from the hand: a bone that would end under the floor is turned up to
    // end on it, still pointing the way (forward or back) it was.
    let y = at(STREAMER[0]).ty + shift;
    let parent = angle('forearm-right');
    STREAMER.forEach((id, index) => {
      const length = STREAMER_LENGTHS[index]!;
      let world = angle(id);
      if (y + length * Math.sin(world / DEGREES) < FLOOR) {
        const level = Math.asin(Math.min(1, Math.max(-1, (FLOOR - y) / length))) * DEGREES;
        world = Math.abs(world) <= 90 ? level : 180 - level;
      }
      streamer[index]!.push(key(frame, round(turn(world - parent))));
      y += length * Math.sin(world / DEGREES);
      parent = world;
    });
  }
  return { translation, scale, streamer };
}

/** A clip of `duration` frames through `keys`: one key per bone rotation on each key frame. */
function clip(
  id: string,
  duration: number,
  keys: readonly (readonly [frame: number, pose: Pose])[],
  { loop, airborne = false, attachments, drawOrder, drawOrderFrom = 0 }: ClipOptions = {},
): ClipData {
  const rotation = (of: (pose: Pose) => number) => ({
    rotation: keys.map(([frame, pose]) => key(frame, of(pose))),
  });
  const bones = {
    torso: rotation((p) => p.spine - p.hips),
    head: rotation((p) => p.nod),
    hat: rotation((p) => p.tilt),
    'upper-arm-left': rotation((p) => p.armL[0] - p.spine),
    'forearm-left': rotation((p) => p.armL[1] - p.armL[0]),
    'upper-arm-right': rotation((p) => p.armR[0] - p.spine),
    'forearm-right': rotation((p) => p.armR[1] - p.armR[0]),
    'thigh-left': rotation((p) => p.legL[0] - p.hips),
    'shin-left': rotation((p) => p.legL[1] - p.legL[0]),
    'thigh-right': rotation((p) => p.legR[0] - p.hips),
    'shin-right': rotation((p) => p.legR[1] - p.legR[0]),
  };
  const hips = rotation((p) => p.hips);
  const skirt = [
    rotation((p) => (p.skirt[0] + p.skirt[1]) / 2 - p.hips),
    rotation((p) => p.skirt[0] - p.hips),
    rotation((p) => p.skirt[1] - p.hips),
  ];
  const streamer = [
    rotation((p) => p.wand - p.armR[1]),
    rotation((p) => p.ribbon[0] - p.wand),
    rotation((p) => p.ribbon[1] - p.ribbon[0]),
    rotation((p) => p.ribbon[2] - p.ribbon[1]),
  ];
  const named = <T>(ids: readonly string[], values: readonly T[]) =>
    Object.fromEntries(ids.map((id, index) => [id, values[index]!]));
  const content = {
    ...(loop && { loop }),
    ...(attachments && { attachments }),
    ...(drawOrder && { drawOrder: [{ frame: drawOrderFrom, slots: drawOrder }] }),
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
        ...named(SKIRT_IDS, skirt),
        ...named(STREAMER, streamer),
      },
    }),
    airborne,
  );
  return defineClip(id, duration, {
    ...content,
    bones: {
      ...bones,
      hips: { ...hips, translation: baked.translation },
      ...named(
        SKIRT_IDS,
        skirt.map((channel, index) =>
          airborne ? channel : { ...channel, scale: baked.scale[index]! },
        ),
      ),
      ...named(
        STREAMER,
        airborne ? streamer : baked.streamer.map((channel) => ({ rotation: channel })),
      ),
    },
  });
}

// The stances every pose is written against.

/**
 * Standing: slim and upright, chin up, the left hand on his sash; the right hand holds the wand
 * out in front, the ribbon curling down from its tip.
 */
const STAND: Pose = {
  x: 0,
  lift: 0,
  hips: 90,
  spine: 91,
  nod: 6,
  tilt: 0,
  skirt: [-84, -96],
  armL: [-112, -40],
  armR: [-75, -15],
  legL: [-85, -90],
  legR: [-95, -90],
  wand: 35,
  ribbon: [-50, -95, -130],
};
/** A deep crouch: sitting on his heels, the skirt's front panel hanging between his knees so the
 *  near knee and shin show, the wand low in front. */
const CROUCH: Pose = {
  ...STAND,
  x: -30,
  hips: 75,
  spine: 66,
  nod: 16,
  tilt: -4,
  skirt: [-56, -118],
  armL: [-80, -25],
  armR: [-55, -10],
  legL: [0, -105],
  legR: [-3, -107],
  wand: 20,
  ribbon: [-40, -80, -110],
};
/** Airborne: knees drawn up, the skirt billowing, the ribbon trailing above the hand. */
const AIR: Pose = {
  ...STAND,
  lift: 72,
  spine: 87,
  tilt: 5,
  skirt: [-62, -122],
  armL: [-125, -50],
  legL: [-50, -115],
  legR: [-75, -125],
  wand: 60,
  ribbon: [110, 140, 120],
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
  skirt: [22, 16],
  armL: [-4, 6],
  armR: [6, -2],
  legL: [4, -2],
  legR: [-2, 3],
  wand: 4,
  ribbon: [0, 6, -4],
};

const pose = (base: Pose, over: Partial<Pose>): Pose => ({ ...base, ...over });

/** The skirt in a turn: a wide bell. */
const FLARE: Pair = [-56, -124];
/** The skirt settling: between the bell and the hang. */
const SWAY: Pair = [-70, -110];

/** The face of the trance: eyes shut, smiling. */
const TRANCE: Attachments = { head: [{ frame: 0, attachment: 'head-trance' }] };
/** The streamer hand drawn back behind him, out of the way of an unarmed strike. */
const STREAMER_BACK: Partial<Pose> = {
  armR: [-112, -132],
  wand: -152,
  ribbon: [-172, 170, 150],
};

/** The left leg in front of the skirt, for a kick: every slot, the leg after the panels. */
const LEG_OVER_SKIRT = [
  ...SLOT_ORDER.filter((slot) => slot !== 'thigh-left' && slot !== 'shin-left').flatMap((slot) =>
    slot === 'skirt-left' ? [slot, 'thigh-left', 'shin-left'] : [slot],
  ),
];

/** The crouch and the clips that hold it: the near leg in front of the skirt, so the knee and the
 *  shin show. */
const CROUCHED: ClipOptions = { drawOrder: LEG_OVER_SKIRT };

/** The pose `t` of the way from `a` to `b`, every value on its own; `t` below 0 or above 1
 *  carries on past either end. */
function mix(a: Pose, b: Pose, t: number): Pose {
  const at = (from: number, to: number) => round(from + (to - from) * t);
  const pair = (from: Pair, to: Pair): Pair => [at(from[0], to[0]), at(from[1], to[1])];
  return {
    x: at(a.x, b.x),
    lift: at(a.lift, b.lift),
    hips: at(a.hips, b.hips),
    spine: at(a.spine, b.spine),
    nod: at(a.nod, b.nod),
    tilt: at(a.tilt, b.tilt),
    skirt: pair(a.skirt, b.skirt),
    armL: pair(a.armL, b.armL),
    armR: pair(a.armR, b.armR),
    legL: pair(a.legL, b.legL),
    legR: pair(a.legR, b.legR),
    wand: at(a.wand, b.wand),
    ribbon: [
      at(a.ribbon[0], b.ribbon[0]),
      at(a.ribbon[1], b.ribbon[1]),
      at(a.ribbon[2], b.ribbon[2]),
    ],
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
  /**
   * A multi-hit move's later hits: a pose on the first frame of each later hit group. A plain
   * move and its trance move share their poses, so a move uses as many as it has later hits.
   */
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
 * `startup` on frame 0, `active` on the first active frame, one of `hits` on the first frame of
 * each later hit group and `recovery` on the first recovery frame. Between them, in-betweens: the
 * anticipation (the wind-up, through `mid` when there is one, and a `mid` held for a beat is
 * drawn a little further back while it is held); a breakdown a frame before the strike, so the
 * strike snaps in; the follow-through, the last strike carried on to the last active frame; and
 * the recovery settling into the stance, fast first, after its `hold` (a special's finishing
 * pose). A move with no recovery ends on its active pose.
 */
function move(id: string, poses: MovePoses, options?: ClipOptions): ClipData {
  const data = COMBAT.moves.find((entry) => entry.id === id);
  if (!data) throw new Error(`No move "${id}"`);
  const { startup, active, recovery } = data;
  const total = startup + active + recovery;
  const later = hitFrames(data).slice(1);
  const hits = (poses.hits ?? []).slice(0, later.length);
  if (hits.length !== later.length) throw new Error(`Move "${id}" has ${later.length} later hits`);
  const keys: [number, Pose][] = [[0, poses.startup]];
  const windup = poses.windup ?? mix(poses.startup, poses.mid?.[1] ?? poses.active, -ANTICIPATION);
  if (poses.mid) {
    const [frame, mid] = poses.mid;
    keys.push([frame - 4, windup], [frame, mid]);
    if (startup - 3 > frame) keys.push([startup - 3, mix(mid, poses.active, -ANTICIPATION)]);
  } else {
    keys.push([startup - Math.ceil(startup / 3), windup]);
  }
  const [lastFrame, lastPose] = keys.at(-1)!;
  if (startup - 1 > lastFrame) keys.push([startup - 1, mix(lastPose, poses.active, BREAKDOWN)]);
  keys.push([startup, poses.active]);
  let previousStrike = lastPose;
  let lastStrike = poses.active;
  hits.forEach((hit, index) => {
    keys.push([later[index]!, hit]);
    previousStrike = lastStrike;
    lastStrike = hit;
  });
  const last = startup + active - 1;
  if (last > keys.at(-1)![0]) {
    keys.push([last, mix(previousStrike, lastStrike, 1 + FOLLOW_THROUGH)]);
  }
  if (recovery === 0) return clip(id, total, [...keys, [total, lastStrike]], options);
  keys.push([startup + active, poses.recovery]);
  const held = startup + active + (poses.hold ?? 1) - 1;
  if (held >= total) throw new Error(`Move "${id}" holds its recovery pose past its end`);
  if (held > startup + active) keys.push([held, poses.recovery]);
  const settled = held + Math.ceil((total - held) / 2);
  if (settled < total) keys.push([settled, mix(poses.recovery, poses.end, SETTLE)]);
  return clip(id, total, [...keys, [total, poses.end]], options);
}

// The normals. Unarmed strikes use his left side, the near one; the right hand holds the streamer.

const NORMALS: Record<string, ClipData> = {
  /** 4 / 2 / 7: the left palm drawn back to the hip, then pushed straight out at chest height. */
  palm: move('palm', {
    startup: pose(STAND, { armL: [-125, -15] }),
    active: pose(STAND, { x: 2, spine: 84, armL: [-32, -22], ...STREAMER_BACK }),
    recovery: pose(STAND, { spine: 87, armL: [-62, -30] }),
    end: STAND,
  }),
  /** 5 / 2 / 8, crouched: the left knee lifted, then the toes tapped out along the floor. */
  'toe-tap': move(
    'toe-tap',
    {
      startup: pose(CROUCH, { legL: [25, -120] }),
      active: pose(CROUCH, {
        spine: 72,
        legL: [-22, -12],
        armR: [-50, 10],
        wand: 50,
        ribbon: [0, -50, -100],
      }),
      recovery: pose(CROUCH, { legL: [-10, -80] }),
      end: CROUCH,
    },
    { drawOrder: LEG_OVER_SKIRT },
  ),
  /** 5, then active until he lands: both legs tucked under him, then the left knee driven down
   *  and forward. */
  'air-knee': move(
    'air-knee',
    {
      startup: pose(AIR, { legL: [-85, -130], legR: [-95, -140] }),
      active: pose(AIR, { spine: 82, legL: [-40, -115], legR: [-100, -165] }),
      recovery: AIR,
      end: AIR,
    },
    { airborne: true, drawOrder: LEG_OVER_SKIRT },
  ),
  /** 10 / 3 / 15: the wand drawn back level at the hip, the ribbon behind him, then thrust
   *  level and the ribbon snapped straight out. */
  'streamer-snap': move('streamer-snap', {
    startup: pose(STAND, {
      x: -4,
      spine: 95,
      armR: [-130, -20],
      wand: 0,
      ribbon: [-170, -190, -165],
    }),
    active: pose(STAND, { x: 4, spine: 84, armR: [-60, -8], wand: 0, ribbon: [8, -10, 6] }),
    recovery: pose(STAND, {
      x: 2,
      spine: 87,
      armR: [-70, -20],
      wand: -15,
      ribbon: [-30, -55, -75],
    }),
    end: STAND,
  }),
  /** 11 / 3 / 17, crouched: the wand drawn back low, the ribbon on the floor behind him, then
   *  skimmed out along the floor. */
  'streamer-skim': move(
    'streamer-skim',
    {
      startup: pose(CROUCH, { armR: [-125, -60], wand: -30, ribbon: [-175, -185, -175] }),
      active: pose(CROUCH, {
        x: -22,
        spine: 60,
        armR: [-60, -25],
        wand: -40,
        ribbon: [-30, -5, 0],
      }),
      recovery: pose(CROUCH, { armR: [-70, -30], wand: -30, ribbon: [-60, -20, 0] }),
      end: CROUCH,
    },
    CROUCHED,
  ),
  /** 8 / 7 / 25: the left knee chambered high, then the heel driven out forward and down. */
  'air-heel': move(
    'air-heel',
    {
      startup: pose(AIR, { legL: [20, -110] }),
      active: pose(AIR, { x: -6, spine: 97, legL: [-45, -40], legR: [-80, -155] }),
      recovery: pose(AIR, { legL: [-70, -100], legR: [-90, -110] }),
      end: AIR,
    },
    { airborne: true, drawOrder: LEG_OVER_SKIRT },
  ),
  /** 15 / 4 / 24: the wand drawn far back over the shoulder, the ribbon hanging behind him,
   *  then lashed over the top and out level. */
  'streamer-lash': move('streamer-lash', {
    startup: pose(STAND, {
      x: -6,
      spine: 100,
      nod: 2,
      armL: [-60, -20],
      armR: [110, 150],
      wand: 170,
      ribbon: [-160, -130, -110],
    }),
    active: pose(STAND, {
      x: 10,
      spine: 75,
      armR: [-40, -15],
      wand: -8,
      ribbon: [-12, 5, -8],
      skirt: SWAY,
    }),
    recovery: pose(STAND, {
      x: 8,
      spine: 78,
      armR: [-60, -40],
      wand: -50,
      ribbon: [-70, -30, -10],
    }),
    end: STAND,
  }),
  /** 10 / 3 / 24, crouched: the left leg coiled under him, then the heel swept flat along the
   *  floor, his left hand planted behind. */
  'heel-sweep': move(
    'heel-sweep',
    {
      startup: pose(CROUCH, { x: -20, legL: [30, -130] }),
      active: pose(CROUCH, {
        x: -6,
        hips: 100,
        spine: 82,
        nod: 6,
        skirt: [-12, -150],
        legL: [-12, -12],
        legR: [15, -125],
        armL: [-110, -80],
        armR: [-60, 30],
        wand: 60,
        ribbon: [100, 140, 170],
      }),
      recovery: pose(CROUCH, { x: -14, legL: [-15, -60] }),
      end: CROUCH,
    },
    { drawOrder: LEG_OVER_SKIRT },
  ),
  /** 13 / 5 / 25: the wand raised behind his head, then lashed down the forward diagonal. */
  'air-lash': move(
    'air-lash',
    {
      startup: pose(AIR, { armR: [100, 140], wand: 160, ribbon: [-170, -140, -120] }),
      active: pose(AIR, {
        spine: 80,
        armR: [-40, -45],
        wand: -50,
        ribbon: [-55, -60, -65],
      }),
      recovery: pose(AIR, { armR: [-80, -70], wand: -80, ribbon: [-100, -120, -140] }),
      end: AIR,
    },
    { airborne: true },
  ),
};

/**
 * How many frames a special holds its finishing pose, the first recovery pose, before it settles
 * (docs/content-conventions.md, "Specials and normals"): longer than any normal holds a pose.
 */
const FINISH = 10;

// The spins. A turn cannot be drawn in a side view: the skirt's bell, the hat's lag and the
// ribbon circling behind him show it.

/** `spin`: the left arm wound across his chest, then swung out level, a backhand. `trance-spin`
 *  hits twice. */
const SPIN: MovePoses = {
  startup: pose(STAND, {
    spine: 97,
    tilt: 6,
    skirt: SWAY,
    armL: [-65, 150],
    armR: [-100, -120],
    wand: -150,
    ribbon: [-140, -110, -80],
  }),
  active: pose(STAND, {
    x: 4,
    spine: 84,
    tilt: -8,
    skirt: FLARE,
    armL: [-38, -10],
    armR: [-140, -160],
    wand: 200,
    ribbon: [170, 140, 110],
    legL: [-72, -98],
    legR: [-108, -84],
  }),
  // The trance's second hit: the turn carried round once more, the backhand higher, the legs
  // crossed the other way, the hat lagging to the other side and the ribbon over the top.
  hits: [
    pose(STAND, {
      x: 6,
      spine: 88,
      tilt: 8,
      skirt: [-50, -130],
      armL: [-20, 5],
      armR: [-150, -170],
      wand: 150,
      ribbon: [110, 70, 40],
      legL: [-100, -88],
      legR: [-80, -94],
    }),
  ],
  recovery: pose(STAND, {
    x: 2,
    spine: 88,
    skirt: SWAY,
    armL: [-60, -40],
    armR: [-110, -100],
    wand: -120,
    ribbon: [-150, -160, -140],
  }),
  end: STAND,
};
/** `reel`: leaning into a run with both arms opening, then both arms out, front and back, for
 *  two hits (`trance-reel`: three), and a held finish. */
const REEL: MovePoses = {
  startup: pose(STAND, {
    spine: 68,
    nod: 14,
    skirt: SWAY,
    armL: [-50, -35],
    armR: [-130, -145],
    wand: -160,
    ribbon: [-170, -150, -160],
    legL: [-62, -95],
    legR: [-115, -98],
  }),
  active: pose(STAND, {
    x: 6,
    spine: 62,
    nod: 18,
    tilt: -8,
    skirt: FLARE,
    armL: [-25, -10],
    armR: [-160, -172],
    wand: 185,
    ribbon: [165, 150, 170],
    legL: [-70, -100],
    legR: [-112, -90],
  }),
  // The second hit: half a turn on, the body risen, the forearm swung up and the ribbon over the
  // top. The third (`trance-reel` only): leaning in again, the forearm low.
  hits: [
    pose(STAND, {
      x: 8,
      spine: 72,
      nod: 12,
      tilt: 8,
      skirt: [-50, -130],
      armL: [-10, 10],
      armR: [-170, -185],
      wand: 150,
      ribbon: [120, 95, 110],
      legL: [-104, -88],
      legR: [-76, -98],
    }),
    pose(STAND, {
      x: 10,
      spine: 60,
      nod: 20,
      tilt: -10,
      skirt: FLARE,
      armL: [-30, -18],
      armR: [-155, -165],
      wand: 195,
      ribbon: [175, 160, 140],
      legL: [-70, -100],
      legR: [-112, -90],
    }),
  ],
  // The finish, held: the spin stopped dead, both arms flung out level front and back, the skirt
  // still a bell and the ribbon streaming out behind him.
  recovery: pose(STAND, {
    x: 6,
    spine: 84,
    nod: 10,
    tilt: -10,
    skirt: FLARE,
    armL: [-2, 4],
    armR: [-178, -182],
    wand: -178,
    ribbon: [-182, -186, -190],
    legL: [-72, -98],
    legR: [-108, -84],
  }),
  hold: FINISH,
  end: STAND,
};
/**
 * The start of the turn on the spot that the two follow-ups share for their first 7 frames, the
 * one deliberate look-alike startup of the design: stepping across, the skirt beginning to swing,
 * the ribbon trailing low behind him.
 */
const TURN_IN: Pose = pose(STAND, {
  spine: 92,
  tilt: 2,
  skirt: SWAY,
  armL: [-90, -64],
  armR: [-100, -112],
  wand: -120,
  ribbon: [-135, -150, -165],
  legL: [-90, -90],
  legR: [-90, -90],
});
/** The end of the shared turn, on frame 6: upright, legs crossed, arms low and open, the skirt a
 *  full bell, the hat lagging and the ribbon circling up behind him. */
const TURN: Pose = pose(STAND, {
  spine: 95,
  tilt: 8,
  skirt: FLARE,
  armL: [-72, -52],
  armR: [-108, -128],
  wand: -140,
  ribbon: [-160, 170, 140],
  legL: [-97, -90],
  legR: [-83, -90],
});
/** `over-turn`: from the turn, the left leg rises high for a long beat, then the heel drops into
 *  a held lunge. */
const OVER_TURN: MovePoses = {
  startup: TURN_IN,
  windup: TURN,
  mid: [
    10,
    pose(STAND, {
      x: -4,
      spine: 104,
      tilt: 6,
      skirt: SWAY,
      armL: [-60, -30],
      armR: [-125, -150],
      wand: -170,
      ribbon: [170, 150, 160],
      legL: [70, 82],
    }),
  ],
  active: pose(STAND, {
    x: 4,
    spine: 100,
    armL: [-70, -40],
    armR: [-130, -155],
    wand: 175,
    ribbon: [150, 130, 150],
    legL: [38, 16],
  }),
  // The finish, held: the heel planted in a long lunge, the left arm thrown up in front and the
  // streamer flung out behind him.
  recovery: pose(STAND, {
    x: 6,
    spine: 84,
    nod: 8,
    tilt: -6,
    skirt: FLARE,
    armL: [55, 75],
    armR: [-184, -180],
    wand: -182,
    ribbon: [-186, -182, -178],
    legL: [-42, -82],
    legR: [-118, -96],
  }),
  hold: FINISH,
  end: STAND,
};
/** `under-turn`: from the turn, the body drops over the right knee, then the left shin sweeps,
 *  and he half rises into a held finish. */
const UNDER_TURN: MovePoses = {
  startup: TURN_IN,
  windup: TURN,
  mid: [
    10,
    pose(CROUCH, {
      x: -16,
      spine: 62,
      skirt: [-30, -140],
      armL: [-95, -80],
      legL: [-40, -125],
      legR: [-15, -112],
    }),
  ],
  active: pose(CROUCH, {
    x: -6,
    hips: 96,
    spine: 78,
    nod: 8,
    skirt: [-12, -150],
    armL: [-112, -84],
    armR: [-150, -165],
    wand: 190,
    ribbon: [170, 150, 130],
    legL: [-15, -10],
    legR: [12, -124],
  }),
  // The finish, held: half risen on the right knee, the swept leg still out along the floor, the
  // left arm thrown up in front and the streamer flung out level behind him, the skirt flat.
  recovery: pose(CROUCH, {
    x: -8,
    hips: 96,
    spine: 92,
    nod: 10,
    tilt: -8,
    skirt: [-10, -160],
    armL: [62, 80],
    armR: [-182, -178],
    wand: -180,
    ribbon: [-184, -180, -178],
    legL: [-40, -42],
    legR: [-35, -115],
  }),
  hold: FINISH,
  end: STAND,
};

/** The follow-ups' leg is drawn over the skirt from the frame they part on. */
const FOLLOW_UP: ClipOptions = { drawOrder: LEG_OVER_SKIRT, drawOrderFrom: 7 };

const SPINS: Record<string, ClipData> = {
  spin: move('spin', SPIN),
  /** The same poses on the trance's faster frames, with the face of the trance. */
  'trance-spin': move('trance-spin', SPIN, { attachments: TRANCE }),
  /** 12 / 4 / 20, crouched: folded low over his knees, arms wrapped in, then the left heel
   *  swung out in a turning sweep, the skirt flat. */
  'low-spin': move(
    'low-spin',
    {
      startup: pose(CROUCH, {
        spine: 42,
        nod: 24,
        tilt: -10,
        armL: [-95, 20],
        armR: [-70, 40],
        wand: 150,
        ribbon: [170, -170, -150],
      }),
      active: pose(CROUCH, {
        x: -8,
        hips: 95,
        spine: 74,
        nod: 8,
        tilt: 8,
        skirt: [-6, -172],
        armL: [-125, -95],
        armR: [-150, -165],
        wand: 190,
        ribbon: [170, 150, 130],
        legL: [-10, -8],
        legR: [14, -124],
      }),
      recovery: pose(CROUCH, { x: -16, skirt: [-14, -140], legL: [-12, -55] }),
      end: CROUCH,
    },
    { drawOrder: LEG_OVER_SKIRT },
  ),
  /** 9 / 7 / 25: arms folded across his chest, then both swung out and down, one to each side. */
  'air-spin': move(
    'air-spin',
    {
      startup: pose(AIR, {
        armL: [-70, 120],
        armR: [-110, 60],
        wand: 70,
        ribbon: [100, 130, 110],
      }),
      active: pose(AIR, {
        lift: 60,
        tilt: -8,
        skirt: [-40, -140],
        armL: [-62, -56],
        armR: [-118, -124],
        wand: -130,
        ribbon: [-160, 170, 140],
        legL: [-70, -120],
        legR: [-95, -130],
      }),
      recovery: pose(AIR, { skirt: [-50, -130], armL: [-90, -60], armR: [-95, -80] }),
      end: AIR,
    },
    { airborne: true },
  ),
  reel: move('reel', REEL),
  'trance-reel': move('trance-reel', REEL, { attachments: TRANCE }),
  /** 6 / 9 / 32: coiled low, head tucked and arms drawn in, then risen tall on his toes, the
   *  left forearm upright in front of him, and both arms flung open at the top. */
  updraft: move('updraft', {
    startup: pose(STAND, {
      x: -10,
      spine: 62,
      nod: -18,
      tilt: -6,
      skirt: [-40, -125],
      armL: [-85, 70],
      armR: [-95, -75],
      wand: -100,
      ribbon: [-120, -150, -170],
      legL: [-25, -112],
      legR: [-32, -116],
    }),
    active: pose(STAND, {
      spine: 93,
      nod: 10,
      tilt: -8,
      skirt: FLARE,
      armL: [-58, 82],
      armR: [-112, -84],
      wand: -120,
      ribbon: [-150, 165, 115],
      legL: [-88, -90],
      legR: [-93, -91],
    }),
    // The finish, held at the top of the gust: both arms flung out level, front and back, the
    // skirt a full bell and the ribbon streaming out behind him.
    recovery: pose(STAND, {
      spine: 92,
      nod: 12,
      tilt: 8,
      skirt: FLARE,
      armL: [4, 10],
      armR: [-184, -180],
      wand: -180,
      ribbon: [-184, -188, -192],
      legL: [-80, -96],
      legR: [-100, -86],
    }),
    hold: FINISH,
    end: STAND,
  }),
  'over-turn': move('over-turn', OVER_TURN, FOLLOW_UP),
  'trance-over-turn': move('trance-over-turn', OVER_TURN, { ...FOLLOW_UP, attachments: TRANCE }),
  'under-turn': move('under-turn', UNDER_TURN, FOLLOW_UP),
  'trance-under-turn': move('trance-under-turn', UNDER_TURN, { ...FOLLOW_UP, attachments: TRANCE }),
  /**
   * 35 frames, no hitbox: he stops with his arms crossed on his chest, a long still beat, then
   * tilts his head back with his eyes shut and opens into the whirler's pose. From frame 17 he
   * wears the face of the trance.
   */
  'enter-trance': move(
    'enter-trance',
    {
      startup: pose(STAND, {
        spine: 90,
        nod: 0,
        armL: [-82, 112],
        armR: [-98, 66],
        wand: 80,
        ribbon: [-100, -85, -95],
      }),
      active: pose(STAND, {
        spine: 93,
        nod: 14,
        tilt: 6,
        armL: [-82, 116],
        armR: [-98, 68],
        wand: 84,
        ribbon: [-95, -90, -85],
      }),
      // The finish, held: the whirler's pose, head tilted back, the right hand raised up and back
      // with the streamer, the left held out low in front, palm down, the skirt a bell.
      recovery: pose(STAND, {
        spine: 94,
        nod: 18,
        tilt: 8,
        skirt: FLARE,
        armL: [-12, -18],
        armR: [-220, -205],
        wand: -195,
        ribbon: [-182, -172, -165],
        legL: [-97, -90],
        legR: [-83, -90],
      }),
      hold: FINISH,
      end: STAND,
    },
    {
      attachments: {
        head: [
          { frame: 0, attachment: 'head' },
          { frame: 17, attachment: 'head-trance' },
        ],
      },
    },
  ),
  /**
   * 10 / 16 / 36: both arms flung up and wide, a showman's flourish; both arms out on the first
   * hit (frame 10); the left forearm high, low and high again as he turns (13, 16, 19); the left
   * heel thrust out level, leaning back (22); and after it he holds a deep bow.
   */
  'grand-finale': move(
    'grand-finale',
    {
      startup: pose(STAND, {
        x: -4,
        spine: 98,
        nod: 10,
        armL: [45, 75],
        armR: [135, 105],
        wand: 110,
        ribbon: [130, 160, -170],
      }),
      active: pose(STAND, {
        x: 6,
        spine: 80,
        tilt: -8,
        skirt: FLARE,
        armL: [-28, -8],
        armR: [-155, -172],
        wand: 190,
        ribbon: [160, 130, 100],
        legL: [-68, -100],
        legR: [-114, -88],
      }),
      hits: [
        pose(STAND, {
          x: 7,
          spine: 86,
          tilt: 8,
          skirt: [-50, -130],
          armL: [-5, 20],
          armR: [-150, -170],
          wand: 150,
          ribbon: [110, 80, 50],
          legL: [-102, -88],
          legR: [-78, -96],
        }),
        pose(STAND, {
          x: 8,
          spine: 76,
          tilt: -8,
          skirt: FLARE,
          armL: [-40, -25],
          armR: [-158, -172],
          wand: 200,
          ribbon: [175, 150, 120],
          legL: [-68, -100],
          legR: [-114, -88],
        }),
        pose(STAND, {
          x: 9,
          spine: 88,
          tilt: 8,
          skirt: [-50, -130],
          armL: [-10, 15],
          armR: [-150, -170],
          wand: 150,
          ribbon: [115, 85, 55],
          legL: [-102, -88],
          legR: [-78, -96],
        }),
        pose(STAND, {
          x: 4,
          spine: 104,
          nod: 4,
          tilt: 6,
          skirt: SWAY,
          armL: [-70, -40],
          armR: [-130, -155],
          wand: 175,
          ribbon: [150, 130, 150],
          legL: [-8, -4],
        }),
      ],
      recovery: pose(STAND, {
        x: 4,
        spine: 50,
        nod: -14,
        tilt: -6,
        skirt: SWAY,
        armL: [-100, -60],
        armR: [-150, -165],
        wand: 175,
        ribbon: [150, -170, -150],
        legL: [-78, -92],
        legR: [-102, -90],
      }),
      hold: FINISH,
      end: STAND,
    },
    // The left leg is behind the skirt until the heel kick (the last hit, frame 22), then over it,
    // so the thrust heel shows.
    { drawOrder: LEG_OVER_SKIRT, drawOrderFrom: 22 },
  ),
};

// The throws and the guard cancels.

/** Both hands closed on the grab in front of him. */
const HOLD: Pose = pose(STAND, {
  x: 5,
  spine: 80,
  armL: [-40, -10],
  armR: [-45, -5],
  wand: 60,
  ribbon: [120, 160, -160],
});
/** The guard: both forearms up in front of his chest, the wand upright. */
const GUARD: Partial<Pose> = {
  armL: [-60, 70],
  armR: [-55, 75],
  wand: 85,
  ribbon: [-100, -85, -95],
};

const OTHER_MOVES: Record<string, ClipData> = {
  /** 5 / 2 / 22, the whiff: both hands raised open in front of him, then closed on the grab. */
  throw: move('throw', {
    startup: pose(STAND, { spine: 94, armL: [-20, 35], armR: [-30, 45], wand: 80 }),
    active: HOLD,
    recovery: pose(STAND, { x: 3, spine: 85, armL: [-60, -30], armR: [-65, -20] }),
    end: STAND,
  }),
  /** 5 / 2 / 22, the whiff: his weight on the back foot and the left arm drawn back, then the
   *  grab, leaning away. */
  'back-throw': move('back-throw', {
    startup: pose(STAND, { x: -8, spine: 102, armL: [-150, -60], armR: [-40, 0] }),
    active: pose(HOLD, { x: -2, spine: 96 }),
    recovery: pose(STAND, { x: -6, spine: 104, armL: [-70, -20], armR: [-70, -10] }),
    end: STAND,
  }),
  /** 4 / 3 / 20: out of the guard, forearms up, into a shove with the left forearm leading. */
  'guard-cancel': move('guard-cancel', {
    startup: pose(STAND, { spine: 96, ...GUARD }),
    active: pose(STAND, { x: 14, spine: 74, armL: [-60, -15], ...STREAMER_BACK }),
    recovery: pose(STAND, { x: 6, spine: 82, armL: [-70, -35], armR: [-65, -15] }),
    end: STAND,
  }),
  /** 4 / 3 / 20, crouched: the same shove out of the crouching guard. */
  'guard-cancel-low': move(
    'guard-cancel-low',
    {
      startup: pose(CROUCH, { spine: 70, ...GUARD }),
      active: pose(CROUCH, { x: -10, spine: 52, armL: [-28, -6], ...STREAMER_BACK }),
      recovery: pose(CROUCH, { x: -22, armL: [-55, -25], armR: [-50, -5] }),
      end: CROUCH,
    },
    CROUCHED,
  ),
};

/**
 * The paired sequence of each throw, by move id, each as long as the throw's `frames` (40): from
 * the hold he turns with the opponent until the damage frame (20), lets go, and is back in his
 * stance on frame 40. The forward throw flings it away in front; the back throw swings it round
 * behind him.
 */
const THROWS: Record<string, ClipData> = {
  throw: clip('throw-sequence', 40, [
    [0, HOLD],
    [20, pose(STAND, { spine: 99, skirt: FLARE, tilt: 8, armL: [-15, 25], armR: [-20, 30] })],
    [26, pose(STAND, { x: 12, spine: 72, skirt: SWAY, armL: [-22, -12], armR: [-28, -6] })],
    [40, STAND],
  ]),
  'back-throw': clip('back-throw-sequence', 40, [
    [0, pose(HOLD, { x: -2, spine: 96 })],
    [20, pose(STAND, { x: -6, spine: 106, skirt: FLARE, armL: [30, 60], armR: [-20, 30] })],
    [
      26,
      pose(STAND, {
        x: -10,
        spine: 116,
        nod: 8,
        tilt: 8,
        skirt: SWAY,
        armL: [125, 150],
        armR: [-40, 10],
      }),
    ],
    [40, STAND],
  ]),
};

// Stuns. A stun counts down, so each is sampled at `duration - frames left`: it starts at the
// reaction pose and ends at the stance, and a short stun shows only its end.

const RECOIL: Partial<Pose> = {
  x: -6,
  spine: 112,
  nod: 14,
  tilt: 10,
  skirt: [-78, -104],
  armL: [-60, 10],
  wand: 70,
  ribbon: [20, -30, -70],
};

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
      skirt: [-30, -60],
      legL: [10, -50],
      legR: [5, -45],
      armL: [-120, -100],
      armR: [-150, -90],
      wand: -20,
      ribbon: [0, 10, 0],
    }),
  ],
  [8, CROUCH],
  [12, STAND],
]);

/**
 * The four clips of a neutral fighter, with `options` (the face) on each. One `walk` serves both
 * directions.
 */
function neutral(suffix = '', options: ClipOptions = {}) {
  return {
    idle: clip(`idle${suffix}`, 1, [[0, STAND]], options),
    /** A looping 32-frame walk: the legs swing in opposition, the skirt and the ribbon sway. */
    walk: clip(
      `walk${suffix}`,
      32,
      [
        [0, pose(STAND, { legL: [-64, -86], legR: [-112, -100], skirt: [-78, -102] })],
        [8, pose(STAND, { legL: [-86, -95], legR: [-88, -125], ribbon: [-60, -100, -125] })],
        [16, pose(STAND, { legL: [-112, -100], legR: [-64, -86], skirt: [-78, -102] })],
        [24, pose(STAND, { legL: [-88, -125], legR: [-86, -95], ribbon: [-45, -90, -135] })],
        [32, pose(STAND, { legL: [-64, -86], legR: [-112, -100], skirt: [-78, -102] })],
      ],
      { loop: true, ...options },
    ),
    crouch: clip(`crouch${suffix}`, 1, [[0, CROUCH]], { ...CROUCHED, ...options }),
    /** One held pose: the match view samples the air clip at its last frame. */
    air: clip(`air${suffix}`, 1, [[0, AIR]], { airborne: true, ...options }),
  };
}

/**
 * The Dervish's clip table, as authored data: a clip per move and per throw sequence by move id,
 * the stun clips, the neutral clips and the match clips. `neutral` picks the neutral clips by the
 * trance (#599): with it on, the same four with the face of the trance. The stun clips, the
 * match clips and every move without a trance version have one clip each, keyed with his
 * everyday face; `attachmentsByMode` sets the face of the trance on every pose of the match view
 * for as long as the trance runs (#666).
 */
export const CLIPS = {
  moves: { ...NORMALS, ...SPINS, ...OTHER_MOVES },
  hitstun: {
    standing: clip('hitstun-standing', 20, [
      [0, pose(STAND, RECOIL)],
      [20, STAND],
    ]),
    crouching: clip(
      'hitstun-crouching',
      20,
      [
        [0, pose(CROUCH, { x: -36, spine: 88, nod: 14, tilt: 10, armL: [-40, 20] })],
        [20, CROUCH],
      ],
      CROUCHED,
    ),
  },
  blockstun: {
    standing: clip('blockstun-standing', 12, [
      [0, pose(STAND, { x: -4, spine: 97, nod: -4, ...GUARD })],
      [12, pose(STAND, GUARD)],
    ]),
    crouching: clip(
      'blockstun-crouching',
      12,
      [
        [0, pose(CROUCH, { x: -34, spine: 72, ...GUARD })],
        [12, pose(CROUCH, { spine: 70, ...GUARD })],
      ],
      CROUCHED,
    ),
  },
  /** One held pose: an air stun has no frame count and ends by landing. */
  airStun: clip(
    'hitstun-air',
    1,
    [
      [
        0,
        pose(AIR, { hips: 105, spine: 122, nod: 12, tilt: 10, armL: [-30, 30], legL: [-40, -80] }),
      ],
    ],
    { airborne: true },
  ),
  /** 6 frames, as long as the landing recovery (`LANDING_RECOVERY` in combat): up from a squat,
   *  the skirt still spread. */
  landing: clip('landing', 6, [
    [
      0,
      pose(STAND, {
        spine: 80,
        tilt: -5,
        skirt: [-50, -130],
        legL: [-45, -105],
        legR: [-50, -110],
      }),
    ],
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
          tilt: 10,
          skirt: [-30, -80],
          armL: [20, 50],
          armR: [10, 60],
          wand: 80,
          ribbon: [70, 50, 80],
          legL: [-10, -60],
          legR: [-25, -70],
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
          tilt: 8,
          armL: [30, 60],
          armR: [20, 70],
          wand: 90,
          ribbon: [-100, -90, -100],
          legL: [-70, -100],
          legR: [-95, -115],
        }),
      ],
    ],
    { airborne: true },
  ),
  ...neutral(),
  neutral: { state: 'trance', values: { on: neutral('-trance', { attachments: TRANCE }) } },
  // The trance on the fighter in every pose (#666): stuns, the guard, throws, match clips, moves.
  attachmentsByMode: { state: 'trance', values: { on: { head: 'head-trance' } } },
  // The whirl count on the fighter (#664): one, two or three tails of his sash, in every pose.
  stateAttachment: { state: 'whirl', slot: WHIRL_SLOT, values: WHIRL_TAILS },
  /**
   * The match clips (M4.04). The intro: 30 frames, a deep stage bow to an audience that is not
   * there, the left arm swept out behind him, upright again by frame 30.
   */
  intro: clip('intro', 30, [
    [0, STAND],
    [
      15,
      pose(STAND, {
        spine: 48,
        nod: -10,
        tilt: -4,
        armL: [-150, -170],
        armR: [-70, -40],
        wand: -20,
        ribbon: [-50, -20, 0],
      }),
    ],
    [30, STAND],
  ]),
  /** The round's winner: 20 frames, both arms raised to the applause, the ribbon held high. */
  win: clip('win', 20, [
    [0, STAND],
    [
      20,
      pose(STAND, {
        spine: 95,
        nod: 12,
        armL: [50, 75],
        armR: [125, 100],
        wand: 105,
        ribbon: [150, -160, -120],
      }),
    ],
  ]),
  /** A loser still standing after a time-out: 20 frames, slumping, the hat tipped forward and
   *  the ribbon on the floor. */
  timeOutLoss: clip('time-out-loss', 20, [
    [0, STAND],
    [
      20,
      pose(STAND, {
        spine: 74,
        nod: -26,
        tilt: -10,
        armL: [-92, -88],
        armR: [-88, -92],
        wand: -90,
        ribbon: [-90, -60, -20],
      }),
    ],
  ]),
  /** One held pose: knocked out, lying on his back as in `down`, the left arm flung out. */
  ko: clip('ko', 1, [[0, pose(LYING, { nod: -2, armL: [176, 184] })]]),
};
