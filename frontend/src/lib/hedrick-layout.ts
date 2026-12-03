// Old map-demo links keep working. Inventory and positions come from the staff layout API.
export const HEDRICK_ROOM = 'hedrick-summit';
export const canonicalCode = (code: string) => code.startsWith('map-demo-hs-') ? code.slice('map-demo-'.length) : code;
export const canonicalRoom = (id: string) => id === 'map-demo-hedrick-summit' ? HEDRICK_ROOM : id;
