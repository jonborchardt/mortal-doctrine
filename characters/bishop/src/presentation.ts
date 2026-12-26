// The Bishop's own presentation: what his hits, his specials and his Testament switches show and
// play, and the art his coin purse is drawn with. Everything he does not map here uses the
// match's core defaults (a `block`, the command flash and tone of every press).
import type { FullCharacterDefinitionData } from '@mortal-doctrine/match-view';

type Presentation = FullCharacterDefinitionData['presentation'];

/** A light gold, after the robe's trim: his hit glint and the coins (2.79:1 on a green block). */
const GOLD = 0xffe070;
/** A pale lilac, after the robe: the Old Testament's stern flash (3.19:1 on a purple block). */
const LILAC = 0xd9a8dc;
/** The pale cream of his collar: the New Testament's smile. */
const CREAM = 0xfbf5e0;
/** The box's grey steel: the chain. */
const STEEL = 0xc3c9cf;
/** Where a move start's effect is drawn, above his feet (sub-units): his chest, his skirt. */
const CHEST = { x: 0, y: 11_000 };
const SKIRT = { x: 0, y: 5000 };
/** Player 2's vestments in a mirror match: every colour multiplied toward a cool blue-grey. */
const COOL = 0xb0bce0;

/**
 * His effects and cues (cues on the audio package's `TONES`) and their mapping. Every hit he lands
 * glints gold with a thump and a clack (`events.hit`), his normals' hits included. Every special
 * has its own start and its own hit, bigger than anything a normal shows and on tones no normal
 * plays (docs/content-conventions.md, "Specials and normals"): `outreach` surges cream with a
 * whoosh as it starts and lands a heavy cream thud; `collection` flashes gold with a call as it
 * starts, rings a bell as the purse leaves the hand and bursts coins where it lands; `chain-swing`
 * whirls steel with a sting as it starts and clanks steel on its hits; `final-appeal` flashes
 * gold with a sting as it starts and bursts gold with a boom on its hits. The two switches
 * differ: `turn-old` a lilac flash and a short low tone, `turn-new` a cream flash and a short high
 * tone, on tones nothing else plays; each flash is gone when the switch ends (15 frames, 250 ms).
 * His normals start with the match's command flash and tone alone. The effects keep off the purse's
 * russet (`art/coin-purse.svg`), which the sandbox e2e test counts. `coin-purse` under
 * `projectiles` is the texture id in `assets/manifest.json`.
 */
export const PRESENTATION = {
  effects: [
    { id: 'bishop/hit-glint', kind: 'sprite', lifetimeMs: 300, colour: GOLD, size: 46 },
    { id: 'bishop/turn-old', kind: 'sprite', lifetimeMs: 250, colour: LILAC, size: 76 },
    { id: 'bishop/turn-new', kind: 'sprite', lifetimeMs: 250, colour: CREAM, size: 76 },
    {
      id: 'bishop/outreach-surge',
      kind: 'particles',
      lifetimeMs: 450,
      colour: CREAM,
      size: 9,
      count: 16,
      distance: 75,
    },
    {
      id: 'bishop/heavy-thud',
      kind: 'particles',
      lifetimeMs: 450,
      colour: CREAM,
      size: 9,
      count: 14,
      distance: 90,
    },
    { id: 'bishop/collection-call', kind: 'sprite', lifetimeMs: 450, colour: GOLD, size: 110 },
    { id: 'bishop/purse-toss', kind: 'sprite', lifetimeMs: 250, colour: GOLD, size: 30 },
    {
      id: 'bishop/coin-burst',
      kind: 'particles',
      lifetimeMs: 500,
      colour: GOLD,
      size: 7,
      count: 18,
      distance: 80,
    },
    {
      id: 'bishop/chain-whirl',
      kind: 'particles',
      lifetimeMs: 450,
      colour: STEEL,
      size: 8,
      count: 16,
      distance: 70,
    },
    {
      id: 'bishop/chain-clank',
      kind: 'particles',
      lifetimeMs: 400,
      colour: STEEL,
      size: 7,
      count: 14,
      distance: 70,
    },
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
    { id: 'bishop/turn-old', bus: 'sfx', variations: ['switch-low'] },
    { id: 'bishop/turn-new', bus: 'sfx', variations: ['switch-high'] },
    { id: 'bishop/surge', bus: 'sfx', variations: ['jump-voice'] },
    { id: 'bishop/thud', bus: 'sfx', variations: ['land-thud'] },
    { id: 'bishop/call', bus: 'voice', variations: ['jump-voice'] },
    { id: 'bishop/jingle', bus: 'sfx', variations: ['round-bell'] },
    { id: 'bishop/coins', bus: 'sfx', variations: ['round-bell', 'land-thud'] },
    { id: 'bishop/chain-whirl', bus: 'sfx', variations: ['wall-sting'] },
    { id: 'bishop/clank', bus: 'sfx', variations: ['land-thud', 'wall-sting'] },
    { id: 'bishop/appeal', bus: 'sfx', variations: ['wall-sting'] },
    { id: 'bishop/appeal-hit', bus: 'sfx', variations: ['ko-boom', 'land-thud'] },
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
      outreach: {
        'move-start': { effect: 'bishop/outreach-surge', offset: SKIRT, cue: 'bishop/surge' },
        hit: { effect: 'bishop/heavy-thud', cue: 'bishop/thud' },
      },
      collection: {
        'move-start': { effect: 'bishop/collection-call', offset: CHEST, cue: 'bishop/call' },
        'projectile-spawn': { effect: 'bishop/purse-toss', cue: 'bishop/jingle' },
        hit: { effect: 'bishop/coin-burst', cue: 'bishop/coins' },
      },
      'chain-swing': {
        'move-start': { effect: 'bishop/chain-whirl', offset: CHEST, cue: 'bishop/chain-whirl' },
        hit: { effect: 'bishop/chain-clank', cue: 'bishop/clank' },
      },
      'final-appeal': {
        'move-start': { effect: 'bishop/appeal-flash', offset: CHEST, cue: 'bishop/appeal' },
        hit: { effect: 'bishop/appeal-burst', cue: 'bishop/appeal-hit' },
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
