// Admin Insights: what students reported over the last 7, 14 or 30 days, and machine status now.
// Built from the same report feed as the inbox (no extra API). Charts are single-series and
// keep text in text colours; every chart has a hover/focus tooltip and a table view.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { S, UI, emit, now as clockNow } from '../store';
import { Chip, I } from '../components/ui';
import { ago, allRooms, byId, mName, room, tileCls } from '../lib/machines';
import { apiEnabled } from '../lib/transport';
import { byHour, duration, inRange, niceScale, perDay, previousProblems, RANGES, roomStatus, timeToFix, topMachines, topProblems, type Fact } from '../lib/insights';
import { feed } from './staffActions';

const LIVE = apiEnabled;
const fmtDay = (t: number, long = false) => new Date(t).toLocaleDateString(undefined, long ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'numeric', day: 'numeric' });
const hourName = (h: number) => `${h % 12 || 12}${h < 12 ? ' am' : ' pm'}`;
const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** Sample mode: the local inbox stands in for the feed (problems only). */
function sampleFacts(): Fact[] {
  return S.adminReports.map(r => ({ id: r.id, machineId: r.machineId, roomId: byId(r.machineId)?.room || '', at: r.at, problem: true,
    labels: r.problem.split(' · '), status: r.status, byStudent: false }));
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null), [w, setW] = useState(600);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el); setW(el.clientWidth); return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Tooltip shared by a chart: follows the hovered or focused mark. */
type Tip = { x: number; y: number; text: ReactNode } | null;
const TipBox = ({ tip, w }: { tip: Tip; w: number }) => tip ? <div className="ins-tip" style={{ left: Math.max(70, Math.min(w - 70, tip.x)), top: tip.y }} role="presentation">{tip.text}</div> : null;

