import type { Api } from './api';
import { createHttpApi } from './http';
import { createInfraDemoApi, infraDemoControls } from './infraDemo';
import { createMockApi, mockControls } from './mock/server';
import { API_BASE_URL, apiMode } from './mode';

export { apiMode, DEFAULT_ROOM_ID, type ApiMode } from './mode';

/** True while the app runs on the fake data in ./mock (no VITE_API_BASE_URL). */
export const usingMock = apiMode === 'mock';

export const api: Api =
  apiMode === 'mock' ? createMockApi() : apiMode === 'infra-demo' ? createInfraDemoApi(API_BASE_URL!) : createHttpApi(API_BASE_URL!);

/** "Demo:" buttons (reset, finish a load in 3 s). Null on the real v2 backend. */
export const demoTools: { reset(): void; finishSoon(loadId: string): void } | null =
  apiMode === 'mock' ? mockControls : apiMode === 'infra-demo' ? infraDemoControls : null;

export { ApiError } from './api';
export * from './types';
