import { describe, expect, it } from 'vitest';
import {
  createAudioPlayer,
  DEDUPE_WINDOW_FRAMES,
  loadSoundManifest,
  parseCueRegistry,
  parseSoundManifest,
  type CueDefinition,
} from '../src/index';
import {
  createFakeAudioContext,
  createToneBuffers,
  FakeGestureTarget,
  FIXTURE_CUES,
  FIXTURE_EVENTS,
} from '../src/testing';

function setup(cues: readonly CueDefinition[] = FIXTURE_CUES) {
  const context = createFakeAudioContext();
  const gestureTarget = new FakeGestureTarget();
  const player = createAudioPlayer({
    context,
    cues,
    buffers: createToneBuffers(context),
    gestureTarget,
  });
  const unlock = () => gestureTarget.dispatchEvent(new Event('pointerdown'));
  return { context, gestureTarget, player, unlock };
}

const land = (frame: number, player = 0) => ({ type: 'land', frame, player });

const started = (context: ReturnType<typeof createFakeAudioContext>) =>
  context.sources.filter((source) => source.started > 0).length;

describe('dedupe', () => {
  it('starts each fixture event cue exactly once, across repeats and re-simulated ranges', () => {
    const { context, player, unlock } = setup();
    unlock();
    player.play(FIXTURE_EVENTS);
    expect(started(context)).toBe(FIXTURE_EVENTS.length);
    expect(context.sources.every((source) => source.started === 1)).toBe(true);
    expect(player.log.map(({ frame, type, cue }) => [frame, type, cue])).toEqual([
      [4, 'command', 'command'],
      [4, 'command', 'command'],
      [12, 'command', 'command'],
      [20, 'jump', 'jump'],
      [52, 'land', 'land'],
      [70, 'wall-contact', 'wall'],
    ]);

    player.play(FIXTURE_EVENTS);
    // Re-simulated range overlapping played frames (restore to frame 12, run on).
    player.play(FIXTURE_EVENTS.filter((event) => event.frame >= 12));
    player.play(FIXTURE_EVENTS.slice(2, 4));
    expect(context.sources).toHaveLength(FIXTURE_EVENTS.length);
  });

  it('plays a new event after re-simulation and tells identical same-frame events apart', () => {
    const { context, player, unlock } = setup();
    unlock();
    player.play([land(5), land(5)]);
    expect(context.sources).toHaveLength(2);
    player.play([land(5), land(5)]);
    expect(context.sources).toHaveLength(2);
    player.play([land(5), land(5, 1)]);
    expect(context.sources).toHaveLength(3);
  });

  it('tells events apart by nested fields', () => {
    const { context, player, unlock } = setup();
    unlock();
    const nested = (x: number) => ({ type: 'land', frame: 5, at: { x } });
    player.play([nested(1)]);
    player.play([nested(2)]);
    expect(context.sources).toHaveLength(2);
  });

  it('starts nothing for unconfigured event types', () => {
    const { context, player, unlock } = setup();
    unlock();
    player.play([{ type: 'round-start', frame: 1 }]);
    expect(context.sources).toHaveLength(0);
    expect(player.log).toEqual([]);
  });

  it('forgets keys older than the dedupe window', () => {
    const { context, player, unlock } = setup();
    unlock();
    const old = land(0);
    player.play([old]);
    player.play([land(DEDUPE_WINDOW_FRAMES)]);
    player.play([old]);
    expect(context.sources).toHaveLength(2);
    player.play([land(DEDUPE_WINDOW_FRAMES + 1)]);
    player.play([old]);
    expect(context.sources).toHaveLength(4);
  });

  it('tracks active voices until their source ends and caps the log', () => {
    const { context, player, unlock } = setup();
    unlock();
    player.play(FIXTURE_EVENTS.slice(3, 5));
    expect(player.voices).toEqual([
      { cue: 'jump', bus: 'voice' },
      { cue: 'land', bus: 'sfx' },
    ]);
    context.sources[0]!.end();
    expect(player.voices).toEqual([{ cue: 'land', bus: 'sfx' }]);
    expect(context.sources[0]!.listeners.size).toBe(0);
    player.play(Array.from({ length: 100 }, (_, frame) => land(frame, 1)));
    expect(player.log).toHaveLength(64);
    expect(player.log.at(-1)?.frame).toBe(99);
  });
});

