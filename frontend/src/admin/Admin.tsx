// Staff site: reports inbox, report detail with machine status, rooms and machines.
// Connected to the API (docs/staff-api.md): staff sign in with Amazon Cognito and every change is
// saved on the server. Without an API URL it runs on the sample data in this browser.
import { useEffect, useRef, useState } from 'react';
import { S, UI, emit, toast } from '../store';
import { Btn, Chip, I, IconBtn } from '../components/ui';
import { PlanShapes } from '../components/FloorMap';
import { planFor } from '../lib/floorplan';
import { ago, allRooms, byId, counts, kindName, mName, room, roomSub, sentence, tileCls } from '../lib/machines';
import { apiEnabled } from '../lib/transport';
import { finishSignIn, signIn, signOut, staffEmail, type RemoveReason, type Spot } from '../lib/staff';
import { openWash, washText, washToast } from '../lib/wash';
import * as A from '../lib/actions';
import * as L from './staffActions';
import { settings } from '../lib/settings';
import { Insights } from './Insights';
import type { AdminPage, AdminReport, AdminStatus, Kind, Machine, Status } from '../types';

/** True when this build talks to the API: real sign-in and data. */
const LIVE = apiEnabled;

const RSTAT: AdminStatus[] = ['New', 'Needs a check', 'Sent to WASH', 'Fixed'];
const RP: Record<AdminStatus, string> = { 'New': 'ink', 'Needs a check': 'dash', 'Sent to WASH': 'blue', 'Fixed': 'green', 'Removed': 'dash removed' };
const REASONS: [RemoveReason, string][] = [['spam', 'Spam or a joke'], ['duplicate', 'Duplicate'], ['mistake', 'Wrong machine or a mistake'], ['abusive', 'Abusive'], ['other', 'Other']];
const reasonText = (r?: string | null) => REASONS.find(([k]) => k === r)?.[1] || 'Other';
const MP: Record<Status, [string, string]> = { free: ['green', 'Working'], working: ['green', 'Reported working'], unknown: ['dash', 'Unknown'], inuse: ['green', 'Working · in use'], caution: ['yellow', 'Caution'], review: ['yellow', 'Under review'], out: ['coral', 'Out of order'], unconfirmed: ['dash', 'Unconfirmed'] };
const SOPTS: [Status, string][] = LIVE
  ? [['unknown', 'Use student reports'], ['free', 'Working'], ['review', 'Under review'], ['out', 'Out of order']]
  : [['free', 'Working'], ['caution', 'Caution'], ['review', 'Under review'], ['out', 'Out of order']];
const SPILL: Partial<Record<Status, string>> = { unknown: 'dash', free: 'green', caution: 'yellow', review: 'yellow', out: 'coral' };

const RPill = ({ s }: { s: AdminStatus }) => <span className={'pill ' + RP[s]}>{s}</span>;
const MPill = ({ m }: { m: Machine }) => { const [c, l] = MP[m.status]; return <span className={'pill ' + c}>{l}</span>; };
const Thumb = ({ m, big }: { m: Machine; big?: boolean }) => <span className={'mthumb t-' + tileCls(m) + (big ? ' big' : '')}>{m.num}</span>;
/** Checkbox selection kept in UI state, so dialogs can clear it after a bulk change. */
const pick = (key: 'msel' | 'rsel', id: string) => { const cur = UI.admin[key] || []; UI.admin[key] = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]; emit(); };
const pickAll = (key: 'msel' | 'rsel', ids: string[], on: boolean) => { const cur = UI.admin[key] || []; UI.admin[key] = on ? [...new Set([...cur, ...ids])] : cur.filter(x => !ids.includes(x)); emit(); };
const showBulk = (mode: 'status' | 'cycle' | 'fixed', ids: string[]) => { UI.modal = { type: 'bulk', mode, ids }; emit(); };
const clearSel = (key: 'msel' | 'rsel') => { UI.admin[key] = []; emit(); };
function SelectAll({ ids, sel, k, noun }: { ids: string[]; sel: string[]; k: 'msel' | 'rsel'; noun: string }) {
  const on = ids.length > 0 && ids.every(id => sel.includes(id)), some = !on && ids.some(id => sel.includes(id));
  return <input type="checkbox" className="selbox" aria-label={`Select all ${ids.length} ${noun} in this view`} checked={on} ref={el => { if (el) el.indeterminate = some; }} onChange={() => pickAll(k, ids, !on)} />;
}
const editModal = (id: string) => { UI.modal = { type: 'edit', id }; emit(); };
const nav = (page: AdminPage, extra: Partial<typeof UI.admin> = {}) => { Object.assign(UI.admin, { page }, extra); UI.modal = null; emit(); };
/** Staff edit one of four statuses; in use counts as working, unconfirmed as under review. */
const editable = (m: Machine): Status => LIVE ? L.staffChoice(m) : ['free', 'inuse'].includes(m.status) ? 'free' : m.status === 'unconfirmed' ? 'review' : m.status;
/** Runs a staff action; shows its error, or the success message. */
async function act(p: Promise<string | null>, ok: string) { const err = await p; toast(err || ok); return !err; }

function StatusRadios({ st, setSt }: { st: Status; setSt: (s: Status) => void }) {
  return (
    <div className="stack8" role="radiogroup" aria-label="Machine status">
      {SOPTS.map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={st === k ? 'true' : 'false'} className={'sopt' + (st === k ? ' sel' : '')} onClick={() => setSt(k)}><span className="radio" /><span className={'pill ' + SPILL[k]}>{l}</span></button>)}
    </div>
  );
}

/** Admin-styled loading card: startup, finishing a sign-in, or a connection error with Retry. */
export function AdminBoot({ text, error, onRetry }: { text: string; error?: string; onRetry?: () => void }) {
  return (
    <div className="signin"><div className="card">
      <span className="app-i big">{I('washer', 22)}</span>
      <h1 className="title-a">Laundry admin</h1><p className="muted m0">UCLA Housing staff</p>
      {error ? <>
        <p className="err m0" role="alert">{error}</p>
        {onRetry ? <Btn full onClick={onRetry}>Try again</Btn> : null}
      </> : <p className="aboot m0" role="status"><span className="aspin" aria-hidden="true" />{text}</p>}
    </div></div>
  );
}

