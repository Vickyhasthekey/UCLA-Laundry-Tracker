// Room screen: shared by the app (Room tab) and the QR website.
import { useEffect, useState } from 'react';
import { S, UI, emit, go, sheet, toast } from '../store';
import { Btn, Chip, DemoNote, I, Tile } from '../components/ui';
import { FloorMap } from '../components/FloorMap';
import { canStart, counts, isWorking, lower, mName, room, rowFor, settingText } from '../lib/machines';
import * as A from '../lib/actions';
import { demoInventoryEnabled, inventoryView } from '../lib/demo-inventory';
import { refreshRoom } from '../lib/live';
import { Screen } from './Screen';
import type { Kind, LoadPrefs, Machine, Row, Setting } from '../types';

const loadTitle = (L: LoadPrefs) => `${L.thick} ${L.fabric.toLowerCase()} · ${L.full}`;

function YourLoad({ rid }: { rid: string }) {
  const L = S.load;
  // With live data, a running personal timer gets its own card under Your load.
  const running = S.source === 'live' ? S.loads.filter(l => !l.done && S.machines.some(m => m.id === l.machineId && m.room === rid)) : [], first = running[0];
  return (
    <>
      <div className="px mb16"><div className="yourload"><span className="tabmark" /><span className="yl-i">{I('shirt', 24)}</span>
        <span className="yl-t"><b>{L ? loadTitle(L) : 'Your load'}</b><span>{L ? L.need + (L.avoid ? ' · avoid shrinking' : '') : 'Not set yet'}</span></span>
        <button type="button" className="yl-b" onClick={() => sheet('load')}>{L ? 'Edit' : 'Tune'}</button>
        {L ? <button type="button" className="yl-x" aria-label="Clear your load" onClick={() => { S.load = null; emit(); }}>{I('x', 16)}</button> : null}
      </div></div>
      {first ? <div className="px mb16"><div className="yourload personal-timer" style={{ background: 'var(--blue, #add5f0)' }}><span className="tabmark" /><span className="yl-i">{I('timer', 24)}</span><span className="yl-t"><b>Personal laundry timer</b><span>{running.length} running · saved in this browser</span></span><button type="button" className="yl-b" onClick={() => go('timer', { loadId: first.id })}>View timer</button></div></div> : null}
    </>
  );
}

function Machines({ rid, view, open }: { rid: string; view: 'grid' | 'map'; open: (m: Machine) => void }) {
  const preview = demoInventoryEnabled(rid);
  const kind = S.kindTab, cw = counts(rid, 'washer'), cd = counts(rid, 'dryer'), c = kind === 'washer' ? cw : cd;
  if (view === 'map') return (
    <>
      <div className="sum2 px">
        <button type="button" className="sumcard green" onClick={() => { S.view = 'grid'; S.kindTab = 'washer'; emit(); }}><span>Washers</span><b>{(S.source === 'live' && !preview) ? `${cw.total} total` : `${cw.free} free`}</b><em>{cw.working}/{cw.total} {(S.source === 'live' && !preview) ? 'reported working' : 'working'}</em></button>
        <button type="button" className="sumcard blue" onClick={() => { S.view = 'grid'; S.kindTab = 'dryer'; emit(); }}><span>Dryers</span><b>{(S.source === 'live' && !preview) ? `${cd.total} total` : `${cd.free} free`}</b><em>{cd.working}/{cd.total} {(S.source === 'live' && !preview) ? 'reported working' : 'working'}</em></button>
      </div>
      <p className="hint px24">Tap a machine to open it</p>
      <div className="px"><div className="mapcard"><FloorMap roomId={rid} onPick={open} /></div></div>
    </>
  );
  const ms = S.machines.filter(m => m.room === rid && m.kind === kind).sort((a, b) => a.num - b.num);
  return (
    <>
      <div className="pills px">
        <Chip dark sel={kind === 'washer'} count={(S.source === 'live' && !preview) ? cw.total + ' total' : cw.free + ' free'} onClick={() => { S.kindTab = 'washer'; emit(); }}>Washers</Chip>
        <Chip dark sel={kind === 'dryer'} count={(S.source === 'live' && !preview) ? cd.total + ' total' : cd.free + ' free'} onClick={() => { S.kindTab = 'dryer'; emit(); }}>Dryers</Chip>
      </div>
      <p className="sub px24">{c.working} of {c.total} {(S.source === 'live' && !preview) ? 'reported working' : 'working'}</p>
      {(S.source === 'live' && !preview) && !room(rid).demo ? <p className="sm px24">WASH: {ms.some(m => m.availabilityState === 'connected') ? `${ms.filter(m => m.availability === 'available').length} available · ${ms.filter(m => m.availability === 'in_use').length} in use · ${ms.filter(m => !m.availability || m.availability === 'unknown').length} unknown` : 'availability unknown · waiting for a verified room code'}</p> : null}
      {ms.length ? <div className="grid px">{ms.map(m => <Tile key={m.id} m={m} onClick={() => open(m)} />)}</div>
        : <div className="px"><div className="empty dark">No {kind}s in this room yet.</div></div>}
    </>
  );
}

