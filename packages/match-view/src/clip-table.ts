// A character's pose mapping: from a fighter's simulation state to one of the character's clips
// and the frame it is sampled at, and the check that a move set has a clip for every move. Pure:
// no Pixi, no browser APIs. The clips and the table are the caller's (content).
import { sample, type AnimatedPose, type Clip } from '@mortal-doctrine/animation';
import { moveFrames, type Move } from '@mortal-doctrine/combat';
import type { FighterState } from '@mortal-doctrine/movement';
import type { SimulationState } from '@mortal-doctrine/simulation';
import { own } from './own';

/**
 * A stun clip for each grounded stance; an airborne fighter (air blockstun) is shown in
 * `standing`.
 */
export interface StanceClips {
  readonly standing: Clip;
  readonly crouching: Clip;
}

/** The four clips of a neutral fighter, by its movement state. */
export interface NeutralClips {
  readonly idle: Clip;
  readonly walk: Clip;
  readonly crouch: Clip;
  readonly air: Clip;
}

/**
 * A character's loaded clips, by the simulation state they show. Every stun and neutral entry is
 * required, so a table without one does not typecheck; `moves` is keyed by move id and the match
 * clips are optional, which only `clipCoverage` can check.
 */
export interface ClipTable {
  readonly moves: ReadonlyMap<string, Clip>;
  readonly hitstun: StanceClips;
  readonly blockstun: StanceClips;
  /** The one held pose of an air stun. */
  readonly airStun: Clip;
  readonly landing: Clip;
  /** The one held pose of a `falling` stun (an air stun with a knockdown pending). */
  readonly falling: Clip;
  /** The one held pose of a `down` stun (knocked down). */
  readonly down: Clip;
  /** Getting up from `down`, sampled like the other stuns by the frames left. */
  readonly wakeup: Clip;
  /** The paired sequence of each throw move, by move id, sampled at the sequence frame. */
  readonly throws: ReadonlyMap<string, Clip>;
  /** The one held pose of a `thrown` stun (held in the opponent's throw). */
  readonly thrown: Clip;
  readonly idle: Clip;
  readonly walk: Clip;
  readonly crouch: Clip;
  readonly air: Clip;
  /** The round's `intro`, sampled at the phase's `elapsed`, clamped (M4.04). */
  readonly intro?: Clip;
  /** The round's winner after it ends (`round-end`, `match-end`). */
  readonly win?: Clip;
  /** A loser who is not knocked out after the round ends (a time-out, both on a drawn one). */
  readonly timeOutLoss?: Clip;
  /** The one held pose of a knocked-out fighter's `down` after the round ends. */
  readonly ko?: Clip;
  /**
   * The neutral clips by the value of one mode (`state`, a mode id of the fighter's combat data):
   * a fighter whose mode is at a value named in `values` uses that value's four clips instead of
   * `idle`, `walk`, `crouch` and `air`; any other value uses the plain ones (#599).
   */
  readonly neutral?: {
    readonly state: string;
    readonly values: Readonly<Record<string, NeutralClips>>;
  };
  /**
   * One rig slot's attachment by the value of one counter (`state`, a counter id of the fighter's
   * combat data): in every pose `poseFor` returns, a fighter whose counter is at a value listed
   * in `values` (the value as a decimal string) shows that attachment in `slot`; any other value
   * leaves the pose as sampled (#664). `clipFor` does not read it.
   */
  readonly stateAttachment?: {
    readonly state: string;
    readonly slot: string;
    readonly values: Readonly<Record<string, string>>;
  };
  /**
   * Rig slots' attachments by the value of one mode (`state`, a mode id of the fighter's combat
   * data): in every pose `poseFor` returns, a fighter whose mode is at a value named in `values`
   * shows that value's attachment in each slot it lists (slot id to attachment id), whatever the
   * clip keys there; any other value leaves the pose as sampled (#666). Applied before
   * `stateAttachment`, which wins on a shared slot. `clipFor` does not read it.
   */
  readonly attachmentsByMode?: {
    readonly state: string;
    readonly values: Readonly<Record<string, Readonly<Record<string, string>>>>;
  };
}

/** The match clips of a `ClipTable`: optional in the type, reported by `clipCoverage`. */
const MATCH_CLIPS = ['intro', 'win', 'timeOutLoss', 'ko'] as const;
/** The optional match clips' keys (M4.04), shared with `loadCharacter` inside the package. */
export type MatchClip = (typeof MATCH_CLIPS)[number];