function SignIn({ error }: { error?: string }) {
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { await signIn(); } catch { setBusy(false); toast('Couldn’t reach the sign-in page. Please try again.'); } };
  return (
    <div className="signin"><div className="card">
      <span className="app-i big">{I('washer', 22)}</span>
      <h1 className="title-a">Laundry admin</h1><p className="muted m0">UCLA Housing staff</p>
      {LIVE ? <>
        <Btn full disabled={busy} onClick={go}>{busy ? 'Opening sign-in…' : 'Sign in'}</Btn>
        {error ? <p className="err m0" role="alert">{error}</p> : null}
        <p className="sm muted m0">Staff accounts only. Ask the project admins for one.</p>
      </> : <>
        <Btn full onClick={() => { S.admin.signedIn = true; emit(); }}>Sign in with UCLA Logon</Btn>
        <p className="sm muted m0">Housing staff only. This prototype skips the real sign-in and opens a demo staff account.</p>
      </>}
    </div></div>
  );
}

function SkeletonRows() {
  return (
    <div className="skel-list" role="status">
      <span className="sr-only">Loading reports…</span>
      {[0, 1, 2, 3, 4].map(i => <div key={i} className="skel-row" aria-hidden="true"><span className="skel sq" /><span className="skel-lines"><span className="skel" style={{ width: `${62 - i * 7}%` }} /><span className="skel sm" style={{ width: `${38 + (i % 2) * 14}%` }} /></span><span className="skel pillsk" /></div>)}
    </div>
  );
}

const OPEN: AdminStatus[] = ['New', 'Needs a check'];
const TABS = ['Open', ...RSTAT, 'Removed', 'Archived', 'All'];
/** Archived reports (older than the archive window) only show in the Archived tab. */
const inTab = (r: AdminReport, tab: string) => tab === 'Archived' ? !!r.archived && r.status !== 'Removed'
  : r.archived ? false : tab === 'All' ? r.status !== 'Removed' : tab === 'Open' ? OPEN.includes(r.status) : r.status === tab;
const showRemove = (ids: string[]) => { UI.modal = { type: 'remove', ids }; emit(); };
/** The inbox as filtered now (tab and room), newest first. The report page steps through this list. */
function inboxList() {
  const tab = UI.admin.tab, rid = UI.admin.inboxRoom || 'all';
  return S.adminReports.filter(r => inTab(r, tab) && (rid === 'all' || byId(r.machineId)?.room === rid)).sort((a, b) => b.at - a.at);
}

function Inbox({ loading, refresh }: { loading?: boolean; refresh?: () => Promise<void> }) {
  const tab = UI.admin.tab, rid = UI.admin.inboxRoom || 'all';
  const all = S.adminReports.filter(r => rid === 'all' || byId(r.machineId)?.room === rid), list = inboxList();
  const openFor = (id: string) => S.adminReports.filter(x => x.machineId === id && OPEN.includes(x.status)).length;
  const [busy, setBusy] = useState(false), [working, setWorking] = useState(false);
  const reload = async () => { if (!refresh) return; setBusy(true); await refresh(); setBusy(false); };
  const sel = (UI.admin.rsel || []).filter(id => S.adminReports.some(r => r.id === id)), chosen = S.adminReports.filter(r => sel.includes(r.id));
  const shown = list.filter(r => byId(r.machineId)).map(r => r.id);
  const bulk = async (status: AdminStatus) => {
    if (!LIVE) { L.sampleBulkReports(chosen, status); toast(`${chosen.length} reports moved to ${status}.`); clearSel('rsel'); return; }
    setWorking(true); const res = await L.bulkSetReports(chosen, status); setWorking(false);
    toast(res.error || res.text || ''); if (!res.error) clearSel('rsel');
  };
  const restoreAll = async () => {
    if (!LIVE) { L.sampleRemove(chosen, null); toast(`${chosen.length} reports restored.`); clearSel('rsel'); return; }
    setWorking(true); const res = await L.restoreReports(chosen); setWorking(false);
    toast(res.error || res.text || ''); if (!res.error) clearSel('rsel');
  };
  const fixAll = async () => {
    const ms = [...new Set(chosen.map(r => r.machineId))].map(id => byId(id)).filter((m): m is Machine => !!m);
    if (!LIVE) { L.sampleBulkFixed(ms); toast(`${ms.length} machines marked fixed.`); clearSel('rsel'); return; }
    setWorking(true); const res = await L.bulkFixMachines(ms); setWorking(false);
    toast(res.error || `${res.updated} ${res.updated === 1 ? 'machine' : 'machines'} marked fixed; their reports are cleared.`); if (!res.error) clearSel('rsel');
  };
  return (
    <>
      <header className="ahead row-sb"><h1>Reports</h1>
        {refresh ? <span className="row8"><span className="sm muted" aria-live="polite">{busy ? 'Updating…' : L.feed.at ? `Updated ${ago(L.feed.at)}` : ''}</span><button type="button" className={'rbtn light' + (busy ? ' busy' : '')} aria-label="Refresh reports" title="Refresh reports" disabled={busy} onClick={reload}>{I('refresh', 18)}</button></span> : null}
      </header>
      <div className="ins-filters">
        <div className="chips">{TABS.map(t => <Chip key={t} sel={tab === t} count={loading ? undefined : all.filter(r => inTab(r, t)).length} onClick={() => { UI.admin.tab = t; emit(); }}>{t}</Chip>)}</div>
        <label className="ins-select"><span className="sr">Room</span><select value={rid} onChange={e => { UI.admin.inboxRoom = e.target.value; emit(); }}><option value="all">All rooms</option>{allRooms().map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      </div>
      {sel.length ? <div className="bulkbar" role="toolbar" aria-label="Selected reports"><b>{sel.length} selected</b>
        {tab === 'Removed' ? <Btn small disabled={working} onClick={restoreAll}>Restore</Btn> : <>
          {RSTAT.map(st => <Btn key={st} kind="grey" small disabled={working} onClick={() => bulk(st)}>{st}</Btn>)}
          <Btn small disabled={working} onClick={fixAll}>Mark their machines fixed</Btn>
          <Btn kind="grey" small disabled={working} onClick={() => showRemove(sel)}>Remove…</Btn></>}
        <button type="button" className="link" onClick={() => clearSel('rsel')}>Clear</button></div> : null}
      <div className="card table">{loading && !S.adminReports.length ? <SkeletonRows /> : list.length ? (
        <table className="atable stack">
          <thead><tr><th className="selc"><SelectAll ids={shown} sel={sel} k="rsel" noun="reports" /></th><th>Machine</th><th>Room</th><th>Problem</th><th>Reported</th><th>Status</th></tr></thead>
          <tbody>{list.map(r => {
            const m = byId(r.machineId); if (!m) return null;
            const open = () => nav('report', { reportId: r.id }), more = OPEN.includes(r.status) ? openFor(m.id) - 1 : 0;
            return (
              <tr key={r.id} className={'click' + (sel.includes(r.id) ? ' picked' : '')} tabIndex={0} onClick={open} onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) open(); }}>
                <td className="selc" onClick={e => e.stopPropagation()}><input type="checkbox" className="selbox" aria-label={`Select ${mName(m)} report`} checked={sel.includes(r.id)} onChange={() => pick('rsel', r.id)} /></td>
                <td data-l="Machine"><span className="mcell"><Thumb m={m} />{mName(m)}</span></td><td data-l="Room">{room(m.room).name}</td>
                <td data-l="Problem">{r.problem}{r.fromMe ? <em className="you"> · sent from the app</em> : null}{more > 0 ? <em className="sm muted"> · {more} more open on this machine</em> : null}</td><td data-l="Reported" className="nowrap">{ago(r.at)}</td><td data-l="Status"><RPill s={r.status} /></td>
              </tr>
            );
          })}</tbody>
        </table>) : <p className="empty-a">{tab === 'Open' ? 'Nothing open. Every report has been handled.' : 'No reports here.'}</p>}
      </div>
    </>
  );
}

