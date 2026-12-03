// Machine page: status, best setting with the heat dial, map, history and recent reports.
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { S, UI, emit, go, back, replaceTop, sheet, setTab, toast } from '../store';
import { Btn, Chip, DemoNote, I, IconBtn, Sticker } from '../components/ui';
import { FloorMap } from '../components/FloorMap';
import { HandNote, History, WhatWorked } from '../components/MachineInfo';
import { EXTRAS, HEATS } from '../data/sample';
import { ago, bestRow, byId, canStart, handParts, mName, room, sentence, shortSetting } from '../lib/machines';
import { refreshAvailability, refreshMachine, live as liveApi } from '../lib/live';
import { availabilityText } from '../lib/availability';
import { inventoryView } from '../lib/demo-inventory';
import * as A from '../lib/actions';
import { Screen } from './Screen';
import { RateTray } from './RateTray';
import type { Kind, Machine, MachineReport, Setting } from '../types';

const ANG = [-135, -45, 135, 45];
function Dial({ kind, set, onSet, onStart, disabled, personal }: { kind: Kind; set: Setting; onSet: (s: Setting) => void; onStart: () => void; disabled?: boolean; personal?: boolean }) {
  const opts = HEATS[kind], idx = Math.max(0, opts.findIndex(o => o[0] === set.heat)), a = ANG[idx];
  const ref = useRef<SVGSVGElement>(null), drag = useRef(false);
  const pick = (e: PointerEvent) => {
    if (!ref.current) return;
    const b = ref.current.getBoundingClientRect();
    const deg = Math.atan2(e.clientY - (b.top + b.height / 2), e.clientX - (b.left + b.width / 2)) * 180 / Math.PI;
    let bi = 0, bd = 999; ANG.forEach((g, i) => { const d = Math.abs(((deg - g + 540) % 360) - 180); if (d < bd) { bd = d; bi = i; } });
    if (opts[bi][0] !== set.heat) onSet({ ...set, heat: opts[bi][0] });
  };
  const P = (d: number, r: number) => [100 + r * Math.cos(d * Math.PI / 180), 100 + r * Math.sin(d * Math.PI / 180)];
  const [x1, y1] = P(a - 24, 92), [x2, y2] = P(a + 24, 92), [kx, ky] = P(a, 92);
  const ticks: ReactNode[] = [];
  for (let d = 0; d < 360; d += 15) { if (ANG.some(g => ((d - g) % 360 + 360) % 360 === 0)) continue; const [tx, ty] = P(d, 74); ticks.push(<circle key={d} cx={tx} cy={ty} r="2" fill="rgba(17,17,17,.25)" />); }
  return (
    <div className="dialwrap">
      <div className="dial">
        <svg ref={ref} viewBox="0 0 200 200" className="dial-svg" aria-hidden="true"
          onPointerDown={e => { drag.current = true; e.currentTarget.setPointerCapture(e.pointerId); pick(e); }}
          onPointerMove={e => { if (drag.current) pick(e); }} onPointerUp={() => { drag.current = false; }}>
          <circle cx="100" cy="100" r="100" fill="#E6E6E6" /><circle cx="100" cy="100" r="92" fill="none" stroke="rgba(17,17,17,.08)" strokeWidth="16" />
          <path d={`M${x1} ${y1} A92 92 0 0 1 ${x2} ${y2}`} stroke="#111" strokeWidth="16" fill="none" />{ticks}
          <circle cx={kx} cy={ky} r="10" style={{ fill: 'var(--yellow)' }} stroke="#111" strokeWidth="2.5" />
        </svg>
        <button type="button" className="dial-start" onClick={onStart} disabled={disabled}><b>{disabled ? 'Preview' : personal ? 'Start timer' : 'Start'}</b><span>{shortSetting(kind, set)}</span></button>
        {opts.map(([k, l], i) => <button type="button" key={k} className={'dial-opt p' + i + (set.heat === k ? ' sel' : '')} aria-pressed={set.heat === k ? 'true' : 'false'} onClick={() => onSet({ ...set, heat: k })}>{l}</button>)}
      </div>
      <div className="extras" role="group" aria-label={kind === 'dryer' ? 'Extra time' : 'Rinse'}>{EXTRAS[kind].map(([v, l]) => <Chip key={v} sel={set.extra === v} onClick={() => onSet({ ...set, extra: v })}>{l}</Chip>)}</div>
      <p className="hint-c">{personal ? 'Start the machine yourself, then tap Start timer. This does not operate the machine.' : 'Turn the dial or tap a setting, then tap Start'}</p>
    </div>
  );
}

