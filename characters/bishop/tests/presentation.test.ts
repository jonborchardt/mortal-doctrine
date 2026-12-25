/// <reference types="node" />
// The Bishop's full definition through public entry points: it loads (also from JSON), its clip
// table covers every move, throw and match clip, every move's clip holds a key pose on each key
// frame of the move's data and on each hit, is animated between them, and starts in a pose of its
// own; his own effects, cues and purse art load, and the package's manifest covers the rig and
// the purse. Node only here, to read the package's own assets.
import { existsSync, readFileSync } from 'node:fs';
import { sample, type Clip } from '@mortal-doctrine/animation';
import { moveFrames, movePhase, type Move } from '@mortal-doctrine/combat';
import { checkCharacterTextures, clipCoverage, loadCharacter } from '@mortal-doctrine/match-view';
import { parseTextureManifest } from '@mortal-doctrine/renderer';
import { describe, expect, it } from 'vitest';
import { BISHOP } from '../src/index';

const LOADED = loadCharacter(BISHOP);
const { moves: MOVES } = LOADED.gameplay.combat;
const { clips: AUTHORED } = BISHOP.presentation;
const assetsUrl = new URL('../assets/', import.meta.url);
const manifestUrl = new URL('manifest.json', assetsUrl);

describe('the Bishop full definition', () => {
  it('loads, with the manifest URL derived from its id', () => {
    expect(LOADED.id).toBe('bishop');
    expect(LOADED.name).toBe('The Bishop');
    expect(LOADED.manifestUrl).toBe('/content/character-bishop/manifest.json');
  });

  it('loads to an equal value from a JSON round trip', () => {
    expect(loadCharacter(JSON.parse(JSON.stringify(BISHOP)))).toEqual(LOADED);
  });

  it('has a clip for each of the 27 moves, the 2 throw sequences and the 4 match clips', () => {
    expect(clipCoverage(MOVES, LOADED.clips)).toEqual([]);
    expect(MOVES).toHaveLength(27);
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
    // The table without its moves is still missing nothing else.
    expect(clipCoverage([], LOADED.clips)).toEqual([]);
  });
});

/**
 * A move's key frames, 0-based move frames as `movePhase` counts them, from its frame data only:
 * its first startup frame, its first active frame and, when it has recovery, its first recovery
 * frame.
 */
function keyFrames({ startup, active, recovery }: Move) {
  return [
    { frame: 0, phase: 'startup' },
    { frame: startup, phase: 'active' },
    ...(recovery > 0 ? [{ frame: startup + active, phase: 'recovery' }] : []),
  ];
}

describe('the Bishop key poses', () => {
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
    // Today one move has no recovery (it stays active until he lands): 26 x 3 + 2.
    expect(two).toHaveLength(1);
    expect(counts.reduce((sum, { keys }) => sum + keys, 0)).toBe(80);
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

describe('the Bishop move animation', () => {
  const clipOf = (id: string) => {
    const clip = LOADED.clips.moves.get(id);
    if (!clip) throw new Error(`no clip for ${id}`);
    return clip;
  };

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

  it('has two multi-hit moves, with five hit groups between them', () => {
    const multi = MOVES.filter((move) => hitFrames(move).length > 1);
    expect(multi.map(({ id }) => id).sort()).toEqual(['chain-swing', 'final-appeal']);
    expect(multi.map(hitFrames)).toEqual(
      expect.arrayContaining([
        [18, 22],
        [10, 15, 20],
      ]),
    );
  });

  it.each(MOVES.map((move) => [move.id, move] as const))(
    'has in-betweens and a startup that is not one held pose: %s',
    (id, move) => {
      const clip = clipOf(id);
      expect(keyed(clip).length, id).toBeGreaterThan(keyFrames(move).length);
      const poses = Array.from({ length: move.startup + 1 }, (_, frame) =>
        JSON.stringify(sample(clip, frame)),
      );
      let longest = 1;
      let run = 1;
      for (let frame = 1; frame < poses.length; frame++) {
        run = poses[frame] === poses[frame - 1] ? run + 1 : 1;
        longest = Math.max(longest, run);
      }
      expect(longest, `${id}: longest held run`).toBeLessThanOrEqual(Math.ceil(move.startup / 2));
    },
  );

  it('starts every move in a pose of its own, but for the one deliberate look-alike', () => {
    const firstPose = (id: string, frame = 0) => JSON.stringify(sample(clipOf(id), frame));
    const LOOK_ALIKE = ['collection', 'chain-swing'];
    for (const [index, a] of MOVES.entries()) {
      for (const b of MOVES.slice(index + 1)) {
        if (LOOK_ALIKE.includes(a.id) && LOOK_ALIKE.includes(b.id)) continue;
        expect(firstPose(a.id), `${a.id} / ${b.id}`).not.toBe(firstPose(b.id));
      }
    }
    for (let frame = 0; frame <= 7; frame++) {
      expect(firstPose('collection', frame), `frame ${frame}`).toBe(
        firstPose('chain-swing', frame),
      );
    }
    for (let frame = 8; frame <= 16; frame++) {
      expect(firstPose('collection', frame), `frame ${frame}`).not.toBe(
        firstPose('chain-swing', frame),
      );
    }
  });
});

describe('the Bishop assets', () => {
  const textures = parseTextureManifest(
    JSON.parse(readFileSync(manifestUrl, 'utf8')),
    manifestUrl.href,
  );

  it('has exactly one texture per rig attachment, and the purse', () => {
    const attachments = LOADED.rig.attachments.map(({ id }) => id);
    expect(attachments).toHaveLength(19);
    expect(Object.keys(textures).sort()).toEqual([...new Set(attachments), 'coin-purse'].sort());
    expect(() => checkCharacterTextures(LOADED, textures)).not.toThrow();
  });

  it('names only files that exist under assets/', () => {
    for (const url of Object.values(textures)) {
      expect(url.startsWith(assetsUrl.href), url).toBe(true);
      expect(existsSync(new URL(url)), url).toBe(true);
    }
  });

  it('draws the coin purse with its own texture, keyed without a prefix', () => {
    const { projectiles } = LOADED.presentation;
    expect(projectiles).toEqual({ collection: 'coin-purse' });
    expect(Object.hasOwn(textures, 'coin-purse')).toBe(true);
  });
});

describe('the Bishop presentation data', () => {
  it('loads with his own effects, cues, mapping and purse texture, also from JSON', () => {
    const fromJson = loadCharacter(JSON.parse(JSON.stringify(BISHOP)));
    for (const { presentation } of [LOADED, fromJson]) {
      expect(presentation.effects.length).toBeGreaterThan(0);
      expect(presentation.cues.length).toBeGreaterThan(0);
      expect(Object.keys(presentation.mapping.moves).length).toBeGreaterThan(0);
      expect(presentation.projectiles.collection).toBe('coin-purse');
      for (const { id } of [...presentation.effects, ...presentation.cues]) {
        expect(id.startsWith('bishop/'), id).toBe(true);
      }
    }
  });
});