function ReportDetail({ id }: { id: string }) {
  const r = S.adminReports.find(x => x.id === id), m = r && byId(r.machineId);
  const [st, setSt] = useState<Status>(m ? editable(m) : 'free');
  const [note, setNote] = useState(m && m.note && m.note !== 'Staff are checking' ? m.note : '');
  if (!r || !m) return <p>Report not found.</p>;
  const others = S.adminReports.filter(x => x.machineId === m.id && x.id !== r.id).sort((a, b) => b.at - a.at);
  const seq = inboxList(), at = seq.findIndex(x => x.id === r.id);
  const step = (d: number) => { const x = seq[at + d]; if (x) nav('report', { reportId: x.id }); };
  const [pl, pr] = st === 'unknown' ? ['From student reports.', 'Students see what reports say.'] : st === 'free' ? ['Working.', 'Students see it as free to use.'] : sentence({ ...m, status: st, note: note.trim() || (st === 'review' ? 'Staff are checking' : ''), ...(LIVE ? { staffStatus: L.TO_STAFF[st] ?? null } : {}) });
  const sent = r.status === 'Sent to WASH' || r.status === 'Fixed';
  const wash = async () => {
    if (!LIVE) { A.sendToWash(r); setSt('out'); toast('Marked as sent to WASH. Nothing is emailed from this prototype.'); return; }
    if (m.verified) { const res = await openWash(washText(m, r.problem)); if (!res.opened) { toast(washToast(res, true)); return; } }
    if (await act(L.sendToWash(r, m), m.verified ? 'WASH’s form is open with the details copied. Marked as sent to WASH.' : 'Marked as sent to WASH. Verify this machine to fill in WASH’s form.')) setSt('out');
  };
  const fixed = async () => {
    if (!LIVE) { A.markFixed(m); setSt('free'); setNote(''); toast(`${mName(m)} marked fixed. Students who reported it get an alert.`); return; }
    if (await act(L.markFixed(m), `${mName(m)} marked fixed. Its reports are cleared.`)) { setSt('unknown'); setNote(''); }
  };
  const restoreOne = () => LIVE ? act(L.restoreReports([r]).then(x => x.error), 'Report restored. It counts again.') : (L.sampleRemove([r], null), toast('Report restored.'));
  const save = () => LIVE ? act(L.saveStatus(m, st, note, r), 'Status saved. Students see it now.') : (A.setMachineStatus(m, st, note.trim()), toast('Status saved. Students see it now.'));
  return (
    <>
      <div className="row-sb rd-top">
        <button type="button" className="link back" onClick={() => nav('inbox')}>{I('chevron-left', 16)}Reports</button>
        {at >= 0 && seq.length > 1 ? <span className="row8"><span className="sm muted">{at + 1} of {seq.length} · {UI.admin.tab}</span>
          <span className={at > 0 ? '' : 'off'}><IconBtn icon="chevron-left" size={36} label="Previous report" onClick={() => step(-1)} /></span>
          <span className={at < seq.length - 1 ? '' : 'off'}><IconBtn icon="chevron-right" size={36} label="Next report" onClick={() => step(1)} /></span></span> : null}
      </div>
      <header className="ahead row"><Thumb m={m} big /><h1>{mName(m)} <span className="muted">· {room(m.room).name}</span></h1><MPill m={m} /></header>
      <div className="agrid">
        <div className="acol">
          <div className="card"><div className="row8"><RPill s={r.status} /><span className="sm muted">Student report</span></div>
            <h2>{r.problem}</h2><p className="sm muted m0">Reported {ago(r.at)}{r.setting ? ' · ' + r.setting : ''}</p>
            {r.details ? <blockquote>“{r.details}”</blockquote> : null}
            {r.status === 'Removed' ? <div className="removed-note"><b>Removed · {reasonText(r.removedReason)}</b><span className="sm">Students don’t see it and it doesn’t count toward the status.</span>
              <Btn kind="grey" small onClick={restoreOne}>Restore report</Btn></div>
              : <button type="button" className="link danger mt12" onClick={() => showRemove([r.id])}>Remove this report…</button>}
            {others.length ? <div className="mt12"><p className="sm m0">Other reports for this machine <b className="cnt">{others.length}</b></p>
              <ul className="others">{others.slice(0, 5).map(x => <li key={x.id}><button type="button" className="link" onClick={() => nav('report', { reportId: x.id })}>{x.problem}</button><span className="sm muted"> · {ago(x.at)}</span> <RPill s={x.status} /></li>)}</ul>
            </div> : <p className="sm muted m0 mt12">No other reports for this machine.</p>}
          </div>
          <div className="card"><p className="sm muted m0">What students see</p><div className={'preview t-' + tileCls({ status: st })}><b>{pl}</b><span>{pr}</span></div></div>
          <div className="card"><p className="sm muted m0">Repairs (WASH)</p>
            <div className="row-sb mt8"><span className="col"><b>{sent ? 'Marked as sent to WASH' : 'Not sent yet'}</b><em className="sm muted">{LIVE ? 'Opens WASH’s service form with this machine’s details copied. ' : ''}WASH fixes the machine. Students see “Out of order” until you mark it fixed.</em></span>
              <Btn kind="grey" icon="arrow-up-right" disabled={sent} onClick={wash}>{sent ? 'Sent to WASH' : 'Send to WASH'}</Btn>
            </div>
          </div>
        </div>
        <div className="acol"><div className="card">
          <h3>Machine status</h3>
          <StatusRadios st={st} setSt={setSt} />
          <label className="lbl-a" htmlFor="note">Note students will see</label>
          <input id="note" className="inp" value={note} maxLength={LIVE ? 140 : 60} placeholder="e.g. Technician coming Thursday" onChange={e => setNote(e.target.value)} />
          <div className="stack8">
            <Btn full onClick={fixed}>{LIVE ? 'Mark fixed · clear reports' : 'Mark fixed · notify reporters'}</Btn>
            <Btn kind="grey" full onClick={save}>Save status</Btn>
          </div>
        </div></div>
      </div>
    </>
  );
}

