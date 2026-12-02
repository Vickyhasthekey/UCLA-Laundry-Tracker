import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const device = '550e8400-e29b-41d4-a716-446655440000';
const fetchMock = vi.fn();
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test');
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('localStorage', { getItem: () => device, setItem: vi.fn() });
  fetchMock.mockReset();
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const reply = (body: unknown, status = 200) => fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe('reporting backend contract', () => {
  it('reads the rooms wrapper and includes a stable device UUID', async () => {
    const rooms = [{ roomId: 'r-demo', hall: 'Demo Hall', name: 'Laundry Room' }];
    reply({ rooms });
    const { reporting } = await import('../src/lib/reporting-api');
    expect((await reporting.rooms()).rooms).toEqual(rooms);
    expect(fetchMock.mock.calls[0][1].headers['X-Device-Id']).toBe(device);
  });
  it('uses the backend room-machines route and code-based detail route', async () => {
    reply({ machines: [] });
    const { reporting } = await import('../src/lib/reporting-api');
    await reporting.machines('room/one');
    await reporting.machine('rw15');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.test/rooms/room%2Fone/machines');
    expect(fetchMock.mock.calls[1][0]).toBe('https://api.example.test/machines/rw15');
  });
  it('sends only fixed outcome and symptom fields for a problem', async () => {
    reply({ report: { id: 'r1' }, machine: { code: 'rd15' } }, 201);
    const { reporting, submission } = await import('../src/lib/reporting-api');
    await reporting.report('rd15', submission('problem', 'no_heat', 'dryer'));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ outcome: 'problem', symptoms: ['no_heat'], honeypot: '' });
  });
  it('validates machine-specific settings without silently translating unsupported choices', async () => {
    const { submission } = await import('../src/lib/reporting-api');
    expect(submission('worked_fine', 'cold', 'washer')).toEqual({ outcome: 'worked_fine', setting: 'cold', honeypot: '' });
    expect(() => submission('worked_fine', 'cold', 'dryer')).toThrow('valid option');
    expect(() => submission('problem', 'something_else', 'washer')).toThrow('valid option');
  });
  it('submits multiple problems as one report and rejects empty or duplicate selections', async () => {
    reply({ report: { id: 'r1' }, machine: { code: 'rd15' } }, 201);
    const { reporting, submission, describeReport } = await import('../src/lib/reporting-api');
    await reporting.report('rd15', submission('problem', ['no_heat', 'clothes_still_wet'], 'dryer'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({outcome:'problem',symptoms:['no_heat','clothes_still_wet'],honeypot:''});
    expect(() => submission('problem', [], 'dryer')).toThrow();
    expect(() => submission('problem', ['no_heat','no_heat'], 'dryer')).toThrow();
    expect(() => submission('worked_fine', ['cold','warm'], 'washer')).toThrow();
    expect(describeReport({id:'r1',machineCode:'rd15',outcome:'problem',symptoms:['no_heat','clothes_still_wet'],createdAt:''})).toBe('No heat · Clothes still wet');
  });
  it('surfaces structured backend errors, including rate limits', async () => {
    reply({ error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Please wait 3 minutes before reporting this machine again' } }, 429);
    const { reporting } = await import('../src/lib/reporting-api');
    await expect(reporting.report('rw15', { outcome: 'problem', symptom: 'wont_start' })).rejects.toThrow('Please wait 3 minutes');
  });
  it('does not replace a server or network failure with fabricated rooms', async () => {
    reply({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } }, 500);
    const { reporting } = await import('../src/lib/reporting-api');
    await expect(reporting.rooms()).rejects.toThrow('Internal server error');
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await expect(reporting.rooms()).rejects.toThrow('Couldn’t reach');
  });
  it('sends owner undo with the same device UUID and parses the response', async () => {
    reply({ undone: true, machine: { code: 'rw15', status: 'unknown' } });
    const { reporting } = await import('../src/lib/reporting-api');
    expect((await reporting.undo('report/123')).undone).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.test/reports/report%2F123');
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE');
    expect(fetchMock.mock.calls[0][1].headers['X-Device-Id']).toBe(device);
  });
  it('keeps one session identity when browser storage is blocked', async () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); } });
    reply({ rooms: [] });
    const { reporting } = await import('../src/lib/reporting-api');
    await reporting.rooms(); await reporting.rooms();
    expect(fetchMock.mock.calls[0][1].headers['X-Device-Id']).toBe(fetchMock.mock.calls[1][1].headers['X-Device-Id']);
  });
  it('labels unknown independently from working and availability', async () => {
    const { STATUS } = await import('../src/lib/reporting-api');
    expect(STATUS.unknown.label).toBe('Unknown');
    expect(STATUS.works.label).toBe('Reported working');
    expect(Object.values(STATUS).some(status => /free|in use/i.test(status.label))).toBe(false);
  });
  it('adapts the existing room design without inventing free-machine counts', async () => {
    fetchMock.mockImplementation((url: string) => Promise.resolve(new Response(JSON.stringify(url.endsWith('/machines')
      ? { roomId: 'r-demo', machines: [{ code: 'rw15', roomId: 'r-demo', label: 'Washer 15', type: 'washer', status: 'unknown', reason: 'No recent reports', lastReportAt: null }] }
      : { rooms: [{ roomId: 'r-demo', hall: 'Demo Hall', name: 'Laundry Room' }] }), { status: 200 })));
    const { reportingAdapter } = await import('../src/lib/reporting-adapter');
    const result = await reportingAdapter.room('r-demo');
    expect(result.machines[0].status).toBe('unknown');
    expect(result.washers).toEqual({ total: 1, working: 0, free: 0 });
    expect(result.hasMap).toBe(false);
  });
  it('preserves reports when a room refresh replaces a machine during a detail request', async () => {
    const { reportingAdapter } = await import('../src/lib/reporting-adapter');
    const { S } = await import('../src/store');
    const { refreshMachine } = await import('../src/lib/live');
    const original = { ...S.machines[0], id: 'rw15', code: 'rw15', live: true };
    S.machines = [original];
    let resolve!: (value: Awaited<ReturnType<typeof reportingAdapter.machine>>) => void;
    vi.spyOn(reportingAdapter, 'machine').mockImplementation(() => new Promise(done => { resolve = done; }));
    const pending = refreshMachine('rw15');
    expect(resolve, (await import('../src/store')).UI.live.error).toBeTypeOf('function');
    S.machines = [{ ...original }];
    resolve({ id: 'rw15', number: 15, type: 'washer', status: 'unknown', inUseUntil: null, topReason: null, openReports: 0, map: null, roomId: 'r-demo', roomName: '', location: '', stackLabel: '', washId: '', statusUpdatedAt: '', lastReportAt: null, confidence: 1, staffNote: null, openReportId: null, cycleMinutes: 0, best: null, samples: 0, settings: [], history: [], recentReports: [{ id: 'report-1', kind: 'problem', reason: 'wont_start', setting: null, extraMin: null, at: new Date().toISOString(), sameCount: 0 }] });
    await pending;
    expect(S.machines[0]).not.toBe(original);
    expect(S.machines[0].reports[0].id).toBe('report-1');
    expect(S.machines[0].status).toBe('unknown');
  });
});
