// Everything a student or staff member can do. For machines from the API (m.live) the
// student actions also go to the server through lib/live.ts; the staff site stays local.
import { S, UI, emit, now, toast, back, go, persistState } from '../store';
import { BASE_MIN, BROKEN, emptyRows } from '../data/sample';
import { byId, lower, mName, room, shortSetting } from './machines';
import { submission, describeReport } from './reporting-api';
import { API_BASE } from './transport';
import { live } from './live';
import * as P from './push';
import type { AdminReport, Kind, Load, Machine, MachineReport, Rating, Setting, Status } from '../types';

const M = 60e3;

export function toggleDemoNotice() { S.demoNotice = !S.demoNotice; emit(); persistState(); }

const remember = (m: Machine) => { if (!S.myReports) S.myReports = []; if (!S.myReports.includes(m.id)) S.myReports.push(m.id); };

export function setHome(id: string) { S.home = id; S.viewRoom = id; S.onboarded = true; UI.sheet = null; UI.app.tab = 'room'; UI.app.stack = []; live.saveDevice(); toast(`${room(id).name} is your home room`); }
export function skipOnboarding() { S.onboarded = true; emit(); }
export function viewRoom(id: string) { S.viewRoom = id; UI.sheet = null; UI.app.tab = 'room'; UI.app.stack = []; emit(); }
export function togglePref(k: 'cycleDone' | 'fixed') { S.prefs[k] = !S.prefs[k]; live.saveDevice(); emit(); }

/** Presentation-only control; never changes machine inventory or API behavior. */

// ---------- timers ----------
export async function startLoad(m: Machine, setting: Setting, durationMinutes?: number) {
  if (S.loads.some(l => l.machineId === m.id && !l.done)) { toast('A timer is already running for this machine.'); return; }
  if (m.live && (!Number.isInteger(durationMinutes) || durationMinutes! < 1 || durationMinutes! > 180)) { toast('Enter a timer duration from 1 to 180 minutes.'); return; }
  const extraMinutes = m.kind === 'dryer' ? setting.extra : 0;
  if (m.live && (!Number.isInteger(extraMinutes) || extraMinutes < 0 || durationMinutes! + extraMinutes > 240)) { toast('Choose valid extra minutes; the timer limit is 240 minutes.'); return; }
  let id = 'L' + now(), t = now();
  let endsAt = t + (BASE_MIN[m.kind] + (m.kind === 'dryer' ? setting.extra : setting.extra * 6)) * M;
  if (m.live) { id = crypto.randomUUID(); endsAt = t + (durationMinutes! + extraMinutes) * M; S.durations = { ...(S.durations || {}), [m.id]: durationMinutes! }; }
  const load: Load = { id, machineId: m.id, kind: m.kind, setting: { ...setting }, startedAt: t, endsAt, done: false, previousStatus: m.status, ping: S.prefs.cycleDone, ...(S.source === 'live' ? { scope: API_BASE } : {}) };
  S.loads.unshift(load);
  Object.assign(m, { ...(m.live ? {} : { status: 'inuse' }), mine: load.id, startedAt: t, endsAt, updatedAt: t });
  if (S.load) S.lastLoad = { ...S.load };
  const timer = { screen: 'timer' as const, loadId: load.id, k: Date.now() };
  // On the QR website the timer opens on top of the machine page, so Back returns to it.
  if (UI.surface === 'web') UI.web.stack.push(timer);
  else { UI.app.tab = 'loads'; UI.app.stack = [timer]; }
  UI.sheet = null; UI.pop = null;
  toast(`Timer started on ${mName(m)}`); persistState();
  // Once a student has said yes to alerts, every new timer gets one.
  if (m.live && S.pushTimers && P.pushState() === 'ready' && typeof Notification !== 'undefined' && Notification.permission === 'granted') void armPush(load, true);
}
export function addTime(load: Load, min = 9) {
  if (!Number.isInteger(min) || min < 1 || min > 30 || load.endsAt + min * M - load.startedAt > 240 * M) { toast('Timer limit is 240 minutes.'); return; }
  load.endsAt += min * M; load.setting.extra = (load.setting.extra || 0) + min; load.addedMin = (load.addedMin || 0) + min;
  const m = byId(load.machineId); if (m && m.mine === load.id) m.endsAt = load.endsAt;
  if (load.push) void armPush(load, true); // move the alert to the new end time

  toast(`Added ${min} min · done at ${new Date(load.endsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`); persistState();
}
export function togglePing(load: Load) { load.ping = !load.ping; emit(); }
export function cancelLoad(load: Load) {
  if (load.push) void P.unschedule(load.id).catch(() => {});
  S.loads = S.loads.filter(l => l !== load);
  const m = byId(load.machineId); if (m && m.mine === load.id) Object.assign(m, { ...(m.live ? {} : { status: m.status === 'inuse' ? load.previousStatus || 'free' : m.status }), mine: null, endsAt: null, updatedAt: now() });

  UI.sheet = null;
  if (UI.surface === 'web') UI.web.stack = UI.web.stack.filter(s => s.loadId !== load.id);
  else { UI.app.tab = 'loads'; UI.app.stack = []; }
  toast('Timer cancelled'); persistState();
}
/** `skipAhead` (the demo's Finish my loads) acts as if the timer ran out: the load keeps its planned length. */
export function finishLoad(load: Load, skipAhead = false) {
  // Finished early (e.g. "Finish my loads"): the alert would come late, so cancel it.
  if (load.push && load.endsAt > now() + 30e3) { load.push = false; void P.unschedule(load.id).catch(() => {}); }
  load.done = true; load.doneAt = now(); if (!skipAhead) load.endsAt = Math.min(load.endsAt, now());
  const m = byId(load.machineId); if (m && m.mine === load.id) Object.assign(m, { ...(m.live ? {} : { status: m.status === 'inuse' ? load.previousStatus || 'free' : m.status }), mine: null, endsAt: null, updatedAt: now() });
  // The QR website has no lock screen: say it on the page instead.
  if (load.ping) { if (m?.live) toast(`Your timer for ${mName(m)} has finished. Check the machine.`); else if (UI.surface === 'web') toast(`${m ? mName(m) : 'Your load'} is done`); else UI.lock = { loadId: load.id }; }
  persistState();
}
export function finishAll() { const run = S.loads.filter(l => !l.done); if (!run.length) { toast('No timers running. Start one first.'); return; } run.forEach(l => finishLoad(l, true)); emit(); }

