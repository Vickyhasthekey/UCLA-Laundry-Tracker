// The teammate's static floor map is a separate, explicitly local demonstration.
import { S } from '../store';
import { ROOMS, seed } from '../data/sample';
import type { Machine, Room } from '../types';
export const MAP_DEMO_ID = 'map-demo-hedrick-summit';
export function mapDemo(): { room: Room; machines: Machine[] } {
  const room = ROOMS.find(r => r.id === 'hedrick-summit')!;
  const kept = S.machines.filter(m => !m.live && m.room === MAP_DEMO_ID);
  return {
    room: { ...room, id:MAP_DEMO_ID, slug:MAP_DEMO_ID, demo:true, live:false },
    machines: kept.length ? kept : seed(Date.now()).machines
      .filter(m => m.room === 'hedrick-summit')
      .map(m => ({ ...m, id:'map-demo-' + m.id, code:'map-demo-' + m.code, room:MAP_DEMO_ID, live:false })),
  };
}