/** Path for a column with a 4px rounded top and a square base. */
function col(x: number, y: number, w: number, h: number) {
  if (h <= 0) return '';
  const r = Math.min(4, h, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

interface ColDatum { key: string; value: number; tick?: string; tip: ReactNode; label: string }
/** Vertical columns from one baseline, clean y ticks, the tallest column labelled at its cap. */
function Columns({ data, height = 180, name }: { data: ColDatum[]; height?: number; name: string }) {
  const [ref, w] = useWidth<HTMLDivElement>(), [tip, setTip] = useState<Tip>(null);
  const L = 30, R = 8, T = 18, B = 24, iw = Math.max(10, w - L - R), ih = height - T - B;
  const max = Math.max(0, ...data.map(d => d.value)), { top, step } = niceScale(max);
  const slot = iw / data.length, bw = Math.max(2, Math.min(24, slot - 2));
  const y = (v: number) => T + ih - (v / top) * ih;
  const peak = max > 0 ? data.findIndex(d => d.value === max) : -1;
  return (
    <div className="ins-chart" ref={ref}>
      <svg width={w} height={height} role="group" aria-label={name}>
        {Array.from({ length: top / step + 1 }, (_, i) => i * step).map(v => <g key={v}>
          <line x1={L} x2={L + iw} y1={y(v)} y2={y(v)} className="ins-gl" />
          <text x={L - 6} y={y(v) + 4} textAnchor="end" className="ins-tick">{v}</text>
        </g>)}
        {data.map((d, i) => {
          const cx = L + slot * i + slot / 2, show = () => setTip({ x: cx, y: Math.min(y(d.value), T + ih - 4) - 8, text: d.tip });
          return <g key={d.key} tabIndex={0} role="img" aria-label={d.label} className="ins-hit" onMouseEnter={show} onFocus={show} onMouseLeave={() => setTip(null)} onBlur={() => setTip(null)}>
            <rect x={L + slot * i} y={T} width={slot} height={ih} fill="transparent" />
            <path d={col(cx - bw / 2, y(d.value), bw, T + ih - y(d.value))} className="ins-bar" />
            {i === peak ? <text x={cx} y={y(d.value) - 5} textAnchor="middle" className="ins-val">{d.value}</text> : null}
            {d.tick ? <text x={cx} y={height - 6} textAnchor="middle" className="ins-tick">{d.tick}</text> : null}
          </g>;
        })}
      </svg>
      <TipBox tip={tip} w={w} />
    </div>
  );
}

/** Horizontal bars, value at the tip. */
function Bars({ data, name, onPick, wide }: { data: { key: string; label: ReactNode; value: number; text: string }[]; name: string; onPick?: (key: string) => void; wide?: boolean }) {
  const max = Math.max(1, ...data.map(d => d.value));
  return (
    <ul className={'ins-bars' + (wide ? ' wide' : '')} aria-label={name}>{data.map(d => {
      const body = <><span className="ins-bl">{d.label}</span><span className="ins-track"><i style={{ width: `${(d.value / max) * 100}%` }} /><b>{d.value}</b></span></>;
      return <li key={d.key} title={d.text}>{onPick ? <button type="button" className="ins-brow" aria-label={d.text} onClick={() => onPick(d.key)}>{body}</button> : <span className="ins-brow" aria-label={d.text}>{body}</span>}</li>;
    })}</ul>
  );
}

function TableView({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return <details className="tview"><summary>Show as table</summary>
    <table className="atable"><thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table>
  </details>;
}

function Tile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return <div className="card ins-tile"><span className="sm muted">{label}</span><b>{value}</b>{sub ? <span className="sm">{sub}</span> : null}</div>;
}

const openEdit = (id: string) => { const m = byId(id); if (!m) return; Object.assign(UI.admin, { page: 'rooms', room: m.room, pageNo: 0 }); UI.modal = { type: 'edit', id }; emit(); };

export function Insights({ loading }: { loading?: boolean }) {
  const days = UI.admin.range || 7, rid = UI.admin.insRoom || 'all', now = clockNow();
  const all = LIVE ? feed.facts : sampleFacts();
  const facts = inRange(all, days, rid, now), problems = facts.filter(f => f.problem);
  const prev = previousProblems(all, days, rid, now), delta = prev === null ? null : problems.length - prev;
  const open = S.adminReports.filter(r => (r.status === 'New' || r.status === 'Needs a check') && (rid === 'all' || byId(r.machineId)?.room === rid)).length;
  const machines = S.machines.filter(m => rid === 'all' || m.room === rid), out = machines.filter(m => m.status === 'out').length;
  const fix = timeToFix(facts);
  const daily = perDay(facts, days, now), every = Math.ceil(days / 7);
  const probs = topProblems(facts).slice(0, 8), worst = topMachines(facts), hours = byHour(facts);
  const rooms = allRooms().filter(r => rid === 'all' || r.id === rid);
  const set = (k: 'range' | 'insRoom', v: number | string) => { (UI.admin as Record<string, unknown>)[k] = v; emit(); };
  const empty = !loading && !facts.length;
  return (
    <>
      <header className="ahead"><h1>Insights</h1><p className="muted">What students reported in the last {days} days{LIVE ? '' : ' (sample data)'}. Reports a student undid are left out.</p></header>
      <div className="ins-filters">
        <div className="chips" role="group" aria-label="Time range">{RANGES.map(d => <Chip key={d} sel={days === d} onClick={() => set('range', d)}>{d} days</Chip>)}</div>
        <label className="ins-select"><span className="sr">Room</span><select value={rid} onChange={e => set('insRoom', e.target.value)}><option value="all">All rooms</option>{allRooms().map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        {LIVE && feed.at ? <span className="sm muted">Updated {ago(feed.at)}</span> : null}
      </div>
      <div className="ins-tiles">
        <Tile label="Problem reports" value={loading ? '–' : problems.length.toLocaleString()} sub={delta === null || loading ? null : <span className={delta > 0 ? 'ins-up' : delta < 0 ? 'ins-down' : 'muted'}>{delta === 0 ? 'Same as' : `${delta > 0 ? '▲' : '▼'} ${Math.abs(delta)} vs`} the {days} days before</span>} />
        <Tile label="“Worked fine” reports" value={loading ? '–' : (facts.length - problems.length).toLocaleString()} />
        <Tile label="Open problems now" value={loading ? '–' : open} sub={<span className="muted">New or needs a check</span>} />
        <Tile label="Median time to fix" value={loading ? '–' : fix ? duration(fix.median) : '–'} sub={<span className="muted">{fix ? `from ${plural(fix.count, 'fixed report')}` : 'No fixed reports yet'}</span>} />
        <Tile label="Out of order now" value={out} sub={<span className="muted">of {plural(machines.length, 'machine')}</span>} />
      </div>
      {empty ? <div className="card"><p className="empty-a">No reports in the last {days} days{rid === 'all' ? '' : ` in ${room(rid).name}`}.</p></div> : <div className="ins-grid">
        <section className="card ins-card wide">
          <h2>Problem reports per day</h2>
          <Columns name={`Problem reports per day, last ${days} days`} data={daily.map((d, i) => ({ key: String(d.day), value: d.problems, tick: (days - 1 - i) % every === 0 ? fmtDay(d.day) : undefined,
            label: `${fmtDay(d.day, true)}: ${plural(d.problems, 'problem report')}, ${d.worked} worked fine`,
            tip: <><b>{fmtDay(d.day, true)}</b><span>{plural(d.problems, 'problem report')}</span><span className="muted">{d.worked} worked fine</span></> }))} />
          <TableView head={['Day', 'Problem reports', 'Worked fine']} rows={daily.map(d => [fmtDay(d.day, true), d.problems, d.worked])} />
        </section>
        <section className="card ins-card">
          <h2>Most reported problems</h2>
          {probs.length ? <Bars name="Most reported problems" data={probs.map(p => ({ key: p.label, label: p.label, value: p.value, text: `${p.label}: ${plural(p.value, 'report')}` }))} /> : <p className="empty-a">No problems reported.</p>}
        </section>
        <section className="card ins-card">
          <h2>Machines with the most problems</h2>
          {worst.length ? <Bars wide name="Machines with the most problems" onPick={openEdit} data={worst.map(w => { const m = byId(w.machineId); return {
            key: w.machineId, value: w.value, text: `${m ? mName(m) : w.machineId}${m ? ', ' + room(m.room).name : ''}: ${plural(w.value, 'problem report')}, last ${ago(w.last)}. Open to edit.`,
            label: m ? <span className="mcell"><span className={'mthumb t-' + tileCls(m)}>{m.num}</span><span className="col"><span>{mName(m)}</span><em className="sm muted">{rid === 'all' ? room(m.room).name + ' · ' : ''}{ago(w.last)}</em></span></span> : w.machineId }; })} /> : <p className="empty-a">No problems reported.</p>}
        </section>
        <section className="card ins-card wide">
          <h2>When reports come in</h2><p className="sm muted m0">Every report by hour of the day: a rough guide to when the rooms are busiest.</p>
          <Columns name="Reports by hour of the day" height={160} data={hours.map((n, h) => ({ key: String(h), value: n, tick: h % 6 === 0 ? hourName(h) : undefined,
            label: `${hourName(h)} to ${hourName((h + 1) % 24)}: ${plural(n, 'report')}`, tip: <><b>{hourName(h)} – {hourName((h + 1) % 24)}</b><span>{plural(n, 'report')}</span></> }))} />
          <TableView head={['Hour', 'Reports']} rows={hours.map((n, h) => [`${hourName(h)} – ${hourName((h + 1) % 24)}`, n])} />
        </section>
      </div>}
      <section className="card table ins-status">
        <div className="rt-h"><span className="col"><b>Machine status now</b><em className="sm muted">What students see right now, by room</em></span></div>
        <table className="atable stack">
          <thead><tr><th>Room</th><th><span className="pill green">Working</span></th><th><span className="pill yellow">Needs a look</span></th><th><span className="pill coral">Out of order</span></th><th><span className="pill dash">No recent reports</span></th>{LIVE ? <th>Checked in the room</th> : null}</tr></thead>
          <tbody>{rooms.map(r => { const c = roomStatus(S.machines, r.id); return (
            <tr key={r.id}><td data-l="Room"><b>{r.name}</b> <span className="sm muted">· {plural(c.total, 'machine')}</span></td>
              <td data-l="Working" className="num">{c.working}</td><td data-l="Needs a look" className="num">{c.look}</td><td data-l="Out of order" className="num">{c.out}</td><td data-l="No recent reports" className="num">{c.none}</td>
              {LIVE ? <td data-l="Checked"><span className="meter" role="img" aria-label={`${c.checked} of ${c.total} checked`}><i style={{ width: `${c.total ? (c.checked / c.total) * 100 : 0}%` }} /></span> <span className="sm nowrap">{c.checked} of {c.total}</span></td> : null}
            </tr>); })}</tbody>
        </table>
      </section>
      {LIVE ? null : <p className="sm muted">{I('help', 14)} In the live app these numbers come from every report students send.</p>}
    </>
  );
}
