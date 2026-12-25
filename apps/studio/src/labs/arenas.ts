// The arenas the Arena Lab and the Combat Sandbox can draw: the placeholder fixture (the
// default) and the church content package. Both have the default gameplay width and the same
// visual bounds, so a lab's session and camera do not depend on the choice.
import { parseArena, type Arena } from '@mortal-doctrine/arena';
import { PLACEHOLDER_ARENA } from '@mortal-doctrine/arena/testing';
import { CHURCH } from '@mortal-doctrine/arena-church';

export type LabArenaId = 'placeholder' | 'church';

export const LAB_ARENAS: Readonly<
  Record<LabArenaId, { readonly label: string; readonly arena: Arena; readonly manifest: string }>
> = {
  placeholder: {
    label: 'Placeholder',
    arena: parseArena(PLACEHOLDER_ARENA),
    manifest: '/fixtures/arena/manifest.json',
  },
  church: {
    label: 'Church',
    arena: CHURCH.arena,
    manifest: '/content/arena-church/manifest.json',
  },
};
export const LAB_ARENA_IDS = Object.keys(LAB_ARENAS) as LabArenaId[];
