// Ticket 0671: the Dervish's specials look special and his normals basic, by the rule of
// docs/content-conventions.md, "Specials and normals". Driven by the definition: a special is a
// move whose command has a motion of two or more steps, a mechanic move is on the A4 command,
// every other move is a normal; the command tones and flash every press plays come from the core
// cue and effect mapping of the `command` event.
import { sample, type Clip } from '@mortal-doctrine/animation';
import { CORE_CUES } from '@mortal-doctrine/audio';
import { CORE_EFFECTS, CORE_MAPPING } from '@mortal-doctrine/effects';
import { describe, expect, it } from 'vitest';
import { drawnSpan, LOADED } from './poses';

const { commands } = LOADED.gameplay;
const { moves: MOVES } = LOADED.gameplay.combat;
const { effects: EFFECTS, cues: CUES, mapping } = LOADED.presentation;
const OWN = `${LOADED.id}/`;
type Move = (typeof MOVES)[number];

const commandOf = (move: Move) => commands.find(({ id }) => id === move.command)!;
const buttonOf = (move: Move) => commandOf(move).trigger.buttons[0];
/** The commands of one button alone, with at most one direction (`steps`). */
const commandsOn = (button: string | undefined, steps: number) =>
  commands.filter(
    (command) =>
      (command.motion?.length ?? 0) <= steps &&
      command.trigger.buttons.length === 1 &&
      command.trigger.buttons[0] === button,
  );
const MECHANIC = commandsOn('A4', 0).map(({ id }) => id);

const SPECIALS = MOVES.filter((move) => (commandOf(move).motion?.length ?? 0) >= 2);
const NORMALS = MOVES.filter(
  (move) => !SPECIALS.includes(move) && !MECHANIC.includes(move.command),
);
const GROUNDED = NORMALS.filter(({ stance }) => stance !== 'airborne');

/**
 * A special's comparison moves: the standing normals on its button (a plain press or one
 * direction with it); on a button without one, the standing moves of its plain press.
 */
function comparisonOf(special: Move): Move[] {
  const standingOn = (ids: readonly string[]) => (move: Move) =>
    move.stance === 'standing' && ids.includes(move.command);
  const button = buttonOf(special);
  const normals = NORMALS.filter(standingOn(commandsOn(button, 1).map(({ id }) => id)));
  return normals.length > 0
    ? normals
    : MOVES.filter(standingOn(commandsOn(button, 0).map(({ id }) => id)));
}

/** Each special's comparison moves, by id, sorted. */
const comparisons = () =>
  Object.fromEntries(
    SPECIALS.map(
      (move) =>
        [
          move.id,
          comparisonOf(move)
            .map(({ id }) => id)
            .sort(),
        ] as const,
    ),
  );

const effectOf = (id: string | undefined) =>
  [...EFFECTS, ...CORE_EFFECTS].find((effect) => effect.id === id);
const cueOf = (id: string | undefined) => CUES.find((cue) => cue.id === id);
/** The size measure of an effect: a sprite's diameter, a particle burst's reach both ways. */
const extent = (id: string | undefined) => {
  const effect = effectOf(id)!;
  return effect.kind === 'sprite' ? effect.size : 2 * effect.distance;
};
const lifetime = (id: string | undefined) => effectOf(id)!.lifetimeMs;

