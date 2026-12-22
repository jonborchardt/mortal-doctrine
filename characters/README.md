# characters/

One workspace package per fighter: `characters/<id>/`, named `@mortal-doctrine/character-<id>`,
layer `content`. One exists: [`mannequin`](mannequin/README.md), the placeholder fighter as the
first character package (M3.05), loaded by the game, the Combat Sandbox and the Integration Lab
(M3.06). Real fighters arrive in M4.

Rules (enforced by `pnpm check:boundaries`): depend only on public engine entry points; never on
another character or an arena. See [docs/development.md](../docs/development.md#adding-a-character)
and [docs/content-conventions.md](../docs/content-conventions.md).
