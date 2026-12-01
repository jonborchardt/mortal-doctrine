// Regression for ticket 0331: the mirror suites' serializer dropped nested `contact`.
import { describe, expect, it } from 'vitest';
import type { SimulationEvent } from '../src/index';
import { sorted } from './sorted-events';

const hit = (x: number, y: number): SimulationEvent => ({
  type: 'hit',
  frame: 7,
  attacker: 0,
  defender: 1,
  move: 'jab',
  damage: 30,
  contact: { x, y },
});

describe('sorted (mirror-suite event serializer)', () => {
  it('distinguishes events that differ only in contact.x', () => {
    expect(sorted([hit(100, 50)])).not.toEqual(sorted([hit(101, 50)]));
  });

  it('distinguishes events that differ only in contact.y', () => {
    expect(sorted([hit(100, 50)])).not.toEqual(sorted([hit(100, 51)]));
  });

  it('keeps the nested contact values in the serialized event', () => {
    expect(sorted([hit(100, 50)])[0]).toContain('"contact":{"x":100,"y":50}');
  });

  it('ignores key order at the top level and inside contact', () => {
    const reordered: SimulationEvent = {
      contact: { y: 50, x: 100 },
      damage: 30,
      move: 'jab',
      defender: 1,
      attacker: 0,
      frame: 7,
      type: 'hit',
    };
    expect(sorted([reordered])).toEqual(sorted([hit(100, 50)]));
  });

  it('ignores event order', () => {
    const [a, b] = [hit(100, 50), hit(200, 60)];
    expect(sorted([a, b])).toEqual(sorted([b, a]));
  });
});
