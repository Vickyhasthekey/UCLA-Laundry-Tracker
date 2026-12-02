// Brings the API's rooms and machines into the store and sends students' reports back.
// With VITE_API_BASE_URL set and the API reachable, its rooms replace the sample rooms
// (S.source = 'live'). If it can't be reached, the app says so and keeps the sample data.
//
// The API (docs/api.md) covers rooms, machines, machine status and reports. Timers, load
// picks, clothes tips and settings aren't in it, so they stay on this device for every machine.
import { S, UI, emit, now } from '../store';
import { HEAT_ORDER, ROOMS, emptyRows, seed } from '../data/sample';
import { api, apiEnabled, ApiError, BROKEN_SYMPTOMS, heatOf, settingFor, symptomFor, symptomText, type ApiMachine, type ApiReport, type ApiRoom, type ApiStatus, type ReportBody } from './api';
import { shortSetting } from './machines';
import type { HistoryDay, Kind, Machine, MachineReport, Room, Setting, Status, UIState } from '../types';

const D = 24 * 3600e3;

/** The API has no "in use", so a working machine shows as free unless this browser runs a timer on it. */
const STATUS: Record<ApiStatus, Status> = { works: 'free', unknown: 'unknown', caution: 'caution', broken: 'out' };

/** "Washer 15" -> 15; falls back to the digits in the code (rw15). */
const numberOf = (a: ApiMachine) => Number((a.label.match(/\d+/) || a.code.match(/\d+/) || ['0'])[0]);

/** Room name for the header: the hall, plus the room's own name when it isn't just "Laundry Room". */
const roomName = (r: ApiRoom) => !r.hall ? r.name : !r.name || /^laundry room$/i.test(r.name.trim()) ? r.hall : `${r.hall} · ${r.name}`;

/** Keep the student's own running timer, which this browser knows about. */
function keepMine(m: Machine, prev?: Machine) {
  if (prev?.mine && S.loads.some(l => l.id === prev.mine && !l.done)) Object.assign(m, { status: 'inuse', mine: prev.mine, endsAt: prev.endsAt, startedAt: prev.startedAt });
}

/** Status, reason and report time from any response that carries a machine. */
function applyStatus(m: Machine, a: ApiMachine) {
  const at = a.lastReportAt ? Date.parse(a.lastReportAt) : NaN;
  if (!(m.mine && m.status === 'inuse')) Object.assign(m, { status: STATUS[a.status] || 'free', endsAt: null });
  const problem = a.status === 'caution' || a.status === 'broken';
  const code = symptomFor(a.type, a.reason || ''), text = code ? symptomText(code) : a.reason || 'Reported problem';
  m.issue = problem ? { text, count: m.issue?.text === text ? m.issue.count : 1, since: at || now() } : null;
  m.updatedAt = at || m.updatedAt || now();
}

function fromApi(a: ApiMachine, prev?: Machine): Machine {
  const m: Machine = {
    id: a.code, room: a.roomId, kind: a.type, num: numberOf(a), code: a.code, label: a.label, live: true, status: 'free', endsAt: null,
    loc: prev?.loc || 'Spot in the room not added yet', stack: prev?.stack ?? null,
    rows: prev?.rows || emptyRows(a.type), reports: prev?.reports || [], history: prev?.history, detailed: prev?.detailed,
    issue: prev?.issue || null, note: '', loads2w: prev?.loads2w ?? 0, updatedAt: prev?.updatedAt ?? 0, sameMine: prev?.sameMine,
  };
  applyStatus(m, a);
  keepMine(m, prev);
  return m;
}

function toReport(r: ApiReport, kind: Kind): MachineReport {
  const base = { id: r.id, at: Date.parse(r.createdAt) || now(), same: 0, mine: false };
  if (r.outcome === 'worked_fine') {
    const heat = heatOf(kind, r.setting);
    return { ...base, kind: 'worked', text: heat ? `Worked · ${shortSetting(kind, { heat, extra: 0 })}` : 'Worked' };
  }
  return { ...base, kind: r.symptom && BROKEN_SYMPTOMS.has(r.symptom) ? 'broken' : 'problem', text: symptomText(r.symptom || '') };
}

/** Settings stats and the history chart, from the recent reports. Only "worked fine" reports name a setting. */
function applyReports(m: Machine, reports: ApiReport[]) {
  const live = reports.filter(r => r.machineCode === m.code);
  m.reports = live.map(r => toReport(r, m.kind));
  const worked = (heat: string) => live.filter(r => r.outcome === 'worked_fine' && heatOf(m.kind, r.setting) === heat).length;
  m.rows = HEAT_ORDER[m.kind].map(heat => { const n = worked(heat); return { heat, extra: 0, n, d: n }; });
  m.loads2w = live.filter(r => now() - Date.parse(r.createdAt) < 14 * D).length;
  const days: HistoryDay[] = [];
  for (let i = 29; i >= 0; i--) {
    const day = new Date(now() - i * D).toISOString().slice(0, 10), marks: HistoryDay['marks'] = {};
    for (const r of live) {
      const heat = r.createdAt.slice(0, 10) === day ? heatOf(m.kind, r.setting) : null;
      if (heat && r.outcome === 'worked_fine') marks[heat] = 'w';
    }
    days.push({ date: day, marks });
  }
  m.history = days;
  m.detailed = true;
}

/** Hedrick Summit from the sample data, hard-coded as a demo room next to the API's rooms so the
 *  floor map can be shown. The API has no map data yet (docs/api-proposal.md, phase 1). Its machines
 *  are sample machines: reports and timers on them stay on this device. Set to false to hide it. */
