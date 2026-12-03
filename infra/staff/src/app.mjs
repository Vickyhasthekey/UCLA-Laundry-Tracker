// Staff and inventory API (docs/staff-api.md). Pure request handling; storage is injected.
import {
  ApiError, adminStatus, settingsBody, toSettings, bulkMachines, bulkReports, byNumber, days, isCode, isRoomId, machinePatch, newMachine, newRoom, removeReason,
  toAdminReport, toFloorPlan, toLayoutMachine,
} from './validate.mjs';

const DAY_MS = 86400000;
const MAX_BODY = 4096;

/**
 * store: getSettings, putSettings, getRoom, putRoom, listMachines, findMachine, updateMachine, putMachine, markMachineFixed,
 *        listReportsSince, findReport, setReportAdminStatus, listMachineReports, resolveReport
 * config: { authDomain, clientId, region }
 */
export function createApp({ store, config, now = () => Date.now(), log = () => {} }) {
  const respond = (statusCode, body) => ({
    statusCode,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    body: JSON.stringify(body),
  });
  const fail = (statusCode, code, message) => { throw new ApiError(statusCode, code, message); };

  function parseBody(event) {
    if (typeof event.body !== 'string' || !event.body) fail(400, 'VALIDATION_ERROR', 'A JSON body is required');
    const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
    if (Buffer.byteLength(raw, 'utf8') > MAX_BODY) fail(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
    try { return JSON.parse(raw); } catch { return fail(400, 'VALIDATION_ERROR', 'Invalid JSON'); }
  }

  async function machineOr404(code) {
    if (!isCode(code)) fail(404, 'MACHINE_NOT_FOUND', 'Machine not found');
    const item = await store.findMachine(code);
    if (!item) fail(404, 'MACHINE_NOT_FOUND', 'Machine not found');
    return item;
  }

  async function assertNumberFree(roomId, number, code) {
    const taken = (await store.listMachines(roomId)).some(m => m.code !== code && Number(m.number) === number);
    if (taken) fail(409, 'NUMBER_TAKEN', `Another machine in this room is already number ${number}`);
  }

  /** Clears a machine's active reports (staff-resolved) and its staff status; bumps reportVersion. */
  async function markFixed(machine) {
    const at = new Date(now()).toISOString();
    let cleared = 0;
    for (const report of await store.listMachineReports(machine.machineId)) {
      if (report.undoneAt || report.machineCode !== machine.code) continue;
      // Conditional on the report still being active, so a concurrent student undo wins.
      if (await store.resolveReport(report, at)) cleared++;
    }
    // Bump reportVersion after the reports change so Grace's status write-back sees the new state.
    const updated = await store.markMachineFixed(machine, at);
    if (!updated) fail(404, 'MACHINE_NOT_FOUND', 'Machine not found');
    return { updated, cleared };
  }

  const reportOr404 = async id => {
    if (typeof id !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(id)) fail(404, 'REPORT_NOT_FOUND', 'Report not found');
    const item = await store.findReport(id);
    if (!item || !item.machineCode) fail(404, 'REPORT_NOT_FOUND', 'Report not found');
    return item;
  };
  /** Remove or restore one report, then have the reporting API recompute the machine's status. */
  async function moderate(item, action, reason, email) {
    const updated = action === 'remove'
      ? (item.undoneAt ? null : await store.removeReport(item, new Date(now()).toISOString(), reason, email))
      : (item.adminStatus === 'removed' ? await store.restoreReport(item) : null);
    if (!updated) fail(409, action === 'remove' ? 'ALREADY_CLEARED' : 'NOT_REMOVED',
      action === 'remove' ? 'This report was already undone, fixed or removed' : 'Only removed reports can be restored');
    const machine = await store.findMachine(item.machineCode);
    if (machine) await store.bumpReportVersion(machine);
    return updated;
  }

  const routes = {
    'GET /settings': async () => respond(200, toSettings(await store.getSettings())),

    'PUT /admin/settings': async ({ event, email }) => {
      const settings = settingsBody(parseBody(event));
      await store.putSettings(settings, email, new Date(now()).toISOString());
      return respond(200, settings);
    },

    'GET /staff-config': async () => respond(200, { authDomain: config.authDomain, clientId: config.clientId, region: config.region }),

    'GET /rooms/{roomId}/layout': async ({ params }) => {
      if (!isRoomId(params.roomId)) fail(404, 'ROOM_NOT_FOUND', 'Room not found');
      const room = await store.getRoom(params.roomId);
      if (!room) fail(404, 'ROOM_NOT_FOUND', 'Room not found');
      const machines = (await store.listMachines(params.roomId)).map(toLayoutMachine).sort(byNumber);
      return respond(200, { roomId: room.roomId, verified: room.layoutVerified === true, floorPlan: toFloorPlan(room.floorPlan), machines });
    },

    'GET /admin/me': async ({ email }) => respond(200, { email }),

    'GET /admin/reports': async ({ event }) => {
      const since = new Date(now() - days(event.queryStringParameters) * DAY_MS).toISOString();
      const reports = (await store.listReportsSince(since))
        .filter(item => item.reportId && item.machineCode && item.createdAt >= since)
        .map(toAdminReport)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || String(b.id).localeCompare(String(a.id)));
      return respond(200, { reports });
    },

    'PATCH /admin/reports/{id}': async ({ event, params }) => {
      const status = adminStatus(parseBody(event));
      if (typeof params.id !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(params.id)) fail(404, 'REPORT_NOT_FOUND', 'Report not found');
      const item = await store.findReport(params.id);
      if (!item || !item.machineCode) fail(404, 'REPORT_NOT_FOUND', 'Report not found');
      const updated = await store.setReportAdminStatus(item, status, new Date(now()).toISOString());
      if (!updated) fail(404, 'REPORT_NOT_FOUND', 'Report not found');
      return respond(200, toAdminReport(updated));
    },

    'PATCH /admin/machines/{code}': async ({ event, params }) => {
      const body = parseBody(event);
      const machine = await machineOr404(params.code);
      const room = await store.getRoom(machine.roomId);
      const set = machinePatch(body, room?.floorPlan ? toFloorPlan(room.floorPlan) : null);
      if (set.number !== undefined) await assertNumberFree(machine.roomId, set.number, machine.code);
      set.staffUpdatedAt = new Date(now()).toISOString();
      const updated = await store.updateMachine(machine, set);
      if (!updated) fail(404, 'MACHINE_NOT_FOUND', 'Machine not found');
      return respond(200, toLayoutMachine(updated));
    },

    'POST /admin/machines/{code}/fixed': async ({ params }) => {
      const machine = await machineOr404(params.code);
      const { updated, cleared } = await markFixed(machine);
      return respond(200, { machine: toLayoutMachine(updated), cleared });
    },

    // One request for many machines; each machine succeeds or fails on its own.
    'POST /admin/machines/bulk': async ({ event }) => {
      const input = bulkMachines(parseBody(event));
      const results = [];
      for (const code of input.codes) {
        try {
          const machine = await machineOr404(code);
          if (input.fixed) { const { cleared } = await markFixed(machine); results.push({ code, ok: true, cleared }); continue; }
          const updated = await store.updateMachine(machine, { ...input.set, staffUpdatedAt: new Date(now()).toISOString() });
          if (!updated) fail(404, 'MACHINE_NOT_FOUND', 'Machine not found');
          results.push({ code, ok: true });
        } catch (error) {
          if (!(error instanceof ApiError)) throw error;
          results.push({ code, ok: false, error: error.message });
        }
      }
      return respond(200, { updated: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, results });
    },

    'POST /admin/reports/{id}/remove': async ({ event, params, email }) => {
      const reason = removeReason(event.body ? parseBody(event) : {});
      return respond(200, toAdminReport(await moderate(await reportOr404(params.id), 'remove', reason, email)));
    },

    'POST /admin/reports/{id}/restore': async ({ params, email }) =>
      respond(200, toAdminReport(await moderate(await reportOr404(params.id), 'restore', null, email))),

    'POST /admin/reports/bulk': async ({ event, email }) => {
      const input = bulkReports(parseBody(event));
      const at = new Date(now()).toISOString(), results = [];
      if (input.action) {
        for (const id of input.ids) {
          try { await moderate(await reportOr404(id), input.action, input.reason, email); results.push({ id, ok: true }); }
          catch (error) { if (!(error instanceof ApiError)) throw error; results.push({ id, ok: false, error: error.message }); }
        }
        return respond(200, { updated: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, results });
      }
      for (const id of input.ids) {
        const item = await store.findReport(id);
        const updated = item?.machineCode ? await store.setReportAdminStatus(item, input.adminStatus, at) : null;
        results.push(updated ? { id, ok: true } : { id, ok: false, error: 'Report not found' });
      }
      return respond(200, { updated: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, results });
    },

    'POST /admin/rooms': async ({ event }) => {
      const room = newRoom(parseBody(event));
      const item = { ...room, floorPlan: null, layoutVerified: false };
      if (!await store.putRoom(item)) fail(409, 'ROOM_TAKEN', 'A room with that name already exists');
      return respond(201, { roomId: room.roomId, hall: room.hall, name: room.name });
    },

    'POST /admin/machines': async ({ event }) => {
      const body = parseBody(event);
      if (!body || typeof body !== 'object' || Array.isArray(body) || !isRoomId(body.roomId)) fail(400, 'VALIDATION_ERROR', 'roomId is invalid');
      const room = await store.getRoom(body.roomId);
      if (!room) fail(404, 'ROOM_NOT_FOUND', 'Room not found');
      const input = newMachine(body, room.floorPlan ? toFloorPlan(room.floorPlan) : null);
      if (await store.findMachine(input.code)) fail(409, 'CODE_TAKEN', 'That machine code is already used');
      await assertNumberFree(input.roomId, input.number, input.code);
      const item = {
        ...input,
        machineId: `${input.roomId}:${input.code}`,
        washId: null, staffStatus: null, staffNote: null, inventoryVerified: false,
        status: 'unknown', reason: 'No recent reports', lastReportAt: null, reportVersion: 0,
        staffUpdatedAt: new Date(now()).toISOString(),
      };
      if (!await store.putMachine(item)) fail(409, 'CODE_TAKEN', 'That machine code is already used');
      return respond(201, toLayoutMachine(item));
    },
  };

  return async event => {
    try {
      const route = routes[event.routeKey];
      if (!route) return respond(404, { error: { code: 'NOT_FOUND', message: 'Not found' } });
      let email = null;
      if (event.routeKey.split(' ')[1].startsWith('/admin')) {
        // API Gateway's JWT authorizer already checked the token; refuse anything that bypassed it.
        email = event.requestContext?.authorizer?.jwt?.claims?.email;
        if (typeof email !== 'string' || !email) return respond(401, { error: { code: 'UNAUTHORIZED', message: 'Staff sign-in required' } });
      }
      const result = await route({ event, params: event.pathParameters ?? {}, email });
      if (email && event.routeKey !== 'GET /admin/me' && !event.routeKey.startsWith('GET ')) {
        // Audit trail in CloudWatch: who changed what. No request bodies or report contents.
        log({ event: 'staff_change', route: event.routeKey, target: event.pathParameters ?? null, status: result.statusCode, staff: email });
      }
      return result;
    } catch (error) {
      if (error instanceof ApiError) return respond(error.statusCode, { error: { code: error.code, message: error.message } });
      log({ event: 'staff_error', route: event?.routeKey ?? null, name: error?.name || 'Error' });
      return respond(500, { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' } });
    }
  };
}
