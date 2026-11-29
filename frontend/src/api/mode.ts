// Which backend this build talks to. No imports, so lib/ can use it too.

const BASE = (import.meta.env?.VITE_API_BASE_URL as string | undefined)?.trim() || undefined;
const CONTRACT = (import.meta.env?.VITE_API_CONTRACT as string | undefined)?.trim() || 'v2';
if (BASE && CONTRACT !== 'v2' && CONTRACT !== 'infra-demo') {
  console.warn(`Unknown VITE_API_CONTRACT "${CONTRACT}"; using v2. Use "v2" or "infra-demo".`);
}

export const API_BASE_URL = BASE;

/**
 * - mock: no VITE_API_BASE_URL, the fake data in ./mock
 * - v2: the backend from the handoff doc (the default when a URL is set)
 * - infra-demo: Member C's deployed demo API (VITE_API_CONTRACT=infra-demo), see ./infraDemo
 */
export type ApiMode = 'mock' | 'v2' | 'infra-demo';
export const apiMode: ApiMode = !BASE ? 'mock' : CONTRACT === 'infra-demo' ? 'infra-demo' : 'v2';

/** Hardcoded for now: the room shown when no home room is saved. */
export const DEFAULT_ROOM_ID = apiMode === 'infra-demo' ? 'demo-room' : 'hedrick-summit';
