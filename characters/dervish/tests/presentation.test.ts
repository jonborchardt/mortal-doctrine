/// <reference types="node" />
// The Dervish's full definition through public entry points: it loads (also from JSON), its clip
// table covers every move, throw and match clip, every move's clip holds a key pose on each key
// frame of the move's data and on each hit, is animated between them, and starts in a pose of its
// own; his own effects and cues load, and the package's manifest covers the rig. Node only here,
// to read the package's own assets.
import { existsSync, readFileSync } from 'node:fs';
import { sample, type Clip } from '@mortal-doctrine/animation';
import { moveFrames, movePhase, type Move } from '@mortal-doctrine/combat';
import { checkCharacterTextures, clipCoverage, loadCharacter } from '@mortal-doctrine/match-view';
import { parseTextureManifest } from '@mortal-doctrine/renderer';
import { describe, expect, it } from 'vitest';
import { DERVISH } from '../src/index';

const LOADED = loadCharacter(DERVISH);
const { moves: MOVES } = LOADED.gameplay.combat;
const { clips: AUTHORED } = DERVISH.presentation;
const assetsUrl = new URL('../assets/', import.meta.url);
const manifestUrl = new URL('manifest.json', assetsUrl);

describe('the Dervish full definition', () => {
  it('loads, with the manifest URL derived from its id', () => {
    expect(LOADED.id).toBe('dervish');
    expect(LOADED.name).toBe('The Dervish');
    expect(LOADED.manifestUrl).toBe('/content/character-dervish/manifest.json');
  });

  it('loads to an equal value from a JSON round trip', () => {
    expect(loadCharacter(JSON.parse(JSON.stringify(DERVISH)))).toEqual(LOADED);
  });

  it('has a clip for each of the 26 moves, the 2 throw sequences and the 4 match clips', () => {
    expect(clipCoverage(MOVES, LOADED.clips)).toEqual([]);
    expect(MOVES).toHaveLength(26);
    expect(Object.keys(AUTHORED.moves).sort()).toEqual(MOVES.map(({ id }) => id).sort());
    expect(Object.keys(AUTHORED.throws).sort()).toEqual(
      MOVES.filter((move) => move.throw)
        .map(({ id }) => id)
        .sort(),
    );
    expect(Object.keys(AUTHORED.throws)).toHaveLength(2);
    for (const key of ['intro', 'win', 'timeOutLoss', 'ko'] as const) {
      expect(LOADED.clips[key]?.id, key).toBe(AUTHORED[key].id);
    }
    // The non-move clips alone have no gap.
    expect(clipCoverage([], LOADED.clips)).toEqual([]);
  });
});

/**
 * A move's key frames, 0-based move frames as `movePhase` counts them, from its frame data only:
 * its first startup frame (when it has startup), its first active frame and, when it has
 * recovery, its first recovery frame.
 */
function keyFrames({ startup, active, recovery }: Move) {
  return [
    ...(startup > 0 ? [{ frame: 0, phase: 'startup' }] : []),
    { frame: startup, phase: 'active' },
    ...(recovery > 0 ? [{ frame: startup + active, phase: 'recovery' }] : []),
  ];
}

describe('the Dervish key poses', () => {
  it.each(MOVES.map((move) => [move.id, move] as const))(
    'holds a key pose on each key frame of its data: %s',
    (id, move) => {
      const clip = LOADED.clips.moves.get(id);
      if (!clip) throw new Error(`no clip for ${id}`);
      const keys = keyFrames(move);
      const rotations = Object.entries(clip.bones).flatMap(([bone, { rotation }]) =>
        rotation ? [[bone, rotation] as const] : [],
      );
      // Every bone the pose turns: the whole body, not one channel.
      expect(rotations.length).toBeGreaterThan(15);
      for (const { frame, phase } of keys) {
        expect(frame, `${id} ${phase}`).toBeLessThan(moveFrames(move));
        expect(movePhase(move, frame), `${id} frame ${frame}`).toBe(phase);
        for (const [bone, rotation] of rotations) {
          expect(
            rotation.some((key) => key.frame === frame),
            `${id}: ${bone} has a key on frame ${frame}`,
          ).toBe(true);
        }
      }
      // Consecutive key poses differ: each key frame shows a pose of its own.
      const poses = keys.map(({ frame }) => sample(clip, frame));
      poses.slice(1).forEach((pose, index) => {
        expect(pose, `${id} key poses ${index} and ${index + 1}`).not.toEqual(poses[index]);
      });
    },
  );

  it('gives two key frames to exactly the moves without recovery, three to the others', () => {
    const counts = MOVES.map((move) => ({ move, keys: keyFrames(move).length }));
    for (const { move, keys } of counts) {
      expect(keys, move.id).toBe(move.recovery === 0 ? 2 : 3);
    }
    const two = counts.filter(({ keys }) => keys === 2);
    // Today one move has no recovery (it stays active until he lands): 25 x 3 + 2.
    expect(two).toHaveLength(1);
    expect(counts.reduce((sum, { keys }) => sum + keys, 0)).toBe(77);
  });
});

