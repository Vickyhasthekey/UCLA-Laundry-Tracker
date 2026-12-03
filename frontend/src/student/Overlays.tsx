// Sheets, pop-ups, the lock-screen alert, the tab dock and toasts.
import { Fragment, useState } from 'react';
import { S, UI, emit, now, go, sheet, closeSheet, setTab, toast } from '../store';
import { Btn, Chip, I, Sheet, StatusBar, Toggle } from '../components/ui';
import { ago, allRooms, byId, clock, mName, room } from '../lib/machines';
import * as A from '../lib/actions';
import { openWash, washText, washToast } from '../lib/wash';
import { RoomRow } from './Screen';
import { RateTray } from './RateTray';
import { FloorMap } from '../components/FloorMap';
import type { InfoTopic, LoadPrefs, Machine } from '../types';

const GROUPS: [string, keyof Omit<LoadPrefs, 'avoid'>, string[]][] = [
  ['Need', 'need', ['Wash', 'Dry', 'Wash + dry']], ['Thickness', 'thick', ['Thin', 'Mixed', 'Thick']], ['Fabric', 'fabric', ['Cotton', 'Synthetic', 'Mixed', 'Delicate']],
  ['How full', 'full', ['Small', 'Half', 'Full']], ['Colors', 'colors', ['Darks', 'Lights', 'Mixed']],
];
function LoadSheet() {
  const [L, setL] = useState<LoadPrefs>(() => S.load ? { ...S.load } : { need: 'Wash + dry', thick: 'Mixed', fabric: 'Cotton', full: 'Half', colors: 'Mixed', avoid: false });
  const show = () => { S.load = L; S.lastLoad = { ...L }; S.view = 'grid'; UI.sheet = null; if (UI.surface === 'app') { UI.app.tab = 'room'; UI.app.stack = []; } else UI.web.stack = []; emit(); };
  return (
    <Sheet label="What’s in your load" onClose={closeSheet}>
      <h2 className="sh-title">What’s in your load?</h2>
      {S.lastLoad ? <div className="px8 mb8"><Chip onClick={() => setL({ ...(S.lastLoad as LoadPrefs) })}>{I('refresh', 15)}<span>Same as last time</span></Chip></div> : null}
      {GROUPS.map(([lab, k, opts]) => (
        <Fragment key={k}><p className="lbl">{lab}</p><div className="chips px8">{opts.map(o => <Chip key={o} sel={L[k] === o} onClick={() => setL({ ...L, [k]: o })}>{o}</Chip>)}</div></Fragment>
      ))}
      <div className="trow grey mt16"><span className="tcol"><b>Avoid shrinking</b></span><Toggle on={L.avoid} label="Avoid shrinking" onClick={() => setL({ ...L, avoid: !L.avoid })} /></div>
      <div className="mt16"><Btn full onClick={show}>Show best machines</Btn></div>
    </Sheet>
  );
}

const INFO: Record<InfoTopic, [string, string]> = {
  refund: ['Get your money back from WASH', 'WASH runs the machines and handles refunds. In the live app this opens WASH’s refund form in your browser with the room and machine filled in.'],
  wash: ['Report a broken machine to WASH', 'This goes straight to WASH, the company that repairs the machines. In the live app it opens WASH’s service request page. To warn other students too, use Report on the machine’s page.'],
};

function WashSheet({ m }: { m?: Machine }) {
  const demo = !!m && (!m.live || !m.verified);
  const text = m && !demo ? washText(m) : null;
  const open = async () => { const result = await openWash(text); if (result.opened && (!text || result.copied)) closeSheet(); toast(washToast(result, !!text)); };
  return <Sheet label="Report to WASH" onClose={closeSheet}>
    <h2 className="sh-title">Report to WASH</h2>
    {demo ? <p className="body">{m?.live ? 'This machine hasn’t been checked in the room yet, so its WASH details may be wrong. Staff can verify it on the admin page.' : 'This is a sample machine. Choose a real machine before requesting a repair.'}</p> : <>
      <p className="body">WASH’s form asks for the 6-digit ID on the real machine’s sticker and your contact details. We open the form and copy the details below for you to review and paste. Nothing is submitted automatically.</p>
      {text ? <pre className="washbox">{text}</pre> : <p className="body">Open a machine’s page first to include its details.</p>}
      <Btn full icon="arrow-up-right" onClick={open}>{text ? 'Copy and open WASH’s form' : 'Open WASH’s form'}</Btn>
    </>}
    <p className="sm muted mt12">To share your experience with other students, use Report on the machine’s page.</p>
  </Sheet>;
}