function pickSetting(L: LoadPrefs, kind: Kind, m: Machine): Setting {
  if (kind === 'washer') return { heat: L.fabric === 'Delicate' ? 'delicate' : L.colors === 'Lights' ? 'warm' : 'cold', extra: 0 };
  const heat = (L.avoid || L.fabric === 'Delicate') ? 'low' : 'medium', r = rowFor(m, heat);
  return { heat, extra: r && r.d ? r.extra : (L.thick === 'Thick' || L.full === 'Full' ? 9 : 0) };
}

interface Pick { m: Machine; set: Setting; r?: Row; score: number; tag?: string }
function Picks({ rid, open }: { rid: string; open: (m: Machine) => void }) {
  const [all, setAll] = useState(false), [probs, setProbs] = useState(false);
  const L = S.load as LoadPrefs, needW = L.need !== 'Dry', needD = L.need !== 'Wash';
  // Rooms from the API have no per-setting stats yet (and no /recommendations endpoint), so their
  // picks rank on this device from what students reported: working first, then no recent reports,
  // then caution. Out of order, in use and your own running machine are left out.
  const liveRoom = !!room(rid).live;
  const rank = (kind: Kind): Pick[] => S.machines.filter(m => m.room === rid && m.kind === kind && m.status === 'free')
    .map(m => { const set = pickSetting(L, kind, m), r = rowFor(m, set.heat); return { m, set, r, score: r && r.d ? (r.n + 1) / (r.d + 2) + r.d / 200 : 0.2 }; })
    .sort((a, b) => b.score - a.score);
  const ORDER: Partial<Record<Machine['status'], number>> = { free: 0, working: 0, unknown: 1, unconfirmed: 1, caution: 2, review: 3 };
  const rankLive = (kind: Kind): Pick[] => S.machines.filter(m => m.room === rid && m.kind === kind).map(inventoryView)
    .filter(m => canStart(m) && ORDER[m.status] !== undefined)
    .sort((a, b) => ORDER[a.status]! - ORDER[b.status]! || a.num - b.num)
    .map(m => ({ m, set: pickSetting(L, kind, m), score: 0 }));
  const ranked = (kind: Kind) => liveRoom ? rankLive(kind) : rank(kind);
  const picks: Pick[] = [];
  if (needW) { const w = ranked('washer'); if (w[0]) picks.push({ ...w[0], tag: 'Best washer' }); if (!needD && w[1]) picks.push({ ...w[1], tag: 'Also good' }); }
  if (needD) { const d = ranked('dryer'); if (d[0]) picks.push({ ...d[0], tag: 'Best dryer' }); if (d[1]) picks.push({ ...d[1], tag: 'Also good' }); }
  const ids = new Set(picks.map(p => p.m.id));
  const others = S.machines.filter(m => m.room === rid && !ids.has(m.id)).sort((a, b) => a.kind === b.kind ? a.num - b.num : a.kind === 'washer' ? -1 : 1);
  // "No recent reports" isn't a problem: list only machines students reported trouble with.
  const problems = S.machines.filter(m => m.room === rid).map(inventoryView).filter(m => !isWorking(m) && m.status !== 'unknown').sort((a, b) => a.num - b.num);
  const probText = ([['dryer', 'Dryers'], ['washer', 'Washers']] as const).map(([k, w]) => { const l = problems.filter(m => m.kind === k).map(m => m.num); return l.length ? `${w} ${l.join(', ')}` : null; }).filter(Boolean).join(' · ') || 'None right now';
  const liveLine = (m: Machine) => m.status === 'free' || m.status === 'working' ? 'Reported working' : m.status === 'caution' ? `Caution${m.issue ? ' · ' + lower(m.issue.text) : ''}` : m.status === 'review' ? 'Under review' : 'No recent reports';
  const line = (p: Pick) => liveRoom ? liveLine(p.m) : p.r && p.r.d ? (p.m.kind === 'dryer' ? `${p.r.n} of ${p.r.d} dry first try` : `${p.r.n} of ${p.r.d} loads worked`) : 'Few reports yet';
  const colors = ['green', 'blue', 'grey'];
  return (
    <>
      <p className="lbl">Best for your load</p>
      <div className="px stack10">
        {picks.length ? picks.map((p, i) => (
          <button type="button" key={p.m.id} className={'pick ' + colors[i % 3]} onClick={() => { S.preset = { ...(S.preset || {}), [p.m.id]: p.set }; go('machine', { id: p.m.id }); }}>
            <span className="tabmark" /><span className="pk-n">{p.m.num}</span>
            <span className="pk-t"><em>{p.tag}</em><b>{mName(p.m)}</b><span>{line(p)} · {settingText(p.m.kind, p.set)}</span></span><span className="pk-c">Choose</span>
          </button>))
          : <div className="empty dark">{liveRoom ? 'No machines without reported problems right now.' : 'No free machines for this load right now. Check back in a few minutes.'}</div>}
      </div>
      <div className="px stack8 mt16">
        <button type="button" className="drow" aria-expanded={all ? 'true' : 'false'} onClick={() => setAll(!all)}><span><b>Other machines</b><em>{others.length} others · less data</em></span>{I(all ? 'chevron-down' : 'chevron-right', 18)}</button>
        {all ? <div className="grid">{others.map(m => <Tile key={m.id} m={m} onClick={() => open(m)} />)}</div> : null}
        <button type="button" className="drow" aria-expanded={probs ? 'true' : 'false'} onClick={() => setProbs(!probs)}><i className="dot coral" /><span><b>Problems</b><em>{probText}</em></span>{I(probs ? 'chevron-down' : 'chevron-right', 18)}</button>
        {probs && problems.length ? <div className="grid">{problems.map(m => <Tile key={m.id} m={m} onClick={() => open(m)} />)}</div> : null}
      </div>
    </>
  );
}

