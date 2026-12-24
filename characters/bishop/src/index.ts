// The Bishop, the Christian fighter of M4 (docs/characters/bishop.md): the gameplay part of his
// character definition. Rig, art and clips (`presentation`) come with M4.09 and M4.10.
import type { CharacterDefinitionData } from '@mortal-doctrine/simulation';
import { COMMANDS } from './commands';
import { COMBAT } from './moves';

/**
 * The Bishop's character definition, gameplay only: `parseCharacterDefinition` accepts it;
 * `loadCharacter` (match-view) does not until it has a `presentation`. The movement parameters
 * are the mannequin's, a first pass.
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
} satisfies CharacterDefinitionData;
