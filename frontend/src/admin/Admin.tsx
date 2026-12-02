// Staff site: reports inbox, report detail with machine status, rooms and machines.
// Everything here is local demo data until the API has admin routes and real sign-in.
import { useState } from 'react';
import { S, UI, emit, toast } from '../store';
import { Btn, Chip, I } from '../components/ui';
import { ago, allRooms, byId, counts, kindName, mName, room, roomSub, sentence, tileCls } from '../lib/machines';
import * as A from '../lib/actions';
import { openWash, washText, washToast } from '../lib/wash';
import type { AdminPage, AdminStatus, Kind, Machine, Status } from '../types';

const RSTAT: AdminStatus[] = ['New', 'Needs a check', 'Sent to WASH', 'Fixed'];
const RP: Record<AdminStatus, string> = { 'New': 'ink', 'Needs a check': 'dash', 'Sent to WASH': 'blue', 'Fixed': 'green' };
const MP: Record<Status, [string, string]> = { free: ['green', 'Working'], inuse: ['green', 'Working · in use'], caution: ['yellow', 'Caution'], review: ['yellow', 'Under review'], out: ['coral', 'Out of order'], unconfirmed: ['dash', 'Unconfirmed'], unknown: ['dash', 'Unknown'] };
const SOPTS: [Status, string][] = [['free', 'Working'], ['caution', 'Caution'], ['review', 'Under review'], ['out', 'Out of order']];
const SPILL: Partial<Record<Status, string>> = { free: 'green', caution: 'yellow', review: 'yellow', out: 'coral' };

const RPill = ({ s }: { s: AdminStatus }) => <span className={'pill ' + RP[s]}>{s}</span>;
const MPill = ({ m }: { m: Machine }) => { const [c, l] = MP[m.status]; return <span className={'pill ' + c}>{l}</span>; };
const Thumb = ({ m, big }: { m: Machine; big?: boolean }) => <span className={'mthumb t-' + tileCls(m) + (big ? ' big' : '')}>{m.num}</span>;
const nav = (page: AdminPage, extra: Partial<typeof UI.admin> = {}) => { Object.assign(UI.admin, { page }, extra); UI.modal = null; emit(); };
/** Staff edit one of four statuses; in use counts as working, unconfirmed as under review. */
const editable = (m: Machine): Status => ['free', 'inuse', 'unknown'].includes(m.status) ? 'free' : m.status === 'unconfirmed' ? 'review' : m.status;

function StatusRadios({ st, setSt }: { st: Status; setSt: (s: Status) => void }) {
  return (
    <div className="stack8" role="radiogroup" aria-label="Machine status">
      {SOPTS.map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={st === k ? 'true' : 'false'} className={'sopt' + (st === k ? ' sel' : '')} onClick={() => setSt(k)}><span className="radio" /><span className={'pill ' + SPILL[k]}>{l}</span></button>)}
    </div>
  );
}

function SignIn() {
  return (
    <div className="signin"><div className="card">
      <span className="app-i big">{I('washer', 22)}</span>
      <h1 className="title-a">Laundry admin</h1><p className="muted m0">UCLA Housing staff</p>
      <Btn full onClick={() => { S.admin.signedIn = true; emit(); }}>Sign in with UCLA Logon</Btn>
      <p className="sm muted m0">Housing staff only. This prototype skips the real sign-in and opens a demo staff account.</p>
    </div></div>
  );
}

/** Reports about machines that are loaded now. Sample reports point at sample machines,
 *  which aren't there when the app runs on the API. */
const shown = () => S.adminReports.filter(r => byId(r.machineId));

