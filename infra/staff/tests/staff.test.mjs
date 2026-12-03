import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.mjs';
import { createStore } from '../src/store.mjs';

const NOW = Date.parse('2026-12-02T12:00:00.000Z');
const ago = hours => new Date(NOW - hours * 3600000).toISOString();
const floorPlan = { width: 330, height: 360, labels: [{ text: 'Folding', x: 22, y: 6, w: 80 }], aisles: [], outlines: [], door: { x: 8, y: 314 } };

function fakeStore() {
  const rooms = new Map([['hedrick-summit', { roomId: 'hedrick-summit', hall: 'Hedrick Summit', floorPlan, layoutVerified: false }],
    ['sproul-hall', { roomId: 'sproul-hall', hall: 'Sproul Hall' }]]);
  const machine = (roomId, code, number, type, extra = {}) => ({
    roomId, machineId: `${roomId}:${code}`, code, number, type, label: `${type === 'washer' ? 'Washer' : 'Dryer'} ${number}`,
    status: 'unknown', reason: 'No recent reports', reportVersion: 4, ...extra });
  const machines = [
    machine('hedrick-summit', 'hs-2', 2, 'washer', { spot: { x: 8, y: 80 }, location: 'Aisle 1 · left wall', staffStatus: 'out_of_order', staffNote: 'Tech Thursday', deviceHash: 'never' }),
    machine('hedrick-summit', 'hs-1', 1, 'dryer', { spot: { x: 8, y: 58 }, inventoryVerified: true }),
    machine('sproul-hall', 'sp-1', 1, 'washer'),
  ];
  const report = (code, roomId, id, hours, extra = {}) => ({
    machineId: `${roomId}:${code}`, reportKey: `${ago(hours)}#${id}`, reportId: id, machineCode: code,
    outcome: 'problem', symptom: 'wont_start', deviceHash: 'secret-' + id, createdAt: ago(hours), ...extra });
  const reports = [
    report('hs-2', 'hedrick-summit', 'r1', 1, { symptoms: ['wont_start', 'leaking'] }),
    report('hs-2', 'hedrick-summit', 'r2', 30, { undoneAt: ago(29) }),
    report('hs-2', 'hedrick-summit', 'r3', 50, { outcome: 'worked_fine', symptom: undefined, setting: 'warm' }),
    report('sp-1', 'sproul-hall', 'r4', 5, { adminStatus: 'sent_to_wash' }),
    report('hs-1', 'hedrick-summit', 'r5', 24 * 20),
  ];
  const calls = [];
  const copy = x => structuredClone(x);
  return {
    rooms, machines, reports, calls,
    settings: null,
    async getSettings() { return copy(this.settings); },
    async putSettings(v, by, at) { this.settings = { bucketKey: 'settings:staff', ...v, updatedBy: by, updatedAt: at }; },
    async getRoom(id) { return copy(rooms.get(id) ?? null); },
    async putRoom(item) { if (rooms.has(item.roomId)) return false; rooms.set(item.roomId, copy(item)); return true; },
    async listMachines(roomId) { return copy(machines.filter(m => m.roomId === roomId)); },
    async findMachine(code) { return copy(machines.find(m => m.code === code) ?? null); },
    async updateMachine(m, set) { const item = machines.find(x => x.machineId === m.machineId); if (!item) return null; Object.assign(item, set); return copy(item); },
    async markMachineFixed(m, at) {
      calls.push('markMachineFixed');
      const item = machines.find(x => x.machineId === m.machineId);
      Object.assign(item, { staffStatus: null, staffNote: null, staffUpdatedAt: at, reportVersion: (item.reportVersion ?? 0) + 1 });
      return copy(item);
    },
    async putMachine(item) { if (machines.some(x => x.machineId === item.machineId)) return false; machines.push(copy(item)); return true; },
    async listReportsSince(since) { return copy(reports.filter(r => r.createdAt >= since)); },
    async findReport(id) { return copy(reports.find(r => r.reportId === id) ?? null); },
    async setReportAdminStatus(r, status, at) { const item = reports.find(x => x.reportKey === r.reportKey); item.adminStatus = status; if (status === 'fixed') item.fixedAt ??= at; else delete item.fixedAt; return copy(item); },
    async removeReport(r, at, reason, by) { const item = reports.find(x => x.reportKey === r.reportKey); if (!item || item.undoneAt) return null; Object.assign(item, { undoneAt: at, resolvedBy: 'staff', adminStatus: 'removed', removedReason: reason, removedAt: at, removedBy: by }); delete item.fixedAt; return copy(item); },
    async restoreReport(r) { const item = reports.find(x => x.reportKey === r.reportKey); if (!item || item.adminStatus !== 'removed') return null; for (const k of ['undoneAt', 'resolvedBy', 'removedReason', 'removedAt', 'removedBy']) delete item[k]; item.adminStatus = 'new'; return copy(item); },
    async bumpReportVersion(m) { calls.push('bump:' + m.code); const item = machines.find(x => x.machineId === m.machineId); item.reportVersion = (item.reportVersion ?? 0) + 1; return copy(item); },
    async listMachineReports(machineId) { return copy(reports.filter(r => r.machineId === machineId)); },
    async resolveReport(r, at) {
      calls.push('resolveReport');
      const item = reports.find(x => x.reportKey === r.reportKey);
      if (item.undoneAt) return false;
      Object.assign(item, { undoneAt: at, resolvedBy: 'staff', adminStatus: 'fixed', fixedAt: item.fixedAt ?? at });
      return true;
    },
  };
}

