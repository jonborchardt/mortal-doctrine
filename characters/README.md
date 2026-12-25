# characters/

One workspace package per fighter: `characters/<id>/`, named `@mortal-doctrine/character-<id>`,
layer `content`. Three exist:

- [`mannequin`](mannequin/README.md), the placeholder fighter as the first character package
  (M3.05), loaded by the game, the Combat Sandbox and the Integration Lab (M3.06);
- [`bishop`](bishop/README.md), the Christian fighter of M4: his gameplay (M4.08: moves, the
  Testament mechanic, frame data and headless playstyle and counterplay evidence) and his rig,
  part art and blocked-in clips (M4.09). The Character Lab and the Animation Lab list him and
  the Combat Sandbox mounts him; his move animation, effects and sounds are M4.10;
- [`dervish`](dervish/README.md), the Muslim fighter of M4: his gameplay (M4.11: moves, the
  Whirl mechanic, frame data and headless playstyle and counterplay evidence) and his rig, part
  art and blocked-in clips (M4.12). The Character Lab and the Animation Lab list him and the
  Combat Sandbox mounts him; his move animation, effects and sounds are M4.13.

Rules (enforced by `pnpm check:boundaries`): depend only on public engine entry points; never on
another character or an arena. See [docs/development.md](../docs/development.md#adding-a-character)
and [docs/content-conventions.md](../docs/content-conventions.md).
