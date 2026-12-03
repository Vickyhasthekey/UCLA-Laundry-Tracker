// Staff and inventory API (docs/staff-api.md): the public room layout, staff sign-in with Amazon
// Cognito (hosted sign-in page, authorization code + PKCE), and the /admin routes.
import { API_BASE, ApiError, call } from './transport';
import type { Kind } from '../types';

export type StaffStatus = 'working' | 'under_review' | 'out_of_order';
export type ReportAdminStatus = 'new' | 'needs_check' | 'sent_to_wash' | 'fixed' | 'removed';
export type RemoveReason = 'spam' | 'duplicate' | 'mistake' | 'abusive' | 'other';
export interface Spot { x: number; y: number }
export interface FloorPlan {
  width: number; height: number;
  labels: { text: string; x: number; y: number; w: number }[];
  aisles: { text: string; x: number; y: number }[];
  outlines: { x: number; y: number; w: number; h: number }[];
  door: Spot | null;
}
export interface LayoutMachine {
  code: string; number: number | null; type: Kind; label: string; location: string | null; stack: string | null;
  spot: Spot | null; washId: string | null; cycleMinutes?: number | null; staffStatus: StaffStatus | null; staffNote: string | null; verified: boolean;
}
export interface RoomLayout { roomId: string; verified: boolean; floorPlan: FloorPlan | null; machines: LayoutMachine[] }
export interface StaffReport {
  id: string; machineCode: string; roomId: string; outcome: 'problem' | 'worked_fine'; symptoms: string[]; setting: string | null;
  createdAt: string; undoneAt: string | null; resolvedBy: 'student' | 'staff' | null; adminStatus: ReportAdminStatus;
  fixedAt?: string | null;
  removedReason?: RemoveReason | null;
}
/** Fields staff can set on many machines at once. */
export type BulkEdit = Pick<MachineEdit, 'staffStatus' | 'staffNote' | 'verified' | 'cycleMinutes'>;
export interface BulkResult { updated: number; failed: number; results: { ok: boolean; error?: string }[] }
export type MachineEdit = Partial<Pick<LayoutMachine, 'type' | 'number' | 'label' | 'location' | 'stack' | 'spot' | 'washId' | 'cycleMinutes' | 'staffStatus' | 'staffNote' | 'verified'>>;

/** Public: a room's inventory and floor plan. */
export const roomLayout = (roomId: string) => call<RoomLayout>('GET', `/rooms/${encodeURIComponent(roomId)}/layout`);

// ---------- sign-in ----------
interface StaffConfig { authDomain: string; clientId: string; region: string }
interface Session { idToken: string; refreshToken?: string; expiresAt: number; email: string }
const SESSION = 'laundry-staff-session:' + API_BASE, PKCE = 'laundry-staff-pkce';
let config: Promise<StaffConfig> | undefined;
const staffConfig = () => (config ||= call<StaffConfig>('GET', '/staff-config').catch(e => { config = undefined; throw e; }));
const redirectUri = () => location.origin + '/admin';
const b64url = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
function claims(token: string): Record<string, unknown> {
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return {}; }
}
function load(): Session | null { try { return JSON.parse(sessionStorage.getItem(SESSION) || 'null'); } catch { return null; } }
function save(s: Session | null) { try { if (s) sessionStorage.setItem(SESSION, JSON.stringify(s)); else sessionStorage.removeItem(SESSION); } catch { /* private mode */ } }

/** The signed-in staff member's email, or null. */
export const staffEmail = () => load()?.email || null;

/** Sends the browser to Cognito's sign-in page; it comes back to /admin with a code. */
export async function signIn() {
  const c = await staffConfig(), verifier = random(48), state = random(16);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  sessionStorage.setItem(PKCE, JSON.stringify({ verifier, state }));
  const q = new URLSearchParams({ response_type: 'code', client_id: c.clientId, redirect_uri: redirectUri(), scope: 'openid email', state, code_challenge: challenge, code_challenge_method: 'S256' });
  location.assign(`${c.authDomain}/oauth2/authorize?${q}`);
}