/** The first frame of each hit group of `move`, in order, from its hitboxes alone. */
function hitFrames({ hitboxes }: Move) {
  const first = new Map<number, number>();
  for (const { from, boxes } of hitboxes) {
    for (const { group } of boxes) first.set(group, Math.min(first.get(group) ?? from, from));
  }
  return [...first.values()].sort((a, b) => a - b);
}

/** The frames of `clip` that hold a key of the torso's rotation: every key pose turns it. */
const keyed = (clip: Clip) => (clip.bones.torso?.rotation ?? []).map(({ frame }) => frame);

describe('the Dervish move animation', () => {
  const clipOf = (id: string) => {
    const clip = LOADED.clips.moves.get(id);
    if (!clip) throw new Error(`no clip for ${id}`);
    return clip;
  };
  /** The bones of the pose on `frame`: what he does, without the face he wears. */
  const bonesOn = (id: string, frame = 0) => JSON.stringify(sample(clipOf(id), frame).bones);
  const shownOn = (id: string, frame = 0) => JSON.stringify(sample(clipOf(id), frame));

  it.each(MOVES.map((move) => [move.id, move] as const))(
    'is as long as its move, with keys on its key frames and the first frame of each hit: %s',
    (id, move) => {
      const clip = clipOf(id);
      expect(clip.duration, id).toBe(moveFrames(move));
      const frames = keyed(clip);
      for (const { frame } of keyFrames(move)) expect(frames, `${id} ${frame}`).toContain(frame);
      const hits = hitFrames(move);
      if (hits.length > 1) for (const frame of hits) expect(frames, `${id} hit`).toContain(frame);
    },
  );

  it('has four multi-hit moves, with twelve hit groups between them', () => {
    const multi = MOVES.filter((move) => hitFrames(move).length > 1);
    expect(Object.fromEntries(multi.map((move) => [move.id, hitFrames(move)]))).toEqual({
      'grand-finale': [10, 13, 16, 19, 22],
      'trance-reel': [11, 15, 19],
      reel: [13, 18],
      'trance-spin': [8, 11],
    });
    // Each later hit shows a pose of its own: it differs from the hit before it.
    for (const move of multi) {
      const poses = hitFrames(move).map((frame) => bonesOn(move.id, frame));
      poses.slice(1).forEach((pose, index) => {
        expect(pose, `${move.id} hits ${index} and ${index + 1}`).not.toBe(poses[index]);
      });
    }
  });

  it.each(MOVES.map((move) => [move.id, move] as const))(
    'has in-betweens and a startup that is not one held pose: %s',
    (id, move) => {
      expect(keyed(clipOf(id)).length, id).toBeGreaterThan(keyFrames(move).length);
      // The longest run of startup frames that show the same bones.
      let longest = 1;
      let run = 1;
      for (let frame = 1; frame < move.startup; frame++) {
        run = bonesOn(id, frame) === bonesOn(id, frame - 1) ? run + 1 : 1;
        longest = Math.max(longest, run);
      }
      expect(longest, `${id}: longest held run`).toBeLessThanOrEqual(move.startup / 2);
    },
  );

  const TURNS = ['over-turn', 'under-turn', 'trance-over-turn', 'trance-under-turn'];
  const TRANCE_PAIRS: ReadonlyArray<readonly [string, string]> = [
    ['spin', 'trance-spin'],
    ['reel', 'trance-reel'],
    ['over-turn', 'trance-over-turn'],
    ['under-turn', 'trance-under-turn'],
  ];

  it('starts every move in a pose of its own, but for the recorded look-alikes', () => {
    const recorded = (a: string, b: string) =>
      (TURNS.includes(a) && TURNS.includes(b)) ||
      TRANCE_PAIRS.some((pair) => pair.includes(a) && pair.includes(b));
    for (const [index, a] of MOVES.entries()) {
      for (const b of MOVES.slice(index + 1)) {
        if (recorded(a.id, b.id)) expect(bonesOn(a.id), `${a.id} / ${b.id}`).toBe(bonesOn(b.id));
        else expect(bonesOn(a.id), `${a.id} / ${b.id}`).not.toBe(bonesOn(b.id));
      }
    }
  });

  it('shares the turn for frames 0 to 6, as one motion, and parts by frame 10', () => {
    for (let frame = 0; frame <= 6; frame++) {
      for (const id of TURNS) {
        expect(bonesOn(id, frame), `${id} frame ${frame}`).toBe(bonesOn('over-turn', frame));
      }
      // A motion, not a held pose: every shared frame differs from the one before it.
      if (frame > 0) expect(bonesOn('over-turn', frame)).not.toBe(bonesOn('over-turn', frame - 1));
    }
    for (const frame of [7, 10]) {
      for (const [over, under] of [
        ['over-turn', 'under-turn'],
        ['trance-over-turn', 'trance-under-turn'],
      ] as const) {
        expect(bonesOn(over, frame), `${over} frame ${frame}`).not.toBe(bonesOn(under, frame));
      }
    }
  });

  it.each(TRANCE_PAIRS)('tells %s from %s by the face alone on frame 0', (plain, trance) => {
    expect(bonesOn(trance)).toBe(bonesOn(plain));
    expect(shownOn(trance)).not.toBe(shownOn(plain));
  });
});

