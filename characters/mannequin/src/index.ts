// The Mannequin: the placeholder fighter as the first character package. Its definition is the
// match-view fixture `MANNEQUIN_CHARACTER` (one copy of the data, M3.05; moving it here is ticket
// #560) extended by one conditional move, the only data `src/` holds (M3.07).
// This `./testing` import is the mannequin-only exception in docs/testing.md (Fixtures).
import type { FullCharacterDefinitionData } from '@mortal-doctrine/match-view';
import { MANNEQUIN_CHARACTER } from '@mortal-doctrine/match-view/testing';

const { gameplay, presentation } = MANNEQUIN_CHARACTER;
const light = gameplay.combat.moves.find((move) => move.id === 'light');
const lightClip = presentation.clips.moves.light;
if (!light || !lightClip) throw new Error('MANNEQUIN_CHARACTER has no "light" move or clip');

/**
 * Standing `punch` (A1) while the `stance` mode is `fury` (90 ticks after the overhead starts):
 * the light's frame data, hitbox and clip (3 / 2 / 6), without its cancels. On move frames 4..7
 * it cancels into the `heavy` (A3), hit or not, but only while the `marked` flag is set. Directly
 * before the light: in fury A1 starts it instead; otherwise the light, as before.
 */
const FURY_JAB = {
  id: 'fury-jab',
  command: light.command,
  stance: light.stance,
  startup: light.startup,
  active: light.active,
  recovery: light.recovery,
  hitboxes: light.hitboxes,
  hurtboxes: light.hurtboxes,
  requires: [{ kind: 'mode', state: 'stance', value: 'fury' }],
  cancels: [
    {
      into: 'heavy',
      from: 4,
      to: 7,
      on: 'always',
      requires: [{ kind: 'counter', state: 'marked', compare: 'eq', value: 1 }],
    },
  ],
} as const;

/**
 * The mannequin's character definition (`loadCharacter` accepts it): `MANNEQUIN_CHARACTER` with
 * the `fury-jab` directly before the `light`. Assets: `assets/`.
 */
export const MANNEQUIN = {
  ...MANNEQUIN_CHARACTER,
  gameplay: {
    ...gameplay,
    combat: {
      ...gameplay.combat,
      moves: gameplay.combat.moves.flatMap((move) => (move === light ? [FURY_JAB, move] : [move])),
    },
  },
  presentation: {
    ...presentation,
    clips: {
      ...presentation.clips,
      moves: { ...presentation.clips.moves, 'fury-jab': lightClip },
    },
  },
} satisfies FullCharacterDefinitionData;
