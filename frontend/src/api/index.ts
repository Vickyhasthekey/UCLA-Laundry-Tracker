import type { Api } from './api';
import { createHttpApi } from './http';
import { createInfraDemoApi, infraDemoControls } from './infraDemo';
import { createMockApi, mockControls } from './mock/server';

const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
const CONTRACT = (import.meta.env.VITE_API_CONTRACT as string | undefined)?.trim() || 'v2';
if (BASE && CONTRACT !== 'v2' && CONTRACT !== 'infra-demo') {
  console.warn(`Unknown VITE_API_CONTRACT "${CONTRACT}"; using v2. Use "v2" or "infra-demo".`);
}

/**
 * Which backend the app talks to:
 * - mock: no VITE_API_BASE_URL, the fake data in ./mock
 * - v2: the backend from the handoff doc (the default when a URL is set)
 * - infra-demo: Member C's deployed demo API (VITE_API_CONTRACT=infra-demo), see ./infraDemo
 */
export type ApiMode = 'mock' | 'v2' | 'infra-demo';
export const apiMode: ApiMode = !BASE ? 'mock' : CONTRACT === 'infra-demo' ? 'infra-demo' : 'v2';

/** True while the app runs on the fake data in ./mock (no VITE_API_BASE_URL). */
export const usingMock = apiMode === 'mock';

export const api: Api =
  apiMode === 'mock' ? createMockApi() : apiMode === 'infra-demo' ? createInfraDemoApi(BASE!) : createHttpApi(BASE!);

/** "Demo:" buttons (reset, finish a load in 3 s). Null on the real v2 backend. */
export const demoTools: { reset(): void; finishSoon(loadId: string): void } | null =
  apiMode === 'mock' ? mockControls : apiMode === 'infra-demo' ? infraDemoControls : null;

export { ApiError } from './api';
export * from './types';
