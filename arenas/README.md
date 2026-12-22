# arenas/

One workspace package per stage: `arenas/<id>/`, named `@mortal-doctrine/arena-<id>`, layer
`content`. One exists: [`training-hall`](training-hall/README.md), drawn by the game. An app serves a
package's `assets/` at `/content/<package name without scope>/` (ADR 0008); the game and Studio
both serve `training-hall`.

Rules (enforced by `pnpm check:boundaries`): depend only on public engine entry points; never on a
character or another arena. See [docs/content-conventions.md](../docs/content-conventions.md).
