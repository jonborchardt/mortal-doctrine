# Content conventions

Defaults for content that does not exist yet. Items marked **(implemented)** are already true in
code; everything else is the binding convention for the first ticket that needs it. Change a
convention deliberately, in this file, in the same change that needs it.

## Identifiers

All identifiers are lowercase ASCII kebab-case (`[a-z0-9]+(-[a-z0-9]+)*`), stable once shipped
(they appear in saves, replays and asset paths), and never contain display text.

| Kind       | Form                                                                                                                            | Example                              | Unique within |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ------------- |
| Character  | `<character>`                                                                                                                   | `monk`                               | game          |
| Arena      | x ∈ [0, 96000] sub-units (960 world units) today **(implemented)**; arenas will define their own width; camera handles framing. |
| Move       | `<move>`; qualified `<character>/<move>`                                                                                        | `palm-strike`, `monk/palm-strike`    | character     |
| Animation  | `<animation>`; qualified `<character>/<animation>`                                                                              | `idle`, `monk/walk-forward`          | character     |
| Bone       | `<bone>`                                                                                                                        | `forearm-left`, `wing-right-2`       | rig           |
| Attachment | `<attachment>`                                                                                                                  | `robe-torso`, `halo`                 | rig           |
| Effect     | `<owner>/<effect>`, owner = `core` or a character id **(implemented)**                                                          | `core/hit-spark`, `monk/chi-burst`   | game          |
| Cue        | `<character>/<cue>` for a character's own cue **(implemented)**; the core cues keep their plain ids                             | `monk/chi-chime`; core `hit`, `land` | game          |
| Studio lab | `<lab>` **(implemented)**                                                                                                       | `simulation`                         | Studio        |

Packages: `@mortal-doctrine/character-<id>` in `characters/<id>/`,
`@mortal-doctrine/arena-<id>` in `arenas/<id>/` **(implemented in the boundary checker)**.

## Content rules

Decided by the owner on 2026-12-23 for every character, arena and other piece of content. The
fighter designs ([the Bishop](characters/bishop.md), [the Dervish](characters/dervish.md)) each
end with a check against these rules.

- **Invented archetypes only.** A fighter is an invented archetype, never a real or sacred
  person. No prophet, deity, saint, or named historical or living figure is depicted, as a
  fighter or anywhere else in the game (arenas, effects, text).
- **No scripture text** is shown, and no calligraphy of sacred text.
- **No sacred object is damaged, desecrated or used as a weapon.** This includes what a fighter
  wears: a ceremonial or devotional garment or object (a mitre, a robe, a ritual hat or skirt, a
  ring of office) is costume only and is never a striking surface, and no liturgical or
  devotional object (a staff of office, a censer, prayer beads, a book, a vessel) is a weapon.
  Every weapon is a separate prop that is not sacred and that satirises the institution or a
  human foible. Unarmed strikes with the body are allowed. The rule is applied identically to
  every fighter.
- **No ethnic or national stereotypes.**
- **No terrorism or extremism imagery.**
- **The same kind and the same degree of satire for every fighter,** aimed at institutions and
  human foibles, never at believers as people. A design says what its satire targets and how it
  was compared with the other fighters'.