function RoomsAdmin() {
  const rid = UI.admin.room, R = room(rid); const [q, setQ] = useState('');
  const all = S.machines.filter(m => m.room === rid).sort((a, b) => a.kind === b.kind ? a.num - b.num : a.kind === 'washer' ? -1 : 1);
  const mf = UI.admin.mfilter || 'All', unchecked = (m: Machine) => !!m.live && !m.verified;
  const MF: [string, (m: Machine) => boolean][] = [['All', () => true], ['Needs attention', m => ['out', 'review', 'caution', 'unconfirmed'].includes(m.status) || !!m.staffStatus && m.staffStatus !== 'working'], ...(R.live ? [['Not checked', unchecked] as [string, (m: Machine) => boolean]] : []), ['Washers', m => m.kind === 'washer'], ['Dryers', m => m.kind === 'dryer']];
  const pass = (MF.find(([k]) => k === mf) || MF[0])[1];
  const list = all.filter(m => pass(m) && (mName(m).toLowerCase().includes(q.trim().toLowerCase()) || String(m.num) === q.trim()));
  const checked = all.filter(m => m.verified).length;
  const msel = (UI.admin.msel || []).filter(id => all.some(m => m.id === id)), [working, setWorking] = useState(false);
  const openBulk = (mode: 'status' | 'cycle' | 'fixed') => showBulk(mode, msel);
  const markChecked = async (verified: boolean) => {
    setWorking(true); const res = await L.bulkEditMachines(all.filter(m => msel.includes(m.id)), { verified }); setWorking(false);
    toast(res.error || res.text || ''); if (!res.error) clearSel('msel');
  };
  const per = 25, pages = Math.max(1, Math.ceil(list.length / per)), pg = Math.min(UI.admin.pageNo, pages - 1), slice = list.slice(pg * per, pg * per + per);
  const n = (s: Status) => all.filter(m => m.status === s).length;
  const sum = ([['out', 'out of order', 'coral'], ['review', 'under review', 'yellow'], ['caution', 'caution', 'yellow'], ['unconfirmed', 'unconfirmed', 'dash']] as [Status, string, string][]).filter(([s]) => n(s));
  return (
    <>
      <header className="ahead row-sb"><h1>Rooms and machines</h1>
        <div className="row8 wrap"><Btn kind="grey" icon="qr" onClick={() => { UI.modal = { type: 'qr' }; emit(); }}>Print QR codes</Btn><Btn icon="plus" onClick={() => { UI.modal = { type: 'add' }; emit(); }}>Add machine</Btn></div>
      </header>
      <div className="rgrid">
        <div className="roomlist" role="tablist" aria-label="Rooms">{allRooms().map(r => (
          <button type="button" key={r.id} role="tab" aria-selected={r.id === rid ? 'true' : 'false'} className={r.id === rid ? 'on' : ''} onClick={() => { UI.admin.room = r.id; UI.admin.pageNo = 0; UI.admin.mfilter = 'All'; UI.admin.msel = []; setQ(''); emit(); }}>
            <b>{r.name}</b><em>{counts(r.id, 'washer').total + counts(r.id, 'dryer').total} machines{r.live ? ' · live' : ''}</em>
          </button>))}
          {LIVE ? <button type="button" className="roomadd" onClick={() => { UI.modal = { type: 'addRoom' }; emit(); }}>{I('plus', 16)}<span>Add room</span></button> : null}
        </div>
        <div className="card table">
          <div className="rt-h"><span className="col"><b>{R.name}</b><em className="sm muted">{roomSub(R, ' working')}</em></span>
            <div className="row8 wrap">{sum.length ? sum.map(([s, l, c]) => <span key={s} className={'pill ' + c}>{n(s)} {l}</span>) : <span className="pill green">All working</span>}</div>
          </div>
          {msel.length ? <div className="bulkbar inset" role="toolbar" aria-label="Selected machines"><b>{msel.length} selected</b>
            <Btn kind="grey" small onClick={() => openBulk('status')}>Set status</Btn>
            {LIVE ? <><Btn kind="grey" small disabled={working} onClick={() => markChecked(true)}>Mark checked</Btn><Btn kind="grey" small onClick={() => openBulk('cycle')}>Cycle time</Btn></> : null}
            <Btn small onClick={() => openBulk('fixed')}>Mark fixed</Btn>
            <button type="button" className="link" onClick={() => clearSel('msel')}>Clear</button></div> : null}
          {R.live ? <div className="checked"><span className="meter" role="img" aria-label={`${checked} of ${all.length} machines checked in the room`}><i style={{ width: `${all.length ? (checked / all.length) * 100 : 0}%` }} /></span><span className="sm"><b>{checked} of {all.length}</b> checked in the room{checked < all.length ? <> · <button type="button" className="link" onClick={() => { const m = all.find(unchecked); if (m) editModal(m.id); }}>Check the next one</button></> : null}</span></div> : null}
          <div className="chips">{MF.map(([k, f]) => <Chip key={k} sel={mf === k} count={all.filter(f).length} onClick={() => { UI.admin.mfilter = k; UI.admin.pageNo = 0; emit(); }}>{k}</Chip>)}</div>
          <label className="search light">{I('search', 18)}<input value={q} onChange={e => { setQ(e.target.value); UI.admin.pageNo = 0; }} placeholder="Find a machine" aria-label="Find a machine" /></label>
          <table className="atable stack">
            <thead><tr><th className="selc"><SelectAll ids={list.map(m => m.id)} sel={msel} k="msel" noun="machines" /></th><th>Machine</th><th>Type</th><th>Last updated</th><th>Status</th><th><span className="sr">Edit</span></th></tr></thead>
            <tbody>{slice.map(m => (
              <tr key={m.id} className={msel.includes(m.id) ? 'picked' : ''}><td className="selc"><input type="checkbox" className="selbox" aria-label={`Select ${mName(m)}`} checked={msel.includes(m.id)} onChange={() => pick('msel', m.id)} /></td><td data-l="Machine"><span className="mcell"><Thumb m={m} />{mName(m)}{m.live && !m.verified ? <em className="sm muted"> · not checked</em> : null}</span></td><td data-l="Type">{kindName(m.kind)}</td><td data-l="Last updated" className="nowrap">{ago(m.updatedAt)}</td><td data-l="Status"><MPill m={m} /></td>
                <td data-l="" className="r"><button type="button" className="link" onClick={() => { UI.modal = { type: 'edit', id: m.id }; emit(); }}>Edit</button></td></tr>))}
            </tbody>
          </table>
          {!list.length ? <p className="empty-a">{q.trim() ? `No machine matches “${q}”.` : mf === 'Not checked' ? 'Every machine here is checked.' : 'No machines here.'}</p> : null}
          <div className="pager"><span className="sm muted">Showing {slice.length} of {list.length} machines</span>
            <div className="row8"><Btn kind="grey" small disabled={pg === 0} onClick={() => { UI.admin.pageNo = pg - 1; emit(); }}>Previous</Btn><Btn kind="grey" small disabled={pg >= pages - 1} onClick={() => { UI.admin.pageNo = pg + 1; emit(); }}>Next</Btn></div>
          </div>
        </div>
      </div>
    </>
  );
}

