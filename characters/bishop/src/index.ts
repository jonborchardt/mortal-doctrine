// The Bishop, the Christian fighter of M4 (docs/characters/bishop.md): his character definition.
// The package owns its data: commands (`commands.ts`), combat data (`moves.ts`), rig (`rig.ts`)
// and clips (`clips.ts`, M4.09, animated in M4.10), and his effects, cues and projectile art
// (`presentation.ts`, M4.10).
import type { FullCharacterDefinitionData } from '@mortal-doctrine/match-view';
import { CLIPS } from './clips';
import { COMMANDS } from './commands';
import { COMBAT } from './moves';
import { PRESENTATION } from './presentation';
import { RIG } from './rig';

/**
 * The Bishop's character definition (`loadCharacter` accepts it). Assets: `assets/`. The
 * movement parameters are the mannequin's, a first pass.
 */
export const BISHOP = {
  schemaVersion: 1,
  id: 'bishop',
  name: 'The Bishop',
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
