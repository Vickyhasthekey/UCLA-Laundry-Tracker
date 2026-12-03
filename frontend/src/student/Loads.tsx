// Timer screen and the My loads tab. Timers live in this browser only.
import { S, UI, now, go, back, sheet } from '../store';
import { Btn, I, IconBtn, Toggle } from '../components/ui';
import { byId, clock, heatShort, mName, mmss, room, settingText } from '../lib/machines';
import * as A from '../lib/actions';
import { weekStats } from '../lib/weekstats';
import { Screen } from './Screen';
import { RateTray } from './RateTray';
import type { Load } from '../types';

export function Timer({ loadId }: { loadId: string }) {
  const L = S.loads.find(l => l.id === loadId);
  const m = L && byId(L.machineId);
  if (!L || !m) return (
    <Screen>
      <div className="topbar"><div className="tb-l"><IconBtn icon="chevron-left" label="Back" onClick={back} /><span className="muted">{UI.surface === 'web' ? 'Back' : 'My loads'}</span></div></div>
      <div className="px mt24"><div className="empty">This timer has ended. Your load is in My loads history.</div></div>
    </Screen>
  );
  const left = L.endsAt - now(), total = L.endsAt - L.startedAt;
  const el = L.done ? 30 : Math.min(30, Math.floor(30 * (1 - left / total)));
  const tray = L.done ? <RateTray load={L} /> : (
    <div className="tray">
      <div className="stats3">
        <div className="stat"><span>Ends</span><b>{clock(L.endsAt)}</b></div>
        <div className="stat"><span>{L.kind === 'dryer' ? 'Heat' : 'Wash'}</span><b>{heatShort(L.setting.heat)}</b></div>
        {L.kind === 'dryer' ? <div className="stat yellow"><span>Extra</span><b>{L.setting.extra ? '+' + L.setting.extra : '0'}<small>min</small></b></div>
          : <div className="stat yellow"><span>Length</span><b>{Math.round((L.endsAt - L.startedAt) / 60e3)}<small>min</small></b></div>}
      </div>
      <div className="trow"><span className="ti">{I('bell', 18)}</span><span>{m.live ? 'Show a reminder while this page is open' : 'Ping me when it’s done'}</span><Toggle dark on={L.ping} label="Ping me when it’s done" onClick={() => A.togglePing(L)} /></div>
      {m.live ? <div className="trow"><span className="ti">{I('bell', 18)}</span><span>Alert me even if I close this page</span><Toggle dark on={!!L.push} label="Alert me even if I close this page" onClick={() => A.togglePush(L)} /></div> : null}
      <div className="row2">
        {L.kind === 'dryer' ? <Btn kind="grey" icon="plus" full onClick={() => A.addTime(L, 9)}>+9 min</Btn> : null}
        <Btn kind="dark" full onClick={() => sheet('cancel', { loadId: L.id })}>Cancel</Btn>
      </div>
    </div>
  );
  return (
    <Screen pb={330} overlay={tray}>
      <div className="topbar">
        <div className="tb-l"><IconBtn icon="chevron-left" label="Back" onClick={back} /><span className="muted">{UI.surface === 'web' ? 'Back' : 'My loads'}</span></div>
        <IconBtn icon="pin" label={`Where ${mName(m)} is`} onClick={() => sheet('location', { id: m.id })} />
      </div>
      <div className="px24 mt16"><b className="t20">{mName(m)}</b><p className="muted m0">{settingText(L.kind, L.setting)} · {room(m.room).name}</p></div>
      <div className="bigtime" role="timer" aria-live="off">{L.done ? 'Done' : mmss(left)}</div>
      <div className="ends px24">{L.done ? <span>{m.live ? 'Timer finished. Check the machine.' : 'Grab your laundry.'}</span> : <><span>left,</span><mark>done at {clock(L.endsAt)}</mark></>}</div>
      <div className="ticks px24" aria-hidden="true">{Array.from({ length: 30 }, (_, i) => <i key={i} className={i < el ? 'on' : ''} />)}</div>
      <div className="tlabels px24"><span>Started {clock(L.startedAt)}</span><span>{clock(L.endsAt)}</span></div>
    </Screen>
  );
}

