// Shared HTTP transport, independent of adapters and UI state.
export const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
export const apiEnabled = API_BASE !== '';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

// ---------- device id ----------
const DEVICE_KEY = 'laundry-device-id';
function uuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
/** Anonymous device id: random, stored in this browser, never tied to a name. */
export function deviceId(): string {
  if (sessionDevice) return sessionDevice;
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) { id = uuid(); localStorage.setItem(DEVICE_KEY, id); }
    return sessionDevice = id;
  } catch { return sessionDevice = uuid(); }
}
let sessionDevice: string | undefined;

// ---------- requests ----------
export async function call<T>(method: string, path: string, body?: unknown, extra?: Record<string, string>): Promise<T> {
  if (!apiEnabled) throw new ApiError(0, 'No server is set up for this build.');
  const headers: Record<string, string> = { 'X-Device-Id': deviceId(), ...extra };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response, data: unknown = null;
  // Reads that hit API Gateway's throttle ("Too Many Requests", e.g. many people opening the site at
  // once) wait a moment and retry, up to twice. The app's own 429s (report cooldown, AI quota) don't.
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(API_BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    } catch {
      throw new ApiError(0, 'Couldn’t reach the server. Check your connection and try again.');
    }
    data = null;
    try { data = await res.json(); } catch { /* empty or non-JSON body */ }
    const throttled = res.status === 429 && (data as { message?: unknown } | null)?.message === 'Too Many Requests';
    if (!throttled || method !== 'GET' || attempt >= 2) break;
    await new Promise(r => setTimeout(r, 400 * (attempt + 1) + Math.random() * 400));
  }
  if (!res.ok) {
    const e = (data && typeof data === 'object' ? data : {}) as { message?: unknown; error?: unknown };
    const nested = e.error && typeof e.error === 'object' ? e.error as { message?: unknown } : null;
    const msg = typeof nested?.message === 'string' ? nested.message : typeof e.message === 'string' ? e.message : typeof e.error === 'string' ? e.error : '';
    if (res.status === 429 && msg === 'Too Many Requests') throw new ApiError(429, 'The server is busy. Please try again in a moment.');
    if (res.status === 429) throw new ApiError(429, msg || 'You just did that on this machine. Try again in a few minutes.');
    throw new ApiError(res.status, msg || 'Something went wrong. Please try again.');
  }
  return data as T;
}
