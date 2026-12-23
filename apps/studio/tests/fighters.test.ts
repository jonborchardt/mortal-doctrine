// The labs' fighters come from the mannequin character package (ticket 0546): their sessions are
// built from it, and the Integration Lab's recordings name the characters.
import { MANNEQUIN } from '@mortal-doctrine/character-mannequin';
import { SEED } from '@mortal-doctrine/match-view/testing';
import { deserializeReplay, serializeReplay } from '@mortal-doctrine/replay';
import { createInitialState } from '@mortal-doctrine/simulation';
import { expect, it } from 'vitest';
import { CHARACTERS, PLAYGROUND_SESSION, SESSION } from '../src/labs/fighters';
import { createSession, scriptedInputs } from '../src/labs/integration/session';

it('builds both fighters from the mannequin package', () => {
  expect(CHARACTERS[0]).toBe(CHARACTERS[1]);
  expect(CHARACTERS[0].manifestUrl).toBe('/content/character-mannequin/manifest.json');
});

it('builds the Integration Lab session and the sandbox playground from the mannequin', () => {
  const { gameplay } = CHARACTERS[0];
  expect(SESSION).toEqual({
    seed: SEED,
    commands: gameplay.commands,
    movement: [gameplay.movement, gameplay.movement],
    combat: [gameplay.combat, gameplay.combat],
  });
  // The package's eighteen moves, in its order.
  const ids = MANNEQUIN.gameplay.combat.moves.map(({ id }) => id);
  expect(ids).toHaveLength(18);
  expect(SESSION.combat[0].moves.map(({ id }) => id)).toEqual(ids);
  // The playground: the same session with free-play rules on both fighters.
  const playground = { ...gameplay.combat, refillOnComboEnd: true, airBlock: true };
  expect(PLAYGROUND_SESSION).toEqual({ ...SESSION, combat: [playground, playground] });
  expect(() => createInitialState(PLAYGROUND_SESSION)).not.toThrow();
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
