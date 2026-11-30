// Shared by the mirror-symmetry suites: the events of one tick as an unordered multiset, each
// event serialized in full depth with its keys sorted at every level.
import type { SimulationEvent } from '../src/index';

/** A replacer function, not an array: an array replacer is an allowlist at every nesting level. */
const sortKeys = (_key: string, value: unknown): unknown =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    : value;

/** Events of one tick in an order that depends on neither event order nor key order. */
export const sorted = (events: readonly SimulationEvent[]): string[] =>
  events.map((event) => JSON.stringify(event, sortKeys)).sort();
