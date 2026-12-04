// Shell: the demo bar, routing between the three views, the live clock and deep links.
//   /               the student app, full screen (what students use)
//   /m/:code        QR sticker for one machine, full screen (add ?r=1 to open the report form)
//   /:room          QR sticker for a room, full screen, e.g. /hedrick-summit
//   /admin          staff site (local preview)
//   /demo           the demo page: demo bar, phone frame and guide, with tabs
//                   #app (default) student app, #web the QR website, #admin staff site
import { useEffect, useLayoutEffect, useRef } from 'react';
import { S, UI, emit, now, resetAll, banner, useStore, toast } from './store';
import { I } from './components/ui';
import { allRooms, byCode, clock, mName, room } from './lib/machines';
import { apiEnabled } from './lib/api';
import { inBatches, refreshMachine, syncLive } from './lib/live';
import { DEMO_REPORTS, demoReportsOn, turnOffDemoReports } from './lib/demo-reports';
import * as A from './lib/actions';
import { AppPhone, WebPhone } from './student/Phones';
import { Admin, AdminBoot } from './admin/Admin';
import { canonicalCode, canonicalRoom } from './lib/hedrick-layout';
import { appearance, initAppearance, setAppearance, type Appearance } from './lib/appearance';
import type { Surface } from './types';
import { Screen } from './student/Screen';

/** Live clock: finish loads, free up other students' machines, deliver alerts. */
function tick() {
  const t = now();
  for (const l of S.loads) if (!l.done && l.endsAt <= t) A.finishLoad(l);
  for (const m of S.machines) {
    if (m.status === 'inuse' && !m.mine && m.endsAt && m.endsAt <= t) {
      Object.assign(m, { status: 'free', endsAt: null, updatedAt: t });
      if (S.watch[m.id]) { S.notices.push({ title: `${mName(m)} is free`, body: room(m.room).name, machineId: m.id }); delete S.watch[m.id]; }
    }
  }
  if (UI.surface === 'app' && S.notices.length && !UI.banner && !UI.lock) { banner(S.notices.shift()!); return; }
  emit();
}

/** Opens a machine or room from the address (QR stickers). Returns false if the code isn't loaded yet. */
function deepLink(): boolean {
  const path = location.pathname.replace(/\/+$/, '');
  const qs = new URLSearchParams(location.search);
  const mm = path.match(/\/m\/([^/]+)$/);
  const code = mm ? decodeURIComponent(mm[1]) : qs.get('m');
  if (code) {
    const m = byCode(canonicalCode(code)); if (!m) return false;
    const k = Date.now();
    UI.surface = 'web'; UI.web.room = m.room;
    UI.web.stack = [{ screen: 'machine', id: m.id, k }];
    if (qs.get('r') === '1') UI.web.stack.push({ screen: 'report', id: m.id, k: k + 1 });
    return true;
  }
  const slug = path.split('/').filter(Boolean)[0];
  if (slug === 'demo' || slug === 'admin') return true; // pages, not rooms
  const r = slug && allRooms().find(x => x.slug === canonicalRoom(slug));
  if (r) { UI.surface = 'web'; UI.web.room = r.id; UI.web.stack = []; }
  return !slug || !!r;
}

function route() {
  const h = location.hash.replace('#', '');
  UI.surface = (ADMIN ? 'admin' : h === 'web' || h === 'admin' ? h : 'app') as Surface;
  UI.sheet = null; UI.pop = null; UI.modal = null; emit();
}

// Only /demo shows the demo bar, phone frame and guide; every other address is the app itself.
const PATH = location.pathname.replace(/\/+$/, '');
const DEMO = PATH === '/demo', ADMIN = PATH === '/admin';
const SOLO = !DEMO;
/** Shown wherever the generated demo reports are mixed in (outside /demo itself). */
// The room's Demo switch is its own label (and off switch), so the banner is only for tabs that opened /demo.
const DemoDataNote = () => apiEnabled && demoReportsOn() && !S.demoNotice && !DEMO ? <p className="demo-data-note" role="note"><b>Demo data</b> {DEMO_REPORTS.toLocaleString()} generated reports are mixed in, in this browser only. <button type="button" className="link" onClick={() => { turnOffDemoReports(); if (S.demoNotice) A.toggleDemoNotice(); location.reload(); }}>Turn off</button></p> : null;