function ReportRow({ r, m }: { r: MachineReport; m: Machine }) {
  const [undoing, setUndoing] = useState(false);
  const undo = async () => { if (!m.live) { A.undoDemo(m, r.id); return; } if (undoing) return; setUndoing(true); const error = await liveApi.undo(m, r.id); if (error) { toast(error); setUndoing(false); } else toast('Report undone. The submission cooldown still applies.'); };
  const [c, i] = r.kind === 'worked' ? ['green', 'check'] : r.kind === 'broken' ? ['coral', 'flag'] : ['yellow', 'alert'];
  return (
    <div className="rrow"><span className={'ri ' + c}>{I(i, 15)}</span><span className="rt">{r.text}{r.mine ? <em> · you</em> : null}</span>
      {r.mine ? <button type="button" className="same" disabled={undoing} onClick={undo}>{undoing ? 'Undoing…' : 'Undo report'}</button> : !m.live && !r.mine && r.kind !== 'worked' ? <button type="button" className={'same' + (r.mineSame ? ' on' : '')} disabled={!!r.mineSame} onClick={() => A.sameHere(m, r)} aria-label={`Same here: ${r.text}`}>{r.mineSame ? 'Same ✓' : 'Same'}{r.same ? <b>{r.same}</b> : null}</button> : null}
      <span className="rtime">{ago(r.at, true)}</span>
    </div>
  );
}

function findFree(m: Machine) {
  S.kindTab = m.kind; S.view = 'grid';
  if (UI.surface === 'web') { UI.web.stack = []; emit(); return; }
  S.viewRoom = m.room; setTab('room');
}