const claims = { email: 'staff@g.ucla.edu' };
function setup() {
  const store = fakeStore(), logs = [];
  const app = createApp({ store, config: { authDomain: 'https://laundry-staff-1.auth.us-east-2.amazoncognito.com', clientId: 'abc', region: 'us-east-2' }, now: () => NOW, log: e => logs.push(e) });
  const call = async (routeKey, { params = {}, body, query, auth = claims } = {}) => {
    const result = await app({
      routeKey, pathParameters: params, queryStringParameters: query,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      requestContext: { http: { method: routeKey.split(' ')[0] }, ...(auth ? { authorizer: { jwt: { claims: auth } } } : {}) },
    });
    return { status: result.statusCode, body: JSON.parse(result.body), headers: result.headers };
  };
  return { store, call, logs };
}
const patch = (call, code, body) => call('PATCH /admin/machines/{code}', { params: { code }, body });

test('every admin route rejects requests without JWT claims', async () => {
  const { call, store } = setup();
  for (const route of ['GET /admin/me', 'GET /admin/reports', 'PATCH /admin/reports/{id}', 'PATCH /admin/machines/{code}', 'POST /admin/machines/{code}/fixed', 'POST /admin/machines']) {
    const result = await call(route, { auth: null, params: { id: 'r1', code: 'hs-2' }, body: { adminStatus: 'fixed' } });
    assert.equal(result.status, 401, route);
    assert.equal(result.body.error.code, 'UNAUTHORIZED');
  }
  assert.equal((await call('GET /admin/me', { auth: { sub: 'x' } })).status, 401);
  assert.equal(store.reports[0].adminStatus, undefined);
  assert.deepEqual((await call('GET /admin/me')).body, { email: 'staff@g.ucla.edu' });
});

test('staff config and unknown routes', async () => {
  const { call } = setup();
  const result = await call('GET /staff-config', { auth: null });
  assert.equal(result.status, 200);
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.deepEqual(result.body, { authDomain: 'https://laundry-staff-1.auth.us-east-2.amazoncognito.com', clientId: 'abc', region: 'us-east-2' });
  assert.equal((await call('GET /nope')).status, 404);
});

test('layout is sorted by number, public, and never exposes device hashes', async () => {
  const { call } = setup();
  const result = await call('GET /rooms/{roomId}/layout', { auth: null, params: { roomId: 'hedrick-summit' } });
  assert.equal(result.status, 200);
  assert.equal(result.body.roomId, 'hedrick-summit');
  assert.equal(result.body.verified, false);
  assert.deepEqual(result.body.floorPlan.door, { x: 8, y: 314 });
  assert.deepEqual(result.body.machines.map(m => m.code), ['hs-1', 'hs-2']);
  assert.deepEqual(result.body.machines[1], {
    code: 'hs-2', number: 2, type: 'washer', label: 'Washer 2', location: 'Aisle 1 · left wall', stack: null,
    spot: { x: 8, y: 80 }, washId: null, cycleMinutes: null, staffStatus: 'out_of_order', staffNote: 'Tech Thursday', verified: false });
  assert.equal(result.body.machines[0].verified, true);
  assert.doesNotMatch(JSON.stringify(result.body), /deviceHash|never|reportVersion|status"/);
  const plain = await call('GET /rooms/{roomId}/layout', { auth: null, params: { roomId: 'sproul-hall' } });
  assert.equal(plain.body.floorPlan, null);
  const missing = await call('GET /rooms/{roomId}/layout', { auth: null, params: { roomId: 'nowhere' } });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'ROOM_NOT_FOUND');
});

