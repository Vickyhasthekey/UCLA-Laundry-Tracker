// What staff do on the admin page when the app is connected to the API (docs/staff-api.md).
// Each action calls the staff API, then re-reads the room and the inbox so every screen shows the
// server's state. Returns an error message, or null when it worked.
import { S, emit } from '../store';
import * as Local from '../lib/actions';
import { ApiError } from '../lib/transport';
import { describeReport } from '../lib/reporting-api';
import { refreshRoom, syncLive } from '../lib/live';
import { staff, type BulkEdit, type BulkResult, type MachineEdit, type ReportAdminStatus, type StaffReport, type StaffStatus } from '../lib/staff';
import { FEED_DAYS, problemLabel, type Fact } from '../lib/insights';
import type { AdminReport, AdminStatus, Kind, Machine, Status } from '../types';

export const ADMIN_LABEL: Record<ReportAdminStatus, AdminStatus> = { new: 'New', needs_check: 'Needs a check', sent_to_wash: 'Sent to WASH', fixed: 'Fixed' };
const ADMIN_CODE = Object.fromEntries(Object.entries(ADMIN_LABEL).map(([k, v]) => [v, k])) as Record<AdminStatus, ReportAdminStatus>;
/** The admin page's status choices: "unknown" means no staff status, so student reports decide. */
export const TO_STAFF: Partial<Record<Status, StaffStatus | null>> = { unknown: null, free: 'working', review: 'under_review', out: 'out_of_order' };
export const staffChoice = (m: Machine): Status => m.staffStatus === 'working' ? 'free' : m.staffStatus === 'under_review' ? 'review' : m.staffStatus === 'out_of_order' ? 'out' : 'unknown';

const message = (e: unknown) => e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';
async function run(fn: () => Promise<unknown>, rooms: string[] = []): Promise<string | null> {
  try { await fn(); } catch (e) { return message(e); }
  await Promise.all([...new Set(rooms)].map(r => refreshRoom(r)));
  await loadInbox();
  return null;
}

function toAdmin(r: StaffReport): AdminReport {
  return { id: r.id, machineId: r.machineCode, problem: describeReport({ ...r, setting: r.setting || undefined }), details: '', at: Date.parse(r.createdAt) || 0, status: ADMIN_LABEL[r.adminStatus] || 'New' };
}

/** Every report from the last 30 days, for the Insights page; `at` is when it was last loaded. */
export const feed: { facts: Fact[]; at: number } = { facts: [], at: 0 };
export function toFact(r: StaffReport): Fact {
  const problem = r.outcome === 'problem';
  return { id: r.id, machineId: r.machineCode, roomId: r.roomId, at: Date.parse(r.createdAt) || 0, problem,
    labels: problem ? r.symptoms.map(problemLabel) : [], status: ADMIN_LABEL[r.adminStatus] || 'New', byStudent: r.resolvedBy === 'student', fixedAt: r.fixedAt ? Date.parse(r.fixedAt) || null : null };
}

/** One request feeds both pages: the inbox (problems; reports the student undid are left out) and Insights. */
export async function loadInbox(): Promise<string | null> {
  try {
    const { reports } = await staff.reports(FEED_DAYS);
    S.adminReports = reports.filter(r => r.outcome === 'problem' && r.resolvedBy !== 'student').map(toAdmin);
    feed.facts = reports.map(toFact); feed.at = Date.now();
    emit(); return null;
  } catch (e) { return message(e); }
}

export const setReportStatus = (r: AdminReport, status: AdminStatus) => run(() => staff.setReport(r.id, ADMIN_CODE[status]));

/** Staff status and the note students see. "unknown" hands the machine back to student reports. */
export function saveStatus(m: Machine, choice: Status, note: string, report?: AdminReport) {
  const staffStatus = TO_STAFF[choice] ?? null;
  return run(async () => {
    await staff.editMachine(m.id, { staffStatus, staffNote: staffStatus ? note.trim() || null : null });
    if (report && report.status === 'New') await staff.setReport(report.id, staffStatus === 'out_of_order' ? 'sent_to_wash' : 'needs_check');
  }, [m.room]);
}