initAppearance();

function fit() {
  const s = SOLO || innerWidth <= 600 ? 1 : Math.max(0.62, Math.min(1, (innerHeight - 120) / 852));
  document.documentElement.style.setProperty('--scale', s.toFixed(3));
  const hb = document.querySelector<HTMLElement>('.pbar'); if (hb) document.documentElement.style.setProperty('--hdr', hb.offsetHeight + 'px');
}

const GUIDE: Record<'app' | 'web', string[]> = {
  app: ['Pick a home room, then tap a green washer or dryer.', 'Turn the dial (or tap a setting) and tap Start. The timer runs live.', 'Tap “Finish my loads” up top to skip ahead, then answer “How dry?”.', 'Report a problem on any machine, open Admin, and mark it fixed. The alert lands back here.', 'Tap Clothes tips (AI) on a free machine for settings that worked here.'],
  web: ['This is the page a QR sticker in the laundry room opens. No install.', 'Tap a machine to see its page. Reporting and Start work here too.', 'Alerts point people to the app.'],
};
function Guide({ sf }: { sf: 'app' | 'web' }) {
  const live = UI.live;
  const server = !apiEnabled ? 'Sample data: no API set (VITE_API_BASE_URL).'
    : live.state === 'ok' ? `Live data from the team API: ${live.machines} machines.`
    : live.state === 'loading' ? 'Connecting to the team API…'
    : `Couldn’t reach the team API (${live.error}). Please retry; sample data is not substituted.`;
  return (
    <aside className="guide" aria-label="How to try it">
      <h2>{sf === 'web' ? 'QR website' : 'Try it'}</h2>
      <ol>{(apiEnabled ? ['Choose your laundry room and set it as your home room.', 'Choose a washer or dryer to open its page, then tap Report.', 'Choose Had a problem and select all issues that apply, or choose Worked fine and one setting. Then tap Send report.', 'Your report is saved. To remove it, open the same machine and tap Undo report in Recent reports.', 'For a personal timer, choose a machine, enter its cycle time and tap Start timer. Timers stay in this browser.', 'Hedrick Summit uses the static map with shared reports, AI tips and personal timers. The inventory is demo data.', 'Clothes tips on connected machines uses AI for general guidance. Follow care labels. WASH availability needs a verified room code; Admin is a local preview.'] : GUIDE[sf]).map(g => <li key={g}>{g}</li>)}</ol>
      <p className="note">{server}</p>
      {UI.live.state === 'ok' ? null : <p className="note">Hedrick Summit follows the wireframes; the other sample rooms are made up. Changes stay in this browser until you reset.</p>}
    </aside>
  );
}