test('reports inbox is newest first, filtered by days, and derives resolvedBy', async () => {
  const { call } = setup();
  const result = await call('GET /admin/reports');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.reports.map(r => r.id), ['r1', 'r4', 'r2', 'r3']);
  const [r1, r4, r2, r3] = result.body.reports;
  assert.deepEqual(r1, { id: 'r1', machineCode: 'hs-2', roomId: 'hedrick-summit', outcome: 'problem', symptoms: ['wont_start', 'leaking'],
    setting: null, createdAt: ago(1), undoneAt: null, resolvedBy: null, adminStatus: 'new', fixedAt: null, removedReason: null });
  assert.equal(r2.resolvedBy, 'student');
  assert.deepEqual(r2.symptoms, ['wont_start']);
  assert.equal(r3.setting, 'warm');
  assert.equal(r4.adminStatus, 'sent_to_wash');
  assert.equal(r4.roomId, 'sproul-hall');
  assert.doesNotMatch(JSON.stringify(result.body), /secret-|deviceHash/);
  assert.deepEqual((await call('GET /admin/reports', { query: { days: '1' } })).body.reports.map(r => r.id), ['r1', 'r4']);
  assert.equal((await call('GET /admin/reports', { query: { days: '30' } })).body.reports.length, 5);
  for (const bad of ['0', '401', 'abc', '1.5']) assert.equal((await call('GET /admin/reports', { query: { days: bad } })).status, 400, bad);
});

test('PATCH report sets adminStatus and validates it', async () => {
  const { call, store } = setup();
  const result = await call('PATCH /admin/reports/{id}', { params: { id: 'r1' }, body: { adminStatus: 'needs_check' } });
  assert.equal(result.status, 200);
  assert.equal(result.body.adminStatus, 'needs_check');
  assert.equal(result.body.id, 'r1');
  assert.equal(result.body.deviceHash, undefined);
  assert.equal(store.reports[0].adminStatus, 'needs_check');
  assert.equal((await call('PATCH /admin/reports/{id}', { params: { id: 'r1' }, body: { adminStatus: 'done' } })).status, 400);
  assert.equal((await call('PATCH /admin/reports/{id}', { params: { id: 'r1' }, body: '{' })).status, 400);
  assert.equal((await call('PATCH /admin/reports/{id}', { params: { id: 'zzz' }, body: { adminStatus: 'fixed' } })).body.error.code, 'REPORT_NOT_FOUND');
});

test('PATCH machine edits fields and returns the layout shape', async () => {
  const { call, store, logs } = setup();
  const result = await patch(call, 'hs-2', { type: 'dryer', number: 13, label: '  Dryer 13 ', spot: { x: 120, y: 58 }, washId: 'IKW644',
    staffStatus: 'under_review', staffNote: 'Checking', verified: true, location: '', stack: 'Stack 13/14 · top' });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { code: 'hs-2', number: 13, type: 'dryer', label: 'Dryer 13', location: null, stack: 'Stack 13/14 · top',
    spot: { x: 120, y: 58 }, washId: 'IKW644', cycleMinutes: null, staffStatus: 'under_review', staffNote: 'Checking', verified: true });
  const saved = store.machines.find(m => m.code === 'hs-2');
  assert.equal(saved.inventoryVerified, true);
  assert.equal(saved.staffUpdatedAt, new Date(NOW).toISOString());
  assert.equal(saved.reportVersion, 4, 'edits do not touch report-derived state');
  assert.equal((await patch(call, 'hs-2', { spot: null, staffStatus: null })).body.spot, null);
  assert.equal(store.machines.find(m => m.code === 'hs-2').spot, null, 'null is stored, not removed');
  assert.deepEqual(logs.at(-1), { event: 'staff_change', route: 'PATCH /admin/machines/{code}', target: { code: 'hs-2' }, status: 200, staff: 'staff@g.ucla.edu' });
});