describe('variations', () => {
  it('picks the same variation for the same identity and spreads different identities', () => {
    const pick = () => {
      const { player, unlock } = setup();
      unlock();
      player.play(FIXTURE_EVENTS);
      return player.log.filter((entry) => entry.cue === 'command').map((e) => e.variation);
    };
    const first = pick();
    expect(pick()).toEqual(first);
    expect(new Set(first).size).toBeGreaterThan(1);

    // The same identity in a different batch still picks the same variation.
    const { player, unlock } = setup();
    unlock();
    player.play([FIXTURE_EVENTS[2]!]);
    expect(player.log[0]?.variation).toBe(first[2]);
  });
});

describe('buses', () => {
  it('applies volume and mute synchronously to one bus only', () => {
    const { context, player } = setup();
    const [sfx, voice, music] = context.gains.map((node) => node.gain);
    expect(context.gains.every((node) => node.connections[0] === context.destination)).toBe(true);
    player.setVolume('sfx', 0.4);
    expect(sfx?.value).toBe(0.4);
    player.setMuted('sfx', true);
    expect(sfx?.value).toBe(0);
    expect(player.bus('sfx')).toEqual({ volume: 0.4, muted: true });
    player.setVolume('sfx', 0.6);
    expect(sfx?.value).toBe(0);
    player.setMuted('sfx', false);
    expect(sfx?.value).toBe(0.6);
    expect([voice?.value, music?.value]).toEqual([1, 1]);
    player.setVolume('music', 2);
    expect(music?.value).toBe(1);
  });

  it('routes each cue to its bus gain', () => {
    const { context, player, unlock } = setup();
    unlock();
    player.play(FIXTURE_EVENTS.slice(3));
    expect(
      context.sources.map((source) => context.gains.indexOf(source.connections[0] as never)),
    ).toEqual([1, 0, 2]);
  });
});

describe('unlock', () => {
  it('stays locked and silent until a gesture, then resumes once and plays', () => {
    const { context, gestureTarget, player, unlock } = setup();
    expect(player.state).toBe('locked');
    expect(gestureTarget.listenerCount).toBe(2);
    player.play(FIXTURE_EVENTS);
    expect(context.resumeCalls).toBe(0);
    expect(context.sources).toHaveLength(0);

    gestureTarget.dispatchEvent(new Event('keydown'));
    unlock();
    expect(player.state).toBe('unlocked');
    expect(context.resumeCalls).toBe(1);
    expect(gestureTarget.listenerCount).toBe(0);
    // Locked-period events were dropped, not remembered: they play now.
    player.play(FIXTURE_EVENTS);
    expect(started(context)).toBe(FIXTURE_EVENTS.length);
  });
});

describe('clear', () => {
  it('plays the same events again with the same variations', () => {
    const { context, player, unlock } = setup();
    unlock();
    player.play(FIXTURE_EVENTS);
    const first = player.log;
    player.clear();
    expect(player.log).toEqual([]);
    player.play(FIXTURE_EVENTS);
    expect(started(context)).toBe(FIXTURE_EVENTS.length * 2);
    expect(player.log).toEqual(first);
  });

  it.each([
    ['inside', DEDUPE_WINDOW_FRAMES / 2],
    ['beyond', DEDUPE_WINDOW_FRAMES * 3],
  ])('replays a timeline restarted at frame 0 from %s the dedupe window', (_name, length) => {
    const { context, player, unlock } = setup();
    unlock();
    const timeline = [land(0), land(1), land(length)];
    player.play(timeline);
    player.clear();
    player.play(timeline);
    expect(context.sources).toHaveLength(timeline.length * 2);
  });

  it('stops every playing voice, removes its listener and empties the log', () => {
    const { context, player, unlock } = setup();
    unlock();
    player.play(FIXTURE_EVENTS);
    context.sources[0]!.end();
    player.clear();
    expect(context.sources.map((source) => source.stopped)).toEqual([0, 1, 1, 1, 1, 1]);
    expect(context.sources.every((source) => source.listeners.size === 0)).toBe(true);
    expect(player.voices).toEqual([]);
    expect(player.log).toEqual([]);
  });

  it('keeps the context, the unlocked state and the bus settings', () => {
    const { context, gestureTarget, player, unlock } = setup();
    unlock();
    player.setVolume('sfx', 0.4);
    player.setMuted('voice', true);
    player.clear();
    expect(player.state).toBe('unlocked');
    expect(context.closeCalls).toBe(0);
    expect(context.resumeCalls).toBe(1);
    expect(gestureTarget.listenerCount).toBe(0);
    expect(player.bus('sfx')).toEqual({ volume: 0.4, muted: false });
    expect(player.bus('voice')).toEqual({ volume: 1, muted: true });
    expect(context.gains.map((node) => node.gain.value)).toEqual([0.4, 0, 1]);
    player.play([land(0)]);
    expect(started(context)).toBe(1);
  });

  it('keeps a locked player locked until a gesture', () => {
    const { context, gestureTarget, player, unlock } = setup();
    player.clear();
    expect(player.state).toBe('locked');
    expect(gestureTarget.listenerCount).toBe(2);
    player.play([land(0)]);
    expect(context.sources).toHaveLength(0);
    unlock();
    expect(player.state).toBe('unlocked');
    player.play([land(0)]);
    expect(started(context)).toBe(1);
  });

  it('does nothing on a disposed player', () => {
    const { context, player, unlock } = setup();
    unlock();
    player.play(FIXTURE_EVENTS);
    player.dispose();
    const log = player.log;
    expect(() => player.clear()).not.toThrow();
    expect(player.state).toBe('disposed');
    expect(player.log).toEqual(log);
    expect(context.closeCalls).toBe(1);
    expect(context.sources.every((source) => source.stopped === 1)).toBe(true);
  });
});