/** Click the floor plan to place the machine. */
function SpotPicker({ m, spot, setSpot }: { m: Machine; spot: Spot | null; setSpot: (s: Spot | null) => void }) {
  const ref = useRef<SVGSVGElement>(null), p = planFor(m.room);
  if (!p) return <p className="sm muted m0">This room has no floor plan yet.</p>;
  const { plan } = p, others = S.machines.filter(x => x.room === m.room && x.id !== m.id && x.spot);
  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = ref.current, ctm = svg?.getScreenCTM(); if (!svg || !ctm) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    setSpot({ x: Math.max(0, Math.min(plan.width - 32, Math.round(pt.x - 16))), y: Math.max(0, Math.min(plan.height - 20, Math.round(pt.y - 10))) });
  };
  return <>
    <svg ref={ref} className="floormap picker" viewBox={`0 0 ${plan.width} ${plan.height}`} onClick={pick} role="img" aria-label="Floor plan: click where the machine is">
      <PlanShapes plan={plan} />
      {others.map(x => <g key={x.id}><rect x={x.spot!.x} y={x.spot!.y} width="32" height="20" rx="6" fill="rgba(17,17,17,.12)" /><text x={x.spot!.x + 16} y={x.spot!.y + 14} textAnchor="middle" className="mn">{x.num}</text></g>)}
      {spot ? <g><rect x={spot.x - 3} y={spot.y - 3} width="38" height="26" rx="8" fill="none" stroke="var(--ub, #2774AE)" strokeWidth="2.5" /><rect x={spot.x} y={spot.y} width="32" height="20" rx="6" fill="var(--ub, #2774AE)" /><text x={spot.x + 16} y={spot.y + 14} textAnchor="middle" className="mn w">{m.num}</text></g> : null}
    </svg>
    <div className="row8"><span className="sm muted">{spot ? `Placed at ${spot.x}, ${spot.y}. Click to move it.` : 'Not on the map. Click where it is.'}</span>{spot ? <button type="button" className="link" onClick={() => setSpot(null)}>Remove from map</button> : null}</div>
  </>;
}

function LiveEditModal({ m }: { m: Machine }) {
  const [st, setSt] = useState<Status>(editable(m)), [note, setNote] = useState(m.staffStatus ? m.note || '' : '');
  const [kind, setKind] = useState<Kind>(m.kind), [num, setNum] = useState(String(m.num));
  const [loc, setLoc] = useState(m.loc.startsWith('Spot in the room') ? '' : m.loc), [stack, setStack] = useState(m.stack || '');
  const [cycle, setCycle] = useState(m.cycleMin ? String(m.cycleMin) : ''), [washId, setWashId] = useState(m.washId || ''), [verified, setVerified] = useState(!!m.verified), [spot, setSpot] = useState<Spot | null>(m.spot || null);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  // The next machine in this room nobody has checked yet, in number order after this one.
  const roomMs = S.machines.filter(x => x.room === m.room).sort((a, b) => a.num - b.num);
  const i0 = roomMs.findIndex(x => x.id === m.id), nextUnchecked = [...roomMs.slice(i0 + 1), ...roomMs.slice(0, i0)].find(x => !x.verified);
  const save = async (andNext = false) => {
    const n = parseInt(num, 10); if (!n || n < 1 || n > 999) { setErr('Enter a machine number from 1 to 999.'); return; }
    if (washId && !/^[A-Za-z0-9]{1,12}$/.test(washId.trim())) { setErr('The WASH ID is letters and digits only, as printed on the sticker.'); return; }
    const cyc = cycle.trim() ? Number(cycle) : null;
    if (cyc !== null && (!Number.isInteger(cyc) || cyc < 1 || cyc > 180)) { setErr('Enter the cycle time as whole minutes from 1 to 180, or leave it empty.'); return; }
    const staffStatus = L.TO_STAFF[st] ?? null;
    setBusy(true); setErr('');
    const res = await L.editMachine(m, { type: kind, number: n, label: `${kindName(kind)} ${n}`, location: loc.trim() || null, stack: stack.trim() || null,
      washId: washId.trim().toUpperCase() || null, cycleMinutes: cyc, verified, spot, staffStatus, staffNote: staffStatus ? note.trim() || null : null });
    setBusy(false);
    if (res) { setErr(res); return; }
    UI.modal = andNext && nextUnchecked ? { type: 'edit', id: nextUnchecked.id } : null; toast(`${kindName(kind)} ${n} saved. Students see it now.`);
  };
  return (
    <>
      <h2 className="m0">{mName(m)} · {room(m.room).name}</h2><p className="sm muted m0">Code {m.code} · QR link /m/{m.code}</p>
      <h3 className="h3-a">In the room</h3>
      <div className="chips">{(['washer', 'dryer'] as const).map(k => <Chip key={k} sel={kind === k} onClick={() => setKind(k)}>{kindName(k)}</Chip>)}</div>
      <label className="lbl-a" htmlFor="enum">Number on the machine</label><input id="enum" className="inp" inputMode="numeric" value={num} onChange={e => setNum(e.target.value)} />
      <label className="lbl-a" htmlFor="eloc">Where it is</label><input id="eloc" className="inp" value={loc} maxLength={80} placeholder="e.g. Aisle 2 · left side" onChange={e => setLoc(e.target.value)} />
      <label className="lbl-a" htmlFor="estack">Stack (optional)</label><input id="estack" className="inp" value={stack} maxLength={80} placeholder="e.g. Stack 13/14 · top" onChange={e => setStack(e.target.value)} />
      <label className="lbl-a" htmlFor="ewash">WASH machine ID (on its sticker)</label><input id="ewash" className="inp" value={washId} maxLength={12} placeholder="e.g. IKW644" onChange={e => setWashId(e.target.value)} />
      <label className="lbl-a" htmlFor="ecycle">Normal cycle time (minutes)</label><input id="ecycle" className="inp" inputMode="numeric" value={cycle} maxLength={3} placeholder={m.kind === 'dryer' ? 'e.g. 45' : 'e.g. 31'} onChange={e => setCycle(e.target.value.replace(/\D/g, ''))} />
      <p className="sm muted m0">Shown on the machine at the start of a normal cycle. Students’ timers start at this time.</p>
      <p className="lbl-a">Position on the floor map</p>
      <SpotPicker m={{ ...m, num: parseInt(num, 10) || m.num }} spot={spot} setSpot={setSpot} />
      <label className="checkrow"><input type="checkbox" checked={verified} onChange={e => setVerified(e.target.checked)} /><span>I checked this in the room: number, type, position and WASH ID are right</span></label>
      <h3 className="h3-a">Recent reports</h3>
      <MachineReports m={m} />
      <h3 className="h3-a">Status students see</h3>
      <StatusRadios st={st} setSt={setSt} />
      {st !== 'unknown' ? <><label className="lbl-a" htmlFor="enote">Note students will see</label><input id="enote" className="inp" value={note} maxLength={140} placeholder="e.g. Technician coming Thursday" onChange={e => setNote(e.target.value)} /></> : null}
      {err ? <p className="err" role="alert">{err}</p> : null}
      <div className="row2"><Btn kind="grey" full onClick={() => { UI.modal = null; emit(); }}>Cancel</Btn><Btn full disabled={busy} onClick={() => save()}>{busy ? 'Saving…' : 'Save'}</Btn></div>
      {nextUnchecked ? <Btn kind="grey" full disabled={busy} onClick={() => save(true)}>{`Save and check ${mName(nextUnchecked)} next`}</Btn> : null}
    </>
  );
}

