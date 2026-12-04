// Translate Grace's reporting MVP into A's existing view models, preserving her UI.
import { API_BASE, ApiError, call } from './transport';
import type { ApiLoad, ClothesTips, DeviceSettings, LoadProfile, LoadsResponse, MachineDetail, MachineStatus, MachineSummary, Recommendations, ReportReason, RoomDetail, RoomSummary, Setting, SettingStat } from './api';
import { HEDRICK_ROOM } from './hedrick-layout';
import { S } from '../store';
import { asPublic, demoReports, demoReportsOn } from './demo-reports';
import { isArchived } from './settings';
import { reporting, submission, describeReport, type Machine, type Report, type Submission } from './reporting-api';

const status: Record<Machine['status'], MachineStatus> = { works: 'working', caution: 'caution', broken: 'out_of_order', unknown: 'unknown' };
const labels: Record<string, ReportReason> = { no_heat: 'no_heat', clothes_still_wet: 'still_wet', overheating: 'too_hot', wont_start: 'wont_start', leaking: 'leaking_or_smells', wont_drain: 'wont_drain', clothes_still_dirty: 'clothes_still_dirty', unusual_noise: 'unusual_noise' };
let owned: Record<string, boolean> | undefined;
function ownership() {
  if (!owned) { try { owned = JSON.parse(localStorage.getItem('laundry-owned-reports:' + API_BASE) || '{}') as Record<string, boolean>; } catch { owned = {}; } }
  if (!owned || typeof owned !== 'object' || Array.isArray(owned)) owned = {};
  return owned;
}
export const isOwnReport = (id: string) => ownership()[id] === true;
function remember(id: string, mine: boolean) { const reports = ownership(); if (mine) reports[id] = true; else delete reports[id]; try { localStorage.setItem('laundry-owned-reports:' + API_BASE, JSON.stringify(reports)); } catch { /* keep ownership in this session */ } }
function summary(machine: Machine): MachineSummary {
  return { id: machine.code, number: Number(machine.label.match(/\d+/)?.[0] || 0), type: machine.type,
    status: status[machine.status] || 'unknown', inUseUntil: null, topReason: null, openReports: 0, map: null };
}
const heat: Record<string, Setting> = { low_heat: 'low', medium_heat: 'medium', high_heat: 'high', no_heat: 'none', cold: 'cold', warm: 'warm', hot: 'hot', delicate: 'delicate' };
function reportView(report: Report) {
  return { id: report.id, kind: report.outcome === 'worked_fine' ? 'worked' as const : 'problem' as const,
    reason: report.symptom ? labels[report.symptom] || 'something_else' : null,
    setting: report.setting ? heat[report.setting] || null : null, extraMin: null, at: report.createdAt, sameCount: 0, description: describeReport(report) };
}
/** "Worked fine" reports per setting, from the machine's last 20 reports (the API has no stats endpoint).
 *  Problem reports don't name a setting, so only the worked count is known: loads = worked. */