/** Keep a finished timer for the My loads "This week" stats (lib/weekstats.ts). */
function record(load: Load, rating?: Rating) {
  if (!load.done) return; // cancelled or still running: not a finished load
  const endedAt = load.doneAt ?? Math.min(load.endsAt, now());
  S.history.unshift({ kind: load.kind, machineId: load.machineId, ...(rating ? { rating } : {}), minutes: Math.round((load.endsAt - load.startedAt) / M), at: now(), startedAt: load.startedAt, endedAt, addedMin: load.addedMin || 0, live: !!byId(load.machineId)?.live });
  if (S.history.length > 200) S.history.length = 200;
}

export function dismissTimer(load: Load, report = false) {
  record(load);
  S.loads = S.loads.filter(l => l.id !== load.id); UI.sheet = null;
  if (report) go('report', { id:load.machineId }); else emit();
  persistState();
}
export function chooseSuggestedSetting(m: Machine, setting: Setting) {
  if (m.live) { S.preset = { ...(S.preset || {}), [m.id]:setting }; back(); back(); }
  else startLoad(m, setting);
}

/** The floor-map demo never sends reports to AWS. */
export function submitDemo(m: Machine, outcome: 'worked_fine' | 'problem', values: string | string[]): string | null {
  if (m.live) return 'Use the connected reporting form for this machine.';
  try {
    const body = submission(outcome, values, m.kind);
    const id = 'demo-' + crypto.randomUUID();
    const description = describeReport({ ...body, id, machineCode:m.id, createdAt:new Date().toISOString() });
    m.reports.unshift({ id, kind:outcome === 'problem' ? 'problem' : 'worked', text:description, at:now(), same:0, mine:true });
    emit(); return null;
  } catch (error) { return error instanceof Error ? error.message : 'Choose a valid option.'; }
}
export function undoDemo(m: Machine, id: string) {
  if (m.live) return;
  m.reports = m.reports.filter(r => r.id !== id || !r.mine); emit();
}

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
  record(load, value);
  S.loads = S.loads.filter(l => l !== load);
  UI.sheet = null;
  const thanks = good ? `Thanks! Added to ${mName(m)}’s reports` : `Thanks. Others will see this on ${mName(m)}`;
  if (m.live) {
    const result = RESULT[value];
    if (result) live.outcome(m, load.id, load.setting, result).then(err => toast(err || thanks));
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

/** Live dryers: "How dry?" kept on this device for the weekly stats only (nothing is sent). */
export function rateLocal(load: Load, value: Rating) {
  record(load, value);
  S.loads = S.loads.filter(l => l.id !== load.id); UI.sheet = null;
  toast('Saved to My loads'); persistState();
}

function toInbox(m: Machine, problem: string, details: string, setting?: string, status: AdminReport['status'] = 'New') {
  S.adminReports.unshift({ id: 'a' + now() + Math.random().toString(36).slice(2, 6), machineId: m.id, problem, details: details.trim(), at: now(), status, fromMe: true, setting });
}

/** Returns true when the report was saved. */
export async function sendReport(m: Machine, problem: string, details: string, setting: Setting): Promise<boolean> {
  const s = shortSetting(m.kind, setting);
  if (m.live) {
    const err = await live.report(m, problem, details, setting);
    if (err) { toast(err); return false; }
  } else {
    const broken = BROKEN.has(problem);
    m.reports.unshift(report(broken ? 'broken' : 'problem', broken || problem === 'Something else' ? problem : `${problem} · ${s}`));
    addIssue(m, problem);
  }
  toInbox(m, problem, details, s);
  remember(m);
  toast('Report sent. Staff and other students will see it.');
  return true;
}

/** "Same here" on someone else's report (or on the machine's current problem). */
export async function sameHere(m: Machine, r?: MachineReport) {
  if (r?.kind === 'worked') { toast('Use Worked fine to report your own experience.'); return; }
  if (r ? r.mineSame : m.sameMine) return;
  if (m.live) {
    const err = await live.confirm(m, 'same_here', r ? r.id : m.openReportId || null);
    if (err) { toast(err); return; }
    const again = r && m.reports.find(x => x.id === r.id);
    if (again) again.mineSame = true; else m.sameMine = true;
  } else {
    if (r) { r.same++; r.mineSame = true; }
    else { m.sameMine = true; const first = m.reports.find(x => x.kind !== 'worked'); if (first) first.same++; }
    if (m.issue) m.issue.count++;
  }
  remember(m);
  toast('Added your report'); emit();
}

/** The quick check on an unconfirmed machine. */
export async function confirmUnconf(m: Machine, broken: boolean) {
  UI.pop = null;
  if (m.live) {
    const err = await live.confirm(m, broken ? 'still_broken' : 'works_now', m.openReportId || null);
    if (err) { toast(err); return; }
    if (broken) remember(m);
    toast(broken ? `Thanks. Others will see ${mName(m)} is still broken` : `Thanks for checking ${mName(m)}`);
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

/** Saves the clothes-tips answers for "Same as last time". */
export function rememberLoadForm(f: import('./loadform').LoadForm) { S.lastLoadForm = { ...f, clothes: [...f.clothes], care: [...f.care] }; emit(); }

/** Remembers how many AI tips are left today, to show on the clothes form. */
export function rememberAiLeft(n: number | null | undefined) { if (typeof n !== 'number') return; S.aiLeft = { n, day: new Date(now()).toDateString() }; emit(); }
export const aiLeftToday = () => S.aiLeft && S.aiLeft.day === new Date(now()).toDateString() ? S.aiLeft.n : null;

// ---------- timer alerts when the page is closed (lib/push.ts) ----------
const pushLabel = (load: Load) => { const m = byId(load.machineId); return m ? `${mName(m)} · ${room(m.room).name}` : 'Your machine'; };
async function armPush(load: Load, quiet = false) {
  try {
    await P.schedule(load.id, load.endsAt, pushLabel(load));
    load.push = true; S.pushTimers = true;
    if (!quiet) toast(`We’ll alert you at ${new Date(load.endsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}, even if you close this page.`);
  } catch (e) {
    load.push = false;
    const why = e instanceof Error ? e.message : '';
    if (!quiet) toast(why === 'denied' ? 'Notifications are blocked for this site. Allow them in your browser settings to get alerts.' : why === 'default' ? 'Tap Allow when your browser asks, to get alerts.' : 'Couldn’t set up the alert. Keep this page open for the reminder.');
  }
  persistState(); emit();
}
export function togglePush(load: Load) {
  if (load.push) {
    load.push = false; S.pushTimers = false; persistState(); emit();
    void P.unschedule(load.id).catch(() => {});
    toast('Alert turned off. Keep this page open for the reminder.');
    return;
  }
  const state = P.pushState();
  if (state === 'install') { toast('On iPhone, tap Share → Add to Home Screen, then open Laundry from your Home Screen to get alerts.'); return; }
  if (state === 'unsupported') { toast('This browser can’t send alerts when the page is closed. Keep this page open for the reminder.'); return; }
  if (state === 'denied') { toast('Notifications are blocked for this site. Allow them in your browser settings to get alerts.'); return; }
  void armPush(load);
}

/** One switch on live timers: the in-page reminder, plus an alert when the page is closed where this
 *  browser supports it (lib/push.ts). Off turns both off. */
export function toggleAlerts(load: Load) {
  if (load.ping || load.push) {
    load.ping = false;
    if (load.push) { load.push = false; S.pushTimers = false; void P.unschedule(load.id).catch(() => {}); }
    persistState(); emit(); return;
  }
  load.ping = true; persistState(); emit();
  const state = P.pushState();
  if (state === 'ready') void armPush(load); // asks permission once, then says when we'll alert
  else if (state === 'install') toast('Reminder on. On iPhone, add Laundry to your Home Screen to get alerts when the page is closed.');
  else toast('Reminder on while this page is open.');
}
