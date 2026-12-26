// The Dervish's own presentation: what his hits, his whirl, his trance and his specials show and
// play. Everything he does not map here uses the match's core defaults (a `block`, the start of
// a normal). He throws nothing, so there is no projectile art.
import type { FullCharacterDefinitionData } from '@mortal-doctrine/match-view';

type Presentation = FullCharacterDefinitionData['presentation'];

/** The jacket's light teal: his hit spark and the building move's mark. */
const TEAL = 0x5fb3bb;
/** The sash's crimson: the follow-up's mark. */
const CRIMSON = 0xb23a48;
/** The pale gold of the trim: the trance and the finale. */
const GOLD = 0xf6e08a;
/** The ribbon's pink: the streamer's hits. */
const PINK = 0xf07aa4;
/** The skirt's cream: the gust of `updraft`. */
const CREAM = 0xefe6cf;
/** Where a move start's effect is drawn, above his feet (sub-units): his chest, his skirt. */
const CHEST = { x: 0, y: 11_000 };
const SKIRT = { x: 0, y: 5000 };
/** Player 2's skirt in a mirror match: the cream multiplied down to a slate grey. */
const SLATE = 0x8094c0;
/** Player 2's jacket in a mirror match: the teal multiplied down to a navy blue. */
const NAVY = 0xff80ff;

/** The building move's mark and its cue, on the one event that is the move's whirl gain. */
const BUILD = { effect: 'dervish/whirl-build', cue: 'dervish/whirl-build' };
/** The follow-up's mark: the move spends whirl when it starts. */
const SPEND = { effect: 'dervish/whirl-spend', offset: SKIRT, cue: 'dervish/whirl-spend' };
const STREAMER_HIT = { hit: { effect: 'dervish/ribbon-snap', cue: 'dervish/ribbon' } };
const REEL_HIT = { hit: { effect: 'dervish/reel-burst', cue: 'dervish/reel' } };

/**
 * His effects and cues (cues on the audio package's `TONES`) and their mapping. Every hit he
 * lands sparks teal with a thump (`events.hit`). The marks name a kind of move, not a count:
 * a **building move** rings teal on the event that is its whirl gain (`spin` and `low-spin` when
 * they start, `air-spin` and `updraft` when they hit; nothing on block), a **follow-up** rings
 * crimson when it starts (`over-turn`, `under-turn`: the whirl it spends). `reel` gains on its
 * first hit group only, which a mapping cannot single out, so it has no mark. `enter-trance`
 * flashes gold at his chest with a bell: the trance marker. `updraft` throws a cream gust as it
 * starts, `reel` and `trance-reel` burst cream on their hits, the streamer's hits snap pink, and
 * `grand-finale` flashes gold as it starts and bursts gold on its hits. Colour flashes and
 * sparks only: no symbol and no lettering.
 */
export const PRESENTATION = {
  effects: [
    { id: 'dervish/hit-spark', kind: 'sprite', lifetimeMs: 300, colour: TEAL, size: 42 },
    {
      id: 'dervish/whirl-build',
      kind: 'particles',
      lifetimeMs: 450,
      colour: TEAL,
      size: 9,
      count: 14,
      distance: 75,
    },
    {
      id: 'dervish/whirl-spend',
      kind: 'particles',
      lifetimeMs: 450,
      colour: CRIMSON,
      size: 9,
      count: 14,
      distance: 75,
    },
    { id: 'dervish/trance', kind: 'sprite', lifetimeMs: 700, colour: GOLD, size: 150 },
    { id: 'dervish/updraft-gust', kind: 'sprite', lifetimeMs: 350, colour: CREAM, size: 90 },
    {
      id: 'dervish/reel-burst',
      kind: 'particles',
      lifetimeMs: 400,
      colour: CREAM,
      size: 7,
      count: 10,
      distance: 70,
    },
    {
      id: 'dervish/ribbon-snap',
      kind: 'particles',
      lifetimeMs: 350,
      colour: PINK,
      size: 5,
      count: 10,
      distance: 50,
    },
    { id: 'dervish/finale-flash', kind: 'sprite', lifetimeMs: 600, colour: GOLD, size: 140 },
    {
      id: 'dervish/finale-burst',
      kind: 'particles',
      lifetimeMs: 600,
      colour: GOLD,
      size: 9,
      count: 20,
      distance: 110,
    },
  ],
  cues: [
    { id: 'dervish/hit', bus: 'sfx', variations: ['hit-thump'] },
    { id: 'dervish/whirl-build', bus: 'sfx', variations: ['command-high'] },
    { id: 'dervish/whirl-spend', bus: 'sfx', variations: ['command-low'] },
    { id: 'dervish/trance', bus: 'sfx', variations: ['round-bell'] },
    { id: 'dervish/updraft', bus: 'sfx', variations: ['jump-voice'] },
    { id: 'dervish/updraft-hit', bus: 'sfx', variations: ['land-thud'] },
    { id: 'dervish/reel', bus: 'sfx', variations: ['hit-thump', 'land-thud'] },
    { id: 'dervish/ribbon', bus: 'sfx', variations: ['block-clack'] },
    { id: 'dervish/finale', bus: 'sfx', variations: ['wall-sting'] },
  ],
  mapping: {
    events: { hit: { effect: 'dervish/hit-spark', cue: 'dervish/hit' } },
    moves: {
      'enter-trance': {
        'move-start': { effect: 'dervish/trance', offset: CHEST, cue: 'dervish/trance' },
      },
      spin: { 'move-start': { ...BUILD, offset: SKIRT } },
      'low-spin': { 'move-start': { ...BUILD, offset: SKIRT } },
      'air-spin': { hit: BUILD },
      updraft: {
        'move-start': { effect: 'dervish/updraft-gust', offset: SKIRT, cue: 'dervish/updraft' },
        hit: { effect: BUILD.effect, cue: 'dervish/updraft-hit' },
      },
      'over-turn': { 'move-start': SPEND },
      'under-turn': { 'move-start': SPEND },
      reel: REEL_HIT,
      'trance-reel': REEL_HIT,
      'streamer-snap': STREAMER_HIT,
      'streamer-skim': STREAMER_HIT,
      'streamer-lash': STREAMER_HIT,
      'air-lash': STREAMER_HIT,
      'grand-finale': {
        'move-start': { effect: 'dervish/finale-flash', offset: CHEST, cue: 'dervish/finale' },
        hit: { effect: 'dervish/finale-burst' },
      },
    },
  },
  // Player 2 of a mirror match: a slate skirt for the cream one and a navy jacket for the teal
  // one, both darker and not only another hue. The forearms (sleeve ends and hands), the head,
  // the hat, the legs and the streamer stay as they are. Colour only: no symbol, no new garment.
  alternate: {
    'skirt-left': SLATE,
    'skirt-right': SLATE,
    pelvis: SLATE,
    torso: NAVY,
    'upper-arm-left': NAVY,
    'upper-arm-right': NAVY,
  },
} satisfies Pick<Presentation, 'effects' | 'cues' | 'mapping' | 'alternate'>;