describe('dispose', () => {
  it('stops voices, removes listeners, closes the context and is idempotent', () => {
    const { context, gestureTarget, player, unlock } = setup();
    unlock();
    player.play(FIXTURE_EVENTS);
    const lockedTarget = new FakeGestureTarget();
    const lockedContext = createFakeAudioContext();
    const lockedPlayer = createAudioPlayer({
      context: lockedContext,
      cues: FIXTURE_CUES,
      buffers: createToneBuffers(lockedContext),
      gestureTarget: lockedTarget,
    });

    player.dispose();
    lockedPlayer.dispose();
    expect(context.closeCalls).toBe(1);
    expect(lockedContext.closeCalls).toBe(1);
    expect(lockedTarget.listenerCount).toBe(0);
    expect(gestureTarget.listenerCount).toBe(0);
    expect(context.sources.every((source) => source.stopped === 1)).toBe(true);
    expect(context.sources.every((source) => source.listeners.size === 0)).toBe(true);
    expect(player.voices).toEqual([]);
    expect(player.state).toBe('disposed');

    player.dispose();
    expect(context.closeCalls).toBe(1);
    player.play([land(999)]);
    expect(context.sources).toHaveLength(FIXTURE_EVENTS.length);
  });
});

describe('cue registry and sound manifest', () => {
  const MANIFEST_URL = 'https://example.test/audio/manifest.json';

  it('parses valid cues and rejects duplicates and unknown buses naming the field', () => {
    expect(parseCueRegistry(FIXTURE_CUES)).toEqual(FIXTURE_CUES);
    expect(() => parseCueRegistry([...FIXTURE_CUES, FIXTURE_CUES[1]])).toThrow(
      /4\.id: duplicate cue id "jump"/,
    );
    expect(() => parseCueRegistry([{ ...FIXTURE_CUES[0], bus: 'ambience' }])).toThrow(/0\.bus/);
  });

  it('rejects a player whose cue names a sound with no buffer', () => {
    const cues = [{ id: 'hit', bus: 'sfx', variations: ['missing'], events: ['land'] }] as const;
    expect(() => setup(cues as unknown as CueDefinition[])).toThrow(
      'Cue "hit" names sound "missing", which has no buffer',
    );
  });

  it('parses manifests and rejects bad versions and paths', () => {
    expect(
      parseSoundManifest({ schemaVersion: 1, sounds: { hit: 'sfx/hit.ogg' } }, MANIFEST_URL),
    ).toEqual({ hit: 'https://example.test/audio/sfx/hit.ogg' });
    expect(() => parseSoundManifest({ schemaVersion: 2, sounds: {} }, MANIFEST_URL)).toThrow(
      /schemaVersion: Invalid input: expected 1/,
    );
    expect(() =>
      parseSoundManifest({ schemaVersion: 1, sounds: { hit: '/hit.ogg' } }, MANIFEST_URL),
    ).toThrow(/sounds\.hit: must be relative/);
    expect(() =>
      parseSoundManifest({ schemaVersion: 1, sounds: { hit: '../hit.ogg' } }, MANIFEST_URL),
    ).toThrow(/sounds\.hit: must not contain "\.\."/);
  });

  // The URL parser drops these characters, so the validated string must not contain them.
  it.each([
    ' /abs.ogg',
    ' https://evil.example/x.ogg',
    '\n//evil.example/x.ogg',
    '\u0000/abs.ogg',
    'ht\ttps://evil.example/x.ogg',
    ' ../secret.ogg',
    '.\t./secret.ogg',
    'x.ogg ',
    'x.ogg\n',
  ])('rejects a path the URL parser would alter (%j), naming the sound id', (path) => {
    expect(() =>
      parseSoundManifest({ schemaVersion: 1, sounds: { hit: path } }, MANIFEST_URL),
    ).toThrow(/^Invalid sound manifest .*sounds\.hit: must not contain control characters/);
  });

  it('accepts an interior space', () => {
    expect(
      parseSoundManifest({ schemaVersion: 1, sounds: { hit: 'a b.ogg' } }, MANIFEST_URL),
    ).toEqual({
      hit: 'https://example.test/audio/a%20b.ogg',
    });
  });

  const files: Record<string, unknown> = {
    'https://example.test/audio/sfx/hit.ogg': new ArrayBuffer(3),
    'https://example.test/audio/bad.ogg': new ArrayBuffer(0),
  };
  const fetched: string[] = [];
  const fakeFetch = ((input: string) => {
    fetched.push(input);
    const body = files[input];
    if (body === undefined) return Promise.resolve(new Response(null, { status: 404 }));
    return Promise.resolve(body instanceof ArrayBuffer ? new Response(body) : Response.json(body));
  }) as unknown as typeof fetch;

  it('loads buffers keyed by sound id from URLs resolved against the manifest', async () => {
    files[MANIFEST_URL] = { schemaVersion: 1, sounds: { hit: 'sfx/hit.ogg' } };
    const context = createFakeAudioContext();
    const buffers = await loadSoundManifest(MANIFEST_URL, { fetch: fakeFetch, context });
    expect(Object.keys(buffers)).toEqual(['hit']);
    expect(context.decoded).toEqual([3]);
    expect(fetched).toContain('https://example.test/audio/sfx/hit.ogg');
  });

  it('rejects a failed fetch or decode naming the sound id and URL', async () => {
    const context = createFakeAudioContext();
    files[MANIFEST_URL] = { schemaVersion: 1, sounds: { bad: 'bad.ogg' } };
    await expect(loadSoundManifest(MANIFEST_URL, { fetch: fakeFetch, context })).rejects.toThrow(
      'Failed to load sound "bad" from https://example.test/audio/bad.ogg: Unable to decode',
    );
    files[MANIFEST_URL] = { schemaVersion: 1, sounds: { gone: 'gone.ogg' } };
    await expect(loadSoundManifest(MANIFEST_URL, { fetch: fakeFetch, context })).rejects.toThrow(
      'Failed to load sound "gone" from https://example.test/audio/gone.ogg: HTTP 404',
    );
  });
});