export default function App() {
  useStore();
  useEffect(() => {
    const pending = !deepLink();
    if (location.hash || ADMIN) route(); else emit();
    window.addEventListener('hashchange', route);
    window.addEventListener('resize', fit);
    const timer = setInterval(tick, 1000);
    // API machines arrive after the first paint; a sticker for one of them opens once they do.
    syncLive().then(() => { if (pending && !deepLink()) toast('That room or machine isn’t in the list.'); emit(); });
    return () => { window.removeEventListener('hashchange', route); window.removeEventListener('resize', fit); clearInterval(timer); };
  }, []);
  useLayoutEffect(fit);
  // The room's Demo switch turns the demo reports on or off: reload rooms and any open machine.
  const demoSwitch = !!S.demoNotice, lastSwitch = useRef(demoSwitch);
  useEffect(() => {
    // Only when the switch actually changes (not on first render, nor React's second dev run).
    if (lastSwitch.current === demoSwitch) return;
    lastSwitch.current = demoSwitch;
    if (!apiEnabled) return;
    void syncLive().then(() => inBatches(S.machines.filter(m => m.live && m.detailed), 2, m => refreshMachine(m.id)));
  }, [demoSwitch]);

  const sf = UI.surface, running = S.loads.filter(l => !l.done).length;
  if (apiEnabled && UI.live.state !== 'ok') {
    if (ADMIN) return <AdminBoot text="Loading rooms and machines…" error={UI.live.state === 'error' ? UI.live.error : undefined} onRetry={() => syncLive()} />;
    const loading = <div className="phone"><Screen dark><h1 className="title48 light">UCLA<br />Laundry Tracker</h1><div className="px24">{UI.live.state === 'error' ? <><p role="alert">{UI.live.error}</p><button className="btn b-yellow" onClick={() => syncLive()}>Retry connection</button></> : <p role="status">Loading laundry rooms…</p>}</div></Screen></div>;
    return SOLO ? <main className="solo">{loading}</main> : <main className="stage"><div className="phone-wrap">{loading}</div></main>;
  }
  if (SOLO) return sf === 'admin' ? <>{apiEnabled ? null : <p className="px24 admin-note">Sample data: staff actions stay in this browser.</p>}<DemoDataNote /><Admin /></> : (
    <main className="solo"><DemoDataNote /><div className={'phone' + (sf === 'web' ? ' web' : '')}>{sf === 'web' ? <WebPhone /> : <AppPhone />}</div></main>
  );
  const views: [Surface, string, string][] = [['app', 'phone', 'Student app'], ['web', 'globe', 'QR website'], ['admin', 'monitor', 'Admin']];
  return (
    <>
      <header className="pbar">
        <div className="pb-brand"><span className="app-i">{I('washer', 16)}</span><b>UCLA Laundry Tracker</b><em>{apiEnabled ? (demoReportsOn() ? `Live reporting · +${DEMO_REPORTS.toLocaleString()} demo reports` : 'Live reporting · demo inventory') : 'Prototype'}</em></div>
        <nav className="pb-tabs" aria-label="Prototype views">{views.map(([k, ic, l]) => (
          <a key={k} href={'#' + k} aria-label={l} className={sf === k ? 'on' : ''} aria-current={sf === k ? 'page' : undefined}>{I(ic, 16)}<span>{l}</span></a>))}
        </nav>
        <div className="pb-demo">
          <select className="theme-pick" aria-label="Day or night look" value={appearance()} onChange={e => setAppearance(e.target.value as Appearance)}>
            <option value="auto">Auto (phone setting)</option><option value="day">Day · Westwood Sky</option><option value="night">Night · Bruin Night</option>
          </select>
          <span className="clock" title="Prototype clock">{I('timer', 15)}{clock(now())}</span>
          <button type="button" disabled={apiEnabled} onClick={() => { S.clock += 5 * 60e3; emit(); }} title="Move the clock forward 5 minutes">+5 min</button>
          <button type="button" className="fin" onClick={A.finishAll} title="End every running timer now" aria-label={'Finish my loads' + (running ? ` (${running})` : '')}>{I('forward', 15)}<span className="lbl-long">Finish my loads{running ? ` (${running})` : ''}</span></button>
          <button type="button" className="ic-only" onClick={resetAll} title="Reset demo data" aria-label="Reset demo data">{I('reset', 15)}</button>
        </div>
      </header>
      <main className={'stage s-' + sf}>
        {sf === 'admin' ? <>{apiEnabled ? null : <p className="px24">Sample data: staff actions stay in this browser.</p>}<Admin /></> : (
          <>
            <div className="phone-wrap"><div className={'phone' + (sf === 'web' ? ' web' : '')}>{sf === 'web' ? <WebPhone /> : <AppPhone />}</div></div>
            <Guide sf={sf} />
          </>
        )}
      </main>
    </>
  );
}