function RunCard({ l }: { l: Load }) {
  const m = byId(l.machineId); if (!m) return null;
  const left = l.endsAt - now(), pct = Math.min(1, Math.max(0, 1 - left / (l.endsAt - l.startedAt)));
  return (
    <button type="button" className={'runcard ' + (l.kind === 'dryer' ? 'yellow' : 'blue')} onClick={() => go('timer', { loadId: l.id })}>
      <span className="tabmark" />
      <span className="rc-h"><span className="thumb">{m.num}</span><span className="rc-t"><b>{mName(m)}</b><em>{settingText(l.kind, l.setting)}</em></span><span className="rc-go">{I('arrow-up-right', 18)}</span></span>
      <span className="rc-s"><span className="phase">{m.live ? 'Your timer' : l.kind === 'dryer' ? 'Drying' : 'Washing'}</span><b>{Math.max(1, Math.ceil(left / 60e3))} min left</b></span>
      <span className="prog"><i style={{ width: `${pct * 100}%` }} /><u style={{ left: `${pct * 100}%` }} /></span>
      <span className="rc-f"><span>Started {clock(l.startedAt)}</span><span>Done ~{clock(l.endsAt)}</span></span>
    </button>
  );
}

export function MyLoads() {
  const run = S.loads.filter(l => !l.done), done = S.loads.filter(l => l.done);
  // This week = Monday 00:00 local time to now; see lib/weekstats.ts for what each tile counts.
  const wk = weekStats(S.history, S.loads, now(), { liveOnly: S.source === 'live' });
  return (
    <Screen dark pb={140}>
      <h1 className="title56 light">My loads</h1>
      <div className="px"><Btn kind="grey" icon="plus" full onClick={() => { if (S.source === 'live') { UI.app.tab = 'room'; UI.app.stack = []; A.viewRoom(S.viewRoom); } else sheet('load'); }}>Choose a machine</Btn></div>
      {done.length ? (
        <>
          <p className="lbl">Done · how did it go?</p>
          <div className="px stack10">{done.map(l => {
            const m = byId(l.machineId); if (!m) return null;
            return <button type="button" key={l.id} className="donecard" onClick={() => sheet('rate', { loadId: l.id })}><span className="thumb yellow">{m.num}</span><span className="rc-t"><b>{m.live ? `Timer finished · ${mName(m)}` : `${mName(m)} is done`}</b><em>{m.live ? 'Check the machine, then report how it went' : 'Tap to rate it · helps the next person'}</em></span>{I('chevron-right', 18)}</button>;
          })}</div>
        </>
      ) : null}
      <p className="lbl">Running</p>
      <div className="px stack10">{run.length ? run.map(l => <RunCard key={l.id} l={l} />) : <div className="empty dark">Nothing running. Open a free machine in Room and tap Start, or use Start a load.</div>}</div>
      <p className="lbl">This week</p>
      <div className="px stats3">
        <div className="stat coral"><span>Loads</span><b>{wk.loads}</b></div>
        <div className="stat green"><span>Dry 1st try</span>{wk.dryRated ? <b>{wk.dryFirst}<small>/{wk.dryRated}</small></b> : <b aria-label="No rated dryer loads yet">–</b>}</div>
        <div className="stat blue"><span>Avg cycle</span>{wk.avgMin != null ? <b>{wk.avgMin}<small>min</small></b> : <b aria-label="No finished loads yet">–</b>}</div>
      </div>
      {wk.loads ? null : <p className="hint px24">No finished timers since Monday. Your loads, dryness ratings and cycle times will show here.</p>}
    </Screen>
  );
}