function matchClip(table: ClipTable, key: MatchClip): Clip {
  const clip = table[key];
  if (!clip) throw new Error(`No match clip "${key}"`);
  return clip;
}

/** The name of the value `fighter`'s mode `state` is at; undefined when its data has no such mode. */
function modeValue(fighter: SimulationState['combat'][0 | 1], state: string): string | undefined {
  const entry = fighter.data.state?.find(({ id }) => id === state);
  if (entry?.kind !== 'mode') return undefined;
  return entry.values[own(fighter.state, entry.id) ?? 0];
}

/**
 * The neutral clips of `table` for a fighter: its mode value's (`table.neutral`), else the plain
 * ones.
 */
function neutralClips(table: ClipTable, fighter: SimulationState['combat'][0 | 1]): NeutralClips {
  const { neutral } = table;
  if (!neutral) return table;
  const value = modeValue(fighter, neutral.state);
  const listed = value === undefined ? undefined : own(neutral.values, value);
  return listed ?? table;
}

/** Module-internal (re-exported by `./testing`): a neutral fighter's movement state. */
export function fighterActivity(fighter: FighterState): 'idle' | 'walk' | 'crouch' | 'air' {
  if (!fighter.grounded) return 'air';
  if (fighter.crouching) return 'crouch';
  return fighter.vx === 0 ? 'idle' : 'walk';
}

/**
 * The clip of `table` fighter `player` is shown in and the clip frame it is sampled at. A
 * function of the snapshot only, not an animation state machine:
 *
 * - in a move, the move's clip (by move id) at the action's own `frame` (a throw's whiff too);
 * - in a connected throw, the throw's sequence clip (`throws`, by move id) at the sequence frame;
 * - stunned, the stun's clip at `duration - frames left`, not below 0 (hitstun and blockstun by
 *   the `crouching` flag, air blockstun in the standing blockstun clip, the landing and wake-up
 *   clips), or the air-stun, falling, down or thrown clip at frame 0;
 * - `guarding` (the proximity guard), the blockstun clip of its stance at frame 0;
 * - otherwise neutral, the movement state: the walk clip on the simulation frame, the air clip at
 *   its last frame (`duration`), the crouch or the idle clip at frame 0; with `table.neutral`,
 *   those four of the fighter's current value of that mode when listed, sampled the same way.
 *
 * With a `match` slice (M4.04): in `intro`, the `intro` clip at the phase's `elapsed`, clamped
 * to its duration. In `round-end` and `match-end`, a knocked-out fighter (`ko`) in a `down` stun
 * holds the `ko` clip at frame 0; a neutral fighter that is not knocked out shows `win` if
 * `match.roundWinner` is its player, else `timeOutLoss` (both, on a drawn time-out), at the
 * phase's `elapsed`, clamped, in `round-end` and at the clip's last frame in `match-end`.
 * Everything else maps as without a match. Throws for a missing match clip that is needed.
 *
 * Neither a move frame nor a stun count changes during hitstop, and the walk clip is held on
 * frame 0 then, so the pose holds for as long as the simulation is frozen. Throws for a move
 * or a connected throw without a clip.
 */
export function clipFor(
  table: ClipTable,
  state: SimulationState,
  player: 0 | 1,
): { readonly clip: Clip; readonly frame: number } {
  const fighter = state.fighters[player];
  const { action, hitstop, guarding, ko } = state.combat[player];
  const stance = fighter.crouching ? 'crouching' : 'standing';
  const { match } = state;
  if (match?.phase === 'intro') {
    const clip = matchClip(table, 'intro');
    return { clip, frame: Math.min(match.elapsed, clip.duration) };
  }
  if (match && (match.phase === 'round-end' || match.phase === 'match-end')) {
    if (ko && action.kind === 'stun' && action.stun === 'down') {
      return { clip: matchClip(table, 'ko'), frame: 0 };
    }
    if (!ko && action.kind === 'neutral') {
      const clip = matchClip(table, match.roundWinner === player ? 'win' : 'timeOutLoss');
      const frame = match.phase === 'match-end' ? clip.duration : match.elapsed;
      return { clip, frame: Math.min(frame, clip.duration) };
    }
  }
  if (action.kind === 'move') {
    const clip = table.moves.get(action.move);
    if (!clip) throw new Error(`No clip for move "${action.move}"`);
    return { clip, frame: action.frame };
  }
  if (action.kind === 'throw') {
    const clip = table.throws.get(action.move);
    if (!clip) throw new Error(`No throw clip for move "${action.move}"`);
    return { clip, frame: action.frame };
  }
  if (action.kind === 'stun') {
    if (action.stun === 'air') return { clip: table.airStun, frame: 0 };
    if (action.stun === 'falling' || action.stun === 'down' || action.stun === 'thrown') {
      return { clip: table[action.stun], frame: 0 };
    }
    const clip =
      action.stun === 'landing' || action.stun === 'wakeup'
        ? table[action.stun]
        : action.stun === 'air-blockstun'
          ? table.blockstun.standing
          : table[action.stun][stance];
    return { clip, frame: Math.max(0, clip.duration - action.frames) };
  }
  if (guarding) return { clip: table.blockstun[stance], frame: 0 };
  const { idle, walk, crouch, air } = neutralClips(table, state.combat[player]);
  switch (fighterActivity(fighter)) {
    case 'walk':
      return { clip: walk, frame: hitstop > 0 ? 0 : state.frame % walk.duration };
    case 'air':
      return { clip: air, frame: air.duration };
    case 'crouch':
      return { clip: crouch, frame: 0 };
    case 'idle':
      return { clip: idle, frame: 0 };
  }
}

