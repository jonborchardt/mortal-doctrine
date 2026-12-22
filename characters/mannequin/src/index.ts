// The Mannequin: the placeholder fighter as the first character package. Its definition is the
// match-view fixture `MANNEQUIN_CHARACTER` itself, re-exported (one copy of the data, M3.05):
// the engine tests and the placeholder match still build on that fixture until M3.06.
// This `./testing` import is the mannequin-only exception in docs/testing.md (Fixtures).
import { MANNEQUIN_CHARACTER } from '@mortal-doctrine/match-view/testing';

/** The mannequin's character definition (`loadCharacter` accepts it). Assets: `assets/`. */
export const MANNEQUIN = MANNEQUIN_CHARACTER;
