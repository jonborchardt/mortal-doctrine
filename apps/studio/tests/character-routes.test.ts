// The Character Lab's Routes panel, headless (ticket 0640): the playback model's readout at a
// route's end against the explorer's report for a mannequin, a Bishop and a Dervish search; the
// search controller's cancel, its workers' release and late messages; the player's frame-loop
// subscriptions; and a copied route's replay ending on the route's hash.
import { combos, routeReplay, type ComboReport } from '@mortal-doctrine/analysis';
import { deserializeReplay, hashState, serializeReplay } from '@mortal-doctrine/replay';
import { describe, expect, it } from 'vitest';
import {
  createRoutePlayer,
  routeTimeline,
  type FrameSource,
  type RouteShown,
} from '../src/labs/character/route-playback';
import {
  createSearchController,
  type SearchStatus,
  type SearchWorker,
} from '../src/labs/character/route-search';
import {
  comboOptions,
  routePlayers,
  type RouteRequest,
  type RouteWorkerMessage,
} from '../src/labs/character/routes';

const request = (overrides: Partial<RouteRequest> = {}): RouteRequest => ({
  attacker: 'mannequin',
  defender: 'mannequin',
  starter: 'heavy',
  named: 'neutral',
  meter: 0,
  position: 'midscreen',
  stance: 'standing',
  hit: 'hit',
  budget: 2000,
  ...overrides,
});

const SEARCHES: readonly RouteRequest[] = [
  request(),
  request({ starter: 'light', budget: 1000 }),
  request({ attacker: 'bishop', defender: 'bishop', starter: 'open-hand', named: 'new' }),
  // A crafted start: 50 `meter`.
  request({
    attacker: 'bishop',
    defender: 'dervish',
    starter: 'open-hand',
    named: 'new',
    meter: 50,
    budget: 1000,
  }),
  request({ attacker: 'dervish', defender: 'mannequin', starter: 'palm', named: 'none' }),
];

const searchOf = (report: ComboReport) => {
  const [result] = report.situations;
  if (!result?.search) throw new Error(`not searched: ${result?.unbuilt ?? 'no situation'}`);
  return result.search;
};

describe('the route playback model', { timeout: 120_000 }, () => {
  it("ends every route on the explorer's hits, damage and final hash", () => {
    let played = 0;
    for (const search of SEARCHES) {
      const { routes, start } = searchOf(combos(comboOptions(search)));
      expect(routes.length).toBeGreaterThan(0);
      for (const route of routes) {
        const { ticks, readouts } = routeTimeline(routePlayers(search), route, start.tick);
        const end = readouts.at(-1)!;
        expect([end.hits, end.damage]).toEqual([route.hits, route.damage]);
        expect(hashState(ticks.at(-1)!.state)).toBe(route.hash);
        expect(end.tick).toBe(ticks.length - 1);
        played++;
      }
    }
    expect(played).toBeGreaterThan(SEARCHES.length);
  });

  it('counts the combo hit by hit, with the moves started and both meters', () => {
    const search = request();
    const { routes, start } = searchOf(combos(comboOptions(search)));
    const route = routes.find(({ moves }) => moves.join(' ') === 'heavy special')!;
    const { readouts, moves } = routeTimeline(routePlayers(search), route, start.tick);
    expect([...new Set(readouts.map(({ hits }) => hits))]).toEqual([0, 1, 2]);
    expect(readouts[0]).toMatchObject({ tick: 0, hits: 0, damage: 0, meter: [0, 0] });
    expect(moves.filter(({ player }) => player === 0).map(({ move }) => move)).toEqual([
      'heavy',
      'special',
    ]);
    // Being hit gains the mannequin `meter`.
    expect(readouts.at(-1)!.meter[1]).toBeGreaterThan(0);
  });

  it("copies a replay route as a replay whose last checksum is the route's hash", () => {
    const search = request();
    const route = searchOf(combos(comboOptions(search))).routes[0]!;
    expect(route.kind).toBe('replay');
    const text = serializeReplay(routeReplay(routePlayers(search), route));
    expect(deserializeReplay(text).checksums.at(-1)!.stateHash).toBe(route.hash);
  });
});

/** A worker that runs the explorer when told to, recording what was done to it. */
function fakeWorkers() {
  const created: (SearchWorker & {
    terminated: boolean;
    request?: RouteRequest;
    send(message: RouteWorkerMessage): void;
    finish(): void;
  })[] = [];
  const create = () => {
    const worker: (typeof created)[number] = {
      onmessage: null,
      onerror: null,
      terminated: false,
      postMessage(own) {
        worker.request = own;
      },
      terminate() {
        worker.terminated = true;
      },
      send(message) {
        worker.onmessage?.({ data: message });
      },
      finish() {
        const report = combos({
          ...comboOptions(worker.request!),
          progress: (steps, budget) => worker.send({ type: 'progress', steps, budget }),
        });
        worker.send({ type: 'result', report });
      },
    };
    created.push(worker);
    return worker;
  };
  return { created, create };
}

