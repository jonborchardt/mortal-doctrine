// The Mannequin: the placeholder fighter as the first character package. The package owns its
// data: commands (`commands.ts`), combat data (`moves.ts`), rig (`rig.ts`), clips (`clips.ts`) and
// its own effects, cues and projectile art (`presentation.ts`).
import type { FullCharacterDefinitionData } from '@mortal-doctrine/match-view';
import { CLIPS } from './clips';
import { COMMANDS } from './commands';
import { COMBAT } from './moves';
import { PRESENTATION } from './presentation';
import { RIG } from './rig';

/** The mannequin's character definition (`loadCharacter` accepts it). Assets: `assets/`. */
export const MANNEQUIN = {
  schemaVersion: 1,
  id: 'mannequin',
  name: 'Mannequin',
  gameplay: {
    combat: COMBAT,
    commands: COMMANDS,
    movement: {
      walkForwardSpeed: 400,
      walkBackSpeed: 400,
      walkAcceleration: 400,
      groundFriction: 400,
      jumpVelocity: 1950,
      jumpForwardSpeed: 500,
      jumpBackSpeed: 500,
      gravity: 100,
      pushboxes: {
        standing: { width: 6000, height: 12000 },
        crouching: { width: 6000, height: 7000 },
        airborne: { width: 4000, height: 8000 },
      },
    },
  },
  presentation: { rig: RIG, clips: CLIPS, ...PRESENTATION },
} satisfies FullCharacterDefinitionData;
