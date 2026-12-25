// The Character Lab's derived tables: a definition's validation problems, its move list, its
// cancel graph, move availability for a chosen named state and resources, and the hypothetical
// snapshot the pose and boxes are drawn from. Headless (no React, Pixi or DOM), so the Node tests
// run the same values.
import {
  moveAvailability,
  moveFrames,
  setResource,
  type AvailabilityReason,
  type Move,
} from '@mortal-doctrine/combat';
import {
  CUES,
  EFFECT_MAPPING,
  loadCharacter,
  ownPresentation,
  sessionOptions,
  type LoadedCharacter,
} from '@mortal-doctrine/match-view';
import {
  createInitialState,
  simulationStateSchema,
  type SimulationEvent,
  type SimulationState,
} from '@mortal-doctrine/simulation';

/** A character package the labs can select. */
export interface CharacterPackage {
  readonly id: string;
  readonly name: string;
  readonly load: () => Promise<unknown>;
}

/**
 * The character packages the labs can select, the mannequin first (the default). `load` imports
 * the package when called, not with this module, so a definition whose modules throw while they
 * are imported rejects here, where `loadPackage` catches it, and the labs re-import it after a
 * hot update.
 */
export const CHARACTER_PACKAGES: readonly [CharacterPackage, ...CharacterPackage[]] = [
  {
    id: 'mannequin',
    name: 'Mannequin',
    load: (): Promise<unknown> =>
      import('@mortal-doctrine/character-mannequin').then((module) => module.MANNEQUIN),
  },
  {
    id: 'bishop',
    name: 'The Bishop',
    load: (): Promise<unknown> =>
      import('@mortal-doctrine/character-bishop').then((module) => module.BISHOP),
  },
  {
    id: 'dervish',
    name: 'The Dervish',
    load: (): Promise<unknown> =>
      import('@mortal-doctrine/character-dervish').then((module) => module.DERVISH),
  },
];

/** One validation problem: its definition path (`character.gameplay...`) and what is wrong. */
export interface Problem {
  readonly path: string;
  readonly message: string;
}

/** A loaded character, or the problems that kept it from loading. */
export type Validation =
  | { readonly character: LoadedCharacter; readonly problems: readonly [] }
  | { readonly character: undefined; readonly problems: readonly Problem[] };

const PREFIX = 'Invalid character definition: ';

/**
 * `loadCharacter` (the game's loading path) on `definition`: the loaded character, or its
 * problems, split from the loader's one `; `-joined message. Every problem starts with its path,
 * so the split is only at a `; ` followed by `character.` or `character:`; a problem text that
 * itself contains `; character.` or `; character:` would split wrongly. A message with no path
 * prefix is one problem at `character`.
 */
export function validate(definition: unknown): Validation {
  try {
    return { character: loadCharacter(definition), problems: [] };
  } catch (cause) {
    const text = cause instanceof Error ? cause.message : String(cause);
    if (!text.startsWith(PREFIX))
      return { character: undefined, problems: [{ path: 'character', message: text }] };
    const problems = text
      .slice(PREFIX.length)
      .split(/; (?=character[.:])/)
      .map((problem) => {
        const at = problem.indexOf(': ');
        return at < 0
          ? { path: 'character', message: problem }
          : { path: problem.slice(0, at), message: problem.slice(at + 2) };
      });
    return { character: undefined, problems };
  }
}

/**
 * Imports a package's definition and validates it. A module that throws while it is imported
 * (a fixture loading an invalid clip or rig at its top level) is one problem at `character`
 * with that error's text.
 */
export async function loadPackage(entry: CharacterPackage): Promise<Validation> {
  let definition: unknown;
  try {
    definition = await entry.load();
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    return { character: undefined, problems: [{ path: 'character', message }] };
  }
  return validate(definition);
}

type Condition = NonNullable<Move['requires']>[number];
type Cost = Move['cost'];

const COMPARE = { eq: '=', gte: '>=', lte: '<=' } as const;

/** `stance = fury`, `marked = 1`, `focus >= 2`. */
export function conditionText(condition: Condition): string {
  if (condition.kind === 'mode') return `${condition.state} = ${condition.value}`;
  const subject = condition.kind === 'counter' ? condition.state : condition.resource;
  return `${subject} ${COMPARE[condition.compare]} ${condition.value}`;
}

const conditionsText = (requires: readonly Condition[] | undefined): string =>
  requires?.map(conditionText).join(' and ') ?? '';
const costText = (cost: Cost): string => (cost ? `${cost.amount} ${cost.resource}` : '');

