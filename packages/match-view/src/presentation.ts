// Per-owner routing: the options that make the effects renderable and the audio player show and
// play each fighter's own effects and cues, and the core ones for everything it does not map.
import type { CueDefinition } from '@mortal-doctrine/audio';
import type { EffectsRenderableOptions } from '@mortal-doctrine/effects';
import { ownPresentation, type LoadedCharacter } from './character';

type Characters = readonly [LoadedCharacter, LoadedCharacter];

/**
 * What the fighter an event belongs to maps it to: the `attacker` of a `hit` or `block`, the
 * `player` of a `move-start` or `projectile-spawn`. Nothing for any other event.
 */
function own(characters: Characters, event: { readonly type: string }) {
  const owner =
    event.type === 'hit' || event.type === 'block'
      ? 'attacker' in event && event.attacker
      : 'player' in event && event.player;
  if (owner !== 0 && owner !== 1) return {};
  const move = 'move' in event && typeof event.move === 'string' ? event.move : undefined;
  return ownPresentation(characters[owner], event.type, move);
}

/** The characters' own entries, one per id: the same character on both sides counts once. */
const merged = <T extends { readonly id: string }>(
  core: readonly T[],
  added: readonly T[],
): T[] => [...new Map([...core, ...added].map((entry) => [entry.id, entry])).values()];

/**
 * `createEffectsRenderable` options for a match of `characters` (player 0, player 1): `core`
 * plus both characters' effects, each event spawning its owner's effect when the owner maps one.
 */
export function matchEffects(
  core: EffectsRenderableOptions,
  characters: Characters,
): EffectsRenderableOptions {
  return {
    definitions: merged(
      core.definitions,
      characters.flatMap((character) => character.presentation.effects),
    ),
    mapping: core.mapping,
    select: (event) => own(characters, event).effect,
  };
}

/**
 * The `cues` and `select` of `createAudioPlayer` options for a match of `characters`: `core`
 * plus both characters' cues, each event playing its owner's cue when the owner maps one.
 */
export function matchCues(core: readonly CueDefinition[], characters: Characters) {
  return {
    cues: merged(
      core,
      characters.flatMap((character) => character.presentation.cues),
    ),
    select: (event: { readonly type: string }) => own(characters, event).cue,
  };
}
