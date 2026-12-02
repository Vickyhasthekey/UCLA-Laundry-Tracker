// Everything a student or staff member can do. For machines from the API (m.live), reports
// also go to the server through lib/live.ts. Timers, settings and the staff site stay local:
// the API (docs/api.md) has no routes for them yet.
import { S, UI, emit, now, toast } from '../store';
import { BASE_MIN, BROKEN, emptyRows } from '../data/sample';
import { byId, lower, mName, room, shortSetting } from './machines';
import { live } from './live';
import type { AdminReport, Kind, Load, Machine, MachineReport, Rating, Setting, Status } from '../types';

const M = 60e3;

const remember = (m: Machine) => { if (!S.myReports) S.myReports = []; if (!S.myReports.includes(m.id)) S.myReports.push(m.id); };

export function setHome(id: string) { S.home = id; S.viewRoom = id; S.onboarded = true; UI.sheet = null; UI.app.tab = 'room'; UI.app.stack = []; toast(`${room(id).name} is your home room`); }
export function skipOnboarding() { S.onboarded = true; emit(); }
export function viewRoom(id: string) { S.viewRoom = id; UI.sheet = null; UI.app.tab = 'room'; UI.app.stack = []; emit(); }
export function togglePref(k: 'cycleDone' | 'fixed') { S.prefs[k] = !S.prefs[k]; emit(); }

// ---------- timers ----------
export function startLoad(m: Machine, setting: Setting) {
  const id = 'L' + now(), t = now();
  const endsAt = t + (BASE_MIN[m.kind] + (m.kind === 'dryer' ? setting.extra : 0)) * M;
  const load: Load = { id, machineId: m.id, kind: m.kind, setting: { ...setting }, startedAt: t, endsAt, done: false, ping: S.prefs.cycleDone };
  S.loads.unshift(load);
  Object.assign(m, { status: 'inuse', mine: load.id, startedAt: t, endsAt, updatedAt: t });
  if (S.load) S.lastLoad = { ...S.load };
  const timer = { screen: 'timer' as const, loadId: load.id, k: Date.now() };
  // On the QR website the timer opens on top of the machine page, so Back returns to it.
  if (UI.surface === 'web') UI.web.stack.push(timer);
  else { UI.app.tab = 'loads'; UI.app.stack = [timer]; }
  UI.sheet = null; UI.pop = null;
  toast(`Timer started on ${mName(m)}`);
}
export function addTime(load: Load, min = 9) {
  load.endsAt += min * M; load.setting.extra = (load.setting.extra || 0) + min;
  const m = byId(load.machineId); if (m && m.mine === load.id) m.endsAt = load.endsAt;
  toast(`Added ${min} min · done at ${new Date(load.endsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`);
}
export function togglePing(load: Load) { load.ping = !load.ping; emit(); }
export function cancelLoad(load: Load) {
  S.loads = S.loads.filter(l => l !== load);
  const m = byId(load.machineId); if (m && m.mine === load.id) Object.assign(m, { status: 'free', mine: null, endsAt: null, updatedAt: now() });
  UI.sheet = null;
  if (UI.surface === 'web') UI.web.stack = UI.web.stack.filter(s => s.loadId !== load.id);
  else { UI.app.tab = 'loads'; UI.app.stack = []; }
  toast('Timer cancelled');
}
export function finishLoad(load: Load) {
  load.done = true; load.doneAt = now(); load.endsAt = Math.min(load.endsAt, now());
  const m = byId(load.machineId); if (m && m.mine === load.id) Object.assign(m, { status: 'free', mine: null, endsAt: null, updatedAt: now() });
  // The QR website has no lock screen: say it on the page instead.
  if (load.ping) { if (UI.surface === 'web') toast(`${m ? mName(m) : 'Your load'} is done`); else UI.lock = { loadId: load.id }; }
}
export function finishAll() { const run = S.loads.filter(l => !l.done); if (!run.length) { toast('No timers running. Start one first.'); return; } run.forEach(finishLoad); emit(); }

