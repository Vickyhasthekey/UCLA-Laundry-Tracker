// Timer alerts when the page is closed: subscribing, scheduling at the timer's end, moving the
// alert when time is added, and cancelling it. The browser push APIs are faked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();
const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BPx'.padEnd(87, 'A'), auth: 'q'.padEnd(22, 'A') } };
function fakeBrowser(permission: NotificationPermission = 'granted') {
  const reg = { pushManager: { getSubscription: async () => null, subscribe: async () => ({ toJSON: () => sub }) } };
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0, serviceWorker: { register: async () => reg, ready: Promise.resolve(reg) } });
  vi.stubGlobal('window', { PushManager: function () {}, Notification: {} });
  vi.stubGlobal('Notification', { permission, requestPermission: async () => permission });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
}
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test');
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, o: { method: string }) => Promise.resolve(new Response(url.endsWith('/push-config') ? JSON.stringify({ publicKey: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U' }) : o.method === 'DELETE' ? null : JSON.stringify({ scheduled: true }), { status: o.method === 'DELETE' ? 204 : 200 })));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const flush = () => new Promise(r => setTimeout(r, 0));

async function liveTimer() {
  const { S } = await import('../src/store'), A = await import('../src/lib/actions');
  const base = S.machines.find(m => m.kind === 'dryer')!;
  const m = { ...base, id: 'hs-13', live: true, status: 'unknown' as const, mine: null, endsAt: null, room: base.room };
  S.machines = [...S.machines.filter(x => x.id !== m.id), m]; S.loads = [];
  await A.startLoad(m, { heat: 'low', extra: 0 }, 35);
  return { S, A, load: S.loads[0] };
}
const calls = (method: string) => fetchMock.mock.calls.filter(([, o]) => o.method === method);

describe('timer alerts', () => {
  it('schedules an alert at the timer’s end when the student turns it on', async () => {
    fakeBrowser();
    const { S, A, load } = await liveTimer();
    expect(calls('PUT')).toHaveLength(0);
    A.togglePush(load); await flush(); await flush();
    const [url, o] = calls('PUT')[0];
    expect(url).toBe(`https://api.example.test/timers/${load.id}`);
    const body = JSON.parse(o.body);
    expect(body).toEqual({ subscription: sub, endsAt: load.endsAt, machine: expect.stringContaining('Dryer') });
    expect(o.headers['X-Device-Id']).toBeTruthy();
    expect(load.push).toBe(true); expect(S.pushTimers).toBe(true);
  });
  it('moves the alert when time is added, and cancels it with the timer', async () => {
    fakeBrowser();
    const { A, load } = await liveTimer();
    A.togglePush(load); await flush(); await flush();
    A.addTime(load, 9); await flush(); await flush();
    expect(JSON.parse(calls('PUT')[1][1].body).endsAt).toBe(load.endsAt);
    A.cancelLoad(load); await flush();
    expect(calls('DELETE')[0][0]).toBe(`https://api.example.test/timers/${load.id}`);
  });
  it('gives every later timer an alert once the student said yes', async () => {
    fakeBrowser();
    const first = await liveTimer();
    first.A.togglePush(first.load); await flush(); await flush();
    first.S.loads = [];
    const m = first.S.machines.find(x => x.id === 'hs-13')!; m.mine = null;
    await first.A.startLoad(m, { heat: 'low', extra: 0 }, 20); await flush(); await flush();
    expect(calls('PUT')).toHaveLength(2); expect(first.S.loads[0].push).toBe(true);
  });
  it('explains instead of failing when alerts can’t work here', async () => {
    fakeBrowser('denied');
    const { A, load } = await liveTimer(), { UI } = await import('../src/store');
    A.togglePush(load); await flush();
    expect(calls('PUT')).toHaveLength(0); expect(load.push).toBeFalsy(); expect(UI.toast?.msg).toMatch(/blocked/);
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone)', platform: 'iPhone', maxTouchPoints: 5, serviceWorker: {} });
    vi.stubGlobal('window', {});
    A.togglePush(load); expect(UI.toast?.msg).toMatch(/Add to Home Screen/);
  });
  it('cancels the alert when a timer is finished early', async () => {
    fakeBrowser();
    const { A, load } = await liveTimer();
    A.togglePush(load); await flush(); await flush();
    A.finishLoad(load); await flush();
    expect(calls('DELETE')).toHaveLength(1); expect(load.push).toBe(false);
  });
});

describe('one alert switch', () => {
  it('turns on the reminder and the closed-page alert together, and off together', async () => {
    fakeBrowser();
    const { A, load } = await liveTimer();
    load.ping = false; load.push = false;
    A.toggleAlerts(load); await flush(); await flush();
    expect(load.ping).toBe(true); expect(load.push).toBe(true); expect(calls('PUT')).toHaveLength(1);
    A.toggleAlerts(load); await flush();
    expect(load.ping).toBe(false); expect(load.push).toBe(false); expect(calls('DELETE')).toHaveLength(1);
  });
});

describe('busy server', () => {
  it('retries a read that API Gateway throttled, but not the app’s own 429s or writes', async () => {
    vi.useFakeTimers();
    const { call } = await import('../src/lib/transport');
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Too Many Requests' }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ rooms: [] }), { status: 200 }));
    const p = call('GET', '/rooms'); await vi.runAllTimersAsync();
    expect(await p).toEqual({ rooms: [] }); expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockReset(); fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'AI request limit reached. Please try again later.' }), { status: 429 }));
    await expect(call('GET', '/x')).rejects.toThrow('AI request limit reached'); expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockReset(); fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'Too Many Requests' }), { status: 429 }));
    await expect(call('POST', '/machines/x/reports', {})).rejects.toThrow('The server is busy'); expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
