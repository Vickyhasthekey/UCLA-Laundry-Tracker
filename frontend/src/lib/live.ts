// Brings the API's rooms and machines into the store and sends what students do back to it.
// With VITE_API_BASE_URL set and the API reachable, its rooms replace the sample rooms
// (S.source = 'live'). If it can't be reached, the app says so and keeps the sample data.
import { S, UI, emit, now } from '../store';
import { BROKEN, HEAT_ORDER, emptyRows, seed } from '../data/sample';
import { api, apiEnabled, ApiError, REASON_TEXT, reasonFor, type ApiLoad, type LoadProfile, type MachineDetail, type MachineStatus, type MachineSummary, type MapSpot, type RecentReport } from './api';
import { shortSetting } from './machines';
import type { Kind, LoadPrefs, Machine, MachineReport, Setting, Status, UIState } from '../types';
import { fetchAvailability } from './availability';
import { API_BASE } from './transport';
import { canonicalCode, canonicalRoom, HEDRICK_ROOM } from './hedrick-layout';
import { isOwnReport } from './reporting-adapter';
import { roomLayout, type RoomLayout } from './staff';
import { demoReports, demoReportsOn, demoWant } from './demo-reports';
import { problemLabel } from './insights';
import { loadSettings } from './settings';

const STATUS: Record<MachineStatus, Status> = { working: 'working', unknown: 'unknown', caution: 'caution', unconfirmed: 'unconfirmed', under_review: 'review', out_of_order: 'out' };

/** "In use" isn't a status in the API: a working machine with inUseUntil in the future shows as in use here. */
function statusOf(s: MachineStatus, inUseUntil: string | null): { status: Status; endsAt: number | null } {
  const ends = inUseUntil ? Date.parse(inUseUntil) : NaN;
  if (s === 'working' && ends > now()) return { status: 'inuse', endsAt: ends };
  return { status: STATUS[s] || 'unknown', endsAt: null };
}
const SIDE = { left: 'left side', right: 'right side', wall: 'right wall', block: 'corner stack' };
const spotText = (sp: MapSpot | null) => sp ? (sp.side === 'block' ? 'Corner stack' : `Aisle ${sp.aisle} · ${SIDE[sp.side]}`) : null;

/** Keep the student's own running timer, which this browser knows about. */
function keepMine(m: Machine, prev?: Machine) {
  if (prev?.mine && S.loads.some(l => l.id === prev.mine && !l.done)) Object.assign(m, { mine: prev.mine, endsAt: prev.endsAt, startedAt: prev.startedAt });
}

function fromSummary(a: MachineSummary, roomId: string, prev?: Machine): Machine {
  const { status, endsAt } = statusOf(a.status, a.inUseUntil);
  const m: Machine = {
    id: a.id, room: roomId, kind: a.type, num: a.number, code: a.id, live: true, status, endsAt,
    loc: prev?.loc || spotText(a.map) || 'Spot in the room not added yet',
    stack: prev?.stack ?? (a.map && a.map.side !== 'block' ? `Stack ${a.map.stack} · ${a.map.pos}` : null),
    rows: prev?.rows || emptyRows(a.type), reports: prev?.reports || [], history: prev?.history, detailed: prev?.detailed,
    issue: a.topReason ? { text: REASON_TEXT[a.topReason], count: Math.max(1, a.openReports), since: prev?.issue?.since ?? now() } : null,
    note: prev?.note || '', loads2w: prev?.loads2w ?? 0, updatedAt: prev?.updatedAt ?? now(), openReportId: prev?.openReportId,
    backendReason: prev?.backendReason, availability: prev?.availability, availabilityAt: prev?.availabilityAt, availabilityState: prev?.availabilityState,
    sameMine: prev?.sameMine, label: prev?.label, washId: prev?.washId, cycleMin: prev?.cycleMin, spot: prev?.spot, staffStatus: prev?.staffStatus, verified: prev?.verified,
  };
  if (prev?.label) { m.num = prev.num; m.kind = prev.kind; }
  keepMine(m, prev); staffWins(m);
  return m;
}

const STAFF: Record<string, Status> = { working: 'working', under_review: 'review', out_of_order: 'out' };
/** A status set by staff wins over the one computed from student reports. */
/**
 * /demo: machines nobody has reported on get a status from their demo reports in the last 72 hours
 * (the reporting API's window): only "worked fine" → reported working; problems → mixed reports, or
 * problem reported when problems outnumber the rest. Real statuses and staff statuses are kept.
 */
