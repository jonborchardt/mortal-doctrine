// Type-level: a `ClipTable` must carry every stun and neutral clip. Vitest does not typecheck;
// the package's `tsc` (`pnpm typecheck`) does, and fails on an unused `@ts-expect-error` if an
// entry stops being required.
import { defineClip, loadClip } from '@mortal-doctrine/animation';
import { expect, it } from 'vitest';
import type { ClipTable } from '../src/index';

const CLIP = loadClip(defineClip('any', 1, {}));
const STANCES = { standing: CLIP, crouching: CLIP };
const STUNS = {
  hitstun: STANCES,
  blockstun: STANCES,
  airStun: CLIP,
  landing: CLIP,
  falling: CLIP,
  down: CLIP,
  wakeup: CLIP,
  thrown: CLIP,
};
const NEUTRAL = { idle: CLIP, walk: CLIP, crouch: CLIP, air: CLIP };
const moves = new Map<string, typeof CLIP>();
const throws = new Map<string, typeof CLIP>();

const complete: ClipTable = { moves, throws, ...STUNS, ...NEUTRAL };

const noCrouchingHitstun: ClipTable = {
  moves,
  throws,
  ...STUNS,
  ...NEUTRAL,
  // @ts-expect-error a clip table needs the crouching hitstun clip
  hitstun: { standing: CLIP },
};

// @ts-expect-error a clip table needs the wake-up clip
const noWakeUp: ClipTable = { moves, throws, ...NEUTRAL, ...STUNS, wakeup: undefined };

// @ts-expect-error a clip table needs the thrown clip
const noThrown: ClipTable = { moves, throws, ...NEUTRAL, ...STUNS, thrown: undefined };

// @ts-expect-error a clip table needs the throw sequence clips
const noThrows: ClipTable = { moves, ...NEUTRAL, ...STUNS };

// @ts-expect-error a clip table needs the walk clip
const noWalk: ClipTable = { moves, throws, ...STUNS, idle: CLIP, crouch: CLIP, air: CLIP };

it('accepts a clip table with every stun and neutral clip', () => {
  expect([complete, noCrouchingHitstun, noWakeUp, noThrown, noThrows, noWalk]).toHaveLength(6);
});
