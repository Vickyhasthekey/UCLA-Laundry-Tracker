// Client for the team API (API Gateway + Lambda), following the v2 handoff doc's
// "API endpoints" and "Data model". This file is the only place that knows routes and
// field names; lib/live.ts turns the responses into the app's own Machine and Room types.
//
// Set VITE_API_BASE_URL (e.g. in .env.local) to the API URL. Without it the app runs on
// sample data. Every request sends X-Device-Id, a random UUID kept in localStorage.
import type { Heat, Kind } from '../types';

export const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
export const apiEnabled = API_BASE !== '';

// ---------- shapes from the handoff doc ----------
export type MachineStatus = 'working' | 'caution' | 'unconfirmed' | 'under_review' | 'out_of_order';
export type Setting = Heat;
export type DryerResult = 'soaking' | 'damp' | 'dry' | 'too_hot';
export type WasherResult = 'soaking' | 'dirty' | 'clean';
export type ReportReason = 'still_wet' | 'too_hot' | 'wont_start' | 'took_payment' | 'leaking_or_smells' | 'something_else';

export interface MapSpot { aisle: number; side: 'left' | 'right' | 'wall' | 'block'; stack: string; pos: 'top' | 'bottom' }
export interface Counts { total: number; working: number; free: number }
export interface RoomSummary { id: string; name: string; washers: Counts; dryers: Counts }
export interface MachineSummary {
  id: string; number: number; type: Kind; status: MachineStatus;
  /** ISO time the current load ends, or null when free. "In use" is not a status. */
  inUseUntil: string | null;
  topReason: ReportReason | null; openReports: number; map: MapSpot | null;
}
export interface RoomDetail extends RoomSummary { hasMap: boolean; machines: MachineSummary[] }
export interface SettingStat { setting: Setting; worked: number; loads: number; extraMin: number | null; extraRinse?: number }
export interface HistoryDayDto { date: string; worked: number; problem: number; bySetting: Partial<Record<Setting, 'worked' | 'problem'>> }
export interface RecentReport { id: string; kind: 'problem' | 'worked'; reason: ReportReason | null; setting: Setting | null; extraMin: number | null; at: string; sameCount: number }
export interface MachineDetail extends MachineSummary {
  roomId: string; roomName: string; location: string; stackLabel: string; washId: string;
  statusUpdatedAt: string; lastReportAt: string | null; confidence: 1 | 2 | 3; staffNote: string | null;
  openReportId: string | null; cycleMinutes: number; best: Setting | null; samples: number;
  settings: SettingStat[]; history: HistoryDayDto[]; recentReports: RecentReport[];
}
export interface LoadProfile {
  need: 'wash' | 'dry' | 'wash_dry'; thickness: 'thin' | 'mixed' | 'thick'; fabric: 'cotton' | 'synthetic' | 'mixed' | 'delicate';
  size: 'small' | 'half' | 'full'; colors: 'darks' | 'lights' | 'mixed'; avoidShrink: boolean;
}
export interface Pick { machineId: string; number: number; type: Kind; setting: Setting; extraMin: number | null; worked: number; loads: number; confidence: 1 | 2 | 3; free: boolean }
export interface Recommendations { washers: Pick[]; dryers: Pick[]; problems: { machineId: string; number: number; type: Kind; status: MachineStatus }[] }
export interface ClothesTips {
  setting: Setting; extraMin: number | null; worked: number; loads: number; why: string;
  faster: { setting: Setting; extraMin: number | null; worked: number; loads: number; note: string } | null;
  beforeYouStart: string[]; hangToDry: string | null;
}
export interface ApiLoad {
  id: string; machineId: string; machineNumber: number; machineType: Kind; roomName: string; setting: Setting; extraMin: number;
  startedAt: string; endsAt: string; state: 'running' | 'done' | 'cancelled'; rated: boolean;
}
export interface LoadsResponse { running: ApiLoad[]; done: ApiLoad[]; week: { loads: number; firstTry: number; firstTryOf: number; avgCycleMin: number } }
export interface DeviceSettings { homeRoomId: string | null; notifications: { cycleDone: boolean; reportedFixed: boolean } }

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
    const e = (data && typeof data === 'object' ? data : {}) as { message?: unknown; error?: unknown };
    const msg = typeof e.message === 'string' ? e.message : typeof e.error === 'string' ? e.error : '';
    if (res.status === 429) throw new ApiError(429, msg || 'You just did that on this machine. Try again in a few minutes.');
    throw new ApiError(res.status, msg || 'Something went wrong. Please try again.');
  }
  return data as T;
}

const enc = encodeURIComponent;
/** One method per endpoint in the handoff doc's API table. */
export const api = {
  rooms: () => call<RoomSummary[]>('GET', '/rooms'),
  room: (roomId: string) => call<RoomDetail>('GET', `/rooms/${enc(roomId)}`),
  machine: (machineId: string) => call<MachineDetail>('GET', `/machines/${enc(machineId)}`),
  report: (machineId: string, body: { reason: ReportReason; setting: Setting | null; extraMin: number | null; details: string | null }) =>
    call<{ reportId: string }>('POST', `/machines/${enc(machineId)}/reports`, body),
  confirm: (machineId: string, body: { kind: 'same_here' | 'still_broken' | 'works_now'; reportId: string | null }) =>
    call<{ status: MachineStatus }>('POST', `/machines/${enc(machineId)}/confirmations`, body),
  outcome: (machineId: string, body: { loadId: string | null; setting: Setting; extraMin: number | null; result: DryerResult | WasherResult }) =>
    call<{ ok: true }>('POST', `/machines/${enc(machineId)}/outcomes`, body),
  recommendations: (body: { roomId: string; load: LoadProfile }) => call<Recommendations>('POST', '/recommendations', body),
  clothesTips: (body: { machineId: string; text: string; chips: string[]; avoidShrinking: boolean }) => call<ClothesTips>('POST', '/clothes-tips', body),
  startLoad: (body: { machineId: string; setting: Setting; extraMin: number }) => call<ApiLoad>('POST', '/loads', body),
  updateLoad: (loadId: string, body: { addMin: number } | { cancel: true }) => call<ApiLoad>('PATCH', `/loads/${enc(loadId)}`, body),
  loads: () => call<LoadsResponse>('GET', `/loads?deviceId=${enc(deviceId())}`),
  saveDevice: (body: DeviceSettings) => call<{ ok: true }>('PUT', `/devices/${enc(deviceId())}`, body),
};

// ---------- wording <-> the API's fixed lists ----------
export const REASON_TEXT: Record<ReportReason, string> = {
  still_wet: 'Still wet', too_hot: 'Too hot', wont_start: 'Won’t start',
  took_payment: 'Took payment but didn’t run', leaking_or_smells: 'Leaking or smells', something_else: 'Something else',
};
const REASON_OF: Record<string, ReportReason> = Object.fromEntries(Object.entries(REASON_TEXT).map(([k, v]) => [v, k as ReportReason]));
/** The report form's wording to the API's reason; anything unknown is "something_else". */
export const reasonFor = (text: string): ReportReason => REASON_OF[text] || 'something_else';