export function RoomView({ mode }: { mode?: 'web' }) {
  const web = mode === 'web', rid = web ? UI.web.room : S.viewRoom, R = room(rid);
  const isHome = web ? S.webHome === rid : S.home === rid, view = R.hasMap ? S.view : 'grid';
  const open = (m: Machine) => { if (m.status === 'unconfirmed') { UI.pop = { id: m.id }; emit(); } else go('machine', { id: m.id }); };
  const live = UI.live;
  const [refreshing, setRefreshing] = useState(false), [fresh, setFresh] = useState(0);
  useEffect(() => { if (!fresh) return; const t = setTimeout(() => setFresh(0), 700); return () => clearTimeout(t); }, [fresh]);
  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try { await refreshRoom(rid); if (!UI.live.error) { setFresh(Date.now()); toast('Room updated'); } } finally { setRefreshing(false); }
  };
  useEffect(() => {
    if (!R.live) return;
    refreshRoom(rid);
    const t = setInterval(() => refreshRoom(rid), 30e3);
    return () => clearInterval(t);
  }, [rid, R.live]);
  return (
    <Screen dark pb={web ? 40 : 140} onRefresh={R.live ? refresh : undefined}>
      {web ? <div className="getapp"><span className="app-i">{I('washer', 16)}</span><span><b>Student view</b><em>Reports and personal timers</em></span><Btn kind="black" small onClick={() => sheet('getApp')}>Open app view</Btn></div> : null}
      <div className="rhead">
        <div className="rtop">
          {web ? <span className="rlabel">Laundry room</span> : <button type="button" className="rlabel" onClick={() => sheet('rooms')}>{isHome ? 'Home room' : 'Laundry room'}{I('chevron-down', 16)}</button>}
          <div className="room-controls">
          {R.hasMap && R.live ? <button type="button" className={'chip dark' + (S.demoNotice ? ' sel' : '')} aria-pressed={!!S.demoNotice} aria-controls="inventory-demo-notice" onClick={A.toggleDemoNotice}>Demo</button> : null}
          {R.live ? <button type="button" className={'rbtn' + (refreshing ? ' busy' : '')} aria-label={refreshing ? 'Refreshing room' : 'Refresh room'} title="Refresh room" disabled={refreshing} onClick={refresh}>{I('refresh', 20)}</button> : null}
          {R.hasMap ? (
            <div className="vtog" role="group" aria-label="View">
              <button type="button" className={view === 'grid' ? 'on' : ''} aria-pressed={view === 'grid' ? 'true' : 'false'} aria-label="Grid view" onClick={() => { S.view = 'grid'; emit(); }}>{I('dots', 20)}</button>
              <button type="button" className={view === 'map' ? 'on' : ''} aria-pressed={view === 'map' ? 'true' : 'false'} aria-label="Map view" onClick={() => { S.view = 'map'; emit(); }}>{I('map', 20)}</button>
            </div>) : null}
          </div>
        </div>
        <h1 className="roomname">{R.name}</h1>
        {R.live && live.state === 'loading' ? <p className="sub live-note">Loading the latest reports…</p> : null}
        {R.live && live.error ? <p className="sub live-note" role="alert">{live.error}</p> : null}
        {!isHome ? <div className="sethome"><Btn kind="grey" icon="home" small onClick={() => { if (web) { S.webHome = rid; toast('Saved in this browser'); } else A.setHome(rid); }}>Set as home</Btn></div> : null}
      </div>
      {R.hasMap && R.live && S.demoNotice ? <div id="inventory-demo-notice" className="map-demo-notice" role="status"><DemoNote dark>Demo layout and inventory. Reports are shared; AI tips and personal timers are connected.</DemoNote></div> : null}
      <div className={fresh ? 'fresh' : undefined}>
        <YourLoad rid={rid} />
        {S.load && view === 'grid' ? <Picks rid={rid} open={open} /> : <Machines rid={rid} view={view} open={open} />}
      </div>
      <div className="px mt16"><button type="button" className="linkrow dark" disabled={!!R.demo} onClick={() => sheet('info', { topic: 'wash' })}><span>Report a broken machine to WASH</span>{I('arrow-up-right', 18)}</button></div>
    </Screen>
  );
}
