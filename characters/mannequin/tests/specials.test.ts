// Ticket 0684: the mannequin's specials look special and its normals basic, by the rule of
// docs/content-conventions.md, "Specials and normals". Driven by the definition: a special is a
// move whose command has a motion of two or more steps, the moves on the A4 press are outside the
// rule (the mechanic move class), every other move is a normal. The mannequin declares no
// `events.hit`, so its plain hit is the match default (`core/hit-spark`, the `hit` cue); the
// command tones and flash every press plays are the match's too.
import { sample, type Clip } from '@mortal-doctrine/animation';
import {
  CUES as MATCH_CUES,
  EFFECT_MAPPING,
  EFFECTS as MATCH_EFFECTS,
} from '@mortal-doctrine/match-view';
import { describe, expect, it } from 'vitest';
import { drawnSpan, LOADED, longestRun } from './poses';

const { commands } = LOADED.gameplay;
const { moves: MOVES } = LOADED.gameplay.combat;
const { effects: EFFECTS, cues: CUES, mapping } = LOADED.presentation;
const OWN = `${LOADED.id}/`;
type Move = (typeof MOVES)[number];

const commandOf = (move: Move) => commands.find(({ id }) => id === move.command)!;
const buttonOf = (move: Move) => commandOf(move).trigger.buttons[0];
/** The commands of one button alone, with at most `steps` directions. */
const commandsOn = (button: string | undefined, steps: number) =>
  commands.filter(
    (command) =>
      (command.motion?.length ?? 0) <= steps &&
      command.trigger.buttons.length === 1 &&
      command.trigger.buttons[0] === button,
  );
const A4_PRESS = commandsOn('A4', 0).map(({ id }) => id);