async function token(body: Record<string, string>): Promise<Session> {
  const c = await staffConfig();
  const res = await fetch(`${c.authDomain}/oauth2/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.clientId, ...body }) });
  const data = await res.json().catch(() => ({})) as { id_token?: string; refresh_token?: string; expires_in?: number };
  if (!res.ok || !data.id_token) throw new ApiError(401, 'Sign-in didn’t work. Please try again.');
  const email = String(claims(data.id_token).email || '');
  return { idToken: data.id_token, refreshToken: data.refresh_token || body.refresh_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 - 60e3, email };
}

/** On /admin?code=…: finishes the sign-in and cleans the address. Returns true if it signed in. */
let exchanging: Promise<boolean> | null = null;
/** Finishes a sign-in when the page is Cognito's redirect (?code=). A second call while the code is
 *  being exchanged (React runs effects twice in development) waits for the same exchange. */
export function finishSignIn(): Promise<boolean> {
  if (!new URLSearchParams(location.search).has('code')) return exchanging || Promise.resolve(false);
  const p = exchange().finally(() => { if (exchanging === p) exchanging = null; });
  return (exchanging = p);
}
async function exchange(): Promise<boolean> {
  const q = new URLSearchParams(location.search), code = q.get('code');
  if (!code) return false;
  const saved = JSON.parse(sessionStorage.getItem(PKCE) || 'null') as { verifier: string; state: string } | null;
  sessionStorage.removeItem(PKCE);
  history.replaceState(null, '', location.pathname + location.hash);
  if (!saved || saved.state !== q.get('state')) throw new ApiError(401, 'Sign-in expired. Please try again.');
  save(await token({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: saved.verifier }));
  return true;
}

export async function signOut() {
  save(null);
  const c = await staffConfig().catch(() => null);
  if (c) location.assign(`${c.authDomain}/logout?${new URLSearchParams({ client_id: c.clientId, logout_uri: redirectUri() })}`);
}

async function idToken(): Promise<string> {
  const s = load();
  if (!s) throw new ApiError(401, 'Please sign in.');
  if (Date.now() < s.expiresAt) return s.idToken;
  if (!s.refreshToken) { save(null); throw new ApiError(401, 'Your sign-in expired. Please sign in again.'); }
  try { const fresh = await token({ grant_type: 'refresh_token', refresh_token: s.refreshToken }); save(fresh); return fresh.idToken; }
  catch { save(null); throw new ApiError(401, 'Your sign-in expired. Please sign in again.'); }
}

async function admin<T>(method: string, path: string, body?: unknown): Promise<T> {
  try { return await call<T>(method, path, body, { Authorization: 'Bearer ' + await idToken() }); }
  catch (e) { if (e instanceof ApiError && e.status === 401) save(null); throw e; }
}

export const staff = {
  me: () => admin<{ email: string }>('GET', '/admin/me'),
  reports: (days = 14) => admin<{ reports: StaffReport[] }>('GET', `/admin/reports?days=${days}`),
  setReport: (id: string, adminStatus: ReportAdminStatus) => admin<StaffReport>('PATCH', `/admin/reports/${encodeURIComponent(id)}`, { adminStatus }),
  bulkMachines: (body: { codes: string[]; set?: BulkEdit; fixed?: true }) => admin<BulkResult>('POST', '/admin/machines/bulk', body),
  bulkReports: (ids: string[], adminStatus: ReportAdminStatus) => admin<BulkResult>('POST', '/admin/reports/bulk', { ids, adminStatus }),
  saveSettings: (archiveDays: number) => admin<{ archiveDays: number }>('PUT', '/admin/settings', { archiveDays }),
  moderateReports: (ids: string[], action: 'remove' | 'restore', reason?: RemoveReason) => admin<BulkResult>('POST', '/admin/reports/bulk', action === 'remove' ? { ids, action, reason } : { ids, action }),
  addRoom: (hall: string, name?: string) => admin<{ roomId: string; hall: string; name: string }>('POST', '/admin/rooms', name ? { hall, name } : { hall }),
  editMachine: (code: string, edit: MachineEdit) => admin<LayoutMachine>('PATCH', `/admin/machines/${encodeURIComponent(code)}`, edit),
  markFixed: (code: string) => admin<{ machine: LayoutMachine; cleared: number }>('POST', `/admin/machines/${encodeURIComponent(code)}/fixed`),
  addMachine: (body: { roomId: string; code: string; type: Kind; number: number; label?: string; location?: string; stack?: string; spot?: Spot | null }) => admin<LayoutMachine>('POST', '/admin/machines', body),
};
