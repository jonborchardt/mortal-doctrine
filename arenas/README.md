# arenas/

One workspace package per stage: `arenas/<id>/`, named `@mortal-doctrine/arena-<id>`, layer
`content`. Two exist: [`training-hall`](training-hall/README.md), drawn by the game, and
[`church`](church/README.md), the Christian fighter's home, drawn by the Studio's Arena Lab and
Combat Sandbox (the game plays in it from M4.15). An app serves a package's `assets/` at
`/content/<package name without scope>/` (ADR 0008); the game and Studio both serve both.

Rules (enforced by `pnpm check:boundaries`): depend only on public engine entry points; never on a
character or another arena. See [docs/content-conventions.md](../docs/content-conventions.md).