const COMMAND_TONES = CORE_CUES.find((cue) => cue.events?.includes('command'))!.variations;
const COMMAND_FLASH = CORE_MAPPING.command!.effect;
const targetsOf = (move: Move) => mapping.moves[move.id] ?? {};
/** A normal's hit: its own entry, field by field, else the character's `events.hit`. */
const hitOf = (move: Move) => ({
  effect: targetsOf(move).hit?.effect ?? mapping.events.hit?.effect,
  cue: targetsOf(move).hit?.cue ?? mapping.events.hit?.cue,
});
/** Every cue a normal plays: the core command cue's tones and its hit cue (and any other it maps). */
const NORMAL_TONES = new Set([
  ...COMMAND_TONES,
  ...NORMALS.flatMap((move) =>
    [hitOf(move).cue, ...Object.values(targetsOf(move)).map((target) => target?.cue)].flatMap(
      (cue) => cueOf(cue)?.variations ?? [],
    ),
  ),
]);
/** Every effect a normal shows: the core command flash and its hit effect (and any other it maps). */
const NORMAL_EFFECTS = [
  COMMAND_FLASH,
  ...NORMALS.map((move) => hitOf(move).effect),
  ...NORMALS.flatMap((move) => Object.values(targetsOf(move)).map((target) => target?.effect)),
].filter((id): id is string => id !== undefined);
const NORMAL_CUES = NORMALS.flatMap((move) => [
  hitOf(move).cue,
  ...Object.values(targetsOf(move)).map((target) => target?.cue),
]).filter((id): id is string => id !== undefined);
const EVENT_IDS = Object.values(mapping.events).flatMap((target) => [target?.effect, target?.cue]);

/** The events of a special whose effect and cue are its own. */
const SPECIAL_EVENTS = ['move-start', 'hit', 'projectile-spawn'] as const;

const clipOf = (move: Move): Clip => LOADED.clips.moves.get(move.id)!;
/** The bones on `frame`, each number to a millionth: a held pose is sampled between two equal
 *  keys, which the interpolation can leave a rounding error apart. */
const bonesOn = (move: Move, frame: number) =>
  JSON.stringify(sample(clipOf(move), frame).bones, (_, value: unknown) =>
    typeof value === 'number' ? Math.round(value * 1e6) / 1e6 + 0 : value,
  );