function EditModal({ m }: { m: Machine }) {
  return LIVE ? <LiveEditModal m={m} /> : <SampleEditModal m={m} />;
}

function SampleEditModal({ m }: { m: Machine }) {
  const [st, setSt] = useState<Status>(editable(m));
  const [note, setNote] = useState(m.note || '');
  return (
    <>
      <h2 className="m0">{mName(m)} · {room(m.room).name}</h2><p className="sm muted m0">{m.loc}{m.stack ? ' · ' + m.stack : ''}</p>
      <StatusRadios st={st} setSt={setSt} />
      <label className="lbl-a" htmlFor="enote">Note students will see</label><input id="enote" className="inp" value={note} maxLength={60} placeholder="e.g. Technician coming Thursday" onChange={e => setNote(e.target.value)} />
      <div className="row2"><Btn kind="grey" full onClick={() => { UI.modal = null; emit(); }}>Cancel</Btn><Btn full onClick={() => { A.setMachineStatus(m, st, note.trim()); UI.modal = null; toast(st === 'free' ? `${mName(m)} marked working` : 'Status saved. Students see it now.'); }}>Save</Btn></div>
    </>
  );
}

function AddModal() {
  const rid = UI.admin.room; const [kind, setKind] = useState<Kind>('washer'), [num, setNum] = useState(''), [loc, setLoc] = useState(''), [err, setErr] = useState('');
  const add = async () => {
    const n = parseInt(num, 10); if (!n || n < 1 || n > (LIVE ? 999 : 199)) { setErr(`Enter a machine number from 1 to ${LIVE ? 999 : 199}.`); return; }
    if (S.machines.some(x => x.room === rid && x.num === n)) { setErr(`Machine ${n} already exists in ${room(rid).name}.`); return; }
    if (LIVE) { const res = await L.addMachine(rid, kind, n, loc.trim()); if (res) { setErr(res); return; } }
    else if (!A.addMachine(rid, kind, n, loc.trim())) { setErr(`Machine ${n} already exists in ${room(rid).name}.`); return; }
    UI.modal = null; toast(`${kindName(kind)} ${n} added to ${room(rid).name}${LIVE ? '. Edit it to place it on the map.' : ''}`);
  };
  return (
    <>
      <h2 className="m0">Add a machine to {room(rid).name}</h2>
      <div className="chips">{(['washer', 'dryer'] as const).map(k => <Chip key={k} sel={kind === k} onClick={() => setKind(k)}>{kindName(k)}</Chip>)}</div>
      <label className="lbl-a" htmlFor="anum">Machine number</label><input id="anum" className="inp" inputMode="numeric" value={num} onChange={e => { setNum(e.target.value); setErr(''); }} placeholder="e.g. 45" />
      <label className="lbl-a" htmlFor="aloc">Where it is (optional)</label><input id="aloc" className="inp" value={loc} maxLength={40} onChange={e => setLoc(e.target.value)} placeholder="e.g. Aisle 3 · right wall" />
      {err ? <p className="err" role="alert">{err}</p> : null}
      <div className="row2"><Btn kind="grey" full onClick={() => { UI.modal = null; emit(); }}>Cancel</Btn><Btn full onClick={add}>Add machine</Btn></div>
    </>
  );
}

function QrModal() {
  return (
    <>
      <h2 className="m0">QR codes for laundry rooms</h2><p className="sm muted m0">Each room gets one sticker. Scanning it opens that room’s page (the QR website tab), no install needed.</p>
      <div className="stack8">{allRooms().map(r => <div className="qrrow" key={r.id}><span className="qrbox">{I('qr', 26)}</span><span className="col"><b>{r.name}</b><em className="sm muted">{location.host || 'your-site.com'}/{r.slug}</em></span></div>)}</div>
      <p className="sm muted m0">Printing is turned off in this preview.</p><Btn full onClick={() => { UI.modal = null; emit(); }}>Done</Btn>
    </>
  );
}