// ---------- reports ----------
function addIssue(m: Machine, text: string) {
  if (m.issue && m.issue.text === text) m.issue.count++;
  else if (m.status === 'free' || !m.issue) m.issue = { text, count: 1, since: now() };
  if (m.status === 'free') m.status = 'caution';
  m.updatedAt = now();
}
const report = (kind: MachineReport['kind'], text: string): MachineReport => ({ id: 'r' + now() + Math.random().toString(36).slice(2, 6), kind, text, at: now(), same: 0, mine: true });
const RESULT: Record<Rating, 'soaking' | 'damp' | 'dry' | 'too_hot' | 'clean' | null> = { soaking: 'soaking', damp: 'damp', dry: 'dry', hot: 'too_hot', worked: 'clean', problem: null };

/** "How dry?" / "How did it go?" after a timer. */
export function rate(load: Load, value: Rating) {
  const m = byId(load.machineId); if (!m) return;
  const s = shortSetting(load.kind, load.setting);
  const good = value === 'dry' || value === 'worked';
  S.history.unshift({ kind: load.kind, machineId: m.id, rating: value, minutes: Math.round((load.endsAt - load.startedAt) / M), at: now() });
  S.loads = S.loads.filter(l => l !== load);
  UI.sheet = null;
  const thanks = good ? `Thanks! Added to ${mName(m)}’s reports` : `Thanks. Others will see this on ${mName(m)}`;
  if (m.live) {
    const result = RESULT[value];
    if (result) live.outcome(m, load.setting, result).then(err => err ? toast(err) : sentToast(m, thanks));
    else emit(); // "Had a problem" goes on to the report form
    return;
  }
  const row = m.rows.find(r => r.heat === load.setting.heat);
  if (row) { row.d++; if (good) row.n++; }
  const text = good ? `Worked · ${s}` : value === 'hot' ? `Too hot · ${s}` : value === 'problem' ? `Problem · ${s}` : `Still wet · ${s}`;
  m.reports.unshift(report(good ? 'worked' : 'problem', text));
  if (!good && value !== 'problem') addIssue(m, value === 'hot' ? 'Too hot' : 'Still wet');
  if (value !== 'problem') toast(thanks); else emit();
}

function toInbox(m: Machine, problem: string, details: string, setting?: string, status: AdminReport['status'] = 'New') {
  const id = 'a' + now() + Math.random().toString(36).slice(2, 6);
  S.adminReports.unshift({ id, machineId: m.id, problem, details: details.trim(), at: now(), status, fromMe: true, setting });
  return id;
}

/** After a report reaches the API: the toast offers Undo (DELETE /reports/{id}) for a few seconds. */
function sentToast(m: Machine, msg: string, inboxId?: string) {
  // Sample machines in the Hedrick Summit demo room aren't on the server, so nobody else sees these.
  if (!m.live && S.source === 'live') { toast('Saved on this device only. Hedrick Summit is a demo room.'); return; }
  const reportId = live.lastReportId();
  if (!m.live || !reportId) { toast(msg); return; }
  toast(msg, { label: 'Undo', run: async () => {
    const err = await live.undo(m, reportId);
    if (err) { toast(err); return; }
    if (inboxId) S.adminReports = S.adminReports.filter(r => r.id !== inboxId);
    m.sameMine = false;
    toast('Report undone');
  } });
}

/** Returns true when the report was saved. */
export async function sendReport(m: Machine, problem: string, details: string, setting: Setting): Promise<boolean> {
  const s = shortSetting(m.kind, setting);
  if (m.live) {
    const err = await live.report(m, problem);
    if (err) { toast(err); return false; }
  } else {
    const broken = BROKEN.has(problem);
    m.reports.unshift(report(broken ? 'broken' : 'problem', broken || problem === 'Something else' ? problem : `${problem} · ${s}`));
    addIssue(m, problem);
  }
  const inboxId = toInbox(m, problem, details, s);
  remember(m);
  sentToast(m, 'Report sent. Staff and other students will see it.', inboxId);
  return true;
}

/** "Same here" on someone else's report (or on the machine's current problem). */
export async function sameHere(m: Machine, r?: MachineReport) {
  if (r ? r.mineSame : m.sameMine) return;
  if (m.live) {
    const err = await live.confirm(m, 'same_here', r?.text);
    if (err) { toast(err); return; }
    const again = r && m.reports.find(x => x.id === r.id);
    if (again) again.mineSame = true; else m.sameMine = true;
  } else {
    if (r) { r.same++; r.mineSame = true; }
    else { m.sameMine = true; const first = m.reports.find(x => x.kind !== 'worked'); if (first) first.same++; }
    if (m.issue) m.issue.count++;
  }
  remember(m);
  sentToast(m, 'Added your report'); emit();
}

