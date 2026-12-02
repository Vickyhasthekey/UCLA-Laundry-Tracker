// Static layout metadata only. Condition, reports and AI come from the live API.
import { hedLoc, hedStack } from '../data/sample';
export const HEDRICK_ROOM = 'hedrick-summit';
export function hedrickLayout(code: string, roomId: string) {
  const match = /^hs-(\d+)$/.exec(code);
  const number = Number(match?.[1]);
  if (roomId !== HEDRICK_ROOM || !match || number < 1 || number > 44) return null;
  return { location:hedLoc(number), stack:hedStack(number) };
}
export const canonicalCode = (code: string) => code.startsWith('map-demo-hs-') ? code.slice('map-demo-'.length) : code;
export const canonicalRoom = (id: string) => id === 'map-demo-hedrick-summit' ? HEDRICK_ROOM : id;