/** One change for every selected machine: status (+ note), cycle time, or mark fixed. */
function BulkModal({ ids, mode }: { ids: string[]; mode: 'status' | 'cycle' | 'fixed' }) {
  const ms = ids.map(id => byId(id)).filter((m): m is Machine => !!m);
  const [st, setSt] = useState<Status>(LIVE ? 'unknown' : 'free'), [note, setNote] = useState(''), [cycle, setCycle] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const n = ms.length, names = ms.slice(0, 4).map(mName).join(', ') + (n > 4 ? ` and ${n - 4} more` : '');
  const close = () => { UI.modal = null; emit(); };
  const done = (text: string) => { UI.admin.msel = []; UI.modal = null; toast(text); };
  const save = async () => {
    setErr('');
    if (mode === 'cycle') { const c = cycle.trim() ? Number(cycle) : null; if (c !== null && (!Number.isInteger(c) || c < 1 || c > 180)) { setErr('Enter whole minutes from 1 to 180, or leave it empty to clear.'); return; } }
    if (!LIVE) { if (mode === 'fixed') L.sampleBulkFixed(ms); else L.sampleBulkStatus(ms, st, note.trim()); done(`${n} machines updated.`); return; }
    setBusy(true);
    const staffStatus = L.TO_STAFF[st] ?? null;
    const res = mode === 'fixed' ? await L.bulkFixMachines(ms)
      : mode === 'cycle' ? await L.bulkEditMachines(ms, { cycleMinutes: cycle.trim() ? Number(cycle) : null })
      : await L.bulkEditMachines(ms, { staffStatus, staffNote: staffStatus ? note.trim() || null : null });
    setBusy(false);
    if (res.error) { setErr(res.error); return; }
    done(mode === 'fixed' ? `${res.updated} ${res.updated === 1 ? 'machine' : 'machines'} marked fixed; their reports are cleared.` : res.text || '');
  };
  return (
    <>
      <h2 className="m0">{mode === 'fixed' ? `Mark ${n} ${n === 1 ? 'machine' : 'machines'} fixed?` : mode === 'cycle' ? `Cycle time for ${n} machines` : `Status for ${n} machines`}</h2>
      <p className="sm muted m0">{names}</p>
      {mode === 'status' ? <><StatusRadios st={st} setSt={setSt} />
        {st !== 'unknown' ? <><label className="lbl-a" htmlFor="bnote">Note students will see</label><input id="bnote" className="inp" value={note} maxLength={140} placeholder="e.g. Room closed for cleaning until 3 pm" onChange={e => setNote(e.target.value)} /></> : null}</> : null}
      {mode === 'cycle' ? <><label className="lbl-a" htmlFor="bcycle">Normal cycle time (minutes)</label><input id="bcycle" className="inp" inputMode="numeric" maxLength={3} value={cycle} placeholder="Empty clears it" onChange={e => setCycle(e.target.value.replace(/\D/g, ''))} /></> : null}
      {mode === 'fixed' ? <p className="m0">Their open student reports are cleared and any staff status is removed. Students see them as unknown until new reports come in.</p> : null}
      {err ? <p className="err" role="alert">{err}</p> : null}
      <div className="row2"><Btn kind="grey" full onClick={close}>Cancel</Btn><Btn full disabled={busy} onClick={save}>{busy ? 'Saving…' : mode === 'fixed' ? 'Mark fixed' : 'Save'}</Btn></div>
    </>
  );
}

/** Remove reports (moderation) with a reason. */
function RemoveModal({ ids }: { ids: string[] }) {
  const rs = S.adminReports.filter(r => ids.includes(r.id)).concat(ids.filter(id => !S.adminReports.some(r => r.id === id)).map(id => {
    const f = L.feed.facts.find(x => x.id === id); return { id, machineId: f?.machineId || '', problem: '', details: '', at: f?.at || 0, status: 'New' as AdminStatus };
  }));
  const [reason, setReason] = useState<RemoveReason>('spam'), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const n = rs.length;
  const remove = async () => {
    if (!LIVE) { L.sampleRemove(rs, reason); UI.admin.rsel = []; UI.modal = null; toast(`${n} ${n === 1 ? 'report' : 'reports'} removed.`); return; }
    setBusy(true); const res = await L.removeReports(rs, reason); setBusy(false);
    if (res.error) { setErr(res.error); return; }
    UI.admin.rsel = []; UI.modal = null; toast(res.text || '');
  };
  return (
    <>
      <h2 className="m0">Remove {n === 1 ? 'this report' : `${n} reports`}?</h2>
      <p className="sm muted m0">Students won’t see {n === 1 ? 'it' : 'them'}, and {n === 1 ? 'it stops' : 'they stop'} counting toward the machine’s status. You can restore {n === 1 ? 'it' : 'them'} from the Removed tab.</p>
      <div className="stack8" role="radiogroup" aria-label="Reason">
        {REASONS.map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={reason === k ? 'true' : 'false'} className={'sopt' + (reason === k ? ' sel' : '')} onClick={() => setReason(k)}><span className="radio" /><span>{l}</span></button>)}
      </div>
      {err ? <p className="err" role="alert">{err}</p> : null}
      <div className="row2"><Btn kind="grey" full onClick={() => { UI.modal = null; emit(); }}>Cancel</Btn><Btn full disabled={busy} onClick={remove}>{busy ? 'Removing…' : 'Remove'}</Btn></div>
    </>
  );
}

/** Live edit: the machine's recent reports, each removable or restorable (moderation). */
function MachineReports({ m }: { m: Machine }) {
  const facts = L.feed.facts.filter(f => f.machineId === m.id && !f.byStudent).sort((a, b) => b.at - a.at).slice(0, 8);
  const [busy, setBusy] = useState('');
  if (!facts.length) return <p className="sm muted m0">No reports in the last 30 days.</p>;
  const restore = async (id: string) => { setBusy(id); const res = await L.restoreReports([{ id, machineId: m.id, problem: '', details: '', at: 0, status: 'Removed' }]); setBusy(''); toast(res.error || 'Report restored.'); };
  return (
    <ul className="mreports">{facts.map(f => (
      <li key={f.id} className={f.removed ? 'gone' : ''}>
        <span>{f.problem ? f.labels.join(' · ') || 'Problem' : `Worked fine${f.setting ? ' · ' + f.setting.replace('_', ' ').replace(/^./, c => c.toUpperCase()) : ''}`}<em className="sm muted"> · {ago(f.at)}{f.removed ? ` · removed (${reasonText(f.removedReason).toLowerCase()})` : ''}</em></span>
        {f.removed ? <button type="button" className="link" disabled={busy === f.id} onClick={() => restore(f.id)}>Restore</button>
          : <button type="button" className="link danger" onClick={() => showRemove([f.id])}>Remove</button>}
      </li>))}
    </ul>
  );
}

function AddRoomModal() {
  const [hall, setHall] = useState(''), [name, setName] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const add = async () => {
    if (!hall.trim()) { setErr('Enter the hall or building name.'); return; }
    setBusy(true); const res = await L.addRoom(hall, name); setBusy(false);
    if (res.error || !res.roomId) { setErr(res.error || 'Couldn’t add the room.'); return; }
    Object.assign(UI.admin, { room: res.roomId, pageNo: 0, mfilter: 'All', msel: [] }); UI.modal = null;
    toast(`${hall.trim()} added. Add its machines with Add machine.`);
  };
  return (
    <>
      <h2 className="m0">Add a room</h2>
      <p className="sm muted m0">Students see it in the room list right away. Add its machines next; a floor map can come later.</p>
      <label className="lbl-a" htmlFor="rhall">Hall or building</label><input id="rhall" className="inp" value={hall} maxLength={60} placeholder="e.g. Sproul Landing" onChange={e => { setHall(e.target.value); setErr(''); }} />
      <label className="lbl-a" htmlFor="rname">Room name (optional)</label><input id="rname" className="inp" value={name} maxLength={60} placeholder="Laundry Room" onChange={e => setName(e.target.value)} />
      {err ? <p className="err" role="alert">{err}</p> : null}
      <div className="row2"><Btn kind="grey" full onClick={() => { UI.modal = null; emit(); }}>Cancel</Btn><Btn full disabled={busy} onClick={add}>{busy ? 'Adding…' : 'Add room'}</Btn></div>
    </>
  );
}