/** The longest run of consecutive active and recovery frames that show the same bones. */
function hold(move: Move): number {
  let longest = 1;
  let run = 1;
  const end = move.startup + move.active + move.recovery;
  for (let frame = move.startup + 1; frame < end; frame++) {
    run = bonesOn(move, frame) === bonesOn(move, frame - 1) ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  return longest;
}

/** The largest bounding-box area of the drawn bone segments over the move's key poses. */
function size(move: Move): number {
  const keys = (clipOf(move).bones.torso?.rotation ?? []).map(({ frame }) => frame);
  return Math.max(
    ...keys.map((frame) => {
      const span = drawnSpan(sample(clipOf(move), frame));
      return (span.right - span.left) * (span.highest - span.lowest);
    }),
  );
}

describe('the Dervish: specials and normals', () => {
  it('finds his nine specials, his A4 moves and the moves each special is set against', () => {
    expect(MECHANIC).toEqual(['whirl']);
    expect(NORMALS).toHaveLength(MOVES.length - SPECIALS.length - 4);
    expect(comparisons()).toEqual({
      'enter-trance': ['spin', 'trance-spin'],
      'grand-finale': ['streamer-lash'],
      'over-turn': ['streamer-lash'],
      reel: ['streamer-snap'],
      'trance-over-turn': ['streamer-lash'],
      'trance-reel': ['streamer-snap'],
      'trance-under-turn': ['palm'],
      'under-turn': ['palm'],
      updraft: ['streamer-lash'],
    });
  });

  it.each(SPECIALS.map((move) => [move.id, move] as const))(
    'starts with an effect and a cue of his own: %s',
    (_, move) => {
      const start = targetsOf(move)['move-start'];
      expect(start?.effect?.startsWith(OWN)).toBe(true);
      expect(start?.cue?.startsWith(OWN)).toBe(true);
      expect(effectOf(start?.effect)).toBeDefined();
      expect(cueOf(start?.cue)).toBeDefined();
      if (move.projectile) {
        expect(targetsOf(move)['projectile-spawn']?.effect?.startsWith(OWN)).toBe(true);
        expect(targetsOf(move)['projectile-spawn']?.cue?.startsWith(OWN)).toBe(true);
      }
    },
  );

  it.each(SPECIALS.map((move) => [move.id, move] as const))(
    'hits with an effect and a cue of his own, not the plain hit: %s',
    (_, move) => {
      if (move.hitboxes.length === 0 && !move.projectile) {
        expect(targetsOf(move).hit).toBeUndefined();
        return;
      }
      const { hit } = targetsOf(move);
      expect(hit?.effect?.startsWith(OWN)).toBe(true);
      expect(hit?.cue?.startsWith(OWN)).toBe(true);
      expect(hit?.effect).not.toBe(mapping.events.hit?.effect);
      expect(hit?.cue).not.toBe(mapping.events.hit?.cue);
    },
  );

  it.each(SPECIALS.map((move) => [move.id, move] as const))(
    'maps no effect, cue or tone a normal or a plain event has: %s',
    (_, move) => {
      for (const event of SPECIAL_EVENTS) {
        const target = targetsOf(move)[event];
        if (!target) continue;
        expect(NORMAL_EFFECTS, `${event} effect`).not.toContain(target.effect);
        expect(EVENT_IDS, `${event} effect`).not.toContain(target.effect);
        expect(NORMAL_CUES, `${event} cue`).not.toContain(target.cue);
        expect(EVENT_IDS, `${event} cue`).not.toContain(target.cue);
        for (const tone of cueOf(target.cue)?.variations ?? []) {
          expect(NORMAL_TONES.has(tone), `${event} tone ${tone}`).toBe(false);
        }
      }
    },
  );

  it('records one shared mark: `updraft` hits with the whirl gain mark of the A4 moves', () => {
    const shared = SPECIALS.flatMap((move) =>
      SPECIAL_EVENTS.flatMap((event) => {
        const effect = targetsOf(move)[event]?.effect;
        const elsewhere = MOVES.filter(
          (other) =>
            !SPECIALS.includes(other) &&
            Object.values(targetsOf(other)).some((target) => target?.effect === effect),
        );
        return elsewhere.length > 0 ? [`${move.id} ${event} ${effect}`] : [];
      }),
    );
    expect(shared).toEqual(['updraft hit dervish/whirl-build']);
  });

  it('leaves five tones to the specials: no command tone, no tone of a normal hit', () => {
    expect([...NORMAL_TONES].sort()).toEqual([
      'block-clack',
      'command-high',
      'command-low',
      'command-mid',
      'hit-thump',
    ]);
  });

  it('starts no normal with an effect or a cue of his own: the command flash and tone only', () => {
    for (const move of NORMALS) expect(targetsOf(move)['move-start'], move.id).toBeUndefined();
  });

  it.each(SPECIALS.map((move) => [move.id, move] as const))(
    'starts bigger and longer-lived than any normal effect, twice his plain hit: %s',
    (_, move) => {
      const start = targetsOf(move)['move-start']?.effect;
      for (const normal of NORMAL_EFFECTS) {
        expect(extent(normal), normal).toBeLessThan(extent(start));
        expect(lifetime(normal), normal).toBeLessThanOrEqual(lifetime(start));
      }
      expect(extent(start)).toBeGreaterThanOrEqual(2 * extent(mapping.events.hit?.effect));
      expect(lifetime(start)).toBeGreaterThanOrEqual(400);
    },
  );

  it.each(SPECIALS.map((move) => [move.id, move] as const))(
    'holds a key pose longer than any grounded normal, at least 6 frames: %s',
    (_, move) => {
      expect(hold(move)).toBeGreaterThanOrEqual(6);
      for (const normal of GROUNDED) {
        expect(hold(normal), normal.id).toBeLessThan(hold(move));
      }
    },
  );

  it.each(SPECIALS.map((move) => [move.id, move] as const))(
    'strikes a bigger key pose than the moves on its button: %s',
    (_, move) => {
      for (const other of comparisonOf(move)) {
        expect(size(move), other.id).toBeGreaterThan(size(other));
      }
    },
  );
});