describe('the Dervish assets', () => {
  const textures = parseTextureManifest(
    JSON.parse(readFileSync(manifestUrl, 'utf8')),
    manifestUrl.href,
  );

  it('has exactly one texture per rig attachment', () => {
    const attachments = LOADED.rig.attachments.map(({ id }) => id);
    expect(attachments).toHaveLength(19);
    expect(Object.keys(textures).sort()).toEqual([...new Set(attachments)].sort());
    expect(() => checkCharacterTextures(LOADED, textures)).not.toThrow();
  });

  it('names only files that exist under assets/', () => {
    for (const url of Object.values(textures)) {
      expect(url.startsWith(assetsUrl.href), url).toBe(true);
      expect(existsSync(new URL(url)), url).toBe(true);
    }
  });

  it('has no projectile: no move throws one', () => {
    expect(LOADED.presentation.projectiles).toEqual({});
    expect(MOVES.filter((move) => move.projectile)).toEqual([]);
  });
});

describe('the Dervish presentation data', () => {
  it('loads with his own effects, cues and mapping, also from JSON', () => {
    const fromJson = loadCharacter(JSON.parse(JSON.stringify(DERVISH)));
    for (const { presentation } of [LOADED, fromJson]) {
      expect(presentation.effects.length).toBeGreaterThan(0);
      expect(presentation.cues.length).toBeGreaterThan(0);
      expect(Object.keys(presentation.mapping.moves).length).toBeGreaterThan(0);
      expect(presentation.projectiles).toEqual({});
      for (const { id } of [...presentation.effects, ...presentation.cues]) {
        expect(id.startsWith('dervish/'), id).toBe(true);
      }
    }
  });

  it('marks a building move on the one event that is its gain, and never `reel`', () => {
    const { moves } = LOADED.presentation.mapping;
    const BUILD = 'dervish/whirl-build';
    expect(moves.spin?.['move-start']?.effect).toBe(BUILD);
    expect(moves['low-spin']?.['move-start']?.effect).toBe(BUILD);
    expect(moves['air-spin']?.hit?.effect).toBe(BUILD);
    expect(moves.updraft?.hit?.effect).toBe(BUILD);
    const marked = Object.entries(moves).filter(([, targets]) =>
      Object.values(targets).some((target) => target?.effect === BUILD),
    );
    expect(marked.map(([id]) => id).sort()).toEqual(['air-spin', 'low-spin', 'spin', 'updraft']);
    // A block never shows it.
    for (const targets of Object.values(moves)) expect(targets.block).toBeUndefined();
    const SPEND = 'dervish/whirl-spend';
    expect(moves['over-turn']?.['move-start']?.effect).toBe(SPEND);
    expect(moves['under-turn']?.['move-start']?.effect).toBe(SPEND);
  });
});
