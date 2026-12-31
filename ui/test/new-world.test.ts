import { describe, it, expect } from 'vitest';
import { dragged, fit, keyed, MOST } from '../src/views/tools/new-world';

const start = { x: -50, z: -50, width: 100, depth: 100 };
describe('the area of a new world on the map', () => {
  it('moves, grows from the grabbed edge and can be drawn anew in any direction', () => {
    expect(dragged({ kind: 'move', from: [0, 0], start }, [10.4, -5])).toEqual({ x: -40, z: -55, width: 100, depth: 100 });
    expect(dragged({ kind: 'size', from: [50, 50], start, edge: [1, 1] }, [60, 45])).toEqual({ x: -50, z: -50, width: 110, depth: 95 });
    expect(dragged({ kind: 'size', from: [-50, 0], start, edge: [-1, 0] }, [-60, 40])).toEqual({ x: -60, z: -50, width: 110, depth: 100 });
    expect(dragged({ kind: 'draw', from: [80, 80], start }, [70, 60])).toEqual({ x: 70, z: 60, width: 10, depth: 20 });
  });
  it('works from the keyboard and never leaves its limits', () => {
    expect(keyed(start, 'ArrowLeft', false, false)!.x).toBe(-51);
    expect(keyed(start, 'ArrowDown', true, true)!.depth).toBe(110);
    expect(keyed(start, 'a', false, false)).toBeUndefined();
    expect(fit({ x: 0, z: 0, width: -4, depth: 99999 })).toEqual({ x: 0, z: 0, width: 1, depth: MOST });
  });
});
