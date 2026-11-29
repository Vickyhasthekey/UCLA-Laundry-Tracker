import { getDeviceId } from '../lib/device';
import { ApiError, type Api } from './api';

// The real backend: API Gateway + Lambda. Every request carries the anonymous
// device ID. Paths follow the handoff doc; if the team renames a route,
// change it here only.

export type Caller = <T>(method: string, path: string, body?: unknown) => Promise<T>;

/** fetch + X-Device-Id + JSON + ApiError. Shared by every real backend. */
export function createCaller(baseUrl: string): Caller {
  const base = baseUrl.replace(/\/$/, '');
  return async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': getDeviceId(),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      let message = res.statusText;
      try {
        const err = (await res.json()) as { message?: string; error?: string };
        message = err.message ?? err.error ?? message;
      } catch {
        /* not JSON */
      }
      throw new ApiError(res.status, message);
    }
    return (await res.json()) as T;
  };
}

export function createHttpApi(baseUrl: string): Api {
  const call = createCaller(baseUrl);
  const enc = encodeURIComponent;
  return {
    rooms: () => call('GET', '/rooms'),
    room: (id) => call('GET', `/rooms/${enc(id)}`),
    machine: (id) => call('GET', `/machines/${enc(id)}`),
    report: (id, body) => call('POST', `/machines/${enc(id)}/reports`, body),
    confirm: (id, body) => call('POST', `/machines/${enc(id)}/confirmations`, body),
    outcome: (id, body) => call('POST', `/machines/${enc(id)}/outcomes`, body),
    recommendations: (body) => call('POST', '/recommendations', body),
    clothesTips: (body) => call('POST', '/clothes-tips', body),
    startLoad: (body) => call('POST', '/loads', body),
    updateLoad: (id, body) => call('PATCH', `/loads/${enc(id)}`, body),
    loads: () => call('GET', `/loads?deviceId=${enc(getDeviceId())}`),
    saveDevice: (body) => call('PUT', `/devices/${enc(getDeviceId())}`, body),
  };
}