function Inbox() {
  const tab = UI.admin.tab, all = shown();
  const list = (tab === 'All' ? all : all.filter(r => r.status === tab)).slice().sort((a, b) => b.at - a.at);
  return (
    <>
      <header className="ahead"><h1>Reports</h1></header>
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
  const [pl, pr] = st === 'free' ? ['Working.', 'Students see it as free to use.'] : sentence({ ...m, status: st, note: note.trim() || (st === 'review' ? 'Staff are checking' : '') });
  const sent = r.status === 'Sent to WASH' || r.status === 'Fixed';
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
            <div className="row-sb mt8"><span className="col"><b>{sent ? 'Marked as sent to WASH' : 'Not sent yet'}</b><em className="sm muted">Opens WASH’s service form with the details copied to paste in{m.washId ? '' : '. Add the machine’s WASH ID (Rooms and machines → Edit) so it’s included'}. Students see “Out of order” until you mark it fixed.</em></span>
              <Btn kind="grey" icon="arrow-up-right" disabled={sent} onClick={async () => { const text = washText(m, r.problem), res = await openWash(text); A.sendToWash(r); setSt('out'); toast(washToast(res, true)); }}>{sent ? 'Sent to WASH' : 'Send to WASH'}</Btn>
            </div>
          </div>
        </div>
        <div className="acol"><div className="card">
          <h3>Machine status</h3>
          <StatusRadios st={st} setSt={setSt} />
          <label className="lbl-a" htmlFor="note">Note students will see</label>
          <input id="note" className="inp" value={note} maxLength={60} placeholder="e.g. Technician coming Thursday" onChange={e => setNote(e.target.value)} />
          <div className="stack8">
            <Btn full onClick={() => { A.markFixed(m); setSt('free'); setNote(''); toast(`${mName(m)} marked fixed. Students who reported it get an alert.`); }}>Mark fixed · notify reporters</Btn>
            <Btn kind="grey" full onClick={() => { A.setMachineStatus(m, st, note.trim()); toast('Status saved. Students see it now.'); }}>Save status</Btn>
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
  const sum = ([['out', 'out of order', 'coral'], ['review', 'under review', 'yellow'], ['caution', 'caution', 'yellow'], ['unconfirmed', 'unconfirmed', 'dash'], ['unknown', 'unknown', 'dash']] as [Status, string, string][]).filter(([s]) => n(s));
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
              <tr key={m.id}><td data-l="Machine"><span className="mcell"><Thumb m={m} />{mName(m)}</span></td><td data-l="Type">{kindName(m.kind)}</td><td data-l="Last updated" className="nowrap">{ago(m.updatedAt)}</td><td data-l="Status"><MPill m={m} /></td>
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

function EditModal({ m }: { m: Machine }) {
  const [st, setSt] = useState<Status>(editable(m));
  const [note, setNote] = useState(m.note || '');
  const [wid, setWid] = useState(m.washId || ''), widOk = /^\d{6}$/.test(wid.trim()) || !wid.trim();
  return (
    <>
      <h2 className="m0">{mName(m)} · {room(m.room).name}</h2><p className="sm muted m0">{m.loc}{m.stack ? ' · ' + m.stack : ''}</p>
      <StatusRadios st={st} setSt={setSt} />
      <label className="lbl-a" htmlFor="enote">Note students will see</label><input id="enote" className="inp" value={note} maxLength={60} placeholder="e.g. Technician coming Thursday" onChange={e => setNote(e.target.value)} />
      <label className="lbl-a" htmlFor="ewash">WASH machine ID</label><input id="ewash" className="inp" inputMode="numeric" maxLength={6} value={wid} placeholder="6 digits, on the machine’s sticker" onChange={e => setWid(e.target.value.replace(/\D/g, ''))} />
      {widOk ? null : <p className="err" role="alert">WASH machine IDs are 6 digits.</p>}
      <div className="row2"><Btn kind="grey" full onClick={() => { UI.modal = null; emit(); }}>Cancel</Btn><Btn full disabled={!widOk} onClick={() => { A.setWashId(m, wid.trim()); A.setMachineStatus(m, st, note.trim()); UI.modal = null; toast(st === 'free' ? `${mName(m)} marked working` : 'Status saved. Students see it now.'); }}>Save</Btn></div>
    </>
  );
}

function AddModal() {
  const rid = UI.admin.room; const [kind, setKind] = useState<Kind>('washer'), [num, setNum] = useState(''), [loc, setLoc] = useState(''), [err, setErr] = useState('');
  const add = () => {
    const n = parseInt(num, 10); if (!n || n < 1 || n > 199) { setErr('Enter a machine number from 1 to 199.'); return; }
    if (!A.addMachine(rid, kind, n, loc.trim())) { setErr(`Machine ${n} already exists in ${room(rid).name}.`); return; }
    UI.modal = null; toast(`${kindName(kind)} ${n} added to ${room(rid).name}`);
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
  if (!S.admin.signedIn) return <><SignIn />{UI.toast ? <div className="atoast" role="status">{UI.toast.msg}</div> : null}</>;
  const pg = UI.admin.page, open = shown().filter(r => r.status === 'New' || r.status === 'Needs a check').length;
  return (
    <div className="admin">
      <aside className="aside">
        <div className="brand"><span className="app-i big">{I('washer', 20)}</span><span><b>Laundry admin</b><em>UCLA Housing</em></span></div>
        <nav className="anav" aria-label="Admin">
          <button type="button" className={pg !== 'rooms' ? 'on' : ''} onClick={() => nav('inbox')}>{I('inbox', 18)}<span>Reports</span>{open ? <b>{open}</b> : null}</button>
          <button type="button" className={pg === 'rooms' ? 'on' : ''} onClick={() => nav('rooms')}>{I('washer', 18)}<span>Rooms and machines</span></button>
        </nav>
        <div className="who"><span className="av">HS</span><span><b>Signed in as Housing staff</b><button type="button" className="link" onClick={() => { S.admin.signedIn = false; emit(); }}>Sign out</button></span></div>
      </aside>
      <main className="amain">{S.source === 'live' ? <p className="demo-banner"><b>Demo</b> Staff tools aren’t connected to the server yet. Changes here stay in this browser.</p> : null}{pg === 'report' ? <ReportDetail key={UI.admin.reportId} id={UI.admin.reportId || ''} /> : pg === 'rooms' ? <RoomsAdmin /> : <Inbox />}</main>
      <Modal />
      {UI.toast ? <div className="atoast" role="status">{UI.toast.msg}</div> : null}
    </div>
  );
}
