// Presentation overlay only: stable API machine IDs and real reports remain intact.
import { S } from '../store';
import { HED } from '../data/sample';
import { HEDRICK_ROOM } from './hedrick-layout';
import type { Machine } from '../types';
export const demoInventoryEnabled = (roomId: string) => !!S.demoNotice && roomId === HEDRICK_ROOM;
export function inventoryView(machine: Machine): Machine {
  if (!machine.live || !demoInventoryEnabled(machine.room) || !HED[machine.num]) return machine;
  return { ...machine, status:HED[machine.num], demoInventory:true, issue:null };
}