export function workedBySetting(reports: Report[]): SettingStat[] {
  const n = new Map<Setting, number>();
  for (const r of reports) { const s = r.outcome === 'worked_fine' && r.setting ? heat[r.setting] : undefined; if (s) n.set(s, (n.get(s) || 0) + 1); }
  return [...n].map(([setting, c]) => ({ setting, worked: c, loads: c, extraMin: null }));
}
/** The room list changes rarely; reuse it for 30 s so loading each room doesn't fetch it again. */
let roomList: { at: number; p: ReturnType<typeof reporting.rooms> } | null = null;
function roomsOnce() {
  if (!roomList || Date.now() - roomList.at > 30e3) {
    const p = reporting.rooms(); roomList = { at: Date.now(), p };
    p.catch(() => { if (roomList?.p === p) roomList = null; });
  }
  return roomList.p;
}
const unavailable = <T,>(): Promise<T> => Promise.reject(new ApiError(501, 'This feature is a preview and is not connected yet.'));
const kinds = new Map<string, Machine['type']>();
async function detail(code: string): Promise<MachineDetail> {
  const result = await reporting.machine(code), machine = result.machine;
  kinds.set(code, machine.type);
  // /demo: add this machine's generated reports (still active ones), newest first.
  const all = (!demoReportsOn() ? result.recentReports : [...result.recentReports,
    ...demoReports(S.machines.filter(m => m.live)).filter(x => x.machineCode === code && !x.undoneAt).map(asPublic)]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
    .filter(r => !isArchived(r.createdAt)); // older reports are archived (admin Settings)
  return { ...summary(machine), roomId: machine.roomId, roomName: '', location: '', stackLabel: '', washId: '',
    statusUpdatedAt: machine.lastReportAt || '', lastReportAt: machine.lastReportAt, confidence: 1, staffNote: null,
    openReportId: null, cycleMinutes: 0, best: null, samples: 0, settings: workedBySetting(all), history: [], reportCount: all.length,
    recentReports: all.slice(0, 20).map(reportView), backendReason: machine.reason };
}

export const reportingAdapter = {
  async rooms(): Promise<RoomSummary[]> {
    // Always fresh (a room staff just added shows up); room() below reuses this answer.
    const p = reporting.rooms(); roomList = { at: Date.now(), p };
    const result = await p;
    const rooms = result.rooms;
    return rooms.sort((a,b) => Number(b.roomId === HEDRICK_ROOM) - Number(a.roomId === HEDRICK_ROOM)).map(room => ({ id: room.roomId, name: room.roomId === HEDRICK_ROOM ? room.hall : `${room.hall} · ${room.name}`, washers: { total: 0, working: 0, free: 0 }, dryers: { total: 0, working: 0, free: 0 } }));
  },
  async room(id: string): Promise<RoomDetail> {
    const [result, rooms] = await Promise.all([reporting.machines(id), roomsOnce()]);
    for (const machine of result.machines) kinds.set(machine.code, machine.type);
    const room = rooms.rooms.find(room => room.roomId === id);
    const counts = (type: Machine['type']) => ({ total: result.machines.filter(machine => machine.type === type).length, working: result.machines.filter(machine => machine.type === type && machine.status === 'works').length, free: 0 });
    return { id, name: room ? (room.roomId === HEDRICK_ROOM ? room.hall : `${room.hall} · ${room.name}`) : id, hasMap: false, washers: counts('washer'), dryers: counts('dryer'), machines: result.machines.map(summary) };
  },
  machine: detail,
  async submit(code: string, kind: Machine['type'], outcome: Submission['outcome'], value: string | string[]) {
    const saved = await reporting.report(code, submission(outcome, value, kind)); remember(saved.report.id, true); return saved;
  },
  async report(code: string, body: { reason: ReportReason; setting: Setting | null; extraMin: number | null; details: string | null }) {
    const kind = kinds.get(code) || (await reporting.machine(code)).machine.type;
    const symptom: Record<string, string> = { still_wet: kind === 'washer' ? 'clothes_still_dirty' : 'clothes_still_wet', too_hot: 'overheating', wont_start: 'wont_start', leaking_or_smells: 'leaking', wont_drain: 'wont_drain', clothes_still_dirty: 'clothes_still_dirty', unusual_noise: 'unusual_noise', no_heat: 'no_heat' };
    const value = symptom[body.reason];
    if (!value || (kind === 'dryer' && value === 'leaking')) throw new ApiError(400, 'Choose one of the supported symptoms.');
    const saved = await reporting.report(code, { outcome: 'problem', symptom: value, honeypot: '' });
    remember(saved.report.id, true); return { reportId: saved.report.id };
  },
  async success(code: string, setting: string) { const saved = await reporting.report(code, { outcome: 'worked_fine', setting, honeypot: '' }); remember(saved.report.id, true); return saved; },
  async undo(id: string) { const result = await reporting.undo(id); remember(id, false); return result; },
  confirm: (_id: string, _body: { kind: 'same_here' | 'still_broken' | 'works_now'; reportId: string | null }) => unavailable<{ status: MachineStatus }>(),
  outcome: (_id: string, _body: unknown) => unavailable<{ ok: true }>(),
  recommendations: (_body: { roomId: string; load: LoadProfile }) => unavailable<Recommendations>(),
  clothesTips: (body: unknown) => call<ClothesTips>('POST', '/clothes-tips', body),
  startLoad: (_body: unknown) => unavailable<ApiLoad>(),
  updateLoad: (_id: string, _body: unknown) => unavailable<ApiLoad>(),
  loads: () => unavailable<LoadsResponse>(),
  saveDevice: (_body: DeviceSettings) => Promise.resolve({ ok: true as const }),
};