test('PATCH machine validation', async () => {
  const { call, store } = setup();
  const before = structuredClone(store.machines);
  const bad = [
    { type: 'combo' }, { number: 0 }, { number: 1000 }, { number: 2.5 }, { number: '3' },
    { label: '' }, { label: 'x'.repeat(81) }, { location: 'x'.repeat(81) }, { stack: 7 },
    { staffNote: 'x'.repeat(141) }, { washId: 'IKW-644' }, { washId: 'A'.repeat(13) },
    { staffStatus: 'broken' }, { verified: 'yes' }, { spot: { x: -1, y: 10 } }, { spot: { x: 299, y: 10 } },
    { spot: { x: 10, y: 341 } }, { spot: { x: '1', y: 2 } }, { spot: [1, 2] }, { status: 'works' }, { reportVersion: 0 }, {},
  ];
  for (const body of bad) {
    const result = await patch(call, 'hs-2', body);
    assert.equal(result.status, 400, JSON.stringify(body));
    assert.equal(result.body.error.code, 'VALIDATION_ERROR');
  }
  assert.equal((await patch(call, 'hs-2', { spot: { x: 298, y: 340 } })).status, 200, 'tile exactly at the edge fits');
  store.machines.find(m => m.code === 'hs-2').spot = before[0].spot;
  const duplicate = await patch(call, 'hs-2', { number: 1 });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'NUMBER_TAKEN');
  assert.equal((await patch(call, 'hs-2', { number: 2 })).status, 200, 'keeping its own number is fine');
  assert.equal((await patch(call, 'sp-1', { spot: { x: 1, y: 1 } })).status, 400, 'no floor plan means no spot');
  assert.equal((await patch(call, 'nope-1', { number: 5 })).status, 404);
  assert.equal((await call('PATCH /admin/machines/{code}', { params: { code: 'hs-2' }, body: JSON.stringify({ label: 'x', staffNote: 'y'.repeat(5000) }) })).status, 413);
});

test('Mark fixed clears only active reports, the staff override, and bumps reportVersion', async () => {
  const { call, store } = setup();
  const result = await call('POST /admin/machines/{code}/fixed', { params: { code: 'hs-2' } });
  assert.equal(result.status, 200);
  assert.equal(result.body.cleared, 2);
  assert.equal(result.body.machine.staffStatus, null);
  assert.equal(result.body.machine.staffNote, null);
  const at = new Date(NOW).toISOString();
  const [r1, r2, r3, r4] = store.reports;
  for (const r of [r1, r3]) assert.deepEqual([r.undoneAt, r.resolvedBy, r.adminStatus], [at, 'staff', 'fixed']);
  assert.deepEqual([r2.undoneAt, r2.resolvedBy, r2.adminStatus], [ago(29), undefined, undefined], 'student undo is kept');
  assert.equal(r4.undoneAt, undefined, 'other machines untouched');
  assert.equal(store.machines.find(m => m.code === 'hs-2').reportVersion, 5);
  assert.equal(store.calls.at(-1), 'markMachineFixed', 'version bump happens after the reports change');
  const inbox = (await call('GET /admin/reports')).body.reports;
  assert.equal(inbox.find(r => r.id === 'r1').resolvedBy, 'staff');
  assert.equal(inbox.find(r => r.id === 'r2').resolvedBy, 'student');
  const again = await call('POST /admin/machines/{code}/fixed', { params: { code: 'hs-2' } });
  assert.equal(again.body.cleared, 0);
  assert.equal(store.machines.find(m => m.code === 'hs-2').reportVersion, 6);
  assert.equal((await call('POST /admin/machines/{code}/fixed', { params: { code: 'missing' } })).status, 404);
});

