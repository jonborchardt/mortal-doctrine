// Ticket 0696: a hit `reel` (or `trance-reel`) into `over-turn` / `under-turn` (their trance
// versions) is a reset, not a combo (dervish.md, Cancel routes): the reel's combo ends, the
// defender is free and can guard the follow-up. Blocked, the follow-ups come as early as before.
import type { SimulationEvent } from '@mortal-doctrine/simulation';
import { describe, expect, it } from 'vitest';
import { guardFrom, idle, route, run, session, type Run } from './harness';

/** The source, its follow-up, its hits, whether it needs the trance, the follow-up's guard. */
const ROUTES = [
  ['reel', 'over-turn', 2, false, 'standing'],
  ['reel', 'under-turn', 2, false, 'crouching'],
  ['trance-reel', 'trance-over-turn', 3, true, 'standing'],
  ['trance-reel', 'trance-under-turn', 3, true, 'crouching'],
] as const;

type Guard = 'standing' | 'crouching';

/** Player 0 plays `source > into` as early as it is taken, point blank, from 0 whirl. */
const play = (source: string, into: string, trance: boolean, p1 = idle, whirl = 0): Run =>
  run(
    session({ trance: [trance, false], whirl: [whirl, 0], meter: [100, 0] }),
    route([source, into]),
    p1,
    120,
  );

const contacts = (events: readonly SimulationEvent[], move: string) =>
  events.filter(
    (event): event is SimulationEvent & { type: 'hit' | 'block' } =>
      (event.type === 'hit' || event.type === 'block') &&
      event.attacker === 0 &&
      event.move === move,
  );

/** The move frame of `source` on which `into` was cancelled into (one past the state before). */
function cancelledOn({ states }: Run, source: string, into: string): number | undefined {
  const at = states.findIndex(
    ({ combat: [p0] }) => p0.action.kind === 'move' && p0.action.move === into,
  );
  const before = states[at - 1]?.combat[0].action;
  return before?.kind === 'move' && before.move === source ? before.frame + 1 : undefined;
}

describe.each(ROUTES)('a hit %s into %s', (source, into, hits, trance, right) => {
  it('is a reset: the reel combo ends before the follow-up hits, which starts a new combo', () => {
    const { events } = play(source, into, trance);
    const follow = contacts(events, into)[0];
    expect(follow?.type).toBe('hit');
    const ends = events.filter((event) => event.type === 'combo-end' && event.attacker === 0);
    expect(ends[0]).toMatchObject({ hits });
    expect(ends[0]!.frame).toBeLessThan(follow!.frame);
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'combo', attacker: 0, frame: follow!.frame, hits: 1 }),
    );
  });

  it.each(['standing', 'crouching'] as const)(
    'a %s guard taken after the last reel hit guards it only if it is the right one',
    (guard: Guard) => {
      const last = contacts(play(source, into, trance).events, source).at(-1)!.frame;
      const { events } = play(source, into, trance, guardFrom(last + 1, guard === 'crouching'));
      expect(contacts(events, source).map(({ type }) => type)).toEqual(Array(hits).fill('hit'));
      expect(contacts(events, into)[0]?.type).toBe(guard === right ? 'block' : 'hit');
    },
  );

  it('opens on hit from a later move frame than on block, which is as before', () => {
    // Blocked, with the whirl banked (a blocked reel builds none): the window opens on the frame
    // after the last hit, as it did before the reset.
    const blocked = play(source, into, trance, guardFrom(0, right === 'crouching'), 1);
    expect(contacts(blocked.events, source).every(({ type }) => type === 'block')).toBe(true);
    expect(cancelledOn(blocked, source, into)).toBe(trance ? 20 : 19);
    const hit = play(source, into, trance);
    expect(cancelledOn(hit, source, into)).toBeGreaterThan(trance ? 20 : 19);
  });
});
