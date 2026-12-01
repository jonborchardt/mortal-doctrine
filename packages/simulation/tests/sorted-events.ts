import type { SimulationEvent } from '../src/index';

/** A replacer function, not an array: an array replacer is an allowlist at every nesting level. */
const sortKeys = (_key: string, value: unknown): unknown =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, (value as Record<string, unknown>)[key]]),
      )
    : value;

/**
 * Shared by the mirror-symmetry suites: the events of one tick as an unordered multiset, each
 * event serialized in full depth with its keys sorted at every level.
 */
export const sorted = (events: readonly SimulationEvent[]): string[] =>
  events.map((event) => JSON.stringify(event, sortKeys)).sort();