test('POST machine creates an unknown machine and rejects taken codes and numbers', async () => {
  const { call, store } = setup();
  const created = await call('POST /admin/machines', { body: { roomId: 'hedrick-summit', code: 'hs-45', type: 'washer', number: 45, spot: { x: 200, y: 300 } } });
  assert.equal(created.status, 201);
  assert.deepEqual(created.body, { code: 'hs-45', number: 45, type: 'washer', label: 'Washer 45', location: null, stack: null,
    spot: { x: 200, y: 300 }, washId: null, cycleMinutes: null, staffStatus: null, staffNote: null, verified: false });
  const saved = store.machines.find(m => m.code === 'hs-45');
  assert.equal(saved.machineId, 'hedrick-summit:hs-45');
  assert.deepEqual([saved.status, saved.reason, saved.lastReportAt, saved.reportVersion], ['unknown', 'No recent reports', null, 0]);
  const taken = await call('POST /admin/machines', { body: { roomId: 'hedrick-summit', code: 'sp-1', type: 'washer', number: 46 } });
  assert.equal(taken.status, 409);
  assert.equal(taken.body.error.code, 'CODE_TAKEN');
  assert.equal((await call('POST /admin/machines', { body: { roomId: 'hedrick-summit', code: 'hs-46', type: 'washer', number: 45 } })).body.error.code, 'NUMBER_TAKEN');
  for (const body of [{ roomId: 'hedrick-summit', code: 'HS-47', type: 'washer', number: 47 }, { roomId: 'hedrick-summit', code: 'hs-47', type: 'combo', number: 47 },
    { roomId: 'hedrick-summit', code: 'hs-47', type: 'dryer', number: 47, extra: 1 }, { roomId: 'hedrick-summit', code: 'hs-47', type: 'dryer' }]) {
    assert.equal((await call('POST /admin/machines', { body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await call('POST /admin/machines', { body: { roomId: 'nowhere', code: 'x-1', type: 'dryer', number: 1 } })).body.error.code, 'ROOM_NOT_FOUND');
});

test('unexpected storage errors are hidden', async () => {
  const { store } = setup();
  const logs = [];
  const app = createApp({ store: { ...store, findMachine: async () => { throw new Error('boom secret'); } }, config: {}, log: e => logs.push(e) });
  const result = await app({ routeKey: 'POST /admin/machines/{code}/fixed', pathParameters: { code: 'hs-2' }, requestContext: { authorizer: { jwt: { claims } } } });
  assert.equal(result.statusCode, 500);
  assert.doesNotMatch(result.body + JSON.stringify(logs), /boom secret/);
});

test('DynamoDB store writes the expressions the reporting backend relies on', async () => {
  const sent = [];
  const db = { send: async command => {
    sent.push({ name: command.constructor.name, input: command.input });
    if (command.input.ConditionExpression?.includes('attribute_not_exists(undoneAt)') && command.input.Key.reportKey === 'gone') {
      throw Object.assign(new Error('x'), { name: 'ConditionalCheckFailedException' });
    }
    return { Attributes: { ok: true }, Items: [] };
  } };
  const store = createStore({ db, tables: { rooms: 'R', machines: 'M', reports: 'P' } });
  const machine = { roomId: 'hedrick-summit', machineId: 'hedrick-summit:hs-2', code: 'hs-2' };
  assert.equal(await store.resolveReport({ machineId: machine.machineId, reportKey: 'k' }, 'T'), true);
  assert.equal(await store.resolveReport({ machineId: machine.machineId, reportKey: 'gone' }, 'T'), false);
  await store.markMachineFixed(machine, 'T');
  await store.updateMachine(machine, { spot: null, number: 3 });
  const [resolve, , fixed, edit] = sent;
  assert.equal(resolve.name, 'UpdateCommand');
  assert.equal(resolve.input.TableName, 'P');
  assert.match(resolve.input.UpdateExpression, /SET undoneAt = :at, resolvedBy = :staff, adminStatus = :fixed/);
  assert.match(resolve.input.ConditionExpression, /attribute_not_exists\(undoneAt\)/);
  assert.match(fixed.input.UpdateExpression, /ADD reportVersion :one/);
  assert.match(fixed.input.UpdateExpression, /staffStatus = :null, staffNote = :null/);
  assert.deepEqual(fixed.input.Key, { roomId: 'hedrick-summit', machineId: 'hedrick-summit:hs-2' });
  assert.doesNotMatch(edit.input.UpdateExpression, /REMOVE/);
  assert.equal(edit.input.ExpressionAttributeValues[':v0'], null);
});

test('staff set a machine cycle time that the layout returns', async () => {
  const { call } = setup();
  assert.equal((await call('PATCH /admin/machines/{code}', { params: { code: 'hs-1' }, body: { cycleMinutes: 45 } })).status, 200);
  let layout = await call('GET /rooms/{roomId}/layout', { params: { roomId: 'hedrick-summit' }, auth: null });
  assert.equal(layout.body.machines.find(m => m.code === 'hs-1').cycleMinutes, 45);
  assert.equal(layout.body.machines.find(m => m.code === 'hs-2').cycleMinutes, null);
  for (const bad of [0, 181, 1.5, '45']) {
    const res = await call('PATCH /admin/machines/{code}', { params: { code: 'hs-1' }, body: { cycleMinutes: bad } });
    assert.equal(res.status, 400, String(bad)); assert.match(res.body.error.message, /cycleMinutes/);
  }
  await call('PATCH /admin/machines/{code}', { params: { code: 'hs-1' }, body: { cycleMinutes: null } });
  layout = await call('GET /rooms/{roomId}/layout', { params: { roomId: 'hedrick-summit' }, auth: null });
  assert.equal(layout.body.machines.find(m => m.code === 'hs-1').cycleMinutes, null);
});

test('reports record when staff fixed them, for time-to-fix', async () => {
  const { call } = setup();
  await call('POST /admin/machines/{code}/fixed', { params: { code: 'hs-2' } });
  let reports = (await call('GET /admin/reports', { query: { days: '30' } })).body.reports;
  assert.equal(reports.find(r => r.id === 'r1').fixedAt, new Date(NOW).toISOString());
  assert.equal(reports.find(r => r.id === 'r2').fixedAt, null, 'undone by the student, not fixed');
  assert.equal(reports.find(r => r.id === 'r4').fixedAt, null);
  await call('PATCH /admin/reports/{id}', { params: { id: 'r4' }, body: { adminStatus: 'fixed' } });
  reports = (await call('GET /admin/reports', { query: { days: '30' } })).body.reports;
  assert.equal(reports.find(r => r.id === 'r4').fixedAt, new Date(NOW).toISOString());
  await call('PATCH /admin/reports/{id}', { params: { id: 'r4' }, body: { adminStatus: 'needs_check' } });
  reports = (await call('GET /admin/reports', { query: { days: '30' } })).body.reports;
  assert.equal(reports.find(r => r.id === 'r4').fixedAt, null, 'moving it out of Fixed clears the time');
});

test('report fix times use if_not_exists, and leaving Fixed removes them', async () => {
  const sent = [];
  const db = { send: async command => { sent.push(command.input); return { Attributes: { ok: true } }; } };
  const store = createStore({ db, tables: { rooms: 'R', machines: 'M', reports: 'P' } });
  const report = { machineId: 'hedrick-summit:hs-2', reportKey: 'k' };
  await store.setReportAdminStatus(report, 'fixed', 'T');
  await store.setReportAdminStatus(report, 'needs_check', 'T');
  await store.resolveReport(report, 'T');
  assert.match(sent[0].UpdateExpression, /fixedAt = if_not_exists\(fixedAt, :at\)/);
  assert.match(sent[1].UpdateExpression, /REMOVE fixedAt/);
  assert.equal(sent[1].ExpressionAttributeValues[':at'], undefined);
  assert.match(sent[2].UpdateExpression, /fixedAt = if_not_exists\(fixedAt, :at\)/);
});

test('bulk machine edits apply the same fields to each machine and report failures one by one', async () => {
  const { call, store } = setup();
  const res = await call('POST /admin/machines/bulk', { body: { codes: ['hs-1', 'hs-2', 'hs-99'], set: { staffStatus: 'out_of_order', staffNote: 'Room closed', verified: true, cycleMinutes: 40 } } });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.updated, res.body.failed], [2, 1]);
  assert.deepEqual(res.body.results.find(r => r.code === 'hs-99'), { code: 'hs-99', ok: false, error: 'Machine not found' });
  for (const code of ['hs-1', 'hs-2']) {
    const m = store.machines.find(x => x.code === code);
    assert.deepEqual([m.staffStatus, m.staffNote, m.inventoryVerified, m.cycleMinutes], ['out_of_order', 'Room closed', true, 40]);
  }
  for (const body of [{ codes: [], set: { verified: true } }, { codes: ['hs-1', 'hs-1'], set: { verified: true } }, { codes: ['hs-1'], set: { number: 5 } },
    { codes: ['hs-1'], set: { spot: null } }, { codes: ['hs-1'], fixed: true, set: { verified: true } }, { codes: Array.from({ length: 101 }, (_, i) => 'x-' + i), set: { verified: true } }]) {
    assert.equal((await call('POST /admin/machines/bulk', { body })).status, 400, JSON.stringify(body).slice(0, 60));
  }
});

test('bulk mark fixed clears each machine’s reports', async () => {
  const { call, store } = setup();
  const res = await call('POST /admin/machines/bulk', { body: { codes: ['hs-2', 'sp-1'], fixed: true } });
  assert.deepEqual(res.body.results.map(r => [r.code, r.ok, r.cleared]), [['hs-2', true, 2], ['sp-1', true, 1]]);
  assert.equal(store.machines.find(m => m.code === 'hs-2').staffStatus, null);
  assert.equal(store.reports.find(r => r.reportId === 'r1').resolvedBy, 'staff');
});

test('bulk report status updates every report and records fix times', async () => {
  const { call } = setup();
  const res = await call('POST /admin/reports/bulk', { body: { ids: ['r1', 'r4', 'nope'], adminStatus: 'fixed' } });
  assert.deepEqual([res.body.updated, res.body.failed], [2, 1]);
  const reports = (await call('GET /admin/reports', { query: { days: '30' } })).body.reports;
  assert.equal(reports.find(r => r.id === 'r1').adminStatus, 'fixed');
  assert.ok(reports.find(r => r.id === 'r4').fixedAt);
  assert.equal((await call('POST /admin/reports/bulk', { body: { ids: ['r1'], adminStatus: 'done' } })).status, 400);
});

test('staff add a room that the reporting API will list', async () => {
  const { call, store } = setup();
  const res = await call('POST /admin/rooms', { body: { hall: '  Sproul Landing ' } });
  assert.equal(res.status, 201);
  assert.deepEqual(res.body, { roomId: 'sproul-landing', hall: 'Sproul Landing', name: 'Laundry Room' });
  assert.deepEqual(store.rooms.get('sproul-landing'), { roomId: 'sproul-landing', hall: 'Sproul Landing', name: 'Laundry Room', floorPlan: null, layoutVerified: false });
  assert.equal((await call('POST /admin/rooms', { body: { hall: 'Sproul Landing' } })).status, 409);
  assert.equal((await call('POST /admin/rooms', { body: { hall: 'Rieber', name: 'Basement' } })).body.roomId, 'rieber-basement');
  assert.equal((await call('POST /admin/rooms', { body: { hall: '!!!' } })).status, 400);
  assert.equal((await call('POST /admin/rooms', { body: { hall: 'X', floorPlan: {} } })).status, 400);
  assert.equal((await call('POST /admin/rooms', { body: { hall: 'Y' }, auth: null })).status, 401);
});

test('staff remove a report with a reason; students stop seeing it and the machine status is recomputed', async () => {
  const { call, store, logs } = setup();
  const before = store.machines.find(m => m.code === 'hs-2').reportVersion;
  const res = await call('POST /admin/reports/{id}/remove', { params: { id: 'r1' }, body: { reason: 'spam' } });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.adminStatus, res.body.removedReason, res.body.resolvedBy, res.body.fixedAt], ['removed', 'spam', 'staff', null]);
  const saved = store.reports.find(r => r.reportId === 'r1');
  assert.ok(saved.undoneAt, 'undoneAt hides it from the reporting API');
  assert.equal(saved.removedBy, 'staff@g.ucla.edu');
  assert.equal(store.machines.find(m => m.code === 'hs-2').reportVersion, before + 1);
  assert.equal((await call('POST /admin/reports/{id}/remove', { params: { id: 'r1' }, body: { reason: 'spam' } })).status, 409, 'already removed');
  assert.equal((await call('POST /admin/reports/{id}/remove', { params: { id: 'r2' } })).status, 409, 'the student already undid it');
  assert.equal((await call('POST /admin/reports/{id}/remove', { params: { id: 'r4' }, body: { reason: 'rude' } })).status, 400);
  assert.equal((await call('POST /admin/reports/{id}/remove', { params: { id: 'r4' }, auth: null })).status, 401);
  assert.ok(logs.some(l => l.route === 'POST /admin/reports/{id}/remove' && l.staff === 'staff@g.ucla.edu'));
});