describe('select', () => {
  const OWN: CueDefinition = {
    id: 'monk/chi',
    bus: 'voice',
    variations: ['jump-voice'],
    events: [],
  };
  function selecting() {
    const context = createFakeAudioContext();
    const gestureTarget = new FakeGestureTarget();
    const player = createAudioPlayer({
      context,
      cues: [...FIXTURE_CUES, OWN],
      buffers: createToneBuffers(context),
      gestureTarget,
      // Player 0's landings are its own; a jump names an undefined cue.
      select: (event) => {
        const { type, player: owner } = event as unknown as { type: string; player: number };
        return type === 'land' && owner === 0
          ? OWN.id
          : type === 'jump'
            ? 'monk/missing'
            : undefined;
      },
    });
    gestureTarget.dispatchEvent(new Event('pointerdown'));
    return { context, player };
  }

  it('plays the selected cue instead of the cues of the type, once per event', () => {
    const { context, player } = selecting();
    for (let i = 0; i < 2; i++) player.play([land(5), land(5, 1), land(6)]);
    expect(player.log.map(({ frame, type, cue }) => [frame, type, cue])).toEqual([
      [5, 'land', 'monk/chi'],
      [5, 'land', 'land'],
      [6, 'land', 'monk/chi'],
    ]);
    expect(context.sources).toHaveLength(3);
    // A new timeline plays them again.
    player.clear();
    player.play([land(5)]);
    expect(player.log.map(({ cue }) => cue)).toEqual(['monk/chi']);
  });

  it('accepts a cue no event type triggers: only select plays it', () => {
    expect(parseCueRegistry([OWN])).toEqual([OWN]);
    const { context, player, unlock } = setup([OWN]);
    unlock();
    player.play(FIXTURE_EVENTS);
    expect(context.sources).toHaveLength(0);
  });

  it('throws naming a selected cue that is not defined', () => {
    expect(() => selecting().player.play([FIXTURE_EVENTS[3]!])).toThrow(
      'Cue "monk/missing" is not defined',
    );
  });
});