/** A move list row: the frame data and what starting the move needs. */
export interface MoveRow {
  readonly id: string;
  readonly command: string;
  readonly stance: string;
  readonly startup: number;
  readonly active: number;
  readonly recovery: number;
  readonly total: number;
  readonly requires: string;
  readonly cost: string;
}

export function moveRows(character: LoadedCharacter): MoveRow[] {
  return character.gameplay.combat.moves.map((move) => ({
    id: move.id,
    command: move.command,
    stance: move.stance,
    startup: move.startup,
    active: move.active,
    recovery: move.recovery,
    total: moveFrames(move),
    requires: conditionsText(move.requires),
    cost: costText(move.cost),
  }));
}

/** A cancel graph edge: one `cancels` entry of `source`. */
export interface CancelRow {
  readonly source: string;
  readonly into: string;
  /** `from..to`, move frames of the source. */
  readonly window: string;
  readonly on: string;
  readonly requires: string;
  readonly cost: string;
}

export function cancelRows(character: LoadedCharacter): CancelRow[] {
  return character.gameplay.combat.moves.flatMap((move) =>
    move.cancels.map((cancel) => ({
      source: move.id,
      into: cancel.into,
      window: `${cancel.from}..${cancel.to}`,
      on: cancel.on,
      requires: conditionsText(cancel.requires),
      cost: costText(cancel.cost),
    })),
  );
}

/**
 * The fighter's chosen named state and resources: values by id, a mode by its index in
 * `values` (0 = the default), as the combat slice stores them.
 */
export interface FighterValues {
  readonly state: Readonly<Record<string, number>>;
  readonly resources: Readonly<Record<string, number>>;
}

/** The declared start values: the fixture the lab resets to. */
export function startValues(character: LoadedCharacter): FighterValues {
  const { state = [], resources = [] } = character.gameplay.combat;
  return {
    state: Object.fromEntries(
      state.map((entry) => [entry.id, entry.kind === 'counter' ? entry.start : 0]),
    ),
    resources: Object.fromEntries(resources.map(({ id, start }) => [id, start])),
  };
}

/** The move and move frame player 0 is shown in. */
export interface Preview {
  readonly move: string;
  readonly frame: number;
}

/**
 * A hypothetical, never-stepped snapshot of a session of `character` against itself
 * (`createInitialState(sessionOptions(...))`, start positions): player 0 with `values` (resources
 * through `setResource`; a timed mode away from its default with its full timer) and, given
 * `preview`, in that move on that frame (crouching for a crouching move) with, from the move's
 * projectile spawn frame until its lifetime ends, that projectile where it would have flown
 * unobstructed (spawn position plus velocity times the frames since). Validated by
 * `simulationStateSchema`; throws what it throws.
 */
export function snapshot(
  character: LoadedCharacter,
  values: FighterValues,
  preview?: Preview,
): SimulationState {
  const initial = createInitialState(sessionOptions([character, character]));
  let combat = initial.combat;
  for (const [id, amount] of Object.entries(values.resources)) {
    combat = setResource(combat, 0, id, amount);
  }
  const fighter = combat[0];
  const timers = (fighter.data.state ?? []).flatMap((entry): [string, number][] =>
    entry.kind === 'mode' && entry.frames !== undefined && (values.state[entry.id] ?? 0) !== 0
      ? [[entry.id, entry.frames]]
      : [],
  );
  const move = preview && fighter.data.moves.find(({ id }) => id === preview.move);
  const [p0, p1] = initial.fighters;
  // The move's projectile as `updateProjectiles` spawns it and moves it unobstructed: `age`
  // frames after its spawn frame, until its lifetime removes it.
  const spawn = move?.projectile;
  const age = spawn && preview ? preview.frame - spawn.frame : -1;
  const projectiles =
    move && spawn && age >= 0 && age < spawn.lifetime
      ? [
          {
            id: initial.frame,
            move: move.id,
            x: p0.x + p0.facing * (spawn.offset.x + age * spawn.velocity.vx),
            y: p0.y + spawn.offset.y + age * spawn.velocity.vy,
            // `0 - vx`, not `-vx`: a 0 stays +0, as the simulation keeps it.
            vx: p0.facing === 1 ? spawn.velocity.vx : 0 - spawn.velocity.vx,
            vy: spawn.velocity.vy,
            facing: p0.facing,
            age,
            hits: spawn.hits,
          },
        ]
      : [];
  return simulationStateSchema.parse({
    ...initial,
    fighters: [{ ...p0, crouching: move?.stance === 'crouching' }, p1],
    combat: [
      {
        ...fighter,
        ...(fighter.state && { state: { ...fighter.state, ...values.state } }),
        ...(timers.length > 0 && { stateTimers: Object.fromEntries(timers) }),
        ...(preview && {
          action: {
            kind: 'move',
            move: preview.move,
            frame: preview.frame,
            connected: [],
            blocked: [],
          },
        }),
        ...(projectiles.length > 0 && { projectiles }),
      },
      combat[1],
    ],
  });
}