export function applyDemoStatus() {
  if (!demoReportsOn()) return;
  const since = now() - 72 * 36e5, recent = new Map<string, { worked: number; problems: string[]; last: number }>();
  for (const x of demoReports(S.machines.filter(m => m.live))) {
    const at = Date.parse(x.createdAt);
    if (x.undoneAt || at < since) continue;
    const e = recent.get(x.machineCode) || { worked: 0, problems: [], last: 0 };
    if (x.outcome === 'problem') e.problems.push(...x.symptoms); else e.worked++;
    e.last = Math.max(e.last, at); recent.set(x.machineCode, e);
  }
  for (const m of S.machines) {
    const e = recent.get(m.id);
    if (!m.live || !e || m.staffStatus || (m.status !== 'unknown' && !m.demoStatus)) continue;
    const top = e.problems.length ? problemLabel([...e.problems].sort((a, b) => e.problems.filter(p => p === b).length - e.problems.filter(p => p === a).length)[0]) : '';
    const want = S.demoNotice ? demoWant(m) : undefined;
    m.status = want ?? (!e.problems.length ? 'working' : e.problems.length >= 2 && e.problems.length > e.worked ? 'out' : 'caution');
    m.backendReason = !e.problems.length ? `${e.worked} ${e.worked === 1 ? 'report' : 'reports'} say it worked in the last 3 days (demo data).` : `${top} reported ${e.problems.length === 1 ? 'once' : `${e.problems.length} times`} in the last 3 days (demo data).`;
    m.issue = e.problems.length ? { text: top, count: e.problems.length, since: e.last } : null;
    m.demoStatus = true;
  }
}

function staffWins(m: Machine) { if (m.staffStatus && STAFF[m.staffStatus]) { m.status = STAFF[m.staffStatus]; m.endsAt = m.mine ? m.endsAt : null; } }

/** Inventory and floor plan from the staff layout API: numbers, types, positions, WASH IDs, staff status. */
export function applyLayout(roomId: string, layout: RoomLayout | null) {
  const r = S.liveRooms.find(x => x.id === roomId);
  if (r) { r.plan = layout?.floorPlan || null; r.hasMap = !!layout?.floorPlan; r.verified = layout?.verified ?? false; }
  if (!layout) return;
  const byCode = new Map(layout.machines.map(x => [x.code, x]));
  for (const m of S.machines) {
    const x = m.live && m.room === roomId ? byCode.get(m.id) : undefined; if (!x) continue;
    Object.assign(m, { num: x.number ?? m.num, kind: x.type, label: x.label, loc: x.location || 'Spot in the room not added yet', stack: x.stack, washId: x.washId, cycleMin: x.cycleMinutes ?? null,
      spot: x.spot, staffStatus: x.staffStatus, note: x.staffNote || '', verified: x.verified });
    staffWins(m);
  }
}
/** A room without a layout (or a malformed answer) still works: no map, locations "not added yet". */
const layoutOf = (roomId: string) => roomLayout(roomId)
  .then(l => l && Array.isArray(l.machines) && (l.floorPlan === null || (typeof l.floorPlan === 'object' && Array.isArray(l.floorPlan.labels))) ? l : null)
  .catch(() => null);

function toReport(r: RecentReport, kind: Kind): MachineReport {
  const set = r.setting ? shortSetting(kind, { heat: r.setting, extra: kind === 'dryer' ? r.extraMin || 0 : 0 }) : '';
  const base = { id: r.id, at: Date.parse(r.at) || now(), same: r.sameCount, mine: isOwnReport(r.id) };
  if (r.description) return { ...base, kind: r.kind === 'worked' ? 'worked' : 'problem', text: r.description };
  if (r.kind === 'worked') return { ...base, kind: 'worked', text: set ? `Worked · ${set}` : 'Worked' };
  const text = r.reason ? REASON_TEXT[r.reason] : 'Problem reported', broken = BROKEN.has(text);
  return { ...base, kind: broken ? 'broken' : 'problem', text: broken || !set ? text : `${text} · ${set}` };
}

