import { Container, Graphics, Text } from 'pixi.js';
import type { Renderable } from '@mortal-doctrine/renderer';
import { hudStep, type HudMemory, type HudView } from './hud-model';

// Screen-space layout in logical pixels: a 60 px margin at each side and a 40 px gap around the
// centre line between the bars; each bar's fill is anchored at its outer end.
const MARGIN = 60;
const BAR = { gap: 20, y: 20, height: 18 } as const;
const COMBO_Y = 48;
const COLOURS = { back: '#1c1a22', trail: '#d9534f', health: '#e8c547', frame: '#f2efe6' } as const;
const COMBO_STYLE = {
  fontFamily: 'monospace',
  fontSize: 20,
  fontWeight: 'bold',
  fill: COLOURS.frame,
  stroke: { color: COLOURS.back, width: 4 },
} as const;

export interface Hud extends Renderable {
  /** What the last `update` showed (the test hook); `undefined` before the first. */
  readonly view: HudView | undefined;
}

/**
 * The combat HUD on the `overlay` layer, in screen space (it ignores `frame.view`): both health
 * bars with their trailing segment and each attacker's combo readout, from the drawn snapshot
 * and events through `hudStep`. The caller registers it with `ArenaRenderer.register` (after the
 * box overlay, so it draws on top); the renderer's destroy destroys it. `viewportWidth` is the
 * canvas width in logical pixels (the stage's `viewport.width`).
 */
export function createHud(viewportWidth: number): Hud {
  const centreX = viewportWidth / 2;
  const barWidth = centreX - MARGIN - BAR.gap;
  const container = new Container({ label: 'combat-hud' });
  const bars = new Graphics({ label: 'health-bars' });
  // Each bar's outer end: player 1's on the left, player 2's on the right.
  const outers = [MARGIN, viewportWidth - MARGIN] as const;
  // Player 1's readout under its bar on the left, player 2's on the right.
  const combos = ([0, 1] as const).map((player) => {
    const text = new Text({ text: '', style: COMBO_STYLE, label: `combo-p${player + 1}` });
    text.anchor.set(player, 0);
    text.position.set(outers[player], COMBO_Y);
    text.visible = false;
    return text;
  });
  container.addChild(bars, ...combos);
  let memory: HudMemory | undefined;
  let view: HudView | undefined;
  return {
    layer: 'overlay',
    container,
    get view() {
      return view;
    },
    update({ state, events }) {
      if (container.destroyed) return;
      ({ memory, view } = hudStep(memory, state, events));
      bars.clear();
      view.forEach(({ health, trail, combo }, player) => {
        const outer = outers[player]!;
        // From the outer end inward.
        const rect = (fraction: number) => {
          const width = barWidth * fraction;
          return bars.rect(player === 0 ? outer : outer - width, BAR.y, width, BAR.height);
        };
        rect(1).fill(COLOURS.back);
        if (trail > 0) rect(trail).fill(COLOURS.trail);
        if (health > 0) rect(health).fill(COLOURS.health);
        rect(1).stroke({ width: 2, color: COLOURS.frame });
        const text = combos[player]!;
        text.visible = combo !== null;
        // Labelled with the attacker, so the readout says whose combo it is.
        if (combo)
          text.text = `P${player + 1} · ${combo.hits} ${combo.hits === 1 ? 'hit' : 'hits'} · ${combo.damage} damage`;
      });
    },
    destroy() {
      if (container.destroyed) return;
      container.destroy({ children: true });
    },
  };
}