test('a removed report can be restored, and only removed ones', async () => {
  const { call, store } = setup();
  await call('POST /admin/reports/{id}/remove', { params: { id: 'r1' }, body: { reason: 'mistake' } });
  const res = await call('POST /admin/reports/{id}/restore', { params: { id: 'r1' } });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.adminStatus, res.body.undoneAt, res.body.resolvedBy, res.body.removedReason], ['new', null, null, null]);
  assert.equal(store.reports.find(r => r.reportId === 'r1').undoneAt, undefined);
  assert.equal((await call('POST /admin/reports/{id}/restore', { params: { id: 'r4' } })).status, 409);
});

test('bulk remove and restore', async () => {
  const { call } = setup();
  const res = await call('POST /admin/reports/bulk', { body: { ids: ['r1', 'r4', 'r2', 'nope'], action: 'remove', reason: 'duplicate' } });
  assert.deepEqual([res.body.updated, res.body.failed], [2, 2]);
  const back = await call('POST /admin/reports/bulk', { body: { ids: ['r1', 'r4'], action: 'restore' } });
  assert.equal(back.body.updated, 2);
  for (const body of [{ ids: ['r1'], action: 'delete' }, { ids: ['r1'], action: 'remove', adminStatus: 'fixed' }, { ids: ['r1'], adminStatus: 'fixed', reason: 'spam' }, { ids: ['r1'], action: 'restore', reason: 'spam' }])
    assert.equal((await call('POST /admin/reports/bulk', { body })).status, 400, JSON.stringify(body));
  assert.equal((await call('PATCH /admin/reports/{id}', { params: { id: 'r1' }, body: { adminStatus: 'removed' } })).status, 400, 'removed is set only by Remove');
});

