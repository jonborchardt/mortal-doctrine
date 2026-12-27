import {
  heldFighters,
  lockedFighters,
  moveMotion,
  reactionMovement,
  throwPlacement,
  updateCombatActions,
  updateCombatHits,
  updateCombatLanding,
  updateProjectiles,
  updateProximityGuard,
  type CombatEvent,
} from '@mortal-doctrine/combat';
import { updateCommands, type CommandEvent, type Facing } from '@mortal-doctrine/commands';
import { updateMovement, wallAt, type MovementEvent } from '@mortal-doctrine/movement';
import { assertInt32, parseFrameInputs, type FrameInputs } from '@mortal-doctrine/sim-core';
import { updateInput } from './input';
import { matchGate, updateMatch, type MatchEvent } from './match';
import type { SimulationState } from './state';

/** Every event `step` can return. Ordered by phase, then player index, then emission. */
export type SimulationEvent = CommandEvent | MovementEvent | CombatEvent | MatchEvent;

export interface StepResult {
  readonly state: SimulationState;
  /** A new frozen array every step. */
  readonly events: readonly SimulationEvent[];
}

const NEUTRAL_INPUTS: FrameInputs = [0, 0];

/** The stored facing of each fighter, which the next `step` uses for command recognition. */
export function playerFacing(state: SimulationState): readonly [Facing, Facing] {
  const [p0, p1] = state.fighters;
  return [p0.facing === 1 ? 'right' : 'left', p1.facing === 1 ? 'right' : 'left'];
}

/**
 * Advances the simulation exactly one tick. Pure: never mutates `state`. Throws, producing no
 * state, unless `inputs` is exactly two valid `InputFrame`s.
 */
