import { Container, Graphics, Text } from 'pixi.js';
import type { Renderable } from '@mortal-doctrine/renderer';
import { hudStep, type HudMemory, type HudState, type HudView } from './hud-model';
import { matchHud, type MatchHudView } from './match-hud';

// Screen-space layout in logical pixels: a 60 px margin at each side and a 40 px gap around the
// centre line between the bars; each bar's fill is anchored at its outer end.
const MARGIN = 60;
const BAR = { gap: 20, y: 20, height: 18 } as const;
// Each resource a thin outlined bar, half the health bar's length, in rows under it, with its id
// beside its inner end; the combo readout moves down one row per resource and per named-state
// row (see `STATE`).
const RESOURCE = { y: 44, height: 6, row: 12, labelGap: 6 } as const;
// Each named state on its own row under the resources, from the bar's outer end: a counter as
// square pips with its id beside them, a mode (and a counter of more than `maxPips`) as text.
const STATE = { pip: 6, step: 9, maxPips: 10 } as const;
const COMBO_Y = 48;
// The match part (M4.04): each name above its bar's outer end, the timer in the gap between the
// bars, the round-win markers under each bar's inner end and the announcement centred.
const NAME_Y = 2;
const MARKER = { y: 48, radius: 5, step: 14 } as const;
const ANNOUNCEMENT_Y = 104;
// A dark plate behind the timer and the announcement, so their fill reads at least 4.5:1 over
// any arena (a light fixture behind the stage centre too). Sized from the monospace text without
// measuring it (headless runs have no canvas): `advance` em per character, one em high, plus
// the casing stroke and this padding. ponytail: an estimate; a font wider than 0.62 em overhangs.
// `timerPadX` is narrower so a two-digit timer's plate clears the bars.
const PLATE = { alpha: 0.9, advance: 0.62, padX: 6, timerPadX: 2, padY: 2 } as const;
const COLOURS = { back: '#1c1a22', trail: '#d9534f', health: '#e8c547', frame: '#f2efe6' } as const;
/** Resource fills by data position, repeating: a light and a dark hue. */
const RESOURCE_COLOURS = ['#8fe0ff', '#9b5de5'] as const;
const LABEL_STYLE = {
  fontFamily: 'monospace',
  fontSize: 11,
  fill: COLOURS.frame,
  stroke: { color: COLOURS.back, width: 3 },
} as const;
const NAME_STYLE = { ...LABEL_STYLE, fontSize: 13, fontWeight: 'bold' } as const;
const TIMER_STYLE = {
  fontFamily: 'monospace',
  fontSize: 18,
  fontWeight: 'bold',
  fill: COLOURS.frame,
  stroke: { color: COLOURS.back, width: 4 },
} as const;
const ANNOUNCEMENT_STYLE = {
  ...TIMER_STYLE,
  fontSize: 48,
  stroke: { color: COLOURS.back, width: 8 },
} as const;
const COMBO_STYLE = {
  fontFamily: 'monospace',
  fontSize: 20,
  fontWeight: 'bold',
  fill: COLOURS.frame,
  stroke: { color: COLOURS.back, width: 4 },
} as const;

/**
 * The bottom, in logical pixels, of `rows` persistent rows (resources and named states) under the
 * health bars: where the HUD's meter and state rows end. Exposed through the `testing` entry.
 */
export const hudRowsBottom = (rows: number) => RESOURCE.y + rows * RESOURCE.row;

/**
 * A named state's text: a mode's id and value name, with its whole seconds left while timed; a
 * counter's id beside its pips, or `<id> <value>/<max>` when it has none.
 */
function stateText(entry: HudState, pips: boolean): string {
  if (entry.kind === 'counter') return pips ? entry.id : `${entry.id} ${entry.value}/${entry.max}`;
  const seconds = entry.framesLeft === undefined ? '' : ` ${Math.ceil(entry.framesLeft / 60)}`;
  return `${entry.id} ${entry.value}${seconds}`;
}

export interface Hud extends Renderable {
  /** What the last `update` showed (the test hook); `undefined` before the first. */
  readonly view: HudView | undefined;
  /** The match part the last `update` showed (`matchHud`); `undefined` before the first. */
  readonly match: MatchHudView | undefined;
}