/**
 * The pose of fighter `player` in a snapshot: `clipFor` sampled, then, with
 * `table.attachmentsByMode`, each slot listed for the fighter's current value of that mode set to
 * its attachment, then, with `table.stateAttachment`, that slot set to the attachment listed for
 * the fighter's current value of that counter. An unlisted value, or a fighter whose data has no
 * such mode or counter, leaves the sampled pose as it is.
 */
export function poseFor(table: ClipTable, state: SimulationState, player: 0 | 1): AnimatedPose {
  const { clip, frame } = clipFor(table, state, player);
  const pose = sample(clip, frame);
  const fighter = state.combat[player];
  const { attachmentsByMode, stateAttachment } = table;
  const set: Record<string, string> = {};
  if (attachmentsByMode) {
    const value = modeValue(fighter, attachmentsByMode.state);
    if (value !== undefined) Object.assign(set, own(attachmentsByMode.values, value));
  }
  if (stateAttachment) {
    const entry = fighter.data.state?.find(({ id }) => id === stateAttachment.state);
    if (entry?.kind === 'counter') {
      const value = own(fighter.state, entry.id) ?? entry.start;
      const attachment = own(stateAttachment.values, String(value));
      if (attachment !== undefined) set[stateAttachment.slot] = attachment;
    }
  }
  if (Object.keys(set).length === 0) return pose;
  return { ...pose, attachments: { ...pose.attachments, ...set } };
}

/**
 * The problems that keep `table` from covering `moves`, empty when covered: a move with no clip,
 * a move clip whose duration is not `moveFrames(move)`, and the same for a throw move's sequence
 * clip (`throws`) against its `throw.frames`, then each missing match clip (`intro`, `win`,
 * `timeOutLoss`, `ko`). Stun and neutral clips are the `ClipTable` type's guarantee; a clip for a
 * move outside `moves` is not a problem.
 */
export function clipCoverage(moves: readonly Move[], table: ClipTable): string[] {
  return coverageProblems(moves, table).map(({ problem }) => problem);
}

/**
 * `clipCoverage`'s problems, each with the clip table key it is about (`moves.<moveId>`,
 * `throws.<moveId>` or the match clip's key), for `loadCharacter`'s definition paths.
 */
export function coverageProblems(
  moves: readonly Move[],
  table: ClipTable,
): { readonly key: string; readonly problem: string }[] {
  const problems: { key: string; problem: string }[] = [];
  for (const move of moves) {
    const key = `moves.${move.id}`;
    const clip = table.moves.get(move.id);
    if (!clip) {
      problems.push({ key, problem: `No clip for move "${move.id}"` });
      continue;
    }
    const frames = moveFrames(move);
    if (clip.duration !== frames)
      problems.push({
        key,
        problem: `Clip for move "${move.id}" is ${clip.duration} frames long; the move is ${frames}`,
      });
    if (!move.throw) continue;
    const throwKey = `throws.${move.id}`;
    const sequence = table.throws.get(move.id);
    if (!sequence) problems.push({ key: throwKey, problem: `No throw clip for move "${move.id}"` });
    else if (sequence.duration !== move.throw.frames)
      problems.push({
        key: throwKey,
        problem: `Throw clip for move "${move.id}" is ${sequence.duration} frames long; the throw is ${move.throw.frames}`,
      });
  }
  for (const key of MATCH_CLIPS)
    if (!table[key]) problems.push({ key, problem: `No match clip "${key}"` });
  return problems;
}
