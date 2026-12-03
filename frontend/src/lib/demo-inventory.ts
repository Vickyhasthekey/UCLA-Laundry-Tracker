// Sample colors are a display overlay. API IDs, reports, layouts and timer actions stay real.
import { S } from '../store';
import { HED } from '../data/sample';
import type { Machine } from '../types';

export const demoInventoryEnabled = (roomId: string) => !!S.demoNotice && roomId === 'hedrick-summit';
export function inventoryView(machine: Machine): Machine {
  if (!machine.live || !demoInventoryEnabled(machine.room) || !HED[machine.num]) return machine;
  return { ...machine, status: HED[machine.num], demoInventory: true, issue: null };
}
