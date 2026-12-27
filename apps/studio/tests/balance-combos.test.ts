// The combo explorer's smoke test (M5.05) over the production roster: one starter per M4 fighter
// with a small step budget. Every reported route plays again to its hits, damage and final hash:
// a `replay` route through `createReplayPlayer`, a `crafted` one through `playRoute`.
import {
  comboMarkdown,
  combos,
  playRoute,
  routeReplay,
  type ComboOptions,
} from '@mortal-doctrine/analysis';
import { createReplayPlayer, hashState } from '@mortal-doctrine/replay';
import { describe, expect, it } from 'vitest';
import { COMBO_STARTS, MATCHUPS, session } from '../src/balance/roster';

const options = (character: 'bishop' | 'dervish', starter: string) =>
  ({
    attacker: { ...MATCHUPS[character], starts: COMBO_STARTS[character] },
    defender: { ...MATCHUPS[character], starts: COMBO_STARTS[character] },
    session,
    starters: [starter],
    meter: 0,
    budget: 400,
    top: 2,
  }) satisfies ComboOptions;

describe('the combo explorer on the roster', { timeout: 60_000 }, () => {
  const runs = [options('bishop', 'open-hand'), options('dervish', 'palm')].map((own) => ({
    options: own,
    report: combos(own),
  }));

  it('replays every reported route of one starter per fighter', () => {
    const kinds = { replay: 0, crafted: 0 };
    for (const { options: own, report } of runs) {
      expect(report.situations.some(({ search }) => search !== null)).toBe(true);
      for (const { situation, search } of report.situations) {
        if (!search) continue;
        for (const route of search.routes) {
          // Every meter-0 default-state route is a replay.
          expect(route.kind).toBe(
            situation.named === own.attacker.starts[0]!.label ? 'replay' : 'crafted',
          );
          kinds[route.kind]++;
          const { state, events } = playRoute(own, route);
          const end = events.find(
            (event) =>
              event.type === 'combo-end' &&
              event.attacker === 0 &&
              event.frame >= search.start.tick,
          );
          expect(end).toMatchObject({ hits: route.hits, damage: route.damage });
          expect(hashState(state)).toBe(route.hash);
          if (route.kind === 'replay') {
            const player = createReplayPlayer(routeReplay(own, route));
            player.seek(player.length);
            expect(player.desync).toBeNull();
            expect(hashState(player.state)).toBe(route.hash);
          }
        }
      }
    }
    expect(kinds.replay).toBeGreaterThan(0);
    expect(kinds.crafted).toBeGreaterThan(0);
  });

  it('prints the report of each', () => {
    for (const { options: own, report } of runs) {
      const markdown = comboMarkdown(report);
      expect(markdown).toContain(
        `# Combo explorer: ${own.attacker.character} attacks ${own.attacker.character}`,
      );
      expect(markdown).toContain('- Budget: 400 steps per situation');
    }
  });
});
