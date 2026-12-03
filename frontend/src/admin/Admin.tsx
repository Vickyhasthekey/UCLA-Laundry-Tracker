// Staff site: reports inbox, report detail with machine status, rooms and machines.
// Connected to the API (docs/staff-api.md): staff sign in with Amazon Cognito and every change is
// saved on the server. Without an API URL it runs on the sample data in this browser.
import { useEffect, useRef, useState } from 'react';
import { S, UI, emit, toast } from '../store';
import { Btn, Chip, I } from '../components/ui';
import { PlanShapes } from '../components/FloorMap';
import { planFor } from '../lib/floorplan';
import { ago, allRooms, byId, counts, kindName, mName, room, roomSub, sentence, tileCls } from '../lib/machines';
import { apiEnabled } from '../lib/transport';
import { finishSignIn, signIn, signOut, staffEmail, type Spot } from '../lib/staff';
import { openWash, washText, washToast } from '../lib/wash';
import * as A from '../lib/actions';
import * as L from './staffActions';
import type { AdminPage, AdminStatus, Kind, Machine, Status } from '../types';

/** True when this build talks to the API: real sign-in and data. */
const LIVE = apiEnabled;

const RSTAT: AdminStatus[] = ['New', 'Needs a check', 'Sent to WASH', 'Fixed'];
const RP: Record<AdminStatus, string> = { 'New': 'ink', 'Needs a check': 'dash', 'Sent to WASH': 'blue', 'Fixed': 'green' };
const MP: Record<Status, [string, string]> = { free: ['green', 'Working'], working: ['green', 'Reported working'], unknown: ['dash', 'Unknown'], inuse: ['green', 'Working · in use'], caution: ['yellow', 'Caution'], review: ['yellow', 'Under review'], out: ['coral', 'Out of order'], unconfirmed: ['dash', 'Unconfirmed'] };
const SOPTS: [Status, string][] = LIVE
  ? [['unknown', 'Use student reports'], ['free', 'Working'], ['review', 'Under review'], ['out', 'Out of order']]
  : [['free', 'Working'], ['caution', 'Caution'], ['review', 'Under review'], ['out', 'Out of order']];
const SPILL: Partial<Record<Status, string>> = { unknown: 'dash', free: 'green', caution: 'yellow', review: 'yellow', out: 'coral' };

const RPill = ({ s }: { s: AdminStatus }) => <span className={'pill ' + RP[s]}>{s}</span>;
const MPill = ({ m }: { m: Machine }) => { const [c, l] = MP[m.status]; return <span className={'pill ' + c}>{l}</span>; };
const Thumb = ({ m, big }: { m: Machine; big?: boolean }) => <span className={'mthumb t-' + tileCls(m) + (big ? ' big' : '')}>{m.num}</span>;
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

function Inbox() {
  const tab = UI.admin.tab, all = S.adminReports;
  const list = (tab === 'All' ? all : all.filter(r => r.status === tab)).slice().sort((a, b) => b.at - a.at);
  return (
    <>
      <header className="ahead"><h1>Reports</h1><p className="muted">What students reported from every room, newest first. Open one to set what students see.</p></header>
      <div className="chips">{['All', ...RSTAT].map(t => <Chip key={t} sel={tab === t} count={t === 'All' ? all.length : all.filter(r => r.status === t).length} onClick={() => { UI.admin.tab = t; emit(); }}>{t}</Chip>)}</div>
      <div className="card table">{list.length ? (
        <table className="atable stack">
          <thead><tr><th>Machine</th><th>Room</th><th>Problem</th><th>Reported</th><th>Status</th></tr></thead>
          <tbody>{list.map(r => {
            const m = byId(r.machineId); if (!m) return null;
            const open = () => nav('report', { reportId: r.id });
            return (
              <tr key={r.id} className="click" tabIndex={0} onClick={open} onKeyDown={e => { if (e.key === 'Enter') open(); }}>
                <td data-l="Machine"><span className="mcell"><Thumb m={m} />{mName(m)}</span></td><td data-l="Room">{room(m.room).name}</td>
                <td data-l="Problem">{r.problem}{r.fromMe ? <em className="you"> · sent from the app</em> : null}</td><td data-l="Reported" className="nowrap">{ago(r.at)}</td><td data-l="Status"><RPill s={r.status} /></td>
              </tr>
            );
          })}</tbody>
        </table>) : <p className="empty-a">No reports here.</p>}
      </div>
    </>
  );
}

