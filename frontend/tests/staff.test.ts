// Staff sign-in (Cognito hosted page, code + PKCE) and admin actions against docs/staff-api.md.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Machine } from '../src/types';

const fetchMock = vi.fn();
const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
let assigned = '';
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const jwt = (claims: object) => `h.${btoa(JSON.stringify(claims)).replace(/=+$/, '')}.s`;
beforeEach(() => {
  vi.resetModules(); vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test');
  vi.stubGlobal('localStorage', store()); vi.stubGlobal('sessionStorage', store()); vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset();
  assigned = '';
  vi.stubGlobal('location', { origin: 'https://site.example', pathname: '/admin', search: '', hash: '', assign: (u: string) => { assigned = u; } });
  vi.stubGlobal('history', { replaceState: vi.fn() });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const CONFIG = { authDomain: 'https://staff.auth.example', clientId: 'client-1', region: 'us-east-2' };

describe('staff sign-in', () => {
  it('sends staff to the hosted sign-in page with PKCE, then exchanges the code', async () => {
    fetchMock.mockImplementation((url: string) => url.endsWith('/staff-config') ? json(CONFIG) : json({}));
    const staff = await import('../src/lib/staff');
    await staff.signIn();
    const u = new URL(assigned);
    expect(u.origin + u.pathname).toBe('https://staff.auth.example/oauth2/authorize');
    expect(u.searchParams.get('client_id')).toBe('client-1');
    expect(u.searchParams.get('redirect_uri')).toBe('https://site.example/admin');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    const state = u.searchParams.get('state')!;
    (location as unknown as { search: string }).search = `?code=abc&state=${state}`;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => url.endsWith('/staff-config') ? json(CONFIG)
      : url.endsWith('/oauth2/token') ? (expect(String(init?.body)).toContain('code_verifier='), json({ id_token: jwt({ email: 'staff@g.ucla.edu' }), refresh_token: 'r', expires_in: 3600 })) : json({}));
    expect(await staff.finishSignIn()).toBe(true);
    expect(staff.staffEmail()).toBe('staff@g.ucla.edu');
  });

  it('rejects a sign-in that comes back with the wrong state', async () => {
    fetchMock.mockImplementation((url: string) => url.endsWith('/staff-config') ? json(CONFIG) : json({}));
    const staff = await import('../src/lib/staff');
    await staff.signIn();
    (location as unknown as { search: string }).search = '?code=abc&state=forged';
    await expect(staff.finishSignIn()).rejects.toThrow('Sign-in expired');
    expect(staff.staffEmail()).toBe(null);
  });
});

async function signedIn() {
  sessionStorage.setItem('laundry-staff-session:https://api.example.test', JSON.stringify({ idToken: 'tok', expiresAt: Date.now() + 3600e3, email: 'staff@g.ucla.edu' }));
  const { S } = await import('../src/store');
  const m: Machine = { ...S.machines[0], id: 'hs-13', code: 'hs-13', room: 'hedrick-summit', num: 13, kind: 'dryer', live: true, status: 'unknown', staffStatus: null };
  S.machines = [m]; S.source = 'live'; S.liveRooms = [{ id: 'hedrick-summit', name: 'Hedrick Summit', slug: 'hedrick-summit', live: true }];
  return { S, m, L: await import('../src/admin/staffActions') };
}
const calls = () => fetchMock.mock.calls.map(([url, init]) => `${(init as RequestInit | undefined)?.method || 'GET'} ${String(url).replace('https://api.example.test', '')}`);

describe('staff actions', () => {
  it('sends the sign-in token and loads only open problem reports into the inbox', async () => {
    const { S, L } = await signedIn();
    fetchMock.mockImplementation(() => json({ reports: [
      { id: 'a', machineCode: 'hs-13', roomId: 'hedrick-summit', outcome: 'problem', symptoms: ['wont_start', 'no_heat'], setting: null, createdAt: '2026-12-02T23:19:21Z', undoneAt: null, resolvedBy: null, adminStatus: 'needs_check' },
      { id: 'b', machineCode: 'hs-13', roomId: 'hedrick-summit', outcome: 'problem', symptoms: ['leaking'], setting: null, createdAt: '2026-12-02T20:00:00Z', undoneAt: '2026-12-02T20:01:00Z', resolvedBy: 'student', adminStatus: 'new' },
      { id: 'c', machineCode: 'hs-13', roomId: 'hedrick-summit', outcome: 'worked_fine', symptoms: [], setting: 'medium_heat', createdAt: '2026-12-02T19:00:00Z', undoneAt: null, resolvedBy: null, adminStatus: 'new' },
    ] }));
    expect(await L.loadInbox()).toBe(null);
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ Authorization: 'Bearer tok' });
    expect(S.adminReports).toEqual([expect.objectContaining({ id: 'a', machineId: 'hs-13', problem: 'Won’t start · No heat', status: 'Needs a check' })]);
  });

  it('saves a staff status with its note and moves a new report to Sent to WASH', async () => {
    const { m, L } = await signedIn();
    fetchMock.mockImplementation((url: string) => json(String(url).includes('/admin/reports?') ? { reports: [] } : String(url).endsWith('/layout') ? { roomId: 'hedrick-summit', verified: false, floorPlan: null, machines: [] } : String(url).includes('/rooms/') ? { machines: [] } : {}));
    expect(await L.saveStatus(m, 'out', 'Technician coming Thursday', { id: 'a', machineId: 'hs-13', problem: 'x', details: '', at: 0, status: 'New' })).toBe(null);
    expect(calls()).toContain('PATCH /admin/machines/hs-13');
    expect(JSON.parse(String((fetchMock.mock.calls.find(c => String(c[0]).endsWith('/admin/machines/hs-13'))![1] as RequestInit).body))).toEqual({ staffStatus: 'out_of_order', staffNote: 'Technician coming Thursday' });
    expect(JSON.parse(String((fetchMock.mock.calls.find(c => String(c[0]).endsWith('/admin/reports/a'))![1] as RequestInit).body))).toEqual({ adminStatus: 'sent_to_wash' });
    expect(calls()).toContain('GET /admin/reports?days=30'); // inbox reloaded
  });

  it('"Use student reports" clears the staff status and note', async () => {
    const { m, L } = await signedIn(); m.staffStatus = 'under_review';
    fetchMock.mockImplementation(() => json({ reports: [], machines: [] }));
    await L.saveStatus(m, 'unknown', 'ignored');
    expect(JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body))).toEqual({ staffStatus: null, staffNote: null });
  });

  it('marks fixed and adds machines with a code in the room’s style', async () => {
    const { L } = await signedIn();
    fetchMock.mockImplementation(() => json({ reports: [], machines: [] }));
    await L.markFixed((await import('../src/store')).S.machines[0]);
    expect(calls()[0]).toBe('POST /admin/machines/hs-13/fixed');
    fetchMock.mockClear();
    await L.addMachine('hedrick-summit', 'washer', 45, 'Aisle 3 · right wall');
    expect(JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body))).toEqual({ roomId: 'hedrick-summit', code: 'hs-45', type: 'washer', number: 45, label: 'Washer 45', location: 'Aisle 3 · right wall' });
  });

  it('signs staff out locally when the API rejects the token', async () => {
    const { L } = await signedIn();
    fetchMock.mockImplementation(() => json({ error: { code: 'UNAUTHORIZED', message: 'Please sign in.' } }, 401));
    expect(await L.loadInbox()).toBe('Please sign in.');
    expect((await import('../src/lib/staff')).staffEmail()).toBe(null);
  });
});