const REASONS: Record<Exclude<AvailabilityReason['kind'], 'requires' | 'cost'>, string> = {
  action: 'in an action that starts nothing',
  stance: 'other stance',
  'no-cancel': 'no cancel into it',
  window: 'outside the cancel window',
  on: 'cancel condition (on) not met',
  'from-stun': 'cannot start out of this stun',
  after: 'stun too young',
  limit: 'use limit reached',
};

/** A reason as text: `requires` names the failing condition, `cost` the resource. */
export function reasonText(reason: AvailabilityReason, move: Move): string {
  switch (reason.kind) {
    case 'requires': {
      const condition = reason.list === 'move' ? move.requires?.[reason.index] : undefined;
      return condition
        ? `requires ${conditionText(condition)}`
        : `requires ${reason.list} condition ${reason.index}`;
    }
    case 'cost':
      return `cost: not enough ${reason.resource}`;
    case 'stance':
      return `stance: needs ${move.stance}`;
    default:
      return REASONS[reason.kind];
  }
}

/** One move's availability: available, or the reasons it is not. */
export interface AvailabilityRow {
  readonly move: string;
  readonly available: boolean;
  readonly reasons: readonly string[];
}

/**
 * `moveAvailability` for player 0 at rest (neutral, standing, start position) with `values`, in
 * move-list order, each reason as text.
 */
export function availabilityRows(
  character: LoadedCharacter,
  values: FighterValues,
): AvailabilityRow[] {
  const state = snapshot(character, values);
  const { moves } = character.gameplay.combat;
  return moveAvailability(state.combat, state.fighters, 0).moves.map(({ move, reasons }, index) => {
    const data = moves[index];
    if (data?.id !== move) throw new Error(`moveAvailability: move ${index} is not "${move}"`);
    return {
      move,
      available: reasons.length === 0,
      reasons: reasons.map((r) => reasonText(r, data)),
    };
  });
}

/** One presentation event of the stepped frame, with what it resolves to. */
export interface PresentedEvent {
  /** The event as the simulation would emit it for player 0, on the snapshot's frame. */
  readonly event: Extract<SimulationEvent, { type: 'move-start' | 'projectile-spawn' }>;
  /** The effect it spawns: the character's own, else the core one; `null` for none. */
  readonly effect: string | null;
  /** The cues it plays: the character's own, else the core ones of its type. */
  readonly cues: readonly string[];
}

/**
 * The events player 0's `move` gives on move frame `frame` of the snapshot `state`: its
 * `move-start` on frame 0, and its `projectile-spawn` (where the simulation would put the
 * projectile) on its projectile's spawn frame. Each with the effect and cues the match shows
 * and plays for it: `ownPresentation` first, then the core mapping and cues.
 */
export function presentedEvents(
  character: LoadedCharacter,
  move: Move,
  frame: number,
  state: SimulationState,
): PresentedEvent[] {
  const { x, y, facing } = state.fighters[0];
  const base = { frame: state.frame, player: 0, move: move.id } as const;
  const events: PresentedEvent['event'][] = [];
  if (frame === 0) events.push({ type: 'move-start', ...base });
  if (move.projectile?.frame === frame) {
    const { offset } = move.projectile;
    events.push({
      type: 'projectile-spawn',
      ...base,
      id: state.frame,
      x: x + facing * offset.x,
      y: y + offset.y,
    });
  }
  return events.map((event) => {
    const own = ownPresentation(character, event.type, move.id);
    return {
      event,
      effect: own.effect?.effect ?? EFFECT_MAPPING[event.type]?.effect ?? null,
      cues:
        own.cue !== undefined
          ? [own.cue]
          : CUES.filter((cue) => cue.events.includes(event.type)).map((cue) => cue.id),
    };
  });
}

/** A key pose: the first frame of a phase, or `null` when the move has no such phase. */
export interface KeyPose {
  readonly phase: 'startup' | 'active' | 'recovery';
  readonly frame: number | null;
}

export function keyPoses(move: Move): readonly [KeyPose, KeyPose, KeyPose] {
  return [
    { phase: 'startup', frame: move.startup > 0 ? 0 : null },
    { phase: 'active', frame: move.startup },
    { phase: 'recovery', frame: move.recovery > 0 ? move.startup + move.active : null },
  ];
}