/**
 * The combat HUD on the `overlay` layer, in screen space (it ignores `frame.view`): both health
 * bars with their trailing segment, each player's resources as thin outlined bars under its
 * health bar (filled `amount / max` from the outer end, labelled with the resource id at the inner
 * end), its named state in rows under those (a counter as pips, a mode as its value's name, a
 * timed mode with its whole seconds left) and each attacker's combo readout below them, from the
 * drawn snapshot and events through `hudStep`; with `names` (player 1's, player 2's), each name
 * above its bar; with a `match` slice
 * (`matchHud`), the round timer between the bars, the round-win markers under each bar's inner
 * end and the announcement centred on the stage, the timer and the announcement each on a dark
 * plate; the combo readouts are hidden while an announcement shows. The caller registers it with
 * `ArenaRenderer.register` (after the box overlay, so it draws on top); the renderer's destroy
 * destroys it. `viewportWidth` is the canvas width in logical pixels (the stage's
 * `viewport.width`).
 */
export function createHud(viewportWidth: number, names?: readonly [string, string]): Hud {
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
  if (names) {
    names.forEach((name, player) => {
      const text = new Text({ text: name, style: NAME_STYLE, label: `name-p${player + 1}` });
      text.anchor.set(player, 0);
      text.position.set(outers[player], NAME_Y);
      container.addChild(text);
    });
  }
  // The timer and the announcement on their plates, created on the first draw of a match and
  // reused.
  let matchTexts:
    { readonly plates: Graphics; readonly timer: Text; readonly announcement: Text } | undefined;
  const createMatchTexts = () => {
    const plates = new Graphics({ label: 'match-plates' });
    const timer = new Text({ text: '', style: TIMER_STYLE, label: 'timer' });
    timer.anchor.set(0.5, 0.5);
    timer.position.set(centreX, BAR.y + BAR.height / 2);
    const announcement = new Text({ text: '', style: ANNOUNCEMENT_STYLE, label: 'announcement' });
    announcement.anchor.set(0.5, 0.5);
    announcement.position.set(centreX, ANNOUNCEMENT_Y);
    container.addChild(plates, timer, announcement);
    return { plates, timer, announcement };
  };
  // Resource and named-state texts per player, created on first need (after the combo readouts)
  // and reused.
  const texts: Record<'resource' | 'state', Text[][]> = { resource: [[], []], state: [[], []] };
  const textOf = (kind: 'resource' | 'state', player: number, index: number): Text => {
    const own = texts[kind][player]!;
    const existing = own[index];
    if (existing) return existing;
    const text = new Text({
      text: '',
      style: LABEL_STYLE,
      label: `${kind}-p${player + 1}-${index}`,
    });
    text.anchor.set(player === 0 ? 0 : 1, 0.5);
    own[index] = text;
    container.addChild(text);
    return text;
  };
  let memory: HudMemory | undefined;
  let view: HudView | undefined;
  let match: MatchHudView | undefined;
  return {
    layer: 'overlay',
    container,
    get view() {
      return view;
    },
    get match() {
      return match;
    },
    update({ state, events }) {
      if (container.destroyed) return;
      ({ memory, view } = hudStep(memory, state, events));
      match = matchHud(state);
      // Any announcement hides the combo readouts: a wide plate would reach them.
      const announcing = match.announcement !== null;
      bars.clear();
      view.forEach(({ health, trail, combo, resources, state: named }, player) => {
        const outer = outers[player]!;
        // From the outer end inward.
        const rect = (
          fraction: number,
          length = barWidth,
          y: number = BAR.y,
          h: number = BAR.height,
        ) => {
          const width = length * fraction;
          return bars.rect(player === 0 ? outer : outer - width, y, width, h);
        };
        rect(1).fill(COLOURS.back);
        rect(trail).fill(COLOURS.trail);
        rect(health).fill(COLOURS.health);
        rect(1).stroke({ width: 2, color: COLOURS.frame });
        const length = barWidth / 2;
        resources.forEach(({ id, amount, max }, index) => {
          const y = RESOURCE.y + index * RESOURCE.row;
          rect(1, length, y, RESOURCE.height).fill(COLOURS.back);
          rect(amount / max, length, y, RESOURCE.height).fill(
            RESOURCE_COLOURS[index % RESOURCE_COLOURS.length],
          );
          // The light frame outlines the track, so an empty gauge still shows its extent.
          rect(1, length, y, RESOURCE.height).stroke({ width: 1, color: COLOURS.frame });
          const label = textOf('resource', player, index);
          label.text = id;
          label.visible = true;
          const inner = player === 0 ? outer + length : outer - length;
          label.position.set(
            inner + (player === 0 ? 1 : -1) * RESOURCE.labelGap,
            y + RESOURCE.height / 2,
          );
        });
        for (const unused of texts.resource[player]!.slice(resources.length))
          unused.visible = false;
        const inward = player === 0 ? 1 : -1;
        named.forEach((entry, index) => {
          const y = RESOURCE.y + (resources.length + index) * RESOURCE.row;
          const label = textOf('state', player, index);
          label.visible = true;
          // Pips only for a small range, so data never asks for unbounded drawing.
          const [pips, lit] =
            entry.kind === 'counter' && entry.max - entry.min <= STATE.maxPips
              ? [entry.max - entry.min, entry.value - entry.min]
              : [0, 0];
          // A rectangle is given by its left edge: player 2's pips run leftward from the outer
          // end, so each starts one pip width further left.
          const left = player === 0 ? 0 : STATE.pip;
          for (let pip = 0; pip < pips; pip++) {
            // Lit like health, unlit like the bar's back, each outlined in the frame colour.
            bars
              .rect(outer + inward * pip * STATE.step - left, y, STATE.pip, STATE.pip)
              .fill(pip < lit ? COLOURS.health : COLOURS.back)
              .stroke({ width: 1, color: COLOURS.frame });
          }
          label.text = stateText(entry, pips > 0);
          // Beside the last pip's far edge (the pips' steps less the gap after the last one), or
          // at the outer end without pips.
          const offset =
            pips > 0 ? pips * STATE.step - (STATE.step - STATE.pip) + RESOURCE.labelGap : 0;
          label.position.set(outer + inward * offset, y + STATE.pip / 2);
        });
        for (const unused of texts.state[player]!.slice(named.length)) unused.visible = false;
        const text = combos[player]!;
        text.y = COMBO_Y + (resources.length + named.length) * RESOURCE.row;
        text.visible = combo !== null && !announcing;
        // Labelled with the attacker, so the readout says whose combo it is.
        if (combo)
          text.text = `P${player + 1} · ${combo.hits} ${combo.hits === 1 ? 'hit' : 'hits'} · ${combo.damage} damage`;
      });
      // Lit markers filled like health, unlit like the bar's back; each outlined in the frame
      // colour, from the bar's inner end outward.
      match.markers.forEach((lit, player) => {
        const inner = player === 0 ? centreX - BAR.gap : centreX + BAR.gap;
        const outward = player === 0 ? -1 : 1;
        lit.forEach((on, index) => {
          const x = inner + outward * (MARKER.radius + 1 + index * MARKER.step);
          bars
            .circle(x, MARKER.y, MARKER.radius)
            .fill(on ? COLOURS.health : COLOURS.back)
            .stroke({ width: 1.5, color: COLOURS.frame });
        });
      });
      if (match.timer === null && match.announcement === null && !matchTexts) return;
      matchTexts ??= createMatchTexts();
      matchTexts.timer.text = match.timer ?? '';
      matchTexts.timer.visible = match.timer !== null;
      matchTexts.announcement.text = match.announcement ?? '';
      matchTexts.announcement.visible = match.announcement !== null;
      const { plates } = matchTexts;
      plates.clear();
      for (const [text, { fontSize, stroke }, padX] of [
        [matchTexts.timer, TIMER_STYLE, PLATE.timerPadX],
        [matchTexts.announcement, ANNOUNCEMENT_STYLE, PLATE.padX],
      ] as const) {
        if (!text.visible) continue;
        const width = text.text.length * fontSize * PLATE.advance + stroke.width;
        const height = fontSize + stroke.width;
        plates
          .rect(
            text.x - width / 2 - padX,
            text.y - height / 2 - PLATE.padY,
            width + 2 * padX,
            height + 2 * PLATE.padY,
          )
          .fill({ color: COLOURS.back, alpha: PLATE.alpha });
      }
    },
    destroy() {
      if (container.destroyed) return;
      container.destroy({ children: true });
    },
  };
}