- **Every character has a home arena.** The Bishop's is the church (M4.14, #590) **(implemented: `arena-church`)**; the Dervish's
  is the mosque (#593, after M4). A character package never names its arena, because content
  packages do not depend on each other: the pairing is the app's knowledge. A match is played in the
  home arena of player 2's fighter (decided 2026-12-27; built with the mosque, #593).

## Coordinates and units

| Topic            | Convention                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| World unit       | 1 unit = 1 logical pixel at the reference viewport. **(implemented)**                                                                                                                                                                                                                                                                                                                                          |
| Sub-units        | `SUBUNITS_PER_UNIT = 100` integer sub-units per world unit, defined once in `@mortal-doctrine/sim-core`. Positions, sizes and distances are sub-units; velocities sub-units per frame; accelerations sub-units per frame². **(implemented)**                                                                                                                                                                   |
| Numeric type     | Integers only; simulation state never stores a float. Every stored value is in the signed 32-bit range [−2,147,483,648, 2,147,483,647] sub-units (about ±21.4 million world units), enforced by the state schema. **(implemented)**                                                                                                                                                                            |
| Intermediates    | Products and other intermediates must stay within `Number.MAX_SAFE_INTEGER`; the checked helpers (`scaleRatio`) throw a descriptive error rather than return an inexact value. **(implemented)**                                                                                                                                                                                                               |
| Rounding         | Division and ratio scaling (`divTrunc`, `scaleRatio`) truncate toward zero, so `f(−x) === −f(x)` and mirrored fighters behave identically. Friction is `decelerate` (clamped at zero) or a bounded `scaleRatio`; acceleration and gravity are integer additions. Exception: movement rules 4 and 5 halve the separation excess and pushbox overlap with `Math.ceil` so both shares cover it. **(implemented)** |
| Gameplay axes    | +x right; +y **up**; y = 0 is the ground line. **(implemented: fighter x, y in `@mortal-doctrine/movement`)**                                                                                                                                                                                                                                                                                                  |
| Screen axes      | Pixi/screen: +y **down**. Conversion happens only in presentation: `screenY = groundY − y`.                                                                                                                                                                                                                                                                                                                    |
| Arena            | Gameplay bounds are arena rules `{ width, maxSeparation? }` in simulation state (default width 96000 sub-units = 960 units): pushbox edges stay in [0, width] **(implemented)**. An arena package exports its rules with its presentation data in one definition **(implemented: `arena-training-hall`, `arena-church`)**; camera handles framing.                                                             |
| Facing           | `facing: 1` (right) or `-1` (left), stored per fighter; grounded fighters turn toward the opponent, airborne ones keep their facing **(implemented)**. All content is authored facing right; presentation and hit geometry mirror by `facing`.                                                                                                                                                                 |
| Character origin | Ground contact point, horizontally centered between the feet (bottom-center of the pushbox). **(implemented for placeholders)**                                                                                                                                                                                                                                                                                |
| Angles           | Degrees in authored content files; radians at runtime. Convert once in the loader. Positive = counter-clockwise in gameplay space (y-up). **(implemented in `@mortal-doctrine/math`)**                                                                                                                                                                                                                         |
| Logical viewport | Default 960 × 540 (16:9), configurable per renderer (`width`, `height`) **(implemented)**, scaled to the canvas host by CSS. A default, not a constraint: never assume it equals the arena width.                                                                                                                                                                                                              |
| Rendering scale  | Default: textures authored at 2× the logical resolution for high-DPI displays; loaded at resolution 2 so a 192 px file is 96 logical px. Configurable per manifest load (`loadTextureManifest(url, { resolution })`) **(implemented)**.                                                                                                                                                                        |
| Gameplay time    | Integer frames at 60 Hz **(implemented)**. Move frame data (startup/active/recovery) is in frames.                                                                                                                                                                                                                                                                                                             |
| Animation time   | Keyframe times in integer frames at 60 Hz; presentation may interpolate between them and between ticks. Animation never drives gameplay timing.                                                                                                                                                                                                                                                                |

## Skeletons are per-character

There is no universal humanoid skeleton. A rig declares its own bones, hierarchy and attachment
slots. Engine code may rely only on a small set of declared **anchors** (e.g. `root`, plus
whatever named points the combat system later needs, such as projectile spawn points) — not on a
fixed bone list. Extra arms, wings, summoned entities and attachments that change at runtime are
expected.

## Data versus assets

- Gameplay data (stats, frame data, hitboxes, move properties) lives in TypeScript or JSON
  definitions validated by Zod schemas — never inside images, rig exports or animation curves.
- Visual assets (textures, atlases) live in files referenced by manifest, never inlined into
  TypeScript (small test fixtures excepted).
- Replacing art must not require engine changes.
- Part textures follow [Character art](#character-art).

## Character art

Direction decided 2026-11-29; readability rules from the review of 2026-11-30
([design-principles.md](design-principles.md)). The reference example is the placeholder
mannequin in `characters/mannequin/art/` (#319); the general intent and the visual references are in
the roadmap's [M3 planning input: character artwork](roadmap.md#m3-planning-input-character-artwork).

- **Cutout/puppet style.** A character is a set of part textures, one per articulated part,
  attached to the 2D skeletal rig and moved by it. Never whole-pose or frame-by-frame sheets.
- **Source.** Vector art authored as code (SVG), rasterized to PNG part textures
  (`node scripts/content-art.ts <package folder>`, see [development.md](development.md#content-art)).
  No image generator or hand-painted raster for the first fighters. The pipeline consumes only
  PNG part textures, so generated or commissioned art can replace a character later without
  engine changes.
- **Complexity.** Each part is built from dozens of shapes (roughly 50-100 or more): layered
  shading, folds, stitching, straps, buckles, plates, rivets, engraving and highlights, all
  clipped to the part's silhouette. A fighter has about 14-16 parts and roughly a thousand
  shapes. These numbers are guidance, not limits.
- **Silhouette first.** Work on each part's outline (muscle, drape, asymmetry) before its
  surface. The trial leg showed that a plain tube outline still reads as a decorated tube, however
  much detail it carries.
- **Joints.** Each part is authored in local space with its pivot at the origin, which is the
  image's left centre, and +x along the bone. A part extends past its pivot to overlap its
  neighbour. A parent ends in a round joint cover centred on the child's pivot and drawn under the
  child; the child may continue the cover on top (the shin's knee pad continues the thigh's knee
  cover). Parts must hold up in stand, knee-raise and deep-crouch poses with plain rotation, with
  no gap or seam at a joint.
- **Animation readability.** Players read opponents by pose and timing:
  - Key poses (startup, first active frame, recovery) have recognizable anticipation and a
    distinct silhouette, with timing that matches the move's frame data. Pose outline comes
    before surface detail.
  - Deliberate ambiguity (shared startup, feints, mix-ups) is allowed. Each instance is a
    decision recorded in the move's authoring notes; an unrecorded look-alike is a defect.
  - Review evidence for a character's moves shows the key poses side by side. The Character Lab
    (`/labs/character`) produces it: pick the move and screenshot its key poses.

## Specials and normals

Decided by the owner on 2026-12-25 after playtesting the Dervish (ticket 0671), for every
fighter: **all special moves should look special, and all basic moves should look pretty
basic.** A normal is a plain, quick strike; a special is unmistakable, from its pose, its hold,
an effect and a sound that no normal has. The rule binds every fighter, and the
designs of later fighters (#643) follow it. **(implemented: the Bishop, the Dervish and the mannequin,
`tests/specials.test.ts` of each)**

- **Classes.** A **special** is a move whose command has a motion of two or more steps (a
  quarter circle, a dragon punch, a half circle). A **mechanic move** is a move on the A4 press,
  the button of the fighter's own mechanic (the Dervish's `whirl`, the Bishop's `testament`): it
  keeps its own mark, which shows a state change, and is outside the rule. Every other move is a
  **normal**: the plain presses, the one-direction command normals (`finger-wag`, `box-drop`),
  the throws and the guard cancels. A **grounded normal** is a normal whose stance is standing or
  crouching, throws and guard cancels included.
- **Comparison moves.** A special is set against the standing normals on its button (a plain
  press of that button, or one direction with it), in every mode the fighter has (both
  Testaments for the Bishop). On a button with no standing normal, against the standing moves of
  its plain press (`enter-trance`, on A4: `spin` and `trance-spin`).
- **What every press plays.** The match fires a `command` event for every recognised command, a
  plain press included, and plays the core `command` cue (one of `command-low`, `command-mid`,
  `command-high`) and spawns `core/command-flash` (size 40, 400 ms) for it. A special fires them
  too; its own cue and effect, on its `move-start`, come on top. A special's cues therefore use
  no command tone and no tone of a normal's hit cue, or it would sound like a press.
- **A special must have:**
  - on `move-start`, an effect and a cue of the fighter's own
    (`mapping.moves[<id>]['move-start']`); a projectile move keeps its `projectile-spawn` entry
    as well;
  - when it has a hitbox or a projectile, a `hit` entry with an effect and a cue of its own,
    neither the fighter's `events.hit` ones;
  - a startup effect at least twice the size of the fighter's `events.hit` effect, living at
    least 400 ms, and bigger than and at least as long-lived as every normal's effect (below);
  - a held pose: its longest still run in the active and recovery frames is at least 6 frames
    and longer than that of every grounded normal of the fighter. The Bishop and the Dervish
    hold their first recovery pose, a finishing pose, for 10 frames (`hold` of `move` in their
    `src/clips.ts`), inside the move's duration;
  - a bigger pose: its largest key pose is bigger than that of each of its comparison moves.
- **A normal must not have:** a `move-start` entry (it starts with the command flash and tone
  alone); an effect or a cue id that a special maps; an effect bigger than, or longer-lived than,
  any special's startup effect of the fighter. A **normal's cues** are the core `command` cue and
  its hit cue (its own `hit` entry, else `events.hit`); a **normal's tones** are their
  `variations`; a **normal's effects** are `core/command-flash` and its hit effect (its own, else
  `events.hit`). No tone of a cue a special maps (`move-start`, `hit`, `projectile-spawn`) may be
  a normal's tone. With the synthesized `TONES` of today that leaves five tones to the specials
  (`jump-voice`, `land-thud`, `wall-sting`, `round-bell`, `ko-boom`); `switch-low` and
  `switch-high` are a mechanic move's (the Bishop's two Testament switches).
- **Sharing allowed.** A trance move may share effects, cues and tones with its plain move;
  `over-turn` and `under-turn` share the whirl spend mark; specials share tones with each other
  and with mechanic moves. The other core cues (a block, a landing, a jump, a KO) play for every
  move alike and are outside the rule. One recorded exception: `updraft`'s hit keeps the
  Dervish's whirl gain mark `dervish/whirl-build` (it is a building move, like his A4 moves),
  with a cue of its own.
- **Measures.** An effect's size is a sprite's `size` or a particle burst's `2 × distance`, its
  life `lifetimeMs`. A move's **pose hold** is its longest run of consecutive active and recovery
  frames whose sampled bones are equal (to a millionth, since a held pose is interpolated
  between two equal keys). A move's **pose size** is the largest, over the key frames of its
  clip (the frames keyed for the torso), of the bounding-box area, in rig space, of the bone
  segments under the drawn slots, body and props (the x and y extent of `drawnSpan` in the
  character's `tests/poses.ts`). The mannequin has no bone keyed in every clip, so its key
  frames are the frames keyed on any bone track of the clip. A fighter without an `events.hit`
  (the mannequin) is measured against the match default it shows: `core/hit-spark` (120) and the
  `hit` cue.

**Check results (2026-12-26, ticket 0671).** Pose holds: every special of the Bishop and the
Dervish holds 10 frames; every grounded normal 1, but the Bishop's `knuckle-rap`, 8 (its
recovery pose is the crouch itself). Pose sizes (thousands of square world units), each special
against its comparison moves:

| Fighter | Special                           | Size | Comparison moves (size)                                      |
| ------- | --------------------------------- | ---- | ------------------------------------------------------------ |
| Dervish | `reel`, `trance-reel`             | 40.9 | `streamer-snap` (27.3)                                       |
| Dervish | `updraft`                         | 40.5 | `streamer-lash` (33.8)                                       |
| Dervish | `over-turn`, `trance-over-turn`   | 40.8 | `streamer-lash` (33.8)                                       |
| Dervish | `under-turn`, `trance-under-turn` | 38.3 | `palm` (35.6)                                                |
| Dervish | `enter-trance`                    | 37.3 | `spin`, `trance-spin` (34.2)                                 |
| Dervish | `grand-finale`                    | 43.3 | `streamer-lash` (33.8)                                       |
| Bishop  | `outreach`                        | 38.0 | `usher` (17.8), `banner-swing` (37.1)                        |
| Bishop  | `collection`                      | 46.7 | `open-hand` (17.3), `pole-jab` (37.3)                        |
| Bishop  | `chain-swing`                     | 37.9 | `glad-hand` (26.2), `hoist` (32.1), `finger-wag`, `box-drop` |
| Bishop  | `final-appeal`                    | 44.2 | as `chain-swing`                                             |

The mannequin (2026-12-26, ticket 0684): every special holds 10 frames; every grounded normal 2
(`light`, `fury-jab`, the throws) or 3.

| Fighter   | Special    | Size | Comparison moves (size)    |
| --------- | ---------- | ---- | -------------------------- |
| Mannequin | `special`  | 30.8 | `overhead` (25.6)          |
| Mannequin | `super`    | 22.0 | `light`, `fury-jab` (20.5) |
| Mannequin | `fireball` | 23.7 | `heavy` (20.5)             |

- **The Dervish.** Every special gained the finishing pose and its 10-frame hold; `updraft`,
  `under-turn` and `enter-trance` needed it to outsize their comparison moves. `reel`,
  `trance-reel`, `trance-over-turn` and `trance-under-turn` gained a start (a cream rush; a gold
  flare); the four follow-ups a hit (a crimson crash) and `grand-finale` a hit cue; the
  `updraft` gust, the `reel` burst and the spend mark grew. Retuned special cues:
  `dervish/reel` (`hit-thump`, `land-thud` to `land-thud`, `wall-sting`) and
  `dervish/whirl-spend` (`command-low` to `wall-sting`). No normal needed toning down: none maps
  a start, and their effects (the command flash, his hit spark, the ribbon snap) are smaller
  than every special's start.
- **The Bishop.** Every special gained the finishing pose and its 10-frame hold. `outreach`,
  `collection` and `chain-swing` gained a start, `final-appeal` a hit cue; the heavy thud, the
  coin burst and the chain clank grew. Retuned special cues: `bishop/jingle` (`command-high` to
  `round-bell`), `bishop/coins` (`command-high`, `block-clack` to `round-bell`, `land-thud`) and
  `bishop/clank` (`block-clack` to `land-thud`, `wall-sting`). Normals toned down, in
  presentation data: `finger-wag` lost its start (the cream flash at the raised hand and the
  `tut` on `command-mid`, both removed; the raised hand of its long startup is still its tell),
  and `box-drop` no longer shares `outreach`'s heavy thud and its cue (it hits with his glint).
  No normal's clip changed.
- **The mannequin.** Its normals map no start and no effect or cue of their own: nothing
  changed. Its specials (`special`, `super`, `fireball`; ticket 0684) each gained a start (a
  pale mint burst from the chest, 240 across or more, and a cue), `special` and `super` a hit
  effect and cue, the fireball a hit cue off the core thump, and each the finishing pose with
  its 10-frame hold, which all three needed to outsize their comparison moves. Its A4 moves
  (`lunge`, `wall-bounce`) are in the mechanic move class and unchanged. No frame data, hitbox
  or strike pose changed.

## Moves and boxes

**(implemented: `fighterCombatDataSchema` in `@mortal-doctrine/combat`)** A fighter's combat
data is gameplay data: plain TypeScript or JSON validated by the schema, never derived from
animation. This section is the authoring summary; the exact rules, with the frame tables, are
in the [combat README](../packages/combat/README.md) (Data, Hits, Blocking, Buffer and cancels,
Combos).

- **Units.** Every number is an int32. Durations (startup, active, recovery, hitstop, hitstun,
  blockstun, the buffer) are integer frames at 60 Hz; positions and sizes are sub-units;
  pushback and launch are sub-units per frame; damage and health are plain integers
  (`maxHealth` 1000 in the placeholder set); combo `scaling` is integer percentages.
- **Frame data.** A move has `startup ≥ 0`, `active ≥ 1` and `recovery ≥ 0` frames, numbered
  `0..T−1` with `T = startup + active + recovery`. A command firing on frame F shows move frame
  `k` after tick `F + k`; the fighter is neutral after tick `F + T`. Hitbox ranges lie inside the
  active window; hurtbox ranges replace the stance defaults on their frames (empty = no
  hurtbox).
- **Box space and facing.** A box is `{ x, y, width, height }`: the left and bottom edges'
  offsets from the fighter origin (bottom centre of the pushbox), +y up, authored **facing
  right**. The engine mirrors by `facing`; never author a left-facing copy. Boxes overlap only
  strictly (touching edges do not hit).
- **Hit groups.** Each hitbox belongs to a `group`: a group hits at most once per move
  instance, so a multi-hit move uses one group per hit; several boxes of one group on a frame
  are alternatives (list the sweetspot first), and one group may span several ranges.
- **Guard levels.** Each hitbox has a `level`: `high` (overhead: a crouching guard fails),
  `mid` (any guard) or `low` (a standing guard fails), plus `blockstun`, `blockPushback` and an
  optional `chip`.
- **Cancels.** `cancels: [{ into, from, to, on }]` (required, `[]` for none): on move frames
  `from..to` the move can be cancelled into `into` (a move of the same data) when `on` holds:
  `hit`, `block`, `either` or `always`. Move-list order is priority among several. The target's
  stance must be the fighter's, so the schema rejects an entry from a standing move into a
  crouching one, and from a crouching move into a standing one unless the crouching move leaves
  the ground (a `motion` range with `vy > 0`).
- **Motion.** Optional `motion: [{ from, to, vx, vy }]`: on move frames `from..to` (inclusive,
  ascending, non-overlapping) the move sets the fighter's velocity in sub-units/frame, `vx`
  toward its own facing (authored facing right) and `vy` up. Movement's walls, separation limit
  and pushboxes still apply; `vy > 0` on the ground lifts the fighter off it. Outside the ranges
  friction or gravity act on what is left, so end a lunge with a `vx: 0` range to stop it dead.
- **Proximity guard.** Optional `proximity: { x, y, width, height }`: one box, authored facing
  right like a hitbox, that projects on move frames `0..startup + active − 1` (startup and
  active, never recovery). An opponent that is grounded and neutral, holds back without up and
  has a hurtbox overlapping the box guards instead of walking away; boxes that only touch do not
  overlap. Make it reach at least as far as the move's hitboxes. Absent: no guard, so a standing
  opponent holding back walks out of range.
- **Air-unblockable.** Optional `airUnblockable: true`: an airborne defender cannot block the
  move even with `airBlock` on. Absent means air-blockable. It changes nothing on the ground.
- **Launch and knockdown.** Optional hitbox fields: `launchGrounded: true` launches a grounded
  defender with the hitbox's `launch` (whose `vy` must then be above 0), and
  `knockdown: { on: 'hit' | 'landing', frames }` puts the defender down for `frames` (on the hit
  for a grounded, unlaunched defender with `on: 'hit'`, else when it lands); a fixed 12-frame
  wake-up follows, and nothing hits a downed fighter. Use a short `frames` for a soft knockdown
  and a long one for a hard knockdown.
- **Counter-hit bonus and bounces (#324).** Optional hitbox fields: `counter` overrides any of
  the reaction fields (`damage`, `hitstop`, `hitstun`, `pushback`, `launch`, `launchGrounded`,
  `knockdown`, `bounce`) when the hit lands on an opponent in the startup or active frames of
  its own move; leave it out when a counter-hit should only be flagged. `bounce: { surface:
'wall' | 'ground', vx, vy, max }` makes an airborne or launched opponent rebound off the wall
  or the ground, at most `max` times per combo per surface; a wall bounce needs `knockdown`, a
  ground bounce `vy` above 0. Details in the combat README's Counter-hits and bounces section.
- **Throws (#323).** Optional move field
  `throw: { box, frames, damageFrame, damage, x, knockdown, tech: { window, recovery, pushback } }`.
  `box` is one box authored facing right, live on the move's active frames; a grounded,
  unstunned, unprotected opponent whose hurtbox it overlaps is thrown, guard or not. `frames` is
  the paired sequence's length; `damage` lands on sequence frame `damageFrame`; on frame `frames`
  the opponent is released `x` in front of the thrower (negative: behind) and is down for
  `knockdown` frames. The thrown fighter's own throw command on sequence frames `1..window`
  breaks it: both take `recovery` frames of blockstun and `pushback` apart, unless the fighter was
  grabbed in its own move's recovery, which cannot be teched
  ([ADR 0010](decisions/0010-no-throw-tech-out-of-recovery.md)). Rules: a throw move
  has no hitboxes, is not `airborne`, and `window` stays below `damageFrame`; keep `recovery`
  above the fighter's `buffer`. Fighter field `throwProtection` (frames, absent = 0) makes a
  fighter unthrowable for that long after each `stun-end`. Details in the combat README's Throws
  section.
- **Resources (#326).** Fighter field `resources: [{ id, max, start }]` declares this fighter's
  named meters (ids unique, kebab-case, list order is the display order; `0 ≤ start ≤ max`,
  `max > 0`). A move's `cost: { resource, amount }` and a cancel entry's `cost` are checked when
  the move would start and spent on that tick (a costed cancel costs the entry plus the target);
  gains are lists of amounts: `gainOnHit` and `gainOnBlock` on a hitbox (per group, to the
  attacker), `gainOnWhiff` on a move, `gainOnBeingHit` on the fighter. Every name must be one of
  this fighter's own resources; throws take no cost or whiff gain. To make a cheaper fallback,
  give the costed move a motion input and list it before the plain-button move it also fires.
  Sizes and prices are M4 design decisions; the `./testing` values are placeholders.
- **Actions out of stun (#339).** Move field `fromStun: { hitstun?: entry, blockstun?: entry }`
  (at least one) lets a grounded, non-throw move start while its fighter is in that stun; each
  entry is `{ cost?, after?, limit? }`: a cost on top of the move's own, the unfrozen ticks of
  the stun to wait first, and the uses per round. Give such a move a command no other move
  shares (a buffered press starts it on the first eligible tick of a stun) and a stance for
  each guard it should answer (a crouching guard needs a `crouching` move). It can also start
  from neutral like any move, without the entry's cost: list it after the moves its input also
  fires, or give it a `cost` of its own. It always ends the opponent's combo. Whether a
  character has such a move is an M4 design decision. Details in the combat README's Actions
  out of stun section.
- **Projectiles (#327).** Move field
  `projectile: { frame, offset: { x, y }, velocity: { vx, vy }, hitbox, lifetime, hits?, limit? }`
  spawns one projectile on move frame `frame` (below the move's total) at the fighter origin plus
  `offset`, flying at `velocity` (sub-units a tick; `vx` forward, `vy` up; constant). `hitbox` is
  a full strike hitbox (same fields and rules, `group` unused) relative to the projectile, all
  authored facing right. `lifetime` (ticks), `hits` (default 1) and `limit` (projectiles of this
  move on screen, default 1) are positive. Keep the speed below the hitbox's width plus the
  narrowest hurtbox's, or it can fly through a fighter between two ticks. The move needs no
  hitbox of its own. Its `hitstop` holds only the defender and the projectile; the owner keeps
  running, so the advantage includes it. Details in the combat README's Projectiles section.
- **Named state (#542).** Fighter field `state` declares this fighter's own named values, in
  display order (ids unique, kebab-case): a counter `{ kind: 'counter', id, min, max, start }`
  (`min < max`, `min ≤ start ≤ max`; a flag is a counter `0..1`) or a mode
  `{ kind: 'mode', id, values, frames? }` (at least two unique value names, the first is the
  default; `frames` makes it timed: it returns to the default that many unfrozen ticks after it
  was entered, and hitstop does not count). Only effects change them, each a typed entry naming
  one of this fighter's own states: `{ op: 'set', state, value }` and
  `{ op: 'add', state, amount }` on a counter (`add` stops at `min` and `max`),
  `{ op: 'enter', state, value }` on a mode, `{ op: 'clear', state }` on either (back to `start`
  or the default). Effects are non-empty lists at three points, applied in list order to the
  fighter whose move it is: `onStart` on a move (its start tick, a throw move included), `onHit`
  and `onBlock` on a hitbox (per group; a counter-hit is a hit; not on a projectile's hitbox).
  Nothing resets a state implicitly (no move end, stun, knockdown or combo end): use a timed mode
  for a temporary state, or a `clear` on the move that should end it. There is no effect on the
  opponent. Details in the combat README's Named state section.
- **Conditions (#543).** Move field `requires` and cancel entry field `requires` are non-empty
  lists of typed conditions on this fighter's own state and resources; all must hold (no `or`,
  `not` or nesting: author a second move or cancel entry for an alternative). Three kinds:
  `{ kind: 'mode', state, value }` (the mode is at `value`),
  `{ kind: 'counter', state, compare, value }` and
  `{ kind: 'resource', resource, compare, value }`, with `compare` one of `'eq'`, `'gte'`,
  `'lte'` (the current value on the left) and `value` inside the counter's `min..max` or the
  resource's `0..max`. A flag is a counter `0..1`: set is `eq` 1, unset `eq` 0. A move's
  `requires` applies however it starts (neutral, a cancel, out of a stun); a cancel entry's
  applies to that entry, on top of the target's. They are read on the tick the move would start,
  where `cost` is: after the timed modes' timers and a completed move's whiff gain, before the
  cost is spent and before `onStart`. A move whose conditions fail is skipped like one whose
  cost cannot be paid: the next matching move in list order starts, so order two moves on one
  command from the most specific to the fallback. There are no conditions on the opponent,
  distance or health, and none on a `fromStun` entry, a hitbox or a projectile. Details in the
  combat README's Conditions section.
- **Fighter data fields.** `maxHealth`, `buffer` (input buffer frames, 0 = none), `moves` (ids
  unique, kebab-case per Identifiers, list order is priority; each `command` names a command
  definition id), the default `hurtboxes` per stance (`standing`, `crouching`, `airborne`) and
  the optional `scaling` (combo damage percentages by hit number) and `maxAirHits` (juggle
  limit). `airBlock` (optional boolean, off when absent) lets this fighter block in the air by
  holding back: every `level`, with the hitbox's `blockstun`, `blockPushback` and `chip`, except
  moves flagged `airUnblockable`. `refillOnComboEnd` is for training playgrounds only, never for
  match content.

## Character definition

**(implemented: `parseCharacterDefinition` in `@mortal-doctrine/simulation`, `loadCharacter` and
`checkCharacterTextures` in `@mortal-doctrine/match-view`; `@mortal-doctrine/character-mannequin`
exports the first one, which the game, the Combat Sandbox and the Integration Lab load, M3.06)**

A character package exports one character definition: plain, JSON-serializable data that names
everything a fighter is built from.

```ts
{
  schemaVersion: 1,
  id: 'monk', // the character id (Identifiers)
  name: 'The Monk', // display name
  gameplay: { combat, commands, movement },
  presentation: {
    rig,
    clips,
    // Optional: the character's own presentation (M4.05).
    effects: [{ id: 'monk/chi-burst', kind: 'sprite', lifetimeMs: 300, colour: 0x40ff80, size: 30 }],
    cues: [{ id: 'monk/chi-chime', bus: 'sfx', variations: ['command-high'] }],
    mapping: {
      events: { hit: { effect: 'monk/chi-burst', cue: 'monk/chi-chime' } },
      moves: { 'chi-ball': { 'projectile-spawn': { effect: 'monk/chi-burst' } } },
    },
    projectiles: { 'chi-ball': 'chi-ball' }, // move id -> manifest texture id
    alternate: { robe: 0x8094c0 }, // rig attachment id -> colour its texture is multiplied by
  },
}
```

- `gameplay` is the simulation's part: `combat` is the fighter's combat data (Moves and boxes),
  `commands` the command definitions its moves name, in priority order, and `movement` its
  movement parameters. Simulation-layer code parses it with `parseCharacterDefinition` and never
  imports rig, clip or presentation code.
- `presentation` is the match view's part: `rig` is the authored rig and `clips` the authored
  clips, inline, under the keys of match-view's `ClipTable` (`moves` and `throws` are records
  keyed by move id; `hitstun` and `blockstun` are `{ standing, crouching }`; the single clips
  are `airStun`, `landing`, `falling`, `down`, `wakeup`, `thrown`, `idle`, `walk`, `crouch`,
  `air`, and the match clips `intro`, `win`, `timeOutLoss` and `ko`, M4.04). Angles are in
  degrees; the rig and clip loaders convert them once. Two optional entries follow a fighter's
  named state: `neutral: { state, values }` gives the four neutral clips by the value of one
  mode (#599), and `stateAttachment: { state, slot, values }` sets one rig slot's attachment by
  the value of one counter, in every pose (#664: the Dervish's whirl count); a third,
  `attachmentsByMode: { state, values }`, sets rig slots' attachments (slot id to attachment id)
  by the value of one mode, in every pose (#666: the face of the Dervish's trance); a value not
  listed changes nothing.
- `presentation` may also carry the character's own look and sound, all optional:
  - `effects`: effect definitions (`@mortal-doctrine/effects`), ids `<character>/<name>`;
  - `cues`: `{ id, bus, variations }`, ids `<character>/<name>`. Cues are synthesized tones:
    `variations` name sound ids of `TONES` in `@mortal-doctrine/audio`. There are no recorded
    sounds and no per-character sound manifest yet;
  - `mapping`: which of them an event of the character shows and plays. `events` is keyed by
    event type, one of `hit`, `block`, `move-start`, `projectile-spawn`; `moves` is keyed by move
    id, then by event type. An entry is `{ effect?, offset?, cue? }` (`offset` in sub-units from
    the effect's anchor: the contact point, the projectile's spawn point, or the fighter; it is
    in world space, +x right and +y up, and is not mirrored by the fighter's facing). A
    `hit` or `block` belongs to its attacker, a `move-start` or `projectile-spawn` to its player.
    The move's entry comes first, then the character's entry for the type, then the `core/`
    default, for the effect and for the cue separately. Other event types always use the core
    defaults;
  - `projectiles`: for a projectile-spawning move, the id of the manifest texture its projectile
    is drawn with. The art is authored facing right, centred on the image, and is drawn as wide
    as the projectile's hitbox and mirrored when it flies left. Without an entry the projectile
    is a disc tinted by player;
  - `alternate` **(implemented)**: player 2's colour scheme in a mirror match, a record from a rig
    attachment id to a 24-bit colour (an integer `0..0xffffff`, like an effect's `colour`). The
    renderer multiplies that attachment's texture by the colour, per channel
    (`base * tint / 255`), so a tint can only darken; an attachment not listed is drawn
    unchanged. `mountMatchStage` applies it to player 2's fighter exactly when both players'
    characters have the same `id`; in any other match, and for player 1, nothing is tinted.
    Choose tints whose result differs from the original in lightness, not in hue alone, and
    stays clear of a dark background. Colour only: it adds no symbol, lettering or garment.
- The definition composes the existing schemas (combat data, command list, movement parameters,
  rig, clip) and redefines none. It is strict: an unknown key is an error.
- The asset manifest location is derived from `id`, not authored:
  `/content/character-<id>/manifest.json` (Asset manifests, ADR 0008). A `manifest` key is
  rejected.
- Loading (`loadCharacter`) rejects an unknown `schemaVersion`, then checks, naming the failing
  path (`character.gameplay.combat.moves.2.command`, `character.presentation.clips.moves.jab`):
  every move's command exists; every move has a clip of its length, and every throw a sequence
  clip of its length; the four match clips exist (`character.presentation.clips.win`); every
  clip's bone channels name bones of the rig; own effect and cue ids
  start with `<character>/` and are unique, and cue variations are known sounds
  (`character.presentation.cues.0.variations.1`); the mapping names moves of the definition and
  the character's own effects and cues (`character.presentation.mapping.moves.<move>`,
  `character.presentation.mapping.events.hit.effect`); `projectiles` names moves that spawn a
  projectile (`character.presentation.projectiles.<move>`); `alternate` names attachments of the
  rig (`character.presentation.alternate.<attachment>`). Once the manifest is loaded,
  `checkCharacterTextures` checks that every rig attachment has a texture of its id and that
  every projectile texture is in the manifest.
- Not in the definition: constraints and meshes, atlases, recorded sounds, camera behaviour.

## Arena presentation data

**(implemented: `parseArena` in `@mortal-doctrine/arena`)**

```json
{
  "schemaVersion": 1,
  "id": "placeholder",
  "groundLine": 10000,
  "visualBounds": { "left": -4000, "right": 100000 },
  "layers": [
    { "id": "sky", "parallax": 0, "images": [{ "texture": "sky", "x": -4000, "y": 0 }] },
    { "id": "ground", "parallax": 1, "images": [{ "texture": "ground", "x": -4000, "y": 0 }] }
  ]
}
```

- Coordinates are integer world sub-units, +x right, +y up. `groundLine` is the authored y drawn
  at gameplay y = 0.
- `visualBounds` is the world x the camera may show; its centre is the parallax reference.
- `layers` are back to front with unique kebab-case ids. `parallax` is in [0, 1]: 1 moves with
  the gameplay plane, 0 is fixed on screen; horizontal only.
- An image names a texture id of the arena's asset manifest; `(x, y)` is its bottom-left corner.
  Its size is the texture's logical size, 1 logical px = 1 world unit (a 192×64 px `@2x` file
  covers 9600×3200 sub-units). Images are never flipped, stretched or tiled.
- This is presentation data only: gameplay bounds are arena rules in simulation state.

## Asset manifests

**(implemented: `loadTextureManifest` / `parseTextureManifest` in `@mortal-doctrine/renderer`)**

Each content package keeps assets in `assets/` with an `assets/manifest.json`:

```json
{
  "schemaVersion": 1,
  "textures": { "robe-torso": "textures/robe-torso@2x.png" }
}
```

- Paths are relative to the manifest, forward slashes, no `..`, no control characters or
  leading/trailing spaces.
- The app that composes a content package serves its `assets/` unmodified at
  `/content/<package name without scope>/` on the app's own origin (dev middleware plus a copy
  into `dist/content/<name>/` at build), so the manifest URL is
  `/content/<name>/manifest.json`. Both apps do it with the shared plugin
  `scripts/content-assets.ts`: `apps/game/vite.config.ts` and `apps/studio/vite.config.ts`
  serve `/content/arena-training-hall/` and `/content/arena-church/`. See ADR 0008.
- Texture files: `<attachment-or-name>@2x.png`, kebab-case. A character's manifest holds its rig
  attachments' textures and its projectile textures.
- Every content file (manifest, rig, animation set, move list) has an integer `schemaVersion`;
  loaders validate with the Zod schema for that version and reject unknown versions.