/** The quick check on an unconfirmed machine. */
export async function confirmUnconf(m: Machine, broken: boolean) {
  UI.pop = null;
  if (m.live) {
    const err = await live.confirm(m, broken ? 'still_broken' : 'works_now');
    if (err) { toast(err); return; }
    if (broken) remember(m);
    sentToast(m, broken ? `Thanks. Others will see ${mName(m)} is still broken` : `Thanks for checking ${mName(m)}`);
    return;
  }
  if (broken) {
    m.status = 'out'; m.issue = { text: m.issue ? m.issue.text : 'Reported broken', count: (m.issue ? m.issue.count : 0) + 1, since: now() }; m.note = '';
    m.reports.unshift(report('broken', 'Still broken'));
    toInbox(m, 'Still broken (student checked)', '', undefined, 'Needs a check');
    remember(m);
    toast(`Thanks. ${mName(m)} is marked out of order`);
  } else {
    m.status = 'free'; m.issue = null; m.confirmedAt = now();
    m.reports.unshift(report('worked', 'Works now'));
    toast(`Thanks! ${mName(m)} is back to working`);
  }
  m.updatedAt = now(); emit();
}
export function toggleWatch(m: Machine) { S.watch[m.id] = !S.watch[m.id]; toast(S.watch[m.id] ? `We’ll tell you when ${mName(m)} is ${m.status === 'out' ? 'fixed' : 'free'}` : 'Turned off'); }

// ---------- staff (admin): local only until the API has staff routes and sign-in ----------
function notifyReporters(m: Machine, title: string, body: string) {
  if (!S.prefs.fixed) return;
  if ((S.myReports || []).includes(m.id) || S.watch[m.id]) { S.notices.push({ title, body, machineId: m.id }); delete S.watch[m.id]; }
}
export function setMachineStatus(m: Machine, status: Status, note: string) {
  if (status === 'free') { markFixed(m); return; }
  m.status = status; m.note = note || ''; m.updatedAt = now();
  if (!m.issue) m.issue = { text: status === 'out' ? 'Not working' : 'Staff check', count: 0, since: now() };
  S.adminReports.filter(r => r.machineId === m.id && r.status === 'New').forEach(r => { r.status = status === 'out' ? 'Sent to WASH' : 'Needs a check'; });
}
export function markFixed(m: Machine) {
  m.was = m.issue ? lower(m.issue.text) : null;
  Object.assign(m, { status: 'free', issue: null, note: '', fixedAt: now(), updatedAt: now(), sameMine: false, mine: null, endsAt: null });
  m.reports.unshift({ ...report('worked', 'Fixed by staff'), mine: false });
  S.adminReports.filter(r => r.machineId === m.id && r.status !== 'Fixed').forEach(r => { r.status = 'Fixed'; });
  notifyReporters(m, `${mName(m)} is fixed`, 'Thanks for reporting it.');
}
/** WASH's 6-digit machine ID from the machine's sticker; empty clears it. */
export function setWashId(m: Machine, id: string) { m.washId = id || null; }
export function sendToWash(r: AdminReport) {
  const m = byId(r.machineId); r.status = 'Sent to WASH';
  if (m && m.status !== 'out') { m.status = 'out'; m.note = 'Repair requested from WASH'; m.updatedAt = now(); if (!m.issue) m.issue = { text: r.problem, count: 1, since: r.at }; }
}
export function addMachine(roomId: string, kind: Kind, num: number, loc: string) {
  if (S.machines.find(x => x.room === roomId && x.num === num)) return false;
  const prefix = S.machines.find(x => x.room === roomId)?.id.split('-')[0] || roomId.slice(0, 2);
  const id = `${prefix}-${num}`;
  S.machines.push({ id, room: roomId, kind, num, code: id, status: 'free', loc: loc || 'Main row', stack: null, rows: emptyRows(kind), reports: [], issue: null, note: '', loads2w: 0, updatedAt: now(), endsAt: null });
  return true;
}