/** Where a machine is: its spot, stack and the room's floor map, over the current screen. */
function LocationSheet({ m }: { m: Machine }) {
  const R = room(m.room);
  return (
    <Sheet label={`Where ${mName(m)} is`} onClose={closeSheet}>
      <h2 className="sh-title">{mName(m)}</h2>
      <p className="body m0">{m.loc}{m.stack ? ` · ${m.stack}` : ''} · {R.name}</p>
      {R.hasMap ? <div className="mapcard locmap"><FloorMap roomId={m.room} selected={m.id} onPick={x => { if (x.id !== m.id) { closeSheet(); go('machine', { id: x.id }); } }} /></div>
        : <p className="sm muted">This room isn’t mapped yet.</p>}
      <Btn full onClick={closeSheet}>Done</Btn>
    </Sheet>
  );
}

export function SheetHost() {
  const s = UI.sheet; if (!s) return null;
  if (s.type === 'location') { const m = s.id ? byId(s.id) : undefined; return m ? <LocationSheet m={m} /> : null; }
  if (s.type === 'rooms') {
    const live = UI.live;
    return (
      <Sheet label="Laundry rooms" onClose={closeSheet}>
        <h2 className="sh-title">Laundry rooms</h2>
        {live.state === 'error' ? <p className="sm muted px8">Couldn’t refresh rooms from the server. Please retry. {live.error}</p> : null}
        {live.state === 'loading' ? <p className="sm muted px8">Loading rooms from the server…</p> : null}
        {S.home ? <><p className="lbl">Your home room</p><RoomRow r={room(S.home)} sel home onClick={() => A.viewRoom(S.home as string)} /></> : null}
        <p className="lbl">{S.home ? 'Other rooms' : 'Rooms'}</p>
        <div className="stack8">{allRooms().filter(r => r.id !== S.home).map(r => <RoomRow key={r.id} r={r} onClick={() => s.forHome ? A.setHome(r.id) : A.viewRoom(r.id)} />)}</div>
      </Sheet>
    );
  }
  if (s.type === 'load') return <LoadSheet />;
  if (s.type === 'rate') { const l = S.loads.find(x => x.id === s.loadId); if (!l) return null; return <Sheet dark label="How did it go" onClose={closeSheet}><RateTray load={l} sheetMode /></Sheet>; }
  if (s.type === 'cancel') {
    const l = S.loads.find(x => x.id === s.loadId), m = l && byId(l.machineId); if (!l || !m) return null;
    return (
      <Sheet label="Cancel timer" onClose={closeSheet}>
        <h2 className="sh-title">Cancel the timer on {mName(m)}?</h2><p className="body">You won’t get a done alert for this load.</p>
        <div className="row2"><Btn kind="grey" full onClick={closeSheet}>Keep it</Btn><Btn full onClick={() => A.cancelLoad(l)}>Cancel timer</Btn></div>
      </Sheet>
    );
  }
  if (s.type === 'info' && s.topic === 'wash') return <WashSheet m={s.id ? byId(s.id) : undefined} />;
  if (s.type === 'info') { const [t, b] = INFO[s.topic || 'wash']; return <Sheet label={t} onClose={closeSheet}><h2 className="sh-title">{t}</h2><p className="body">{b}</p><Btn full onClick={closeSheet}>Got it</Btn></Sheet>; }
  if (s.type === 'getApp') return (
    <Sheet label="Open student view" onClose={closeSheet}>
      <h2 className="sh-title">Open the student view</h2>
      <p className="body">Use the same web app to browse rooms, submit reports and manage personal timers. No installation is needed. Timers stay in this browser; background push alerts are not connected.</p>
      <div className="row2"><Btn kind="grey" full onClick={closeSheet}>Not now</Btn><Btn kind="yellow" full onClick={() => { UI.sheet = null; location.hash = 'app'; }}>Open the app</Btn></div>
    </Sheet>
  );
  return null;
}