function ReportDetail({ id }: { id: string }) {
  const r = S.adminReports.find(x => x.id === id), m = r && byId(r.machineId);
  const [st, setSt] = useState<Status>(m ? editable(m) : 'free');
  const [note, setNote] = useState(m && m.note && m.note !== 'Staff are checking' ? m.note : '');
  if (!r || !m) return <p>Report not found.</p>;
  const others = S.adminReports.filter(x => x.machineId === m.id && x.id !== r.id && x.status !== 'Fixed').length;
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
  const save = () => LIVE ? act(L.saveStatus(m, st, note, r), 'Status saved. Students see it now.') : (A.setMachineStatus(m, st, note.trim()), toast('Status saved. Students see it now.'));
  return (
    <>
      <button type="button" className="link back" onClick={() => nav('inbox')}>{I('chevron-left', 16)}Reports</button>
      <header className="ahead row"><Thumb m={m} big /><h1>{mName(m)} <span className="muted">· {room(m.room).name}</span></h1><MPill m={m} /></header>
      <div className="agrid">
        <div className="acol">
          <div className="card"><div className="row8"><RPill s={r.status} /><span className="sm muted">Student report</span></div>
            <h2>{r.problem}</h2><p className="sm muted m0">Reported {ago(r.at)}{r.setting ? ' · ' + r.setting : ''}</p>
            {r.details ? <blockquote>“{r.details}”</blockquote> : null}
            <p className="sm m0 mt12">Other open reports for this machine <b className="cnt">{others}</b></p>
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
  const list = all.filter(m => mName(m).toLowerCase().includes(q.trim().toLowerCase()) || String(m.num) === q.trim());
  const per = 10, pages = Math.max(1, Math.ceil(list.length / per)), pg = Math.min(UI.admin.pageNo, pages - 1), slice = list.slice(pg * per, pg * per + per);
  const n = (s: Status) => all.filter(m => m.status === s).length;
  const sum = ([['out', 'out of order', 'coral'], ['review', 'under review', 'yellow'], ['caution', 'caution', 'yellow'], ['unconfirmed', 'unconfirmed', 'dash']] as [Status, string, string][]).filter(([s]) => n(s));
  return (
    <>
      <header className="ahead row-sb"><h1>Rooms and machines</h1>
        <div className="row8 wrap"><Btn kind="grey" icon="qr" onClick={() => { UI.modal = { type: 'qr' }; emit(); }}>Print QR codes</Btn><Btn icon="plus" onClick={() => { UI.modal = { type: 'add' }; emit(); }}>Add machine</Btn></div>
      </header>
      <div className="rgrid">
        <div className="roomlist" role="tablist" aria-label="Rooms">{allRooms().map(r => (
          <button type="button" key={r.id} role="tab" aria-selected={r.id === rid ? 'true' : 'false'} className={r.id === rid ? 'on' : ''} onClick={() => { UI.admin.room = r.id; UI.admin.pageNo = 0; setQ(''); emit(); }}>
            <b>{r.name}</b><em>{counts(r.id, 'washer').total + counts(r.id, 'dryer').total} machines{r.live ? ' · live' : ''}</em>
          </button>))}
        </div>
        <div className="card table">
          <div className="rt-h"><span className="col"><b>{R.name}</b><em className="sm muted">{roomSub(R, ' working')}</em></span>
            <div className="row8 wrap">{sum.length ? sum.map(([s, l, c]) => <span key={s} className={'pill ' + c}>{n(s)} {l}</span>) : <span className="pill green">All working</span>}</div>
          </div>
          <label className="search light">{I('search', 18)}<input value={q} onChange={e => { setQ(e.target.value); UI.admin.pageNo = 0; }} placeholder="Find a machine" aria-label="Find a machine" /></label>
          <table className="atable stack">
            <thead><tr><th>Machine</th><th>Type</th><th>Last updated</th><th>Status</th><th><span className="sr">Edit</span></th></tr></thead>
            <tbody>{slice.map(m => (
              <tr key={m.id}><td data-l="Machine"><span className="mcell"><Thumb m={m} />{mName(m)}{m.live && !m.verified ? <em className="sm muted"> · not checked</em> : null}</span></td><td data-l="Type">{kindName(m.kind)}</td><td data-l="Last updated" className="nowrap">{ago(m.updatedAt)}</td><td data-l="Status"><MPill m={m} /></td>
                <td data-l="" className="r"><button type="button" className="link" onClick={() => { UI.modal = { type: 'edit', id: m.id }; emit(); }}>Edit</button></td></tr>))}
            </tbody>
          </table>
          {!list.length ? <p className="empty-a">No machine matches “{q}”.</p> : null}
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
  const [washId, setWashId] = useState(m.washId || ''), [verified, setVerified] = useState(!!m.verified), [spot, setSpot] = useState<Spot | null>(m.spot || null);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const save = async () => {
    const n = parseInt(num, 10); if (!n || n < 1 || n > 999) { setErr('Enter a machine number from 1 to 999.'); return; }
    if (washId && !/^[A-Za-z0-9]{1,12}$/.test(washId.trim())) { setErr('The WASH ID is letters and digits only, as printed on the sticker.'); return; }
    const staffStatus = L.TO_STAFF[st] ?? null;
    setBusy(true); setErr('');
    const res = await L.editMachine(m, { type: kind, number: n, label: `${kindName(kind)} ${n}`, location: loc.trim() || null, stack: stack.trim() || null,
      washId: washId.trim().toUpperCase() || null, verified, spot, staffStatus, staffNote: staffStatus ? note.trim() || null : null });
    setBusy(false);
    if (res) { setErr(res); return; }
    UI.modal = null; toast(`${kindName(kind)} ${n} saved. Students see it now.`);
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
      <p className="lbl-a">Position on the floor map</p>
      <SpotPicker m={{ ...m, num: parseInt(num, 10) || m.num }} spot={spot} setSpot={setSpot} />
      <label className="checkrow"><input type="checkbox" checked={verified} onChange={e => setVerified(e.target.checked)} /><span>I checked this in the room: number, type, position and WASH ID are right</span></label>
      <h3 className="h3-a">Status students see</h3>
      <StatusRadios st={st} setSt={setSt} />
      {st !== 'unknown' ? <><label className="lbl-a" htmlFor="enote">Note students will see</label><input id="enote" className="inp" value={note} maxLength={140} placeholder="e.g. Technician coming Thursday" onChange={e => setNote(e.target.value)} /></> : null}
      {err ? <p className="err" role="alert">{err}</p> : null}
      <div className="row2"><Btn kind="grey" full onClick={() => { UI.modal = null; emit(); }}>Cancel</Btn><Btn full disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Btn></div>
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

function Modal() {
  const md = UI.modal; if (!md) return null;
  const close = () => { UI.modal = null; emit(); };
  const em = md.type === 'edit' ? byId(md.id) : undefined;
  const body = md.type === 'edit' ? (em ? <EditModal key={md.id} m={em} /> : null) : md.type === 'add' ? <AddModal /> : <QrModal />;
  return <><div className="modal-scrim" onClick={close} /><div className="modal" role="dialog" aria-modal="true">{body}</div></>;
}

export function Admin() {
  const [email, setEmail] = useState(LIVE ? staffEmail() : null), [error, setError] = useState('');
  useEffect(() => {
    if (!LIVE) return;
    let off = false;
    S.adminReports = []; // the sample inbox never shows on the live site
    (async () => {
      try { if (await finishSignIn() && !off) setEmail(staffEmail()); } catch (e) { if (!off) setError(e instanceof Error ? e.message : 'Sign-in didn’t work.'); }
      if (!staffEmail()) return;
      const err = await L.loadInbox();
      if (!off && err) { if (!staffEmail()) setEmail(null); setError(err); toast(err); }
    })();
    return () => { off = true; };
  }, []);
  const signedIn = LIVE ? !!email : S.admin.signedIn;
  if (!signedIn) return <><SignIn error={error} />{UI.toast ? <div className="atoast" role="status">{UI.toast.msg}</div> : null}</>;
  const pg = UI.admin.page, open = S.adminReports.filter(r => r.status === 'New' || r.status === 'Needs a check').length;
  return (
    <div className="admin">
      <aside className="aside">
        <div className="brand"><span className="app-i big">{I('washer', 20)}</span><span><b>Laundry admin</b><em>UCLA Housing</em></span></div>
        <nav className="anav" aria-label="Admin">
          <button type="button" className={pg !== 'rooms' ? 'on' : ''} onClick={() => nav('inbox')}>{I('inbox', 18)}<span>Reports</span>{open ? <b>{open}</b> : null}</button>
          <button type="button" className={pg === 'rooms' ? 'on' : ''} onClick={() => nav('rooms')}>{I('washer', 18)}<span>Rooms and machines</span></button>
        </nav>
        <div className="who"><span className="av">{LIVE && email ? email.slice(0, 2).toUpperCase() : 'HS'}</span><span><b>{LIVE ? email : 'Signed in as Housing staff'}</b><button type="button" className="link" onClick={() => { if (LIVE) { setEmail(null); signOut(); } else { S.admin.signedIn = false; emit(); } }}>Sign out</button></span></div>
      </aside>
      <main className="amain">{pg === 'report' ? <ReportDetail key={UI.admin.reportId} id={UI.admin.reportId || ''} /> : pg === 'rooms' ? <RoomsAdmin /> : <Inbox />}</main>
      <Modal />
      {UI.toast ? <div className="atoast" role="status">{UI.toast.msg}</div> : null}
    </div>
  );
}
