# Development

Commands are listed in the [README](../README.md#commands). This page covers workflows.

## Dev servers

- `pnpm dev` starts both apps in parallel; `pnpm dev:game` / `pnpm dev:studio` start one.
- Default ports: game 5173, Studio 5174. Both use `strictPort`: if the port is taken, Vite exits
  with an error instead of silently moving. Override per run:
  `pnpm dev:game --port 6100` (arguments pass through to Vite).
- Stop with Ctrl+C in the terminal that started them.
- **Windows note.** The root dev scripts run through `scripts/dev.ts`, which ends the whole `pnpm`
  process tree on Windows when the `pnpm` run is killed (Task Manager, `taskkill`, a job runner).
  It does not cover an app's own `pnpm dev` or a kill of the launcher process alone.
- `pnpm test:e2e` never reuses a running dev server; it starts and stops its own on free ports.
  Orch's checks never run `pnpm dev`, and agents doing browser verification use Playwright specs
  rather than background dev servers.

## Content art

A content package's (character's or arena's) textures are rasterized from SVG sources in the
package itself. After editing a source, regenerate the PNGs and commit them with it:

```sh
pnpm exec playwright install chromium   # once
node scripts/content-art.ts <package folder>   # e.g. characters/mannequin
```

The package keeps its sources in `art/`, beside `assets/` (which `contentAssets` serves, so the
sources never ship):

```text
<package>/
  art/
    parts.json       the part list: one entry per texture id of assets/manifest.json
    *.svg            the sources, each with integer pixel width and height on <svg>
  assets/
    manifest.json    texture id -> PNG path under assets/
    textures/...     the committed PNGs
```

`art/parts.json` maps each manifest texture id to its SVG file in `art/`; `"flip": true` draws the
source mirrored top to bottom (the mannequin's left arm is its right arm's source flipped). A
texture committed by hand, with no source, is declared with `"source": null`; the script neither
writes nor checks it (the mannequin's `body-robe`):

```json
{
  "upper-arm-right-plain": { "source": "upper-arm.svg" },
  "upper-arm-left-plain": { "source": "upper-arm.svg", "flip": true },
  "body-robe": { "source": null }
}
```

The script writes each PNG at `assets/<path>` for the path the manifest gives the texture id,
rendered by Chromium at device scale 1 on a transparent background. Before it starts the browser
it checks the package and stops, writing nothing, on a manifest texture with no part-list entry or
a part-list entry whose SVG does not exist (missing source), on a part-list id not in the
manifest or an SVG in `art/` no entry uses (unlisted source), on a part-list entry whose `source`
is not a file name or `null`, on a missing `assets/manifest.json` or `art/parts.json`, and on
invalid JSON in either (`Invalid JSON in <path>: <message>`); each error names the texture id or
file. It creates any missing output folder before writing a PNG.
`scripts/content-art.test.ts` checks each committed mannequin PNG has the size its source
declares. No build or CI step runs the script: both apps serve the package's files at
`/content/character-<id>/` or `/content/arena-<id>/` (M3.06). The Studio skeleton fixture
(`apps/studio/public/fixtures/skeleton`) keeps its own `body-plain`, `body-robe`, `face-*` and
`staff` PNGs for the Skeleton Lab's rig fixtures; the script does not write them. Chromium's
antialiasing differs between machines, so a re-run elsewhere can change bytes without changing
the art; commit regenerated PNGs only with a source change.

## Known technical debt

None recorded.

## orch verification: local fast checks, tests in CI

`factory.json` sets `verification.authority` to `"ci"`. `orch verify` runs only the fast checks
locally, in this order: `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm lint`,
`pnpm typecheck`, `pnpm check:boundaries`, `pnpm build`. For orch jobs, `pnpm test` and
`pnpm test:e2e` run only in GitHub CI (`.github/workflows/ci.yml`) on the job's draft pull
request: CI must pass for the exact commit before review and approval, and again after approval.
A test failure there is a CI repair of the job. The bug regression gate below still runs locally.
A base branch without required checks cannot be used under `ci` authority: jobs based on it stop
at `needs-human` (`unconfirmed`).

## Bug fixes and the regression gate

orch's regression gate applies to jobs of `bug` tickets. orch, not the agent, picks the job's
added or modified test files and runs `node scripts/regression.ts <files>` (`factory.json`,
`verification.regression`) twice: first with the job's non-test changes reverted to the merge
base, where it must fail, then at HEAD, where it must pass. A job that changes only `*.md` files
is exempt.

`scripts/regression.ts` runs `*.test.ts` / `*.test.tsx` files with `vitest run` and
`e2e/**/*.spec.ts` files with `playwright test`, each runner once; other files under `tests/` or
`e2e/` (helpers, fixtures, benches) are skipped. It exits non-zero when no file was runnable or a
runner failed. It is a policy script: a change to it is reviewed like a change to `factory.json`.

Intermittent tests. A defect that cannot fail deterministically (flaky, load-dependent,
environmental) is not evidenced statistically. The job escalates through `needs-human`, and a
person, never an agent, decides whether to run `orch ticket edit <key> --type chore`; there is no
waiver flag. A red obtained by rerunning a test until it fails is never evidence. Where a
deterministic cause can be forced in a test (a fixed seed, a scripted frame sequence, a stubbed
clock), the ticket stays a bug and gets that test.

## Adding a workspace package

Create a package only for meaningful isolation (a subsystem with its own responsibility, public
API and tests) — not for every module, and never empty "for later". Use the
`create-subsystem` skill; `packages/simulation` is the reference.

```text
packages/<name>/
  package.json     name @mortal-doctrine/<name>, "mortalDoctrine": { "layer": ... },
                   "exports", scripts typecheck/test, every directly imported dependency
  tsconfig.json    extends ../../tsconfig.base.json; layer-appropriate "lib"
  README.md        responsibility, non-goals, permitted dependencies, usage example
  src/index.ts     the public API (only what consumers need)
  src/testing.ts   optional public fixtures, exported as "./testing"
  tests/           *.test.ts (and *.bench.ts) importing through ../src/index or ../src/testing
```

Then `pnpm install`, and run `pnpm check`. Root configs pick up the new package automatically
(Vitest, ESLint, typecheck, boundaries) — no root edits needed. Determinism lint and the DOM-free
`tsconfig` check apply from the declared layer (`foundation`, `simulation`, `animation`); see
[architecture.md](architecture.md#layers--implemented-enforced).

## Adding a Studio lab

Use the `create-studio-lab` skill. In short:

1. Create `apps/studio/src/labs/<id>/lab.ts`:

   ```ts
   import { lazy } from 'react';
   import type { LabDefinition } from '../../lab-registry';

   export const lab: LabDefinition = {
     id: 'movement',
     name: 'Movement Lab',
     description: 'One sentence on what it lets you observe.',
     route: '/labs/movement',
     category: 'Simulation',
     component: lazy(() => import('./MovementLab').then((m) => ({ default: m.MovementLab }))),
   };
   ```

2. Implement the component next to it. It must:
   - call production packages only (add them to `apps/studio/package.json`);
   - start from a deterministic fixture with no manual setup, and offer Reset to it;
   - own its controls and state, and tear down every renderer, listener and timer on unmount
     (React StrictMode double-mounts in dev, which exposes leaks);
   - expose observable values with semantic roles or `data-testid` for Playwright.
3. Add `e2e/studio-<id>.spec.ts` (the `studio` Playwright project matches `studio*.spec.ts`) that
   loads `/labs/<id>` directly.

No central file needs editing: the folder is discovered, and it replaces any "planned" entry with
the same id in `labs/index.ts`.

## Adding a character

A character is authored by hand: schema-validated data files in its package, reviewed live in
the Studio labs. There is no in-lab editor and no scaffold generator. Three packages exist.
[`characters/mannequin`](../characters/mannequin/README.md) is the complete one; every step
below names what it does. [`characters/bishop`](../characters/bishop/README.md) has his gameplay
(M4.08) and his rig, part art and blocked-in clips (M4.09), and went through every step.
[`characters/dervish`](../characters/dervish/README.md) did the same: his gameplay first
(M4.11; see the note after step 2), then his rig, part art and blocked-in clips (M4.12).

1. **Create the package** `characters/<id>/` (`pnpm-workspace.yaml` already includes
   `characters/*`), with the mannequin's layout:

   ```text
   characters/<id>/
     package.json     name @mortal-doctrine/character-<id>, "mortalDoctrine": { "layer": "content" },
                      "exports": { ".": "./src/index.ts" }, scripts typecheck/test,
                      dependencies: the engine packages src/ imports
     tsconfig.json    extends ../../tsconfig.base.json
     README.md
     src/index.ts     the character definition (the mannequin splits its data into
                      commands.ts, moves.ts, rig.ts and clips.ts beside it)
     tests/           *.test.ts
     art/             parts.json and the SVG sources of the textures
     assets/          manifest.json and textures/
   ```

   Then `pnpm install`. A character depends on public engine entry points only, never on another
   character or an arena (`pnpm check:boundaries`). `characters/mannequin` shows the
   layout: all of its data is in its own `src/`, and `src/` imports no `./testing` entry
   ([testing.md](testing.md#fixtures)). A fighter writes its own rig, clips and moves.

2. **Write the definition** in `src/index.ts`: one exported constant of plain data,
   `satisfies FullCharacterDefinitionData` (`@mortal-doctrine/match-view`), with
   `schemaVersion: 1`, `id`, `name`, `gameplay: { combat, commands, movement }` and
   `presentation: { rig, clips }`. The format is in
   [content-conventions.md](content-conventions.md#character-definition); the fields and the
   loader's checks are in the [simulation](../packages/simulation/README.md) and
   [match-view](../packages/match-view/README.md) READMEs ("Character definition"). The
   mannequin exports `MANNEQUIN`. Its data lives in these files:

   | Data                                | Where                                                |
   | ----------------------------------- | ---------------------------------------------------- |
   | Rig (bones, drawn limbs, anchors)   | `RIG` in `characters/mannequin/src/rig.ts`           |
   | Clips                               | `CLIPS` in `characters/mannequin/src/clips.ts`       |
   | Moves, resources, state, hurtboxes  | `COMBAT` in `characters/mannequin/src/moves.ts`      |
   | Commands                            | `COMMANDS` in `characters/mannequin/src/commands.ts` |
   | Composition and movement parameters | `MANNEQUIN` in `characters/mannequin/src/index.ts`   |

   The package is the one home of the mannequin's data: an edit there changes what the game and
   the labs play and the package's own tests, and no engine test. The engine's test fixtures
   (`packages/*/src/testing.ts`) are separate data.

   **Gameplay first.** A fighter's gameplay can be built and tested before its art: leave
   `presentation` out and declare the constant `satisfies CharacterDefinitionData`
   (`@mortal-doctrine/simulation`).
   `parseCharacterDefinition` accepts it and its tests run headless through `step`;
   `loadCharacter` rejects it, so it cannot be registered in the Studio, the game or the Combat
   Sandbox (step 4) until the rig and clips exist. Its tests may not import another character
   (`pnpm check:boundaries`): a test that plays two characters against each other lives in an
   app, as `apps/studio/tests/bishop-vs-mannequin.test.ts` and
   `apps/studio/tests/dervish-vs-mannequin.test.ts` do. The Bishop and the Dervish against each
   other under the game's own session (whole matches, soak, mirror, plans, counterplay) are
   `apps/studio/tests/m4-*.test.ts` (M4.16); the owner's playtest is
   [playtest-m4.md](playtest-m4.md).

3. **Add the assets**: `assets/manifest.json` (`schemaVersion: 1`, `textures` mapping each rig
   attachment id to a file under `assets/`, as `characters/mannequin/assets/manifest.json` does)
   and the texture files ([content-conventions.md](content-conventions.md#asset-manifests)). Put
   the textures' SVG sources and `parts.json` in `art/` and write the PNGs with
   `node scripts/content-art.ts characters/<id>` ([Content art](#content-art)). The
   manifest URL is not authored: the loader derives `/content/character-<id>/manifest.json` from
   `id` (ADR 0008). `checkCharacterTextures` (`@mortal-doctrine/match-view`) checks that every
   rig attachment has a texture, and that every projectile texture the definition names
   (`presentation.projectiles`) is in the manifest; `mountMatchStage` runs it for each fighter,
   and `characters/mannequin/tests/mannequin.test.ts` runs it against the files. A character's
   own effects, cues and their mapping are optional definition data
   ([content-conventions.md](content-conventions.md#character-definition)); the mannequin's are
   in `characters/mannequin/src/presentation.ts`.

4. **Register it in the Studio**, in three places:
   - `apps/studio/package.json`: the dependency `"@mortal-doctrine/character-<id>": "workspace:*"`
     (then `pnpm install`);
   - `apps/studio/vite.config.ts`: a `contentAssets` plugin entry for `character-<id>` like the
     one for `character-mannequin`, which serves `assets/` at `/content/character-<id>/`
     (`scripts/content-assets.ts`);
   - `apps/studio/src/labs/character/review.ts`: an entry in `CHARACTER_PACKAGES` with `id`,
     `name` and a `load` that imports the package with a string literal, as the mannequin's does.

   The Character Lab then lists it under "Character", and the Animation Lab under "Rig" as
   `character-<id>`. To put it in the game or the playable labs, `loadCharacter` it and pass the
   loaded value per player to `mountMatchStage` (`characters`), `sessionOptions` and `poseFor`
   (`apps/game/src/match.ts` with `apps/game/vite.config.ts` and `apps/game/package.json`;
   `apps/studio/src/labs/fighters.ts`). The game's select screen lists the definitions in
   `apps/game/src/roster.ts` (the Bishop and the Dervish) and draws each one's portrait
   (`portrait.ts`); `match.ts` loads the two picks. The Combat Sandbox offers each
   player the characters of `SANDBOX_FIGHTERS` (`apps/studio/src/labs/sandbox/fighters.ts`): add
   the loaded character there to make it playable in the lab.

5. **Run the Studio dev server**: `pnpm dev:studio` (port 5174), and open
   - the Character Lab, `http://localhost:5174/labs/character?character=mannequin`: validation,
     move list, cancel graph, key poses and the stepped pose with its boxes;
   - the Animation Lab, `http://localhost:5174/labs/animation?rig=character-mannequin`: every
     clip of the character's clip table under its table key (`moves.light`, `hitstun.standing`,
     `idle`), drawn with the character's own textures. Two keys may share one clip
     (`moves.fury-jab` plays the `light` clip).

6. **Edit and watch.** Save a change to the definition or to a file it imports and both labs
   show it without a restart or a reload: the lab imports the package again after the hot
   update. The selection is in the URL query and is kept:
   `/labs/character?character=mannequin&move=fury-jab&frame=5`,
   `/labs/animation?rig=character-mannequin&clip=moves.light&frame=3`. A move or clip key that
   no longer exists becomes the first one, and a frame past the new end becomes the last frame.
   The same URL is the link to put in a review. Not hot: a changed texture or manifest needs a
   page reload; a change to `package.json` or `vite.config.ts` needs the dev server restarted.
   A move's frame data and its clip change together: `loadCharacter` requires the clip of a move
   to be exactly as long as the move.

7. **Read the errors.** An invalid edit replaces the lab's view with a list of problems, and the
   next valid save brings the view back on the same selection. Two forms:
   - a problem `loadCharacter` finds, with its definition path:
     `character.gameplay.combat.moves.4.cancels.0.into: unknown move "no-such-move"`,
     `character.presentation.clips.moves.fury-jab: Clip for move "fury-jab" is 11 frames long; the move is 12`,
     `character.presentation.clips.moves.light: Invalid clip "light": bone "upper-arm-right" rotation key frame 11 is beyond duration 10`.
     A clip shared under two keys (the mannequin's `light` and `fury-jab`) is listed under each;
   - an error thrown while the package's modules are imported, at the path `character` with the
     error's own text.

   A syntax error is not a validation problem: Vite shows it in its own overlay over the page,
   which goes away with the fix. The game app, the Combat Sandbox and the Integration Lab do not
   show these lists; they load the character when their module is imported.

   Known limit of the keyboard flow: the problem list replaces every control of the lab except
   the "Character" and "Rig" pickers. If the keyboard focus was on one of the replaced controls
   (the move or clip select, a step button), it is not put back when the view returns: Tab starts
   from the top of the page again.

8. **Run the checks.** Give the package a test like `characters/mannequin/tests/mannequin.test.ts`
   (the definition loads with no clip gap, the manifest covers the rig, every move starts in a
   scripted run), then `pnpm --filter @mortal-doctrine/character-<id> test`, `pnpm check` and
   `pnpm test:e2e`.

Adding a character must not require engine changes for ordinary behavior. If it does, the engine
contract is missing something: raise a separate ticket.

## Match statistics

`@mortal-doctrine/analysis` turns a match's events into what each player did, for any character
(M5.01; [README](../packages/analysis/README.md)). In a test, play the match with `checkMatch`
from `@mortal-doctrine/analysis/testing` (it also returns the conservation invariants the result
breaks: assert `violations` is `[]`), or fold events you already have with
`matchStats([data0, data1], events)` (`createMatchStats` for a live run: `add(events)` each tick,
`result()` at any point). The playstyle tests of the Bishop and the Dervish and
`apps/studio/tests/*-vs-mannequin.test.ts` log their numbers; run them with output, for example
`pnpm --filter @mortal-doctrine/character-bishop exec vitest run tests/playstyles.test.ts --silent=false`.

How to read the result (`{ players: [p0, p1], rounds }`):

- `players[p].moves[id]`: `starts` = `neutral` + the `cancel` starts (by the move cancelled from)
  - `stun`; for a move that can connect, `starts` = `hit` + `blocked` + `whiffed` + `pending`
    (`pending`: judged later, a projectile still flying); `damage`, `chip`, `counterHits`.
- `players[p].damage`: `strike`, `throw`, `projectile` and `chip` totals. `combos`: each
  `combo-end` (`hits`, `damage`, `starter`), the `count` and the `largest`. `throws`: `landed`,
  `techedByOpponent`, `teched`.
- `players[p].resources[id]`: `start + gained - overflow - spent = final`; `spent.move`,
  `spent.cancel` and `spent.stun` hold the move's own cost, a cancel entry's and a `fromStun`
  entry's, by move id.
- `players[p].states[id]`: `changes`; for a mode, per value its `entries` and its `fight` ticks.
- `rounds[i]`: `end` (`ko`, `double-ko`, `time-up`, `draw`), `winner`, `ticks` (fight ticks),
  and per player the `damage` dealt and the `health` at the end. A session without match rules
  has no rounds.

- `players[p].states[id]` of a counter also has `up` and `down`: its changes to a higher and to a
  lower value.

Events only: nothing is sampled per tick (time in neutral and positions are not measured). Its
one limit (a cost-free `fromStun` start on the tick a stun ran out counts as a stun start) is in
the README.

### Usage profiles and playstyle distance

How differently two players, or two scripted plans, used a character (M5.02).
`usageProfile(stats, player)` normalizes a player's statistics into four components (move starts;
damage by source and by move; resource spending by use; mode time and counter direction), and
`profileDistance(a, b)` returns, per component and `combined` (their mean), a number from 0 (the
same shares) to 1 (nothing in common): the share of play that differs. `mergeProfiles` joins the
profiles of several matches, `profileDiversity` gives the mean pairwise distance and the most
similar pair of a set, and `replayProfiles(replay)` returns both players' profiles of a replay.

There is no runner: the report is the log of the playstyle tests. Run them with output:

```sh
pnpm --filter @mortal-doctrine/character-bishop exec vitest run tests/playstyles.test.ts --silent=false
pnpm --filter @mortal-doctrine/character-dervish exec vitest run tests/playstyles.test.ts --silent=false
pnpm --filter @mortal-doctrine/studio exec vitest run tests/bishop-vs-mannequin.test.ts tests/dervish-vs-mannequin.test.ts --silent=false
```

Each run prints one line such as `Pulpit against Mission distance {"moves":0.847...,
"damage":0.453...,"resources":1,"states":0.884...,"combined":0.796...}, threshold 0.7`. The test
fails only when `moves` is below `PLAYSTYLE_DISTANCE_THRESHOLD`: the two plans then start much
the same moves, which is a finding for a person to look at, not a verdict on the fighter. Never
change a plan, a fighter's data or the threshold to move the number. The measured distances of
the roster and the reason for the threshold are in the
[README](../packages/analysis/README.md#measured-distances).

### Balance tournament

`pnpm balance tournament` plays every scripted plan of the roster against every plan, from both
sides, over several seeds of human-like error, and prints a Markdown report that says where to
look (M5.03). It is a command, not part of `pnpm check`; `pnpm check` runs only its smoke test
(`apps/studio/tests/balance-tournament.test.ts`: one seed, `perfect`).

```sh
pnpm balance tournament                                   # all characters, 5 seeds, strong
pnpm balance tournament --characters bishop --seeds 10 --error average
pnpm -s balance tournament > report.md                    # -s: the report only
```

| Option         | Values                                 | Default  |
| -------------- | -------------------------------------- | -------- |
| `--characters` | a comma-separated list of the roster's | all      |
| `--seeds`      | a positive integer `n`: seeds `1..n`   | 5        |
| `--error`      | `perfect`, `strong`, `average`         | `strong` |

A wrong value exits with code 1 and lists the valid ones. The 4 entrants of the M4 roster are 16
ordered pairings: 80 matches at 5 seeds, about 20 seconds.

**The presets** are rough stand-ins, not measurements of people. `reactionFrames`: a plan sees
its opponent that many ticks late (its own fighter as it is). `dropRate`: the share of its input
sequences played as neutral instead.

| Preset    | `reactionFrames` | `dropRate` | Note                                                                     |
| --------- | ---------------- | ---------- | ------------------------------------------------------------------------ |
| `perfect` | 0                | 0          | The plans as scripted: they guard and tech everything they can.          |
| `strong`  | 12               | 2%         | From 12 frames no plan techs a throw on reaction (the tech window is 8). |
| `average` | 18               | 10%        |                                                                          |

A seed sets only the two players' error; under `perfect` every seed is the same match. The same
options give the same report, byte for byte.

**Reading the report.** The win matrix is by ordered pairing (row: player 0; column: player 1):
`matches 3-1 of 5` is three wins for the row, one for the column and one won by nobody (a draw,
or a match that reached the tick cap and is listed under "Matches that did not end"). The plan
table counts each plan's wins from both sides, the mirror left out. The move tables are per
character over all matches of its plans.

**Reading the flags.** A flag is a finding for a person, with the pairing, seed and ticks of the
matches behind it: run the same command to play them again. It is never a pass or a fail, and
the plans are scripts, so every flag is first a question about the script. Never change a
fighter's data, a plan or a threshold to quiet a flag: a finding becomes a new ticket.

- **dominant plan**: wins at least 70% of its matches against every other entrant. Look at what
  the other plans do against it: is there an answer in the move list the scripts do not use?
- **dominated plan**: wins at most 30% against every other entrant. The script may lack a way
  in, or the playstyle may be weak; the matches listed show which.
- **stalemate pairing**: at least half the rounds of an ordered pairing end on the timer
  (time-up or draw). Neither plan gets through the other; under `perfect` this is often two
  perfect guards.
- **unused move**: no plan of the character ever started it. It cannot tell a dead move from a
  gap in the scripts.
- **one-move damage**: one move deals over 40% of a character's damage across its plans. Does
  the character have another way to deal damage, or do the scripts lean on one route?
- **unbought use**: a cost (a move's, a cancel's, a start out of a stun) no plan ever paid. The
  price may be too high for what it buys, or the scripts never bank for it.

The thresholds are heuristics, each one documented constant of `@mortal-doctrine/analysis`; the
report prints the ones it used. The model (what a sequence is, the seeds, the tick cap) is in the
[README](../packages/analysis/README.md#human-error-and-the-tournament). The roster and the
command live in `apps/studio/src/balance/` (`roster.ts`: add a character's plans there);
`scripts/balance.ts` is the Node entry, which loads them through Vite.

### Matchup matrix

`pnpm balance matchup <attacker> <defender>` prints, for every move of the attacker, what the
defender can do about it on block, with its guard cancel, on hit, on whiff and against a tick
throw (M5.04), computed by simulation with real inputs. Without arguments it prints only the
flags of every ordered pair of the roster and the flags that hold against the whole roster. It
is a command, not part of `pnpm check`; `pnpm check` runs the fixture test
(`packages/analysis/tests/matchup.test.ts`), the fighters' comparison with their hand-written
answers (`characters/*/tests/counterplay.test.ts`) and a smoke test
(`apps/studio/tests/balance-matchup.test.ts`).

```sh
pnpm -s balance matchup bishop dervish > matchup.md       # one pair: table, flags, scripts
pnpm -s balance matchup                                   # every ordered pair: flags only
```

An unknown character, or one argument, exits with code 1 and the usage. One pair of the M4
roster takes about 30 seconds, all four about two minutes.

**Reading a row.** Gaps are distances between the fighters' x; point blank (printed) is where
the standing pushboxes touch.

| Column                 | Meaning                                                                                                                                                                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Furthest / outside gap | The largest gap at which the move still connects, and the next step, where it whiffs. `-`: it connects nowhere (it then whiffs at point blank) or everywhere.                                                                       |
| Blocked, point blank   | The advantage (positive: the attacker acts first) and the guard that blocks it; the defender moves that, started on its first actionable tick, hit while the attacker guards; the fastest and the most damaging (its run's damage). |
| Blocked, furthest      | The same at the furthest gap: pushback decides most punishes.                                                                                                                                                                       |
| Guard cancel           | The defender's guard cancel against each cancel the attacker can take on block, and against none: `beats` (it hits, the attacker lands nothing), `trades`, `loses` (it does not hit: the cost is spent for nothing).                |
| On hit                 | The advantage (`KD`: the hit knocks down) and the attacker moves that link.                                                                                                                                                         |
| Whiff punished by      | The defender moves that hit the whiffed move, started 12 ticks after it starts, each with the ticks it walks forward first.                                                                                                         |
| Throw                  | Whether the attacker's throw after the blocked move reaches (for a throw: the move itself), and whether the defender's tech on its first tick breaks it.                                                                            |

A defender's throw is a punisher only when the attacker cannot tech it (see
`packages/analysis/README.md`). A fighter grabbed in a move's recovery cannot tech
([ADR 0010](decisions/0010-no-throw-tech-out-of-recovery.md)), so a throw punishes a blocked or
whiffed move whose recovery it reaches; grabbed in startup, active frames or after the move has
ended, the attacker techs, so a plus move inside throw reach can still be flagged
`unpunishable-plus`.

**Reading the flags.** As with the tournament, a flag is a finding for a person: it names the
move and what was measured, and the pair's table prints, under "Scripts", the run behind every
cell (`replayScript` of `@mortal-doctrine/analysis` plays one again). Never change a fighter's
data or a threshold to quiet a flag: a finding becomes a new ticket.

- **unpunishable-plus**: blocked at point blank and at its furthest range, no move of this
  defender punishes the move and the attacker acts first. Is there another answer (a guard
  cancel, a jump, backing off)? Under "Against the whole roster" when it holds for every defender.
- **no-whiff-punish**: no move of this defender hits the whiffed move on a 12-tick reaction.
  Expected of the fastest buttons; a slow move here is safe to throw out.
- **always-punished**: at both ranges this defender punishes the blocked move for at least 20%
  of the attacker's health. A move too risky to use is also a finding. The punisher starts from
  its own crafted state (its mode, its `meter`), so check that the state is one a match reaches.
- **free-pressure**: after the blocked move the attacker's fastest move beats every move of this
  defender started on its first actionable tick. The guard and the guard cancel are its answers.

What the matrix cannot see (answers started on sight, reads, jumps, anti-airs, routes) stays in
the fighters' counterplay scenarios. The cell rules and the thresholds are in the
[README](../packages/analysis/README.md#the-matchup-matrix). A new roster fighter needs a
`MATCHUP` entry in its `./testing` (its start inputs and crafted start states) and a line in
`apps/studio/src/balance/roster.ts`.

### Combo explorer

`pnpm balance combos <character>` searches the simulation, with real inputs, for the routes each
starter of the character can take from a hit, and prints a Markdown report of the best by damage
and by damage per `meter`, with its flags (M5.05). It is a command, not part of `pnpm check`;
`pnpm check` runs the fixture tests (`packages/analysis/tests/combos.test.ts`), a smoke test of
one starter per roster fighter with a small budget (`apps/studio/tests/balance-combos.test.ts`)
and the command's options (`apps/studio/tests/balance-command.test.ts`).

```sh
pnpm -s balance combos bishop --starter open-hand --meter 0 > combos.md   # one starter, no meter
pnpm -s balance combos dervish --starter reel --corner --timing all       # cornered, every link tick
pnpm -s balance combos bishop --defender dervish > combos.md              # every starter: minutes
```

| Option       | Values                                 | Default                       |
| ------------ | -------------------------------------- | ----------------------------- |
| `--starter`  | one of the character's moves           | every move with start inputs  |
| `--meter`    | `0`, `50`, `100`: the attacker's start | each of the three             |
| `--corner`   | (no value): cornered starts only       | midscreen and cornered        |
| `--timing`   | `all`: a link on every tick it is free | a link on the first free tick |
| `--defender` | a roster character                     | the character itself          |

A wrong value exits with code 1 and the usage. Each start situation (starter x named-state start
x `meter` x position x defender stance x hit) is searched with up to 200,000 steps, so a whole
character takes many minutes; `--starter`, `--meter` and `--corner` narrow it. One starter at one
`meter` level takes seconds to a few minutes, longest when a search runs to its budget.

**Reading the report.** The header prints the search bounds, the thresholds, the start rules
(how each situation is reached from the round's start with inputs) and the known limits (no
movement between hits, a defender that does nothing, one defender per run). Then the flags, a
table of the best route at each `meter` level, and per situation its start (the tick of the first
`hit`, the ticks walked back, the defender's counter-hit move), its search (steps, nodes, whether
it stopped on its budget or reached the depth cap), the damage each extra 25 `meter` buys and its
routes:

| Column               | Meaning                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Route                | The starter, then each move started, by its start inputs, in a cancel window or on a free tick.                          |
| Damage, Share        | The combo's damage (after scaling) and its share of the defender's health.                                               |
| Meter spent / gained | From the start of the run: a costed starter's cost counts.                                                               |
| Ticks                | From the first `hit` to the combo's end.                                                                                 |
| Ending               | Knocked down or not, who can act first and by how many ticks, the distance between the fighters, the defender cornered.  |
| Kind                 | `replay`: from the round's start (no `meter`, the default named state); `crafted`: from a start with `meter` or a state. |

Under each table, one line per route is its script: the attacker's setup and both players'
run-length encoded frames from tick 0 (`playRoute` of `@mortal-doctrine/analysis` plays it again;
`routeReplay` turns a `replay` route into a `Replay` for the Replay Lab). Situations that could
not be built are listed at the end with why: a finding about the start rule or the move, not a
gap to work around.

**Reading the flags.** As with the other balance tools, a flag is a finding for a person, and a
search stopped on its budget reports the best it found, not the best there is. Never change a
fighter's data or a threshold to quiet a flag: a finding becomes a new ticket.

- **health-bar**: a route spending no `meter` takes over half the defender's health, or any route
  over 70%. The universal-mechanics decision against a combo escape is reopened on such routes;
  check first that the start is one a match reaches.
- **possible-loop**: a route came back to a state equal to an earlier one of it but for health
  and the combo counter, or was still going at the depth cap. Watch the route (its script).
- **meter-never-worth-it**: starting with `meter`, nothing spending it adds more than 10% of
  health. Expected of a starter with no costed follow-up; a finding when the design gives one.
- **one-starter**: one starter's best route is more than double every other starter's in the same
  situation. Only with two starters or more.

The search model, the start rules and the flags' constants are in the
[README](../packages/analysis/README.md#the-combo-explorer). A new roster fighter needs its
`COMBO_STARTS` (its named-state starts, the default first) in its `./testing` and a line in
`apps/studio/src/balance/roster.ts`, besides its `MATCHUP` entry.

**In the Character Lab (M5.06).** To see a route rather than read its script, open
`/labs/character`, choose the character (player 1, the attacker) and press **Show routes**. Pick a
starter, the situation (named start, start `meter`, position, defender stance, hit or counter-hit)
and a defender (player 2), then **Run**: the explorer searches that one situation in a Web Worker
with the **Budget** field's steps (default 200,000), the same search as `pnpm balance combos` for
the Bishop and the Dervish (the mannequin's start inputs are its own `./testing`). The status line
counts the steps, says whether the search stopped on its budget or reached the depth cap, or why
the situation was not searched; **Cancel** stops it, and so do changing the selection and leaving
the lab. Each listed route shows its moves, hits, damage, `meter` spent and ending; selecting it
plays its inputs through the simulation on the match stage with both fighters (the church). **Step
back a tick**, **Step forward a tick** and **Play** move through it from tick 0 (the walk-in
before the starter is part of the route), with the readout per tick (each fighter's action and
move frame, the combo's hits and damage counted as the explorer counts them, both `meter`s), the
move list (each move start with its tick), **Show boxes**, and **Copy replay**, which puts the
route's replay in the text area and on the clipboard for the Replay Lab's Import (disabled with
the reason for a `crafted` route). The URL keeps the selection (`defender`, `starter`, `named`,
`meter`, `position`, `stance`, `hit`, `budget`, `route`, `tick`): opening it runs the search again
and selects the route at its tick, so a finding can be linked from a ticket.

## Diagnostics and performance

- The Simulation Lab shows target and measured tick rate, render FPS, simulation update time per
  display frame and frame CPU time (`renderer.frameCpuMs`: callbacks + scene update + draw
  submission; GPU time excluded). It also shows the seed, the RNG state, recent raw input
  history per player (direction and button glyphs) and an event log with frame numbers. While
  paused, Step runs one tick and Advance 10 runs ten through the same path. Its
  rendering controls select the viewport (recreating the loop), toggle interpolation (with an
  alpha readout), register a lab-local fixture renderable in a chosen layer and pick its texture
  resolution; a readout lists every fixture's update count, destroy count and texture release. The game
  is a versus game for two players on one machine: title (Start and both players' bindings) →
  character select (each player picks with their own directions and confirms with an attack
  button; the roster is `apps/game/src/roster.ts`: the Bishop and the Dervish, each shown by
  name beside a portrait of its neutral standing pose, drawn by `apps/game/src/portrait.ts` with
  the production rig evaluation and skeleton renderer from its served textures, lazily loaded
  and released when the screen is left) → a match under `DEFAULT_MATCH_RULES` in the church
  (`@mortal-doctrine/arena-church`, the Bishop's home) with the HUD on the canvas → result (the
  winner or a draw, then Rematch or Character select). Menus work on keyboard and gamepad
  (`apps/game/src/menu-input.ts`). With `?debug` (`http://localhost:5173/?debug`) the match
  screen also shows frame number, FPS, frame CPU time, each player's x and health, counts of
  effects spawned, audio cues triggered, hits and blocks, and a Combat boxes toggle.
- The Input Lab (`/labs/input`) shows, per player, raw device state (held keys, gamepad buttons
  and stick), presses latched for the next tick, the frames sampled each tick, and a log of
  latched taps. Pause and Step make single ticks observable.
- The Command Lab (`/labs/commands`) plays a scripted fixture (or live input) through `step` with
  the generic commands and shows the frame, each player's facing and input timeline, and the
  recognized commands with frame numbers. Pause and Step make single ticks observable.
- The Movement Lab (`/labs/movement`) plays a movement scenario (`MOVEMENT_SCENARIOS`) with a
  chosen placeholder parameter set through production `step`, paused at frame 0. An SVG view
  draws both pushboxes (resizing when crouching or airborne) and each fighter's trajectory;
  readouts show the frame and each fighter's x, y, vx, vy, facing and state, plus the movement
  event log. Play/Pause, Step and Reset. The last `Scenario` entry is live input (keyboard /
  gamepad): it samples one `@mortal-doctrine/input` capture per player
  (`DEFAULT_PLAYER_BINDINGS`) once per tick instead of a script, in the default arena. Pause,
  hold keys, then Step to walk, crouch or jump frame by frame.
- The Combat Lab (`/labs/combat`) plays one fixture move (`COMBAT_SCENARIOS`) for player 1
  through production `step`, paused at frame 0. Readouts show the frame and player 1's move id,
  move frame and phase; a timeline has one cell per move frame (S / A / R) with the current one
  marked; an SVG view draws both fighters' hurtboxes and hitboxes (`combatBoxes`) and pushboxes
  (`pushboxOf`) with text labels. Move select, Play/Pause, Step and Reset. The chain scenario
  (`CHAIN_SCENARIO`) plays light, heavy, special with a buffered input and two cancels: readouts
  list player 1's move sequence and buffered commands, and the timeline gets one row per move
  with cancel windows, the cancelled frame and the buffered frame marked. The throw scenario
  (`THROW_SCENARIO`) plays the move set's throw, which whiffs: the view draws player 1's throw
  box (`combatBoxes`' `throw`, labelled `P1 grab`) on its active frames.
- The Pose Constraints Lab (`/labs/pose-constraints`) runs the mannequin's rest pose through the
  production constraint stage (`MANNEQUIN_REACH`: two-bone IK on the right arm, an aim on the
  head, angle limits). Drag the target or type its position; a mix slider and a bend control
  change the constraint data. The SVG view draws the limit arcs; readouts show the target, the
  end effector, its distance from the shoulder against full reach, and each limited bone's
  rotation.
- The Arena Lab (`/labs/arena`) draws `PLACEHOLDER_ARENA`, or the church content package
  (`@mortal-doctrine/arena-church`) when Church is chosen under Arena, with the production arena
  renderable (renderer placeholders off), paused at frame 0. Pan (Left / Hold / Right) makes both fighters
  walk through production `step`; the production camera frames them. Play/Pause, Step, Reset and
  one visibility toggle per arena layer; readouts show the frame, the visible span and the
  fighters' midpoint.
- The Integration Lab (`/labs/integration`) composes every M1 system from its production
  package, starting paused at frame 0 of a seeded fixture: live device capture, `step` with the
  generic commands, both fighters loaded from the mannequin character package
  (`apps/studio/src/labs/fighters.ts`: rig, clips through the public `poseFor`, textures and
  gameplay) and drawn by the skeletal renderer, the camera, `PLACEHOLDER_ARENA`, and effects and audio driven by
  simulation events. Reset, Play/Pause, Step, Record, Stop and Play replay; readouts show the
  frame, seed, mode, each fighter's x, y and state, active and spawned effects, triggered audio
  cues, the visible span, the final frame and state hash of the recording and of its playback,
  render FPS, tick rate, frame CPU time and simulation update time. The presentation order and
  the stage are `packages/match-view`, shared with `apps/game`; the camera, effects, cues and
  seed are its placeholder fixture. Its recordings name the characters; the
  lab's record / playback session (`apps/studio/src/labs/integration/session.ts`) also runs headless in the Studio's Node tests,
  including a soak of ten simulated minutes (`apps/studio/tests/integration-soak.test.ts`).
- The Match Stage Lab (`/labs/match-stage`) draws, with the production `mountMatchStage`, the
  M3 dry-run character that is not the mannequin (`SECOND_CHARACTER` from
  `@mortal-doctrine/match-view/testing`, textures from the Studio fixture
  `/content/character-tailed/`) as player 0 next to the mannequin, at frame 0 of their mixed
  session. Static: no input, stepping or controls.
- The Match Flow Lab (`/labs/match`) runs the production simulation runner under match rules
  (`createInitialState({ match })`) with lab-local short phases (30 ticks of intro, 60 of round
  end) and 60 health, drawn on the production `match-view` stage since M4.04: the mannequin for
  both players in the Training Hall, the presenter, camera, effects, tone cues and the HUD with
  the names, round timer, round-win markers and announcements. A script walks both fighters in,
  then presses the light on every 20th frame (for player 1 every round, or for both for double
  KOs). A Timer control picks no timer (the default), the 99 s timer or a 60-frame one (changing
  it restarts the match). Pause/Resume, Step, Advance 10 and Reset; readouts show the frame,
  phase, round, round wins, health, timer, result and the HUD's timer and markers, an
  `aria-live` region holds the announcement, and a log lists the match events (`time-up`
  included) and hits. Its session (`apps/studio/src/labs/match/session.ts`) also runs headless
  in `apps/studio/tests/match-session.test.ts` and, with the presentation and a replay,
  `apps/studio/tests/match-replay.test.ts`.
- The Combat Sandbox (`/labs/sandbox`) is the playable two-fighter playground: the same
  `match-view` composition as `apps/game` (move set, hit and block effects and cues, HUD, box
  overlay, keyboard and gamepad for both players) on `PLACEHOLDER_ARENA` (or the church, chosen
  under Arena, which starts a new match). Under Fighters each player picks a loaded character
  package: the mannequin (`@mortal-doctrine/character-mannequin`, the default for both), the
  Bishop (`@mortal-doctrine/character-bishop`) or the Dervish
  (`@mortal-doctrine/character-dervish`); a choice starts a new match
  (`apps/studio/src/labs/sandbox/fighters.ts`; headless in
  `apps/studio/tests/sandbox-fighters.test.ts`). Two mannequins run
  `PLAYGROUND_SESSION` from `apps/studio/src/labs/fighters.ts` (`sessionOptions` over the loaded
  characters plus the free-play flags), and any other choice the same session over its
  characters, so a fighter's health refills on the tick the combo against it ends. Air blocking
  is the mannequin's playground rule: `playgroundSession` turns it on for a player whose
  character is the mannequin (a jumping mannequin holding back blocks everything but the
  air-unblockable overhead; the box overlay shows the overhead's proximity guard box in yellow),
  and a character package keeps its own data's `airBlock` (the Bishop and the Dervish cannot block
  in the air).
  Pause/Play, Step (one tick with the keys held at that moment), Advance 10 (ten such ticks
  through the same path, paused only), Reset (start positions, full health, cleared effects and
  audio) and a Combat boxes toggle; readouts show the frame, each fighter's x, y, state, health and
  combo (the HUD's own view model), counts of hits, blocks, effects spawned and audio cues, render
  FPS and frame CPU time. Both players' bindings are on screen: a Controls table with walk, jump,
  crouch and one row per button `A1` to `A6` (each player's key, the name that player's fighter
  has for the button, and the pad button). Under the canvas each player has an input display
  (`inputs.ts`; `apps/studio/tests/sandbox-inputs.test.ts`): the input history the simulation
  keeps (`state.input.history`) as runs, newest first, each a facing-relative arrow (`→` is
  forward), the buttons by name and the frames held, the whole history read with the fighter's
  current facing; a run that reaches the oldest kept frame of a full history reads as a lower
  bound (`60+`). Under the Controls table each player has a move list (`moves.ts`;
  `apps/studio/tests/sandbox-moves.test.ts`) built from the chosen character's definition, never
  written by hand: one row per move in priority order with its command's motion as arrows, its
  buttons by name, the player's keys, its stance, and what it needs (`requires`, `cost`,
  `fromStun`); the Now column is `moveAvailability` for the fighter's current action, `ok` or `no`
  and every reason as text, unfiltered (during a move only that move's cancels count). Both are
  written by the frame loop only when the snapshot changed. Its composition also runs headless
  in `apps/studio/tests/sandbox-fight.test.ts`. Training tools, all lab-local and headless-tested
  (`dummy.ts`, `readouts.ts`; `apps/studio/tests/sandbox-dummy.test.ts`,
  `sandbox-readouts.test.ts`): a Player 2 dummy replaces player 2's device with ordinary input
  frames (Off, Stand, Crouch, Jump, Block all, Block after first hit, Playback), so the
  simulation and the replay format are unchanged. Block all holds back, away from player 1,
  while player 1 is in a move or has a projectile in flight or the dummy is in blockstun, and
  down-back against a move or projectile with a `low` hitbox; a standing dummy walks back while it guards outside blockstun, except inside
  the `proximity` box of player 1's move (the engine's proximity guard; in the placeholder move
  set only the overhead has one), and it cannot stop a high/low mix inside one blockstun. Block after
  first hit guards only once a hit has landed, until the dummy has been neutral for
  `REARM_FRAMES` (60) ticks. Record / Stop (one button; while recording the dummy is off and the
  selector locked) capture player 2's sampled device frames into memory and Playback loops them
  (raw left/right, not mirrored). Reset left corner / Reset right corner
  reset and then walk both fighters to that wall with scripted, unpresented, unrecorded ticks,
  so the frame readout starts above 0. Frame-data readouts are folded from the events: last
  move and its startup, last hit or block with its damage and frame advantage (defender's first
  free frame minus the attacker's), the last combo (live, then its final totals) and each
  fighter's action (move and frame, or stun and frames left), its proximity guard (`guarding`
  while it holds back inside an attack's proximity box, when its action still reads neutral)
  and its projectiles in flight (move, x and y).
- The Character Lab (`/labs/character`) is the place to review a character's routes and
  readability. It loads a character package's definition (the mannequin, the Bishop or the
  Dervish, chosen under Character) through `loadCharacter`,
  the game's path, and shows its validation result (each problem with its definition path), the
  move list with frame data, requirements and costs, and the cancel graph as a table (one row per
  `cancels` entry: from, into, frames, on, requires, cost). One canvas, the production renderer
  with one skeletal renderable per pose and the box overlay, shows the selected move's key poses
  (the first frame of startup, active and recovery) side by side and its frame-steppable pose
  with all five box kinds (Step back, Step, First active frame). The "Effect" and "Cue"
  readouts name what the stepped frame shows and plays: on a move's first frame its `move-start`,
  on its projectile's spawn frame its `projectile-spawn`, each resolved as in a match (the
  character's own mapping, then the core defaults); the effect then plays on the canvas at the
  stepped pose and the cue sounds, once audio is unlocked by a key or pointer press (M4.05).
  Hits and blocks need an opponent and are not previewed. Number inputs and selects set
  player 1's named state (counters, modes) and resources; the availability table is
  `moveAvailability` at rest (neutral, standing, start position) with those values, each
  unavailable move with its failing condition or cost. The pose and boxes come from a
  hypothetical snapshot (`createInitialState` over `sessionOptions`, `setResource`, the state
  values and the move frame as plain data, validated by `simulationStateSchema`) that is never
  stepped. Reset returns to the declared start values and the first move. Its tables are
  headless (`apps/studio/src/labs/character/review.ts`; `apps/studio/tests/character-lab.test.ts`).
  The package, move and frame are in the URL query (`?character=&move=&frame=`), and the lab
  imports the package again after a hot update ([Adding a character](#adding-a-character)).
- The Animation Lab (`/labs/animation`) plays a rig's clips through the production pipeline
  (`sample`, an optional blend with a second clip) as a bone line drawing and on a canvas with
  the production skeletal renderable. Its "Rig" entries are two fixtures and one per character
  package (`character-<id>`: the loaded character's rig, every clip of its clip table by table
  key, its own textures). The rig, clip and whole frame are in the URL query
  (`?rig=&clip=&frame=`), written on pause, step and scrub. A rig that fails to load shows its
  problems in place of the view.
- Diagnostics are measured by the host app around simulation calls; the simulation itself never
  reads clocks.
- `pnpm bench` runs headless Vitest benchmarks (`tests/*.bench.ts`). Compare results only on the
  same machine; there are no CI performance thresholds.

### Baseline (2026-11-26, hello world)

Intel i7-4930K (2013 desktop), Windows 10, Node 24.19, Chromium via Playwright:

| Measurement                          | Result                                 |
| ------------------------------------ | -------------------------------------- |
| `pnpm bench`: 3600 simulation frames | ~1.05 ms mean (~0.3 µs/tick)           |
| Studio Simulation Lab, steady state  | 60 FPS, 60 ticks/s, frame CPU ≈ 0.3 ms |

The ~1.05 ms `pnpm bench` row is the M0 / pre-sim-core (hello world) value. Current `pnpm bench`
at commit `eb626ff` (2026-11-29, Intel i7-4930K, Windows 10 19045, Node v24.19.0): ~28.8 ms mean
per 3600 frames (~8.0 µs/tick) for `3600 frames (one minute of gameplay)`; current `main`, not
sim-core alone.

Caveats: Vitest's module runner adds per-call overhead to cross-module imports (it prints a
warning) so the benchmark overstates real cost; browser numbers are from a headed dev build with
vsync and say nothing about lower-end hardware.

### M1 integration (2026-11-27, Integration Lab)

Same machine and toolchain as the baseline (Intel i7-4930K, Windows 10, Node 24.19, Chromium via
Playwright, headed dev build with vsync). The baseline above is unchanged, for comparison.

| Measurement                                                 | Result                                           |
| ----------------------------------------------------------- | ------------------------------------------------ |
| Integration Lab, live play, both fighters walking, jumping  | 60 FPS, 60 ticks/s                               |
| Frame CPU (`renderer.frameCpuMs`), ten samples 1 s apart    | 0.8 to 2.3 ms, median 1.5 ms (baseline ≈ 0.3 ms) |
| Simulation update per display frame, same samples           | 0.1 to 0.5 ms, mostly 0.1 ms                     |
| Integration soak test: 36,037 frames, simulated three times | 5 to 7 s of test time                            |

Frame CPU is about five times the hello-world baseline and under 15% of the 16.7 ms frame
budget. The frame now holds the arena layers, two skeletal renderables, 3 to 6 active effects,
the camera, audio triggers and about twenty DOM readouts. Caveats: each sample is one display
frame's value read once a second while a script held the keys, not an average; the browser
coarsens `performance.now()` to 0.1 ms, so the simulation figure is at the resolution limit;
GPU time is not included; when measured, replay playback stepped every tick twice, so its
simulation time was about double (fixed since by ticket #220; not re-measured); the soak time includes a state hash per tick, which costs more
than the tick itself. One desktop's numbers say nothing about lower-end hardware.

### M2 combat sandbox (2026-11-29, Combat Sandbox)

Same machine as the baseline (Intel i7-4930K, GeForce GTX 1080, Windows 10 19045, Node 24.19,
Chromium via Playwright, headed dev build with vsync), on the branch of ticket 0251.

| Measurement                                                    | Result                                   |
| -------------------------------------------------------------- | ---------------------------------------- |
| Combat Sandbox, live play, both fighters attacking, jumping    | 60 FPS (ten samples: nine at 60, one 61) |
| Frame CPU (`renderer.frameCpuMs`), ten samples about 1 s apart | 0.6 to 1.5 ms, median 0.9 ms             |

Frame CPU is under 10% of the 16.7 ms frame budget, with the HUD, the hidden box overlay, hit
sparks and about twenty DOM readouts on top of the M1 frame. Caveats: a script pressed the keys
of both players (about ten presses a second: lights, heavies, overheads and jumps; 8 hits and 78
effects in the 11 s sampled), not two people; each sample is one display frame's value, not an
average; GPU time is not included. One desktop's numbers say nothing about lower-end hardware.

### M2 integration (2026-11-29, Combat Sandbox)

Ticket 0253 (M2.13). Same machine as the baseline: Intel Core i7-4930K (3.4 GHz, 6 cores / 12
threads), 16 GB RAM, NVIDIA GeForce GTX 1080, Windows 10 Pro 10.0.19045, Node v24.19.0,
Playwright 1.65.1 Chromium 159.0.8154.6, headed dev build of the Studio with vsync.

| Measurement                                                       | Result                                          |
| ----------------------------------------------------------------- | ----------------------------------------------- |
| `pnpm bench`: 3600 frames, walk cycle (no combat)                 | 54.1 ms mean (~15 µs/tick), ±2.25%, 64 samples  |
| `pnpm bench`: 3600 frames, move-set fight (`combatBlockScript`)   | 112.2 ms mean (~31 µs/tick), ±0.93%, 64 samples |
| Combat Sandbox, live play, both fighters walking in and attacking | 60 FPS in all ten samples                       |
| Frame CPU (`renderer.frameCpuMs`), ten samples about 1 s apart    | 0.7 to 1.4 ms, median 0.9 ms                    |

The fight case was 3,600 frames with the then fixture move set (17 moves) on both fighters and
`combatBlockScript` (110 moves, 59 hits, 45 blocks, 59 `combo` events; both fighters end at 0
health and keep fighting). It costs about twice the walk cycle per tick and about 0.2% of the
16.7 ms frame. Frame CPU is unchanged from the M2 combat sandbox figures above (median 0.9 ms,
under 10% of the frame budget). The sandbox samples came from a script that held both players'
forward keys and pressed lights, heavies, overheads and jumps about ten times a second (31 hits
and 117 effects in the 10 s sampled).

Caveats: Vitest's module runner adds per-call overhead to cross-module imports (it prints its
warning on this run too), so both bench rows overstate the real cost, and the walk cycle row is
higher than the 28.8 ms measured at `eb626ff` (not investigated; other processes on the machine
were not controlled), so compare only rows of one run. Each sandbox sample is one display frame's value read once a
second, not an average; GPU time is not included. One desktop's numbers say nothing about
lower-end hardware. No CI job checks these numbers.

### M3 integration (2026-12-22, Combat Sandbox)

Ticket 0549 (M3.09), on its branch from `main` at `0999efd`. Same machine as the baseline: Intel
Core i7-4930K (3.4 GHz, 6 cores / 12 threads), 16 GB RAM, NVIDIA GeForce GTX 1080, Windows 10
Pro 10.0.19045, Node v24.19.0, Playwright 1.65.1 Chromium 159.0.8154.6, headed dev build of the
Studio with vsync. The fighters are `@mortal-doctrine/character-mannequin` loaded with
`loadCharacter` (`apps/studio/src/labs/fighters.ts`, `PLAYGROUND_SESSION`).

| Measurement                                                       | Result                                          |
| ----------------------------------------------------------------- | ----------------------------------------------- |
| `pnpm bench`: 3600 frames, walk cycle (no combat)                 | 56.9 ms mean (~16 µs/tick), ±2.49%, 64 samples  |
| `pnpm bench`: 3600 frames, move-set fight (`combatBlockScript`)   | 207.8 ms mean (~58 µs/tick), ±3.29%, 64 samples |
| Combat Sandbox, live play, both fighters walking in and attacking | 60 FPS in nine of ten samples, 61 in one        |
| Frame CPU (`renderer.frameCpuMs`), ten samples about 1 s apart    | 1.1 to 2.0 ms, median 1.35 ms                   |
| Integration soak test: 36,037 frames, simulated three times       | 23.0 s of test time (Vitest, the file alone)    |

Compared with M2 (median 0.9 ms frame CPU, 60 FPS), frame CPU is up by about half and still
under 15% of the 16.7 ms frame budget; FPS is unchanged. The frame now draws package-loaded
fighters (the rig with its limb slots and 15 part textures from `/content/character-mannequin/`)
and the named-state readouts on top of the M2 frame. The move-set fight row is about twice M2's
112.2 ms while the walk cycle row matches M2's 54.1 ms, so the difference is in combat (not
investigated: the move set gained M2b's mechanics and named state since; another job measured the
same doubling before this one, #561); it is still about 0.35% of a frame per tick. The soak time
is about four times M1's 5 to 7 s (not investigated; the run has had combat, 12,879 events, since
M2, and since ticket 0549 it adds a restore on a frame in a timed mode). The sandbox samples came from a script
that held both players' forward keys for 4 s, then pressed lights, heavies, kicks and jumps for
both about four times a second (18 hits and 112 effects in the 10 s sampled).

Caveats: Vitest's module runner adds per-call overhead to cross-module imports (it prints its
warning on this run too), so both bench rows overstate the real cost; the bench runs the engine
fixtures, not the package-loaded definition (when measured, the 17-move fixture set, the
mannequin's moves without the `fury-jab`; since ticket 0558 the bench fighter has the five
move-set pieces `combatBlockScript` reaches, so later runs are not comparable with these rows:
on one machine and run, 195.1 ms mean with 17 moves against 163.2 ms with five). Other processes on the machine were not controlled; compare only rows of one run.
Each sandbox sample is one display frame's value read once a second, not an average; GPU time is
not included. One desktop's numbers say nothing about lower-end hardware. No CI job checks these
numbers.

### M4.14 church arena (2026-12-24, Combat Sandbox)

Ticket 0590, on its branch. Same machine as the baseline: Intel Core i7-4930K, Windows 10 Pro
10.0.19045, Node v24.19.0, Playwright 1.65.1 Chromium, headed dev build of the Studio with vsync.
The Combat Sandbox with each choice of Arena, one run after the other, the same scripted keys.

| Measurement                                                                        | Placeholder arena             | Church                             |
| ---------------------------------------------------------------------------------- | ----------------------------- | ---------------------------------- |
| Combat Sandbox, live play, both fighters walking in, attacking                     | 60 FPS in all twenty samples  | 60 or 61 FPS in all twenty samples |
| Frame CPU (`renderer.frameCpuMs`), twenty samples about 1 s apart, two runs of ten | 0.9 to 2.4 ms, median 1.35 ms | 1.1 to 2.3 ms, median 1.5 ms       |

Measured again at the ticket's last art change (the greyed glass). Frame CPU with the church is
within the placeholder arena's range in the same runs, and every sample is under 15% of the
16.7 ms frame budget (2.5 ms), as in M3 (median 1.35 ms). The church draws 17 sprites of six
textures (the largest 2160×1040 px) against the placeholder's 16 sprites of five. The samples
came from a script that held both players' forward keys for 4 s, then pressed lights, heavies,
lunges and jumps for both four times a second (15 and 17 hits, 58 effects in each 10 s sampled on
the placeholder; 19 and 16 hits, 60 and 61 effects on the church). Caveats as in M3: each sample
is one display frame's value read once a second, not an average; GPU time is not included; other
processes on the machine were not controlled, and the spread between samples is larger than the
difference between the arenas. One desktop's numbers say nothing about lower-end hardware.

### M4.10 Bishop (2026-12-25, Combat Sandbox)

Ticket 0586, on its branch at `ec38b68` plus its later clip and doc commits (only one startup pose
changed after the measurement). Same machine as the baseline: Intel Core i7-4930K, Windows 10
Pro 10.0.19045, Node v24.19.0, Playwright 1.65.1 Chromium, headed dev build of the Studio with
vsync. The Combat Sandbox with both players the Bishop (`P1 The Bishop`, `P2 The Bishop`) on the
placeholder arena: his animated clips, his own effects and cues, and the purse texture.

| Measurement                                                      | Result                                    |
| ---------------------------------------------------------------- | ----------------------------------------- |
| Combat Sandbox, live play, both Bishops walking in and attacking | 60 FPS in eight of ten samples, 61 and 59 |
| Frame CPU (`renderer.frameCpuMs`), ten samples about 1 s apart   | 1.2 to 2.7 ms, median 1.6 ms              |

Frame CPU is within the range of the M4.14 placeholder-arena run (0.9 to 2.4 ms, median 1.35 ms)
but for one sample, and every sample is under 17% of the 16.7 ms frame budget. The samples came
from a script that held both players' forward keys for 4 s, then pressed lights, mediums,
heavies, A4 (both switched their Testament, and back) and jumps for both about four times a
second (8 hits and 100 effects in the 10 s sampled). Caveats as in M3: each sample is one display
frame's value read once a second, not an average; GPU time is not included; other processes on
the machine were not controlled. One desktop's numbers say nothing about lower-end hardware. No
CI job checks these numbers.

### M4.13 Dervish (2026-12-25, Combat Sandbox)

Ticket 0589, on its branch, with its final clips and effects. Same machine as the baseline:
Intel Core i7-4930K, Windows 10 Pro 10.0.19045, Node v24.19.0, Playwright 1.65.1 Chromium,
headed dev build of the Studio with vsync. The Combat Sandbox with both players the Dervish
(`P1 The Dervish`, `P2 The Dervish`) on the placeholder arena: his animated clips and his own
effects and cues.

| Measurement                                                        | Result                        |
| ------------------------------------------------------------------ | ----------------------------- |
| Combat Sandbox, live play, both Dervishes walking in and attacking | 60 FPS in all ten samples     |
| Frame CPU (`renderer.frameCpuMs`), ten samples about 1 s apart     | 1.1 to 1.7 ms, median 1.15 ms |

Frame CPU is within the range of the M4.10 run (1.2 to 2.7 ms, median 1.6 ms) and of the M4.14
placeholder-arena run (0.9 to 2.4 ms, median 1.35 ms), and every sample is under 11% of the
16.7 ms frame budget. The samples came from a script that held both players' forward keys for
4 s, then pressed lights, mediums, heavies, A4 (both built whirl to 3) and jumps for both four
times a second (22 hits and 107 effects in the 10 s sampled). Caveats as in M3: each sample is
one display frame's value read once a second, not an average; GPU time is not included; other
processes on the machine were not controlled; one run only. One desktop's numbers say nothing
about lower-end hardware. No CI job checks these numbers.

### M4.15 game, Bishop v Dervish in the church (2026-12-25, game)

Ticket 0591, on its branch from `main` at `8ea8e35` with the roster, portrait and frame CPU
readout changes. Same machine as the baseline: Intel Core i7-4930K, Windows 10 Pro 10.0.19045,
Node v24.19.0, Playwright 1.65.1 Chromium 159.0.8154.6, headed dev build of the game (Vite dev
server, `?debug`) with vsync. The game's match screen, reached through title and character
select: player 1 the Bishop, player 2 the Dervish, in the church, under `DEFAULT_MATCH_RULES`.

| Measurement                                                                        | Result                                          |
| ---------------------------------------------------------------------------------- | ----------------------------------------------- |
| Game match screen, live play, both fighters walking in and attacking               | 60 FPS in eighteen of twenty samples, 61 in two |
| Frame CPU (`renderer.frameCpuMs`), twenty samples about 1 s apart, two runs of ten | 1.0 to 2.1 ms, median 1.3 ms                    |

Frame CPU is within the range of the M4.14 church run in the Combat Sandbox (1.1 to 2.3 ms,
median 1.5 ms) and of the M4.10 and M4.13 runs, and every sample is under 13% of the 16.7 ms
frame budget. The frame draws the church, the Bishop and the Dervish with their own effects, and
the HUD; the debug overlay was off. The samples came from a Playwright script (a local, untracked
Node script using `chromium.launch({ headless: false })`) that confirmed the picks on the
keyboard, held both players' forward keys (D and Numpad 4) for 4 s, then pressed lights, mediums,
heavies and jumps for both four times a second, and read the `?debug` readouts `FPS` and
`Frame CPU (ms)` once a second (17 hits and 83 effects in the first run's 10 s, 17 hits and 81
effects in the second). Caveats as in M3: each sample is one display frame's value read once a
second, not an average; GPU time is not included; other processes on the machine were not
controlled. One desktop's numbers say nothing about lower-end hardware. No CI job checks these
numbers.

### Bench re-baseline (2026-12-23, ticket 0561)

`pnpm bench` at `83df93b` (current `main` integrated into the ticket branch). Same machine as the
baseline: Intel Core i7-4930K, Windows 10 Pro 10.0.19045, Node v24.19.0.

| Measurement                                                     | Result                                          |
| --------------------------------------------------------------- | ----------------------------------------------- |
| `pnpm bench`: 3600 frames, walk cycle (no combat)               | 50.8 ms mean (~14 µs/tick), ±2.84%, 64 samples  |
| `pnpm bench`: 3600 frames, move-set fight (`combatBlockScript`) | 171.7 ms mean (~48 µs/tick), ±1.96%, 64 samples |

These are the first rows since ticket 0558 gave the bench fighter its five move-set pieces, and
they are the baseline to compare later `pnpm bench` runs against. The fight row is still about 1.5
times M2's 112.2 ms (M3 recorded about twice); that rise is not a new regression: it predates this
commit and is recorded in the M3 section above (cause still not investigated). An earlier run on
the same commit measured 52.7 ms and 185.0 ms (fight 7.8% higher). Caveats as in M3:
Vitest's module runner overhead inflates both rows; other processes on the machine were not
controlled; compare only rows of one run.