test('remove and restore write the expressions Grace\'s API relies on', async () => {
  const sent = [];
  const db = { send: async command => { sent.push(command.input); return { Attributes: { ok: true } }; } };
  const store = createStore({ db, tables: { rooms: 'R', machines: 'M', reports: 'P' } });
  await store.removeReport({ machineId: 'h:hs-2', reportKey: 'k' }, 'T', 'spam', 'a@b');
  await store.restoreReport({ machineId: 'h:hs-2', reportKey: 'k' });
  await store.bumpReportVersion({ roomId: 'h', machineId: 'h:hs-2' });
  assert.match(sent[0].UpdateExpression, /SET undoneAt = :at, resolvedBy = :staff, adminStatus = :removed/);
  assert.match(sent[0].ConditionExpression, /attribute_not_exists\(undoneAt\)/);
  assert.match(sent[1].UpdateExpression, /REMOVE undoneAt, resolvedBy/);
  assert.match(sent[1].ConditionExpression, /adminStatus = :removed/);
  assert.equal(sent[2].UpdateExpression, 'ADD reportVersion :one');
  assert.equal(sent[2].TableName, 'M');
});

test('archive days: 30 by default, staff can change it, and it is public for the app', async () => {
  const { call, store } = setup();
  assert.deepEqual((await call('GET /settings', { auth: null })).body, { archiveDays: 30 });
  const res = await call('PUT /admin/settings', { body: { archiveDays: 14 } });
  assert.equal(res.status, 200); assert.deepEqual(res.body, { archiveDays: 14 });
  assert.equal(store.settings.updatedBy, 'staff@g.ucla.edu');
  assert.deepEqual((await call('GET /settings', { auth: null })).body, { archiveDays: 14 });
  for (const archiveDays of [0, 366, 7.5, '14', null]) assert.equal((await call('PUT /admin/settings', { body: { archiveDays } })).status, 400, String(archiveDays));
  assert.equal((await call('PUT /admin/settings', { body: { archiveDays: 14, extra: 1 } })).status, 400);
  assert.equal((await call('PUT /admin/settings', { body: { archiveDays: 14 }, auth: null })).status, 401);
  assert.equal((await call('GET /admin/reports', { query: { days: '120' } })).status, 200, 'the inbox can read past a long archive window');
  assert.equal((await call('GET /admin/reports', { query: { days: '401' } })).status, 400);
});