function applyDetail(m: Machine, d: MachineDetail) {
  m.backendReason = d.backendReason;
  const status = statusOf(d.status, d.inUseUntil);
  m.status = status.status; if (!m.mine) m.endsAt = status.endsAt;
  m.loc = d.location || m.loc; m.stack = d.stackLabel || m.stack; m.note = d.staffNote || m.note;
  m.rows = HEAT_ORDER[m.kind].map(heat => {
    const st = d.settings.find(x => x.setting === heat);
    return { heat, extra: m.kind === 'dryer' ? st?.extraMin ?? 0 : st?.extraRinse ?? 0, n: st?.worked ?? 0, d: st?.loads ?? 0 };
  });
  m.reports = d.recentReports.map(r => toReport(r, m.kind)); m.reportCount = d.reportCount ?? d.recentReports.length;
  m.history = d.history.map(h => ({ date: h.date, marks: Object.fromEntries(Object.entries(h.bySetting).map(([k, v]) => [k, v === 'worked' ? 'w' : 'p'])) }));
  m.issue = d.topReason ? { text: REASON_TEXT[d.topReason], count: Math.max(1, d.openReports), since: Date.parse(d.lastReportAt || d.statusUpdatedAt) || now() } : null;
  m.openReportId = d.openReportId; m.loads2w = d.samples; m.updatedAt = Date.parse(d.statusUpdatedAt) || now(); m.detailed = true;
  staffWins(m);
  m.demoStatus = false; // the API's status applies; demo data only fills machines it calls unknown
  if (m.status === 'unknown') applyDemoStatus();
}

function setLive(state: UIState['live']['state'], error?: string) { UI.live = { state, error, machines: S.machines.filter(m => m.live).length }; }
const message = (e: unknown) => e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

function backToSample() {
  const fresh = seed(Date.now());
  S.machines = fresh.machines; S.liveRooms = []; S.source = 'sample';
}

/** Runs `fn` over `items`, `size` at a time, keeping the input order. */
export async function inBatches<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...await Promise.all(items.slice(i, i + size).map(fn)));
  return out;
}

/** Load every room and its machines. Safe to call again to refresh. */
export async function syncLive() {
  if (!apiEnabled) { if (S.source === 'live') backToSample(); setLive('off'); emit(); return; }
  setLive('loading'); emit();
  try {
    const previousSource = S.source;
    const [rooms] = await Promise.all([api.rooms(), loadSettings()]);
    // A room's machines and its layout load together; at most 4 requests run at once, well under
    // the API's throttle (5 per second, bursts of 10).
    const layouts = new Map<string, RoomLayout | null>();
    const details = await inBatches(rooms, 2, async r => {
      const [d, layout] = await Promise.all([api.room(r.id), layoutOf(r.id)]);
      layouts.set(r.id, layout); return d;
    });
    const prev = new Map(S.machines.filter(m => m.live).map(m => [m.id, m]));
    S.machines = details.flatMap(d => d.machines.map(a => fromSummary(a, d.id, prev.get(a.id))));
    S.liveRooms = details.map(d => ({ id: d.id, name: d.name, slug: d.id, live: true }));
    for (const d of details) applyLayout(d.id, layouts.get(d.id) ?? null);
    applyDemoStatus();
    S.source = 'live';
    if (S.liveRooms.some(r => r.id === HEDRICK_ROOM)) {
      if (previousSource !== 'live' || S.viewRoom === 'map-demo-hedrick-summit') S.view = 'map';
      S.viewRoom = canonicalRoom(S.viewRoom);
      if (S.home) S.home = canonicalRoom(S.home);
      UI.web.room = canonicalRoom(UI.web.room);
      if (S.webHome) S.webHome = canonicalRoom(S.webHome);
    }
    if (!S.liveRooms.some(r => r.id === S.viewRoom) && S.liveRooms[0]) S.viewRoom = S.liveRooms[0].id;
    if (!S.liveRooms.some(r => r.id === UI.web.room) && S.liveRooms[0]) UI.web.room = S.liveRooms[0].id;
    S.clock = 0; // Your load stays: it's this browser's own choice, not server data
    S.loads = S.loads.map(load => ({ ...load, machineId:canonicalCode(load.machineId) })).filter(load => load.scope === API_BASE && S.machines.some(m => m.id === load.machineId) && Number.isFinite(load.endsAt) && Number.isFinite(load.startedAt));
    for (const m of S.machines) { const load = S.loads.find(l => l.machineId === m.id && !l.done); if (load) Object.assign(m, { mine: load.id, endsAt: load.endsAt, startedAt: load.startedAt }); }
    setLive('ok');
  } catch (e) {
    setLive('error', message(e));
  }
  emit();
}