const SPECIALS = MOVES.filter((move) => (commandOf(move).motion?.length ?? 0) >= 2);
const NORMALS = MOVES.filter(
  (move) => !SPECIALS.includes(move) && !A4_PRESS.includes(move.command),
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

const ids = (moves: readonly Move[]) => moves.map(({ id }) => id).sort();

const effectOf = (id: string | undefined) =>
  [...EFFECTS, ...MATCH_EFFECTS].find((effect) => effect.id === id);
const cueOf = (id: string | undefined) => [...CUES, ...MATCH_CUES].find((cue) => cue.id === id);
/** The size measure of an effect: a sprite's diameter, a particle burst's reach both ways. */
const extent = (id: string | undefined) => {
  const effect = effectOf(id)!;
  return effect.kind === 'sprite' ? effect.size : 2 * effect.distance;
};
const lifetime = (id: string | undefined) => effectOf(id)!.lifetimeMs;

/** The plain hit: the character's `events.hit`, else the match default. */
const PLAIN_HIT = {
  effect: mapping.events.hit?.effect ?? EFFECT_MAPPING.hit!.effect,
  cue: mapping.events.hit?.cue ?? MATCH_CUES.find((cue) => cue.events?.includes('hit'))!.id,
};
const COMMAND_TONES = MATCH_CUES.find((cue) => cue.events?.includes('command'))!.variations;
const COMMAND_FLASH = EFFECT_MAPPING.command!.effect;
const targetsOf = (move: Move) => mapping.moves[move.id] ?? {};
/** Every effect and cue id a move shows and plays: its own entries and its hit, field by field. */
const shownBy = (move: Move) => {
  const targets = Object.values(targetsOf(move));
  return {
    effects: [
      targetsOf(move).hit?.effect ?? PLAIN_HIT.effect,
      ...targets.map((target) => target?.effect),
    ].filter((id): id is string => id !== undefined),
    cues: [
      targetsOf(move).hit?.cue ?? PLAIN_HIT.cue,
      ...targets.map((target) => target?.cue),
    ].filter((id): id is string => id !== undefined),
  };
};
/** Every effect a normal shows: the command flash, its hit effect and any other it maps. */
const NORMAL_EFFECTS = [
  ...new Set([COMMAND_FLASH, ...NORMALS.flatMap((move) => shownBy(move).effects)]),
];
const NORMAL_CUES = [...new Set(NORMALS.flatMap((move) => shownBy(move).cues))];
const NORMAL_TONES = [
  ...new Set([...COMMAND_TONES, ...NORMAL_CUES.flatMap((cue) => cueOf(cue)?.variations ?? [])]),
];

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

/**
 * The largest bounding-box area of the drawn bone segments over the clip's keyed frames: no
 * mannequin bone is keyed in every clip, so the frames keyed on any bone track.
 */
function size(move: Move): number {
  const frames = Object.values(clipOf(move).bones).flatMap((track) =>
    Object.values(track).flatMap((keys) => (keys ?? []).map(({ frame }) => frame)),
  );
  return Math.max(
    ...frames.map((frame) => {
      const span = drawnSpan(sample(clipOf(move), frame));
      return (span.right - span.left) * (span.highest - span.lowest);
    }),
  );
}

const EACH_SPECIAL = SPECIALS.map((move) => [move.id, move] as const);

describe('the mannequin: specials and normals', () => {
  it('finds its three specials, its A4 moves, its normals and the moves each special is set against', () => {
    expect(ids(SPECIALS)).toEqual(['fireball', 'special', 'super']);
    expect(A4_PRESS).toEqual(['lunge']);
    expect(NORMALS).toHaveLength(13);
    expect(Object.fromEntries(SPECIALS.map((move) => [move.id, ids(comparisonOf(move))]))).toEqual({
      fireball: ['heavy'],
      special: ['overhead'],
      super: ['fury-jab', 'light'],
    });
  });

  it.each(EACH_SPECIAL)('starts with an effect and a cue of its own: %s', (_, move) => {
    const start = targetsOf(move)['move-start'];
    expect(start?.effect?.startsWith(OWN)).toBe(true);
    expect(start?.cue?.startsWith(OWN)).toBe(true);
    expect(EFFECTS.map(({ id }) => id)).toContain(start?.effect);
    expect(CUES.map(({ id }) => id)).toContain(start?.cue);
  });

  it('keeps the flash and the cast where the fireball leaves the hand', () => {
    expect(mapping.moves.fireball?.['projectile-spawn']).toEqual({
      effect: 'mannequin/fireball-flash',
      cue: 'mannequin/fireball-cast',
    });
  });

  it.each(EACH_SPECIAL)(
    'hits with an effect and a cue of its own, not the plain hit: %s',
    (_, move) => {
      const { hit } = targetsOf(move);
      expect(hit?.effect?.startsWith(OWN)).toBe(true);
      expect(hit?.cue?.startsWith(OWN)).toBe(true);
      expect(PLAIN_HIT).toEqual({ effect: 'core/hit-spark', cue: 'hit' });
      expect(hit?.effect).not.toBe(PLAIN_HIT.effect);
      expect(hit?.cue).not.toBe(PLAIN_HIT.cue);
    },
  );

  it.each(EACH_SPECIAL)('maps no effect, cue or tone a normal has: %s', (_, move) => {
    for (const event of SPECIAL_EVENTS) {
      const target = targetsOf(move)[event];
      if (!target) continue;
      expect(NORMAL_EFFECTS, `${event} effect`).not.toContain(target.effect);
      expect(NORMAL_CUES, `${event} cue`).not.toContain(target.cue);
      for (const tone of cueOf(target.cue)?.variations ?? []) {
        expect(NORMAL_TONES, `${event} tone`).not.toContain(tone);
      }
    }
  });

  it('leaves the command tones and the hit thump to the normals', () => {
    expect([...NORMAL_TONES].sort()).toEqual([
      'command-high',
      'command-low',
      'command-mid',
      'hit-thump',
    ]);
  });

  it("shows no special's effect on any other move", () => {
    const special = SPECIALS.flatMap((move) =>
      Object.values(targetsOf(move)).map((target) => target?.effect),
    );
    for (const move of MOVES.filter((other) => !SPECIALS.includes(other))) {
      for (const effect of shownBy(move).effects) expect(special, move.id).not.toContain(effect);
    }
  });

  it.each(EACH_SPECIAL)(
    'starts bigger and longer-lived than any normal effect, twice the plain hit: %s',
    (_, move) => {
      const start = targetsOf(move)['move-start']?.effect;
      expect([...NORMAL_EFFECTS].sort()).toEqual(['core/command-flash', 'core/hit-spark']);
      for (const normal of NORMAL_EFFECTS) {
        expect(extent(normal), normal).toBeLessThan(extent(start));
        expect(lifetime(normal), normal).toBeLessThanOrEqual(lifetime(start));
      }
      expect(extent(PLAIN_HIT.effect)).toBe(120);
      expect(extent(start)).toBeGreaterThanOrEqual(2 * extent(PLAIN_HIT.effect));
      expect(lifetime(start)).toBeGreaterThanOrEqual(400);
    },
  );

  it.each(EACH_SPECIAL)(
    'holds a key pose longer than any grounded normal, at least 6 frames: %s',
    (_, move) => {
      expect(hold(move)).toBeGreaterThanOrEqual(6);
      for (const normal of GROUNDED) {
        expect(hold(normal), normal.id).toBeLessThan(hold(move));
      }
    },
  );

  it.each(EACH_SPECIAL)('strikes a bigger key pose than the moves on its button: %s', (_, move) => {
    for (const other of comparisonOf(move)) {
      expect(size(move), other.id).toBeGreaterThan(size(other));
    }
  });

  it('keeps the frame data and the strike pose: the finish starts on the first recovery frame', () => {
    expect(SPECIALS.map((move) => [move.id, clipOf(move).duration])).toEqual([
      ['super', 36],
      ['special', 29],
      ['fireball', 42],
    ]);
    for (const move of SPECIALS) {
      const lastActive = move.startup + move.active - 1;
      expect(bonesOn(move, lastActive), move.id).toBe(bonesOn(move, move.startup));
      expect(bonesOn(move, lastActive + 1), move.id).not.toBe(bonesOn(move, lastActive));
      expect(hold(move), move.id).toBe(10);
    }
  });
});