function Modal() {
  const md = UI.modal; if (!md) return null;
  const close = () => { UI.modal = null; emit(); };
  const em = md.type === 'edit' ? byId(md.id) : undefined;
  const body = md.type === 'edit' ? (em ? <EditModal key={md.id} m={em} /> : null) : md.type === 'add' ? <AddModal /> : md.type === 'addRoom' ? <AddRoomModal />
    : md.type === 'bulk' ? <BulkModal ids={md.ids || []} mode={md.mode || 'status'} /> : md.type === 'remove' ? <RemoveModal ids={md.ids || []} /> : <QrModal />;
  return <><div className="modal-scrim" onClick={close} /><div className="modal" role="dialog" aria-modal="true">{body}</div></>;
}

const ARCHIVE_PICKS = [7, 14, 30, 60, 90];
/** How long reports stay up before they're archived, for every staff member and student. */
function SettingsPage() {
  const [days, setDays] = useState(String(settings.archiveDays)), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const n = Number(days), valid = Number.isInteger(n) && n >= 1 && n <= 365, changed = valid && n !== settings.archiveDays;
  const save = async () => {
    if (!valid) { setErr('Enter a whole number of days from 1 to 365.'); return; }
    setBusy(true); setErr(''); const e = await L.saveArchiveDays(n); setBusy(false);
    if (e) { setErr(e); return; }
    toast(`Reports now archive after ${n} ${n === 1 ? 'day' : 'days'}.`);
  };
  const archived = S.adminReports.filter(r => r.archived).length;
  return (
    <>
      <header className="ahead"><h1>Settings</h1></header>
      <div className="card set-card">
        <h2>Archive reports after</h2>
        <p className="muted m0">Keeps what students and staff see up to date. Older reports leave machine pages, the inbox tabs, What worked counts, Insights and the AI tips’ counts, and move to the <b>Archived</b> tab. Nothing is deleted. Machine status already uses only the last 3 days.</p>
        <div className="chips" role="group" aria-label="Quick picks">{ARCHIVE_PICKS.map(d => <Chip key={d} sel={n === d} onClick={() => { setDays(String(d)); setErr(''); }}>{d} days</Chip>)}</div>
        <label className="lbl-a" htmlFor="archive-days">Days</label>
        <div className="set-row"><input id="archive-days" className="inp" inputMode="numeric" maxLength={3} value={days} onChange={e => { setDays(e.target.value.replace(/\D/g, '')); setErr(''); }} />
          <Btn disabled={busy || !changed} onClick={save}>{busy ? 'Saving…' : 'Save'}</Btn></div>
        <p className="sm muted m0">Now: {settings.archiveDays} days{settings.archiveDays === 30 ? ' (default)' : ''} · {archived} archived {archived === 1 ? 'report' : 'reports'} in the inbox.</p>
        {err ? <p className="err m0" role="alert">{err}</p> : null}
      </div>
    </>
  );
}

export function Admin() {
  const [email, setEmail] = useState(LIVE ? staffEmail() : null), [error, setError] = useState('');
  // Back from Cognito with ?code=: show "Signing you in" instead of flashing the Sign in button.
  const [finishing, setFinishing] = useState(() => LIVE && new URLSearchParams(location.search).has('code'));
  const [loading, setLoading] = useState(LIVE);
  useEffect(() => {
    if (!LIVE) return;
    let off = false;
    S.adminReports = []; // the sample inbox never shows on the live site
    (async () => {
      try { if (await finishSignIn() && !off) setEmail(staffEmail()); } catch (e) { if (!off) setError(e instanceof Error ? e.message : 'Sign-in didn’t work.'); }
      if (!off) setFinishing(false);
      if (!staffEmail()) { if (!off) setLoading(false); return; }
      const err = await L.loadInbox();
      if (off) return;
      setLoading(false);
      if (err) { if (!staffEmail()) setEmail(null); setError(err); toast(err); }
    })();
    return () => { off = true; };
  }, []);
  // Keep the inbox current while the page is open: every 2 minutes, only when the tab is visible.
  const signedIn = LIVE ? !!email : S.admin.signedIn;
  useEffect(() => {
    if (!LIVE || !signedIn) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') void L.loadInbox(); }, 120e3);
    return () => clearInterval(t);
  }, [signedIn]);
  const refresh = async () => { const err = await L.loadInbox(); if (err) toast(err); };
  if (finishing) return <AdminBoot text="Signing you in…" />;
  if (!signedIn) return <><SignIn error={error} />{UI.toast ? <div className="atoast" role="status">{UI.toast.msg}</div> : null}</>;
  const pg = UI.admin.page, open = S.adminReports.filter(r => r.status === 'New' || r.status === 'Needs a check').length;
  return (
    <div className="admin">
      <aside className="aside">
        <div className="brand"><span className="app-i big">{I('washer', 20)}</span><span><b>Laundry admin</b><em>UCLA Housing</em></span></div>
        <nav className="anav" aria-label="Admin">
          <button type="button" className={pg === 'inbox' || pg === 'report' ? 'on' : ''} onClick={() => nav('inbox')}>{I('inbox', 18)}<span>Reports</span>{open ? <b>{open}</b> : null}</button>
          <button type="button" className={pg === 'rooms' ? 'on' : ''} onClick={() => nav('rooms')}>{I('washer', 18)}<span>Rooms and machines</span></button>
          <button type="button" className={pg === 'insights' ? 'on' : ''} onClick={() => nav('insights')}>{I('chart', 18)}<span>Insights</span></button>
          {LIVE ? <button type="button" className={pg === 'settings' ? 'on' : ''} onClick={() => nav('settings')}>{I('timer', 18)}<span>Settings</span></button> : null}
        </nav>
        <div className="who"><span className="av">{LIVE && email ? email.slice(0, 2).toUpperCase() : 'HS'}</span><span><b>{LIVE ? email : 'Signed in as Housing staff'}</b><button type="button" className="link" onClick={() => { if (LIVE) { setEmail(null); signOut(); } else { S.admin.signedIn = false; emit(); } }}>Sign out</button></span></div>
      </aside>
      <main className="amain">{pg === 'report' ? <ReportDetail key={UI.admin.reportId} id={UI.admin.reportId || ''} /> : pg === 'rooms' ? <RoomsAdmin /> : pg === 'settings' ? <SettingsPage /> : pg === 'insights' ? <Insights loading={loading} /> : <Inbox loading={loading} refresh={LIVE ? refresh : undefined} />}</main>
      <Modal />
      {UI.toast ? <div className="atoast" role="status">{UI.toast.msg}</div> : null}
    </div>
  );
}
