// Ticket 0671: the Bishop's specials look special and his normals basic, by the rule of
// docs/content-conventions.md, "Specials and normals". Driven by the definition: a special is a
// move whose command has a motion of two or more steps, a mechanic move is on the A4 command,
// every other move is a normal; the command tones and flash every press plays come from the core
// cue and effect mapping of the `command` event.
import { sample, type Clip } from '@mortal-doctrine/animation';
import { CORE_CUES, TONES } from '@mortal-doctrine/audio';
import { CORE_EFFECTS, CORE_MAPPING } from '@mortal-doctrine/effects';
import { describe, expect, it } from 'vitest';
import { drawnSpan, LOADED, longestRun } from './poses';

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
const hold = (move: Move) =>
  longestRun(
    (frame) => bonesOn(move, frame),
    move.startup,
    move.startup + move.active + move.recovery,
  );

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

describe('the Bishop: specials and normals', () => {
  it('finds his four specials, his A4 moves and the moves each special is set against', () => {
    expect(MECHANIC).toEqual(['testament']);
    expect(NORMALS).toHaveLength(MOVES.length - SPECIALS.length - 2);
    expect(comparisons()).toEqual({
      'chain-swing': ['box-drop', 'finger-wag', 'glad-hand', 'hoist'],
      collection: ['open-hand', 'pole-jab'],
      'final-appeal': ['box-drop', 'finger-wag', 'glad-hand', 'hoist'],
      outreach: ['banner-swing', 'usher'],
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

  it('shares no mark of a special with any other move', () => {
    for (const move of SPECIALS) {
      for (const event of SPECIAL_EVENTS) {
        const effect = targetsOf(move)[event]?.effect;
        if (!effect) continue;
        for (const other of MOVES.filter((candidate) => !SPECIALS.includes(candidate))) {
          const effects = Object.values(targetsOf(other)).map((target) => target?.effect);
          expect(effects, `${move.id} ${event} / ${other.id}`).not.toContain(effect);
        }
      }
    }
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

// Ticket 0660: the two Testament switches (mechanic moves, outside the rule above).
describe('the Bishop: the Testament switches', () => {
  const SWITCHES = ['turn-old', 'turn-new'].map((id) => {
    const move = MOVES.find((candidate) => candidate.id === id)!;
    const start = targetsOf(move)['move-start'];
    return { move, effect: effectOf(start?.effect)!, cue: cueOf(start?.cue)! };
  });
  const [OLD, NEW] = SWITCHES as [(typeof SWITCHES)[number], (typeof SWITCHES)[number]];

  it('flashes no longer than the switch lasts, the same small size for both', () => {
    for (const { move, effect } of SWITCHES) {
      const switchMs = ((move.startup + move.active + move.recovery) * 1000) / 60;
      expect(effect.lifetimeMs, move.id).toBe(250);
      expect(effect.lifetimeMs, move.id).toBeLessThanOrEqual(switchMs);
      expect(extent(effect.id), move.id).toBeGreaterThanOrEqual(70);
      expect(extent(effect.id), move.id).toBeLessThanOrEqual(80);
    }
    expect(extent(OLD.effect.id)).toBe(extent(NEW.effect.id));
  });

  it('plays one short tone of its own on each, the lower for turn-old, on sfx', () => {
    const taken = [
      'ko-boom',
      'round-bell',
      ...COMMAND_TONES,
      ...CUES.filter((cue) => cue !== OLD.cue && cue !== NEW.cue).flatMap((cue) => cue.variations),
    ];
    for (const { move, cue } of SWITCHES) {
      expect(cue.bus, move.id).toBe('sfx');
      expect(cue.variations, move.id).toHaveLength(1);
      expect(taken, move.id).not.toContain(cue.variations[0]);
      expect(TONES[cue.variations[0]!]!.durationMs, move.id).toBeLessThanOrEqual(200);
    }
    expect(TONES[OLD.cue.variations[0]!]!.frequency).toBeLessThan(
      TONES[NEW.cue.variations[0]!]!.frequency,
    );
  });
});
