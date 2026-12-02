// Client for the team API (API Gateway + Lambda), following Member B's contract in
// docs/api.md. This file is the only place that knows routes and field names;
// lib/live.ts turns the responses into the app's own Machine and Room types.
//
// Set VITE_API_BASE_URL (e.g. in .env.local) to the API URL. Without it the app runs on
// sample data. Every request sends X-Device-Id, a random UUID kept in localStorage.
import type { Heat, Kind } from '../types';

export const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
export const apiEnabled = API_BASE !== '';

// ---------- shapes from docs/api.md (Member B's contract) ----------
export type ApiStatus = 'works' | 'caution' | 'broken' | 'unknown';
export interface ApiRoom { roomId: string; hall: string; name: string }
export interface ApiMachine { code: string; roomId: string; label: string; type: Kind; status: ApiStatus; reason: string; lastReportAt: string | null }
export interface ApiCounts { total: number; works: number; caution: number; broken: number; unknown: number }
export interface ApiRoomMachines { roomId: string; machines: ApiMachine[]; summary: Record<Kind, ApiCounts> }
export interface ApiReport { id: string; machineCode: string; outcome: 'worked_fine' | 'problem'; setting?: string; symptom?: string; createdAt: string }
export interface ApiMachineDetail { machine: ApiMachine; recentReports: ApiReport[] }
export type ReportBody =
  | { outcome: 'worked_fine'; setting: string; honeypot: '' }
  | { outcome: 'problem'; symptom: string; honeypot: '' };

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
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) { id = uuid(); localStorage.setItem(DEVICE_KEY, id); }
    return id;
  } catch { return uuid(); }
}

// ---------- requests ----------
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!apiEnabled) throw new ApiError(0, 'No server is set up for this build.');
  const headers: Record<string, string> = { 'X-Device-Id': deviceId() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(API_BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'Couldn’t reach the server. Check your connection and try again.');
  }
  let data: unknown = null;
  try { data = await res.json(); } catch { /* empty or non-JSON body */ }
  if (!res.ok) {
    // docs/api.md: { "error": { "code": "...", "message": "..." } }
    const e = (data && typeof data === 'object' ? data : {}) as { error?: { message?: unknown } | string; message?: unknown };
    const msg = typeof e.error === 'object' && typeof e.error?.message === 'string' ? e.error.message
      : typeof e.error === 'string' ? e.error : typeof e.message === 'string' ? e.message : '';
    if (res.status === 429) throw new ApiError(429, msg || 'You just did that on this machine. Try again in a few minutes.');
    throw new ApiError(res.status, msg || 'Something went wrong. Please try again.');
  }
  return data as T;
}

const enc = encodeURIComponent;
/** One method per endpoint in docs/api.md. */
export const api = {
  rooms: () => call<{ rooms: ApiRoom[] }>('GET', '/rooms'),
  roomMachines: (roomId: string) => call<ApiRoomMachines>('GET', `/rooms/${enc(roomId)}/machines`),
  machine: (code: string) => call<ApiMachineDetail>('GET', `/machines/${enc(code)}`),
  report: (code: string, body: ReportBody) => call<{ report: ApiReport; machine: ApiMachine }>('POST', `/machines/${enc(code)}/reports`, body),
  undo: (reportId: string) => call<{ undone: true; machine: ApiMachine }>('DELETE', `/reports/${enc(reportId)}`),
};

// ---------- the API's fixed lists <-> the app's wording ----------
/** Symptoms per machine type, in the backend's own words (lib/status.ts symptomLabels). */
export const SYMPTOMS: Record<Kind, [string, string][]> = {
  washer: [['wont_start', 'Won’t start'], ['wont_drain', 'Won’t drain'], ['clothes_still_dirty', 'Clothes still dirty'], ['leaking', 'Leaking'], ['unusual_noise', 'Unusual noise']],
  dryer: [['clothes_still_wet', 'Clothes still wet'], ['overheating', 'Overheating'], ['no_heat', 'No heat'], ['wont_start', 'Won’t start'], ['unusual_noise', 'Unusual noise']],
};
/** Symptoms that mean the machine can't be used at all. */
export const BROKEN_SYMPTOMS = new Set(['wont_start', 'wont_drain', 'leaking']);
export const symptomText = (code: string) => SYMPTOMS.washer.concat(SYMPTOMS.dryer).find(([k]) => k === code)?.[1] || 'Problem reported';
/** Report-form wording to the API's symptom code for this machine type, or null if it has none. */
export const symptomFor = (kind: Kind, text: string) => SYMPTOMS[kind].find(([, t]) => t === text || t.replace('’', "'") === text.replace('’', "'"))?.[0] ?? null;

/** App heat <-> API setting. Washers share names; dryers add "_heat". */
const DRYER: Partial<Record<Heat, string>> = { high: 'high_heat', medium: 'medium_heat', low: 'low_heat', none: 'no_heat' };
export const settingFor = (kind: Kind, heat: Heat) => kind === 'dryer' ? DRYER[heat] || 'medium_heat' : (['hot', 'warm', 'cold', 'delicate'].includes(heat) ? heat : 'normal');
export const heatOf = (kind: Kind, setting: string | undefined): Heat | null => {
  if (!setting) return null;
  if (kind === 'dryer') return (Object.entries(DRYER).find(([, v]) => v === setting)?.[0] as Heat) || null;
  return (['hot', 'warm', 'cold', 'delicate'] as Heat[]).find(h => h === setting) || null;
};
