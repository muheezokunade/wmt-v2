import type { MedalShape } from '../../lib/medals';

/** The medal's edge: how far out it is at an angle, from 0 to 1. Shared by the 3D shape, its drawing and the outline. */
export function edge(shape: MedalShape, angle: number): number {
  const polygon = (sides: number, round: number, turn = 0) => {
    const step = (2 * Math.PI) / sides;
    const a = (((angle + turn) % step) + step) % step - step / 2;
    const flat = Math.cos(step / 2) / Math.cos(a);
    // Between a polygon and a circle, so the corners are soft.
    return flat * (1 - round) + round * (0.5 + 0.5 * flat);
  };
  switch (shape) {
    case 'round': return 1;
    case 'hexagon': return polygon(6, 0.35, Math.PI / 6);
    case 'square': return polygon(4, 0.5, Math.PI / 4);
    case 'scallop': return 0.955 + 0.045 * Math.cos(angle * 16);
    case 'flower': return 0.93 + 0.07 * Math.cos(angle * 8);
    case 'star': {
      // Two squares, one turned an eighth of the way round.
      const square = (turn: number) => {
        const step = Math.PI / 2;
        const a = (((angle + turn) % step) + step) % step - step / 2;
        return Math.SQRT1_2 / Math.cos(a);
      };
      return Math.max(square(0), square(Math.PI / 4));
    }
  }
}

/** The edge as an SVG path, in a 100 by 100 box. */
export function edgePath(shape: MedalShape, size = 1): string {
  const points = Array.from({ length: 180 }, (_, i) => {
    const a = (i / 180) * 2 * Math.PI;
    const r = 48 * size * edge(shape, a);
    return `${(50 + r * Math.cos(a)).toFixed(2)} ${(50 - r * Math.sin(a)).toFixed(2)}`;
  });
  return `M${points.join('L')}Z`;
}