/** Quick check for an unconfirmed machine: still broken or works now? */
export function QuickPop() {
  const m = UI.pop && byId(UI.pop.id); if (!m) return null;
  const close = () => { UI.pop = null; emit(); };
  return (
    <>
      <div className="scrim light" onClick={close} />
      <div className="pop" role="dialog" aria-label="Quick check">
        <div className="pop-h"><span className="pop-i">{I('help', 16)}</span><span><b>Is {mName(m)} still broken?</b><em>Reported {m.issue ? ago(m.issue.since) : 'recently'}</em></span></div>
        <div className="row2"><Btn kind="grey" full onClick={() => A.confirmUnconf(m, true)}>Still broken</Btn><Btn full onClick={() => A.confirmUnconf(m, false)}>Works now</Btn></div>
        <button type="button" className="link center" onClick={() => { UI.pop = null; go('machine', { id: m.id }); }}>Open {mName(m)}</button>
      </div>
    </>
  );
}

/** Stand-in for a push notification: a lock screen with the "done" alert. */
export function Lock() {
  const l = UI.lock && S.loads.find(x => x.id === UI.lock?.loadId); const m = l && byId(l.machineId);
  if (!l || !m) return null;
  const t = now();
  const openIt = () => { UI.lock = null; UI.app.tab = 'loads'; UI.app.stack = [{ screen: 'machine', id: m.id, k: Date.now() }]; UI.sheet = { type: 'rate', loadId: l.id }; emit(); };
  return (
    <div className="lock" role="dialog" aria-label="Lock screen">
      <div className="wall"><i className="b1" /><i className="b2" /><i className="b3" /></div>
      <StatusBar dark />
      <div className="lk-date">{new Date(t).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</div>
      <div className="lk-time">{clock(t)}</div>
      <button type="button" className="notif" onClick={openIt}>
        <span className="nf-h"><span className="app-i sm">{I('washer', 13)}</span><em>Laundry Tracker</em><span>now</span></span>
        <b>{mName(m)} is done</b><span>Grab your laundry in {room(m.room).name}. Tap to say how it went.</span>
      </button>
      <button type="button" className="lk-close" onClick={() => { UI.lock = null; emit(); }}>Close</button>
    </div>
  );
}

export function Dock() {
  const t = UI.app.tab, run = S.loads.filter(l => !l.done).length;
  const item = (k: typeof t, ic: string, label: string) => k === t
    ? <button type="button" key={k} className="dk on" aria-current="page" onClick={() => setTab(k)}>{I(ic, 20)}<span>{label}</span></button>
    : <button type="button" key={k} className="dk" aria-label={label} onClick={() => setTab(k)}>{I(ic, 20)}{k === 'loads' && run ? <b className="badge-n">{run}</b> : null}</button>;
  return (
    <nav className="dock" aria-label="Tabs">
      <button type="button" className="dk-plus" aria-label="Start a load" onClick={() => sheet('load')}>{I('plus', 24)}</button>
      {item('room', 'washer', 'Room')}{item('loads', 'timer', 'My loads')}{item('account', 'user', 'Account')}
    </nav>
  );
}

export function Toast() { return UI.toast ? <div className="toast" role="status">{UI.toast.msg}</div> : null; }

export function Banner() {
  const b = UI.banner; if (!b) return null;
  return (
    <button type="button" className="banner" onClick={() => { UI.banner = null; if (b.machineId) go('machine', { id: b.machineId }); else emit(); }}>
      <span className="app-i sm">{I('washer', 13)}</span><span><b>{b.title}</b><em>{b.body}</em></span>
    </button>
  );
}
