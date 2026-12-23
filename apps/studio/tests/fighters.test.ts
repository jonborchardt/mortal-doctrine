// The labs' fighters come from the mannequin character package (ticket 0546): the sessions they
// build start where the placeholder fixture's did, and the Integration Lab's recordings name the
// characters.
import {
  PLAYGROUND_SESSION_OPTIONS,
  SEED,
  SESSION_OPTIONS,
} from '@mortal-doctrine/match-view/testing';
import { deserializeReplay, serializeReplay } from '@mortal-doctrine/replay';
import { createInitialState, serializeState } from '@mortal-doctrine/simulation';
import { expect, it } from 'vitest';
import { CHARACTERS, PLAYGROUND_SESSION, SESSION } from '../src/labs/fighters';
import { createSession, scriptedInputs } from '../src/labs/integration/session';

it('builds both fighters from the mannequin package', () => {
  expect(CHARACTERS[0]).toBe(CHARACTERS[1]);
  expect(CHARACTERS[0].manifestUrl).toBe('/content/character-mannequin/manifest.json');
});

it('starts the Integration Lab and the sandbox where the placeholder sessions started', () => {
  // The mannequin is the placeholder fixture plus its `fury-jab` (ticket 0547): with that move
  // list on both sides, the sessions start from the same state.
  const moves = SESSION.combat[0].moves;
  const fixtureIds = SESSION_OPTIONS.combat[0].moves.map(({ id }) => id);
  expect(moves.map(({ id }) => id).filter((id) => !fixtureIds.includes(id))).toEqual(['fury-jab']);
  // The other 17 are the fixture's, unchanged and in order.
  expect(moves.filter(({ id }) => id !== 'fury-jab')).toEqual(SESSION_OPTIONS.combat[0].moves);
  const withMoves = (options: typeof SESSION_OPTIONS | typeof PLAYGROUND_SESSION_OPTIONS) => ({
    ...options,
    combat: [
      { ...options.combat[0], moves },
      { ...options.combat[1], moves },
    ] as const,
  });
  const initial = (options: Parameters<typeof createInitialState>[0]) =>
    serializeState(createInitialState(options));
  expect(initial(SESSION)).toBe(initial(withMoves(SESSION_OPTIONS)));
  expect(initial(PLAYGROUND_SESSION)).toBe(initial(withMoves(PLAYGROUND_SESSION_OPTIONS)));
});

it("records the characters' ids in the Integration Lab's replays", () => {
  const session = createSession(scriptedInputs(SEED));
  session.record();
  for (let frame = 0; frame < 120; frame++) session.step();
  session.stop();
  const { replay } = session;
  if (!replay) throw new Error('the session kept no recording');
  expect(replay.characters).toEqual(['mannequin', 'mannequin']);
  expect(deserializeReplay(serializeReplay(replay)).characters).toEqual(['mannequin', 'mannequin']);
});