export function MachinePage({ id, web }: { id: string; web?: boolean }) {
  const m = byId(id);
  const best = m ? bestRow(m) : { heat: 'medium' as const, extra: 0, n: 0, d: 0 };
  const [set, setSet] = useState<Setting>(() => (S.preset && S.preset[id]) || { heat: best.heat, extra: best.extra });
  const [minutes, setMinutes] = useState(() => String(S.durations?.[id] ?? m?.cycleMin ?? 30));
  const mapRef = useRef<HTMLElement>(null);
  const live = !!m?.live;
  // Runs again when API data replaces the sample machine (e.g. a QR link opened before it loaded).
  useEffect(() => { if (!live) return; refreshMachine(id); const roomId = byId(id)?.room; if (!roomId) return; refreshAvailability(roomId); const t = setInterval(() => refreshAvailability(roomId), 60e3); return () => clearInterval(t); }, [id, live]);
  if (!m) return <Screen><div className="topbar"><IconBtn icon="chevron-left" label="Back" onClick={back} /></div><p className="px24">This machine isn’t here anymore.</p></Screen>;
  const baseMinutes = Number(minutes), extraMinutes = m.kind === 'dryer' ? set.extra : 0;
  const totalMinutes = Number.isInteger(baseMinutes) && baseMinutes >= 1 && baseMinutes <= 180 ? baseMinutes + extraMinutes : null;

  const displayed = inventoryView(m);
  const [lead, rest] = sentence(displayed), R = room(m.room), startable = canStart(m), watching = !!S.watch[id];
  const doneLoad = S.loads.find(l => l.machineId === id && l.done);
  const [main, circ] = handParts(m.kind, best), total = m.rows.reduce((t, r) => t + r.d, 0);
  const notify = () => web ? sheet('getApp') : A.toggleWatch(m);
  const acts: ReactNode[] = [];
  if (m.mine) acts.push(<Btn key="timer" icon="timer" onClick={() => { if (web) { go('timer', { loadId: m.mine || undefined }); return; } UI.app.tab = 'loads'; UI.app.stack = [{ screen: 'timer', loadId: m.mine || undefined, k: Date.now() }]; emit(); }}>Open your timer</Btn>);
  else if (m.status === 'inuse') {
    acts.push(<Btn key="notify" kind={watching ? 'black' : 'grey'} icon="bell" onClick={notify}>{watching ? 'We’ll ping you' : 'Notify me'}</Btn>);
    acts.push(<Btn key="find" icon="search" onClick={() => findFree(m)}>Find a free {m.kind}</Btn>);
  } else if (m.status === 'out') acts.push(<Btn key="notify" icon="bell" disabled={live} onClick={notify}>{live ? 'Alerts · coming later' : watching ? 'We’ll ping you when fixed' : 'Notify me when fixed'}</Btn>);
  acts.push(<Btn key="tips" kind="grey" icon="sparkles" onClick={() => go('helper', { id })}>{m.live ? 'Clothes tips (AI)' : 'Clothes tips · demo'}</Btn>);
  acts.push(<Btn key="report" kind="grey" icon="flag" onClick={() => go('report', { id })}>Report</Btn>);
  const bestSec = (
    <section className="sec" key="best">
      <div className="sec-head"><h3>{live ? 'Choose a setting:' : 'Best setting:'}</h3><span className="sm muted">{live ? 'Not a recommendation' : `${total} reports`}</span></div>
      <p className="sm muted px8">{live ? 'Check the machine and clothing care labels' : 'Most loads'}</p>
      <HandNote main={live ? 'Choose with care' : main} circ={live ? 'Check clothing labels' : circ} note={live ? 'Use Clothes tips for AI guidance; check the care label first' : best.d ? `worked ${best.n} of ${best.d} times` : 'few reports yet'} />
      {live && !startable && !m.mine ? <p className="sm px24">Personal timer unavailable: {m.availability === 'in_use' ? 'WASH marks this machine as in use.' : m.availability === 'out_of_service' ? 'WASH marks this machine as out of service.' : m.status === 'out' ? 'shared reports mark this machine as out of order.' : 'this machine is in use.'}You can still get AI clothing tips.</p> : null}
      {startable && live ? <div className="px24 mt16"><label htmlFor="timer-duration"><b>{m.kind === 'dryer' ? 'Base cycle time (minutes)' : 'Timer duration (minutes)'}</b></label><input id="timer-duration" type="number" min="1" max="180" step="1" value={minutes} onChange={e => setMinutes(e.target.value)} style={{ width: '100%', padding: 12, marginTop: 8, borderRadius: 12, border: '1px solid #aaa', font: 'inherit' }} /><p className="sm muted">{m.kind === 'dryer' ? 'Enter the base cycle time shown on your machine. Extra minutes selected below are added automatically.' : 'Enter the cycle time shown on your machine. Saved in this browser.'}</p>{totalMinutes !== null ? <p className="sm"><b>Total timer: {totalMinutes} min</b>{extraMinutes ? ` (${baseMinutes} + ${extraMinutes} extra)` : null}</p> : null}</div> : null}
      {startable ? <Dial personal={live} kind={m.kind} set={set} onSet={setSet} onStart={() => { if (S.preset) delete S.preset[id]; A.startLoad(m, set, live ? Number(minutes) : undefined); }} /> : null}
      <WhatWorked m={m} />
    </section>
  );
  const mapSec = (
    <section className="sec" key="map" ref={mapRef}>
      <div className="mapcard"><div className="mc-h"><b>{m.loc}</b>{m.stack ? <span className="sm muted">{m.stack}</span> : null}</div>
        {R.hasMap ? <FloorMap roomId={m.room} selected={m.id} onPick={x => { if (x.id !== m.id) replaceTop('machine', { id: x.id }); }} /> : <p className="sm muted">This room isn’t mapped yet.</p>}
      </div>
    </section>
  );
  return (
    <Screen pb={doneLoad ? 250 : 60} overlay={doneLoad ? <RateTray load={doneLoad} /> : null}>
      <div className="topbar">
        <div className="tb-l"><IconBtn icon="chevron-left" label="Back" onClick={back} /><span className="muted">{R.name}</span></div>
        <IconBtn icon="pin" label="Show on map" onClick={() => mapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })} />
      </div>
      <div className="mtitle"><h1>{mName(m)}</h1><Sticker m={displayed} /></div>
      <div className="loc">{I('pin', 16)}<span>{m.loc}</span></div>
      <p className="status"><b>{lead}</b> {rest}</p>
      {displayed.demoInventory ? <><DemoNote>Sample colors only. Reports, AI tips and personal timers stay connected.</DemoNote><p className="sm px24"><b>Shared status:</b> {sentence(m).join(' ')}</p></> : null}
      {!m.live ? <DemoNote>Sample machines for the floor map. Reports and timers stay in this browser.</DemoNote> : null}
      {live ? <div className="px24"><button className="link" onClick={() => refreshMachine(id)}>Refresh reports</button><p className="sm"><b>WASH availability: {availabilityText(m.availability)}</b>{m.availabilityAt ? ` · checked ${new Date(m.availabilityAt).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}` : m.availabilityState === 'not_configured' ? ' · room code not added yet' : ' · could not retrieve live status'}</p>{m.mine ? <p className="sm">Your personal timer does not change this machine’s reported status.</p> : null}{UI.live.error ? <p role="alert">{UI.live.error}</p> : null}</div> : null}
      {!live && m.status === 'caution' ? <button type="button" className="caret" disabled={!!m.sameMine} onClick={() => A.sameHere(m)}><i />{m.sameMine ? 'Added your report. Thanks.' : 'Same here? Tap to add your report'}</button> : null}
      {m.status === 'unconfirmed' ? <div className="ask"><h3>Is it still broken?</h3><div className="row2"><Btn kind="grey" full onClick={() => A.confirmUnconf(m, true)}>Still broken</Btn><Btn full onClick={() => A.confirmUnconf(m, false)}>Works now</Btn></div></div> : null}
      <div className="actions">{acts}</div>
      {startable ? [bestSec, mapSec] : [mapSec, bestSec]}
      {live && !m.history?.length ? null : <section className="sec"><History m={m} /></section>}
      <section className="sec">
        <div className="sec-head"><h3>Recent reports</h3></div>
        <div className="card list">
          {m.reports.slice(0, 5).map(r => <ReportRow key={r.id} r={r} m={m} />)}
          {!m.reports.length ? <p className="sm muted">No reports yet.</p> : null}
        </div>
      </section>
      <section className="sec stack8">
        <button type="button" className="linkrow" onClick={() => sheet('info', { topic: 'refund' })}><span>Get your money back from WASH</span>{I('arrow-up-right', 18)}</button>
        <button type="button" className="linkrow" onClick={() => sheet('info', { topic: 'wash', id:m.id })}><span>Report a broken machine to WASH</span>{I('arrow-up-right', 18)}</button>
      </section>
    </Screen>
  );
}