/** Clears the machine's active reports and staff status; students see it as unknown until new reports. */
export const markFixed = (m: Machine) => run(() => staff.markFixed(m.id), [m.room]);

/** Marks the report as sent to WASH and shows the machine as out of order until it's fixed. */
export const sendToWash = (r: AdminReport, m: Machine) => run(async () => {
  await staff.setReport(r.id, 'sent_to_wash');
  if (m.staffStatus !== 'out_of_order') await staff.editMachine(m.id, { staffStatus: 'out_of_order', staffNote: 'Repair requested from WASH' });
}, [m.room]);

export const editMachine = (m: Machine, edit: MachineEdit) => run(() => staff.editMachine(m.id, edit), [m.room]);

/** New machine code: the room's code prefix plus the number, e.g. hs-45. */
export function newCode(roomId: string, num: number) {
  const sample = S.machines.find(x => x.room === roomId)?.id;
  const prefix = sample && /^[a-z0-9]+-\d+$/.test(sample) ? sample.split('-')[0] : roomId.replace(/[^a-z0-9]/g, '').slice(0, 4) || 'm';
  return `${prefix}-${num}`;
}
export const addMachine = (roomId: string, kind: Kind, num: number, loc: string) => run(() => staff.addMachine({
  roomId, code: newCode(roomId, num), type: kind, number: num, label: `${kind === 'dryer' ? 'Dryer' : 'Washer'} ${num}`, ...(loc ? { location: loc } : {}),
}), [roomId]);

// ---------- many at once ----------
const BATCH = 100; // the API's limit per request
/** Runs a bulk request in batches; returns "N updated" plus how many failed, or the error. */
async function inBatches<T>(items: T[], fn: (part: T[]) => Promise<BulkResult>, rooms: string[], noun: [string, string]) {
  let updated = 0, failed = 0;
  try {
    for (let i = 0; i < items.length; i += BATCH) { const r = await fn(items.slice(i, i + BATCH)); updated += r.updated; failed += r.failed; }
  } catch (e) { return { error: message(e), updated, failed }; }
  await Promise.all([...new Set(rooms)].map(r => refreshRoom(r)));
  await loadInbox();
  return { error: null, updated, failed, text: `${updated} ${updated === 1 ? noun[0] : noun[1]} updated${failed ? `, ${failed} couldn’t be changed` : ''}.` };
}
export const bulkEditMachines = (ms: Machine[], set: BulkEdit) =>
  inBatches(ms.map(m => m.id), codes => staff.bulkMachines({ codes, set }), ms.map(m => m.room), ['machine', 'machines']);
export const bulkFixMachines = (ms: Machine[]) =>
  inBatches(ms.map(m => m.id), codes => staff.bulkMachines({ codes, fixed: true }), ms.map(m => m.room), ['machine', 'machines']);
export const bulkSetReports = (rs: AdminReport[], status: AdminStatus) =>
  inBatches(rs.map(r => r.id), ids => staff.bulkReports(ids, ADMIN_CODE[status]), [], ['report', 'reports']);

/** Adds a room, reloads the room list and returns its id (or an error). */
export async function addRoom(hall: string, name: string): Promise<{ roomId?: string; error?: string }> {
  try {
    const room = await staff.addRoom(hall.trim(), name.trim() && name.trim() !== 'Laundry Room' ? name.trim() : undefined);
    await syncLive();
    return { roomId: room.roomId };
  } catch (e) { return { error: message(e) }; }
}

// Sample data (no API): the same bulk actions on this browser's copy.
export function sampleBulkStatus(ms: Machine[], choice: Status, note: string) { for (const m of ms) Local.setMachineStatus(m, choice, note); emit(); }
export function sampleBulkFixed(ms: Machine[]) { for (const m of ms) Local.markFixed(m); emit(); }
export function sampleBulkReports(rs: AdminReport[], status: AdminStatus) { for (const r of rs) r.status = status; emit(); }
