// Which floor plan a room uses and where its machines go: from the staff layout API for rooms from the
// server, or the Hedrick Summit wireframe for the offline sample room.
import { room } from './machines';
import type { FloorPlan, Spot } from './staff';
import type { Machine } from '../types';

// ---------- sample data only: the Hedrick Summit wireframe ----------
const COLS: [number, [number, number][]][] = [
  [8, [[1, 2], [3, 4], [5, 6]]], [82, [[7, 8], [9, 10], [11, 12]]], [120, [[13, 14], [15, 16], [17, 18]]],
  [188, [[19, 20], [21, 22], [23, 24]]], [226, [[25, 26], [27, 28], [29, 30]]], [290, [[31, 32], [33, 34], [35, 36], [37, 38], [39, 40]]],
];
const ROWS_Y = [58, 106, 154, 202, 250];
export const SAMPLE_SPOTS = new Map<number, Spot>();
for (const [x, pairs] of COLS) pairs.forEach((p, i) => { SAMPLE_SPOTS.set(p[0], { x, y: ROWS_Y[i] }); SAMPLE_SPOTS.set(p[1], { x, y: ROWS_Y[i] + 22 }); });
([[41, 244, 306], [42, 282, 306], [43, 244, 328], [44, 282, 328]] as const).forEach(([n, x, y]) => SAMPLE_SPOTS.set(n, { x, y }));
export const SAMPLE_PLAN: FloorPlan = {
  width: 330, height: 360,
  labels: [{ text: 'Folding', x: 22, y: 6, w: 80 }, { text: 'Folding', x: 130, y: 6, w: 80 }, { text: 'Folding', x: 238, y: 6, w: 80 }, { text: 'Sinks', x: 104, y: 334, w: 58 }, { text: 'Sinks', x: 170, y: 334, w: 58 }],
  aisles: [{ text: 'Aisle 1', x: 61, y: 46 }, { text: 'Aisle 2', x: 170, y: 46 }, { text: 'Aisle 3', x: 274, y: 46 }],
  outlines: [{ x: 238, y: 300, w: 84, h: 52 }],
  door: { x: 8, y: 314 },
};

/** The plan and where each machine goes: from the API for live rooms, the wireframe for the sample room. */
export function planFor(roomId: string): { plan: FloorPlan; spot: (m: Machine) => Spot | null } | null {
  const r = room(roomId);
  if (r.live) return r.plan ? { plan: r.plan, spot: m => m.spot || null } : null;
  return r.hasMap ? { plan: SAMPLE_PLAN, spot: m => SAMPLE_SPOTS.get(m.num) || null } : null;
}