export function step(state: SimulationState, inputs: FrameInputs): StepResult {
  const parsedInputs = parseFrameInputs(inputs);
  const frame = state.frame;
  assertInt32(frame + 1, 'frame');

  // Phase order (also in docs/architecture.md). Each owner sees only a read-only context.
  // 0. Match gate (only with a `match` slice): outside `fight` every later phase, the input
  //    history included, runs on neutral frames; `round-start` and `fight` are emitted on the
  //    first tick of their phase.
  const gate = state.match && matchGate(state.match, frame);
  const validInputs = gate && !gate.live ? NEUTRAL_INPUTS : parsedInputs;
  // The round is decided (by a KO or a time-out) from the tick after: nothing connects any more,
  // and a throw already in progress deals no damage (phases 3 and 6).
  const decided = state.match?.phase === 'round-end' || state.match?.phase === 'match-end';
  // 1. Input history: append this tick's raw frames before anything else runs.
  const input = updateInput(state.input, { frame, inputs: validInputs });
  // 2. Commands: recognize definitions from the history with start-of-tick facing.
  const commands = updateCommands(state.commands, {
    frame,
    histories: input.slice.history,
    facing: playerFacing(state),
  });
  // Hitstop: phases 1 and 2 run as usual; phase 3 only records this tick's commands in the
  // input buffers, phases 4 and 5 change nothing and phase 6 only counts the hitstop down (each
  // owner checks the slice it is given).
  // 3. Combat actions: running moves advance or complete and stuns count down or end. Then this
  //    tick's commands plus the buffered ones select a move for the start-of-tick stance: any
  //    move for a neutral fighter, a cancel target for a fighter in an open cancel window.
  //    A fighter that starts no move (in a move or stun, or neutral with no move for its stance)
  //    buffers this tick's commands. A neutral fighter's standing special of a crouch-motion
  //    command (read from the definitions) holds a crouching tick: the crouching normal of its
  //    button does not start, and the special starts once he stands (#633). Once the round is
  //    decided a throw's damage tick deals nothing.
  const actions = updateCombatActions(state.combat, {
    frame,
    fighters: state.fighters,
    commands: commands.events,
    decided,
    definitions: state.commands.definitions,
  });
  // 3b. Proximity guard: a grounded, neutral fighter holding back (without up) with a hurtbox
  //    inside the proximity box of the opponent's move (after phase 3, start-of-tick positions)
  //    is flagged `guarding`.
  const guarded = updateProximityGuard(actions.slice, {
    fighters: state.fighters,
    inputs: validInputs,
  });
  // 4. Movement: walk, crouch, jump, walls, separation limit, pushboxes, facing. A fighter in a
  //    move or stunned is locked: no walk, jump, crouch change or turn. A guarding fighter does
  //    not walk. The start-of-tick hit reactions add the freeze, the pushback or launch velocity
  //    and the corner transfer. A move whose current frame (after phase 3) has authored motion
  //    sets its fighter's velocity; a stun's reaction velocity wins over it. On a throw's last
  //    tick the thrown fighter is placed relative to the thrower before walls and pushboxes.
  //    A fighter held by a projectile's hitstop keeps its position and velocity.
  const reaction = reactionMovement(state.combat, state.fighters);
  const motion = moveMotion(guarded, state.fighters);
  const fighters = updateMovement(state.fighters, {
    frame,
    inputs: validInputs,
    arena: state.arena,
    locked: lockedFighters(guarded),
    guarding: [guarded[0].guarding === true, guarded[1].guarding === true],
    ...reaction,
    velocity: [reaction.velocity[0] ?? motion[0], reaction.velocity[1] ?? motion[1]],
    place: throwPlacement(state.combat, state.fighters),
    held: heldFighters(state.combat),
  });
  // 5. Combat landing: a pending rebound off a wall or the ground happens when the fighter touches
  //    it at the end of the tick (within the combo's limit); otherwise an airborne move ends, and
  //    an air stun or air blockstun becomes landing recovery (a falling stun goes down), when the
  //    fighter is grounded at the end of the tick.
  const { width } = state.arena;
  const landing = updateCombatLanding(guarded, {
    frame,
    fighters: fighters.slice,
    walls: [wallAt(fighters.slice[0], width), wallAt(fighters.slice[1], width)],
  });
  // 5b. Projectiles: each projectile travels and ages (removed when its lifetime runs out or it
  //    leaves the arena), a move on its spawn frame spawns one (within its limit), then opposing
  //    projectiles that overlap clash.
  const projectiles = updateProjectiles(landing.slice, {
    frame,
    fighters: fighters.slice,
    width,
  });
  // 6. Combat hits: throw boxes first (a throw connects on a throwable defender unless its
  //    thrower is struck on this tick; two throws tech), then
  //    active hitboxes against the opponent's hurtboxes on the end-of-tick boxes;
  //    all hits are found first, then damage, stun and hitstop are applied (trades are
  //    order-independent). Unblocked hits extend the attacker's combo (scaled damage, juggle
  //    limit); phase 3 ends a combo when the defender's stun ends. Then the projectiles against
  //    the opponent's hurtboxes, after their owner's strikes: a hit holds only its defender and
  //    itself for its hitstop (counted down here), never the shared hitstop. Once the round is
  //    decided (or a fighter is knocked out) nothing connects.
  const combat = updateCombatHits(projectiles.slice, {
    frame,
    fighters: fighters.slice,
    inputs: validInputs,
    decided,
  });
  // 7. Match (only with a `match` slice): in `fight` the round timer counts down, a fighter at
  //    0 health is knocked out or, with nobody out, a timer at 0 ends the round by time-out
  //    (`time-up`); the round is awarded and `round-end` begins; `intro` and `round-end` count
  //    ticks, and the last `round-end` tick resets the round or enters `match-end`.
  const played = {
    input: input.slice,
    fighters: fighters.slice,
    commands: commands.slice,
    combat: combat.slice,
  };
  const match = state.match && updateMatch(state.match, played, { frame, arena: state.arena });
  const slices = match?.slices ?? played;
  // 8. Collect events in phase order (each phase already orders by player, then emission).
  const events: readonly SimulationEvent[] = Object.freeze([
    ...(gate?.events ?? []),
    ...input.events,
    ...commands.events,
    ...actions.events,
    ...fighters.events,
    ...landing.events,
    ...projectiles.events,
    ...combat.events,
    ...(match?.events ?? []),
  ]);

  // The rng slice passes through: no gameplay draws yet (see rng.ts).
  return {
    state: {
      frame: frame + 1,
      rng: state.rng,
      input: slices.input,
      arena: state.arena,
      fighters: slices.fighters,
      commands: slices.commands,
      combat: slices.combat,
      ...(match && { match: match.match }),
    },
    events,
  };
}