const MAP_DEMO = true;
const MAP_DEMO_ROOM = 'hedrick-summit';
function mapDemo(): { room: Room; machines: Machine[] } | null {
  const r = ROOMS.find(x => x.id === MAP_DEMO_ROOM);
  if (!MAP_DEMO || !r) return null;
  const kept = S.machines.filter(m => !m.live && m.room === MAP_DEMO_ROOM); // keep what was done in the demo
  return { room: { ...r, demo: true }, machines: kept.length ? kept : seed(Date.now()).machines.filter(m => m.room === MAP_DEMO_ROOM) };
}

function setLive(state: UIState['live']['state'], error?: string) { UI.live = { state, error, machines: S.machines.filter(m => m.live).length }; }
const message = (e: unknown) => e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

function backToSample() {
  const fresh = seed(Date.now());
  S.machines = fresh.machines; S.liveRooms = []; S.source = 'sample';
}

/** Load every room and its machines. Safe to call again to refresh. */
export async function syncLive() {
  if (!apiEnabled) { if (S.source === 'live') backToSample(); setLive('off'); emit(); return; }
  setLive('loading'); emit();
  try {
    const { rooms } = await api.rooms();
    const lists = [];
    for (const r of rooms) lists.push(await api.roomMachines(r.roomId)); // one at a time: the API is rate limited
    const prev = new Map(S.machines.filter(m => m.live).map(m => [m.id, m]));
    const demo = mapDemo();
    S.machines = [...lists.flatMap(l => l.machines.map(a => fromApi(a, prev.get(a.code)))), ...(demo ? demo.machines : [])];
    S.liveRooms = [...rooms.map(r => ({ id: r.roomId, name: roomName(r), slug: r.roomId, hasMap: false, live: true })), ...(demo ? [demo.room] : [])];
    S.source = 'live';
    if (!S.liveRooms.some(r => r.id === S.viewRoom) && S.liveRooms[0]) S.viewRoom = S.liveRooms[0].id;
    setLive('ok');
  } catch (e) {
    if (S.source === 'live') backToSample();
    setLive('error', message(e));
  }
  emit();
}

/** Re-read one room's machine statuses. */
export async function refreshRoom(roomId: string) {
  if (S.source !== 'live') return;
  try {
    const l = await api.roomMachines(roomId);
    const prev = new Map(S.machines.filter(m => m.room === roomId).map(m => [m.id, m]));
    S.machines = [...S.machines.filter(m => m.room !== roomId), ...l.machines.map(a => fromApi(a, prev.get(a.code)))];
    emit();
  } catch { /* keep what we had */ }
}

/** Re-read one machine: status and recent reports. */
export async function refreshMachine(id: string) {
  const m = S.machines.find(x => x.id === id);
  if (!m?.live) return;
  try { const d = await api.machine(m.code); applyStatus(m, d.machine); applyReports(m, d.recentReports); emit(); } catch { /* the page keeps the last data */ }
}

/** Id of the last report this browser sent, for Undo. */
let lastReportId: string | null = null;

/** Sends one report, then re-reads the machine. Returns an error message, or null when it worked. */
async function send(m: Machine, body: ReportBody): Promise<string | null> {
  try {
    lastReportId = null;
    const r = await api.report(m.code, body);
    lastReportId = r.report.id;
    applyStatus(m, r.machine);
    await refreshMachine(m.id);
    return null;
  } catch (e) { return message(e); }
}
const problem = (m: Machine, symptom: string) => send(m, { outcome: 'problem', symptom, honeypot: '' });
const worked = (m: Machine, set: Setting) => send(m, { outcome: 'worked_fine', setting: settingFor(m.kind, set.heat), honeypot: '' });

/** The symptom behind the machine's current problem, for "Same here" and "Still broken". */
function currentSymptom(m: Machine) {
  return (m.issue && symptomFor(m.kind, m.issue.text)) || (m.kind === 'dryer' ? 'clothes_still_wet' : 'wont_start');
}
/** "Works now" has to name a setting: the one that has worked most here, else a middle one. */
const usualSetting = (m: Machine): Setting => ({ heat: [...m.rows].sort((a, b) => b.n - a.n)[0]?.n ? [...m.rows].sort((a, b) => b.n - a.n)[0].heat : m.kind === 'dryer' ? 'medium' : 'warm', extra: 0 });

export const live = {
  lastReportId: () => lastReportId,
  /** DELETE /reports/{id}: only the device that sent it can undo it. */
  async undo(m: Machine, reportId: string): Promise<string | null> {
    try { const r = await api.undo(reportId); applyStatus(m, r.machine); await refreshMachine(m.id); return null; } catch (e) { return message(e); }
  },
  /** The report form. The API takes the symptom only: no setting or free text with a problem. */
  report: (m: Machine, text: string) => {
    const symptom = symptomFor(m.kind, text);
    return symptom ? problem(m, symptom) : Promise.resolve('Pick one of the listed problems.');
  },
  /** "Same here" (on a report, or the machine's problem), "Still broken" and "Works now". The API has
   *  no confirmations, so each one is a new report with the same symptom, or a "worked fine". */
  confirm: (m: Machine, kind: 'same_here' | 'still_broken' | 'works_now', reportText?: string) =>
    kind === 'works_now' ? worked(m, usualSetting(m)) : problem(m, (reportText && symptomFor(m.kind, reportText)) || currentSymptom(m)),
  /** "How dry?" / "How did it go?" after a timer. */
  outcome: (m: Machine, set: Setting, result: 'soaking' | 'damp' | 'dry' | 'too_hot' | 'dirty' | 'clean') => {
    if (result === 'dry' || result === 'clean') return worked(m, set);
    return problem(m, result === 'too_hot' ? 'overheating' : result === 'dirty' ? 'clothes_still_dirty' : m.kind === 'dryer' ? 'clothes_still_wet' : 'wont_drain');
  },
};