describe('the route search controller', { timeout: 120_000 }, () => {
  it('cancels a running search, and a new run gives the complete report', () => {
    const { created, create } = fakeWorkers();
    const statuses: SearchStatus[] = [];
    const controller = createSearchController(create, (status) => statuses.push(status));
    const wanted = request({ starter: 'light', budget: 3000 });
    controller.run(wanted);
    created[0]!.send({ type: 'progress', steps: 1000, budget: 3000 });
    controller.cancel();
    expect(created[0]!.terminated).toBe(true);
    expect(controller.status).toEqual({ kind: 'cancelled', steps: 1000, budget: 3000 });

    controller.run(wanted);
    created[1]!.finish();
    expect(created[1]!.terminated).toBe(true);
    expect(controller.status).toEqual({
      kind: 'done',
      request: wanted,
      report: combos(comboOptions(wanted)),
    });
    expect(statuses.some((status) => status.kind === 'running' && status.steps > 0)).toBe(true);
  });

  it('terminates the worker on dispose and on every selection change', () => {
    const changes: Partial<RouteRequest>[] = [
      { attacker: 'bishop' },
      { starter: 'light' },
      { named: 'fury' },
      { meter: 50 },
      { position: 'cornered' },
      { stance: 'crouching' },
      { hit: 'counter' },
      { defender: 'dervish' },
    ];
    for (const change of changes) {
      const { created, create } = fakeWorkers();
      const controller = createSearchController(create, () => {});
      controller.run(request());
      // The same selection again (a re-render) keeps the search.
      controller.select(request());
      expect(created[0]!.terminated).toBe(false);
      controller.select(request(change));
      expect(created[0]!.terminated, JSON.stringify(change)).toBe(true);
      expect(controller.status).toEqual({ kind: 'idle' });
    }
    const { created, create } = fakeWorkers();
    const controller = createSearchController(create, () => {});
    controller.run(request());
    controller.dispose();
    expect(created[0]!.terminated).toBe(true);
    controller.run(request());
    expect(created).toHaveLength(1);
  });

  it('ignores a late message from a terminated worker', () => {
    const { created, create } = fakeWorkers();
    const controller = createSearchController(create, () => {});
    controller.run(request());
    const first = created[0]!;
    // Captured before the stop, as a message already queued would be delivered.
    const deliver = first.onmessage!;
    controller.select(request({ starter: 'light' }));
    deliver({ data: { type: 'progress', steps: 1000, budget: 2000 } });
    deliver({ data: { type: 'result', report: combos(comboOptions(request())) } });
    expect(controller.status).toEqual({ kind: 'idle' });

    controller.run(request({ starter: 'light' }));
    const second = created[1]!;
    const late = second.onmessage!;
    controller.dispose();
    late({ data: { type: 'progress', steps: 1000, budget: 2000 } });
    expect(controller.status).toEqual({ kind: 'running', steps: 0, budget: 2000 });
  });
});

/** A renderer's frame loop that counts its subscriptions; `frame` runs one display frame. */
function fakeFrames() {
  const listeners = new Set<(elapsedMs: number) => void>();
  const source: FrameSource & { readonly active: number; frame(ms: number): void } = {
    onFrame(listener) {
      const own = (elapsedMs: number) => listener(elapsedMs);
      listeners.add(own);
      return () => listeners.delete(own);
    },
    get active() {
      return listeners.size;
    },
    frame(ms) {
      for (const listener of [...listeners]) listener(ms);
    },
  };
  return source;
}

describe('the route player', { timeout: 120_000 }, () => {
  const search = request();
  const found = searchOf(combos(comboOptions(search)));
  const [one, two] = found.routes.map((route) =>
    routeTimeline(routePlayers(search), route, found.start.tick),
  );

  it('subscribes to the frame loop only while playing', () => {
    const frames = fakeFrames();
    const shown: RouteShown[] = [];
    const player = createRoutePlayer(frames, (entry) => shown.push(entry));
    player.load(one!);
    expect(frames.active).toBe(0);
    player.play();
    expect(frames.active).toBe(1);
    frames.frame(51);
    expect(player.index).toBe(3);
    expect(shown.at(-1)!.advanced).toHaveLength(3);
    player.pause();
    expect(frames.active).toBe(0);
    player.dispose();
    expect(frames.active).toBe(0);

    const again = createRoutePlayer(frames, () => {});
    again.load(one!);
    again.play();
    again.dispose();
    expect(frames.active).toBe(0);
    again.play();
    expect(frames.active).toBe(0);
  });

  it('holds at most one subscription when another route is loaded while playing', () => {
    const frames = fakeFrames();
    const player = createRoutePlayer(frames, () => {});
    player.load(one!);
    player.play();
    player.load(two!);
    expect(frames.active).toBeLessThanOrEqual(1);
    // Loading pauses: the old loop no longer drives the new route.
    frames.frame(100);
    expect(player.index).toBe(0);
    player.play();
    player.play();
    expect(frames.active).toBe(1);
    player.dispose();
    expect(frames.active).toBe(0);
  });

  it('steps back and forward within the route and stops playing at its end', () => {
    const frames = fakeFrames();
    const player = createRoutePlayer(frames, () => {});
    player.load(one!, 5);
    player.step(-1);
    expect(player.index).toBe(4);
    player.step(1);
    expect(player.index).toBe(5);
    player.play();
    frames.frame(one!.ticks.length * 20);
    expect(player.index).toBe(one!.ticks.length - 1);
    expect(player.playing).toBe(false);
    expect(frames.active).toBe(0);
    player.step(1);
    expect(player.index).toBe(one!.ticks.length - 1);
    player.load(one!, 0);
    player.step(-1);
    expect(player.index).toBe(0);
    player.dispose();
  });
});