/** WASH availability is independent of student-reported machine health. */
export async function refreshAvailability(roomId: string) {
  try {
    const result = await fetchAvailability(roomId);
    for (const m of S.machines.filter(m => m.live && m.room === roomId)) {
      m.availability = result.state === 'connected' ? result.machines[m.id] || 'unknown' : 'unknown';
      m.availabilityAt = result.fetchedAt; m.availabilityState = result.state;
    }
  } catch {
    for (const m of S.machines.filter(m => m.live && m.room === roomId)) { m.availability = 'unknown'; m.availabilityAt = null; m.availabilityState = 'unavailable'; }
  }
  emit();
}

/** Re-read one room (status and in-use times). */
export async function refreshRoom(roomId: string) {
  if (S.source !== 'live') return;
  try {
    const [d, layout] = await Promise.all([api.room(roomId), layoutOf(roomId)]);
    const prev = new Map(S.machines.filter(m => m.live && m.room === roomId).map(m => [m.id, m]));
    S.machines = [...S.machines.filter(m => m.room !== roomId), ...d.machines.map(a => fromSummary(a, roomId, prev.get(a.id)))];
    applyLayout(roomId, layout);
    applyDemoStatus();
    await refreshAvailability(roomId); UI.live.error = undefined; emit();
  } catch (error) { UI.live.error = 'Could not refresh room: ' + message(error); emit(); }
}

/** Re-read one machine: settings stats, history, recent reports. */
export async function refreshMachine(id: string) {
  const m = S.machines.find(x => x.id === id);
  if (!m?.live) return;
  try {
    const detail = await api.machine(id);
    // A concurrent room refresh may have replaced the object while we awaited the API.
    const current = S.machines.find(item => item.id === id);
    if (current) applyDetail(current, detail);
    UI.live.error = undefined; emit();
  } catch (error) { UI.live.error = 'Could not refresh reports: ' + message(error); emit(); }
}

/** Runs one API call for a live machine. Returns an error message, or null when it worked. */
async function attempt(fn: () => Promise<unknown>, after?: string): Promise<string | null> {
  try { await fn(); if (after) await refreshMachine(after); return null; } catch (e) { return message(e); }
}

export const live = {
  submit: (m: Machine, outcome: 'worked_fine' | 'problem', value: string | string[]) => m.live ? attempt(() => api.submit(m.id, m.kind, outcome, value), m.id) : Promise.resolve('Demo reports are saved locally.'),
  undo: (m: Machine, id: string) => attempt(() => api.undo(id), m.id),
  report: (m: Machine, problem: string, details: string, set: Setting) => attempt(() => api.report(m.id, {
    reason: reasonFor(problem), setting: set.heat, extraMin: m.kind === 'dryer' ? set.extra : null, details: details.trim().slice(0, 140) || null,
  }), m.id),
  confirm: (m: Machine, kind: 'same_here' | 'still_broken' | 'works_now', reportId: string | null) =>
    attempt(async () => { const r = await api.confirm(m.id, { kind, reportId }); Object.assign(m, statusOf(r.status, null)); }, m.id),
  outcome: (m: Machine, loadId: string | null, set: Setting, result: 'soaking' | 'damp' | 'dry' | 'too_hot' | 'dirty' | 'clean') =>
    attempt(() => api.outcome(m.id, { loadId, setting: set.heat, extraMin: m.kind === 'dryer' ? set.extra : null, result }), m.id),
  /** Starts the load on the server; returns the server's load, or an error message. */
  async startLoad(m: Machine, set: Setting): Promise<ApiLoad | string> {
    try { return await api.startLoad({ machineId: m.id, setting: set.heat, extraMin: m.kind === 'dryer' ? set.extra : 0 }); } catch (e) { return message(e); }
  },
  updateLoad: (loadId: string, body: { addMin: number } | { cancel: true }) => attempt(() => api.updateLoad(loadId, body)),
  saveDevice: () => { if (S.source === 'live') api.saveDevice({ homeRoomId: S.home, notifications: { cycleDone: S.prefs.cycleDone, reportedFixed: S.prefs.fixed } }).catch(() => { /* settings also stay on this device */ }); },
};

/** The load sheet's choices in the API's words. */
export function toProfile(L: LoadPrefs): LoadProfile {
  const low = (s: string) => s.toLowerCase() as never;
  return { need: L.need === 'Wash' ? 'wash' : L.need === 'Dry' ? 'dry' : 'wash_dry', thickness: low(L.thick), fabric: low(L.fabric), size: low(L.full), colors: low(L.colors), avoidShrink: L.avoid };
}
