// The Bishop's own presentation: what his hits, his specials and his Testament switches show and
// play, and the art his coin purse is drawn with. Everything he does not map here uses the
// match's core defaults (a `block`, the start of a normal).
import type { FullCharacterDefinitionData } from '@mortal-doctrine/match-view';

type Presentation = FullCharacterDefinitionData['presentation'];

/** The robe's gold trim: his hit glint and the coins. */
const GOLD = 0xf2c84b;
/** The robe's lilac: the Old Testament's stern flash. */
const LILAC = 0xa868ab;
/** The pale cream of his collar: the New Testament's smile. */
const CREAM = 0xfbf5e0;
/** The box's grey steel: the chain. */
const STEEL = 0xc3c9cf;
/** Where a move start's effect is drawn, above his feet (sub-units): his chest, his raised hand. */
const CHEST = { x: 0, y: 11_000 };
const RAISED_HAND = { x: 0, y: 21_000 };
/** Player 2's vestments in a mirror match: every colour multiplied toward a cool blue-grey. */
const COOL = 0xb0bce0;

/**
 * His effects and cues (cues on the audio package's `TONES`) and their mapping. Every hit he lands
 * glints gold with a thump and a clack (`events.hit`); his specials have their own:
 * `collection` a jingle as the purse leaves the hand and a burst of coins where it lands,
 * `chain-swing` a clank of steel, `outreach` and `box-drop` a heavy thud, `finger-wag` a tut as
 * it starts, `final-appeal` a sting as it starts and a big gold burst on its hits. The two
 * switches differ: `turn-old` a lilac flash and a low boom, `turn-new` a cream flash and a bell.
 * The effects keep off the purse's russet (`art/coin-purse.svg`), which the sandbox e2e test
 * counts. `coin-purse` under `projectiles` is the texture id in `assets/manifest.json`.
 */
export const PRESENTATION = {
  effects: [
    { id: 'bishop/hit-glint', kind: 'sprite', lifetimeMs: 300, colour: GOLD, size: 46 },
    { id: 'bishop/turn-old', kind: 'sprite', lifetimeMs: 500, colour: LILAC, size: 120 },
    { id: 'bishop/turn-new', kind: 'sprite', lifetimeMs: 500, colour: CREAM, size: 120 },
    { id: 'bishop/purse-toss', kind: 'sprite', lifetimeMs: 250, colour: GOLD, size: 30 },
    {
      id: 'bishop/coin-burst',
      kind: 'particles',
      lifetimeMs: 500,
      colour: GOLD,
      size: 6,
      count: 16,
      distance: 70,
    },
    {
      id: 'bishop/chain-clank',
      kind: 'particles',
      lifetimeMs: 350,
      colour: STEEL,
      size: 5,
      count: 10,
      distance: 50,
    },
    {
      id: 'bishop/heavy-thud',
      kind: 'particles',
      lifetimeMs: 450,
      colour: CREAM,
      size: 8,
      count: 12,
      distance: 80,
    },
    { id: 'bishop/wag-flash', kind: 'sprite', lifetimeMs: 300, colour: CREAM, size: 36 },
    { id: 'bishop/appeal-flash', kind: 'sprite', lifetimeMs: 600, colour: GOLD, size: 140 },
    {
      id: 'bishop/appeal-burst',
      kind: 'particles',
      lifetimeMs: 600,
      colour: GOLD,
      size: 9,
      count: 20,
      distance: 110,
    },
  ],
  cues: [
    { id: 'bishop/hit', bus: 'sfx', variations: ['hit-thump', 'block-clack'] },
    { id: 'bishop/turn-old', bus: 'sfx', variations: ['ko-boom'] },
    { id: 'bishop/turn-new', bus: 'sfx', variations: ['round-bell'] },
    { id: 'bishop/jingle', bus: 'sfx', variations: ['command-high'] },
    { id: 'bishop/coins', bus: 'sfx', variations: ['command-high', 'block-clack'] },
    { id: 'bishop/clank', bus: 'sfx', variations: ['block-clack'] },
    { id: 'bishop/thud', bus: 'sfx', variations: ['land-thud'] },
    { id: 'bishop/tut', bus: 'voice', variations: ['command-mid'] },
    { id: 'bishop/appeal', bus: 'sfx', variations: ['wall-sting'] },
  ],
  mapping: {
    events: { hit: { effect: 'bishop/hit-glint', cue: 'bishop/hit' } },
    moves: {
      'turn-old': {
        'move-start': { effect: 'bishop/turn-old', offset: CHEST, cue: 'bishop/turn-old' },
      },
      'turn-new': {
        'move-start': { effect: 'bishop/turn-new', offset: CHEST, cue: 'bishop/turn-new' },
      },
      collection: {
        'projectile-spawn': { effect: 'bishop/purse-toss', cue: 'bishop/jingle' },
        hit: { effect: 'bishop/coin-burst', cue: 'bishop/coins' },
      },
      'chain-swing': { hit: { effect: 'bishop/chain-clank', cue: 'bishop/clank' } },
      outreach: { hit: { effect: 'bishop/heavy-thud', cue: 'bishop/thud' } },
      'finger-wag': {
        'move-start': { effect: 'bishop/wag-flash', offset: RAISED_HAND, cue: 'bishop/tut' },
      },
      'box-drop': { hit: { effect: 'bishop/heavy-thud', cue: 'bishop/thud' } },
      'final-appeal': {
        'move-start': { effect: 'bishop/appeal-flash', offset: CHEST, cue: 'bishop/appeal' },
        hit: { effect: 'bishop/appeal-burst' },
      },
    },
  },
  projectiles: { collection: 'coin-purse' },
  // Player 2 of a mirror match: the cream mitre and cope turn a darker blue-grey and the robe a
  // deeper plum. A light tint: the robe must stay clear of a dark background. Skin, hands, the
  // poles and the box stay as they are. Colour only: no symbol, no new garment.
  alternate: {
    mitre: COOL,
    'cope-tail': COOL,
    torso: COOL,
    pelvis: COOL,
    'pelvis-crouch': COOL,
    'upper-arm-left': COOL,
    'upper-arm-right': COOL,
  },
} satisfies Pick<Presentation, 'effects' | 'cues' | 'mapping' | 'projectiles' | 'alternate'>;
