// Pieces of the machine page: the handwritten best setting, what worked, and history.
import { useMemo, useState } from 'react';
import { EXTRAS, HEAT_LABEL } from '../data/sample';
import { bestRow, heatShort, rowFor, rowSub } from '../lib/machines';
import { Chip } from './ui';
import type { Heat, Kind, Machine, Setting } from '../types';

/** Handwritten "best setting" note with a circled phrase and a heart. */
export function HandNote({ main, circ, note }: { main: string; circ: string; note: string }) {
  return (
    <div className="hand" aria-label={`${main}, ${circ}. ${note}`}>
      <div className="hand-line"><span>{main}</span>
        <span className="circ">{circ}
          <svg viewBox="0 0 100 40" preserveAspectRatio="none"><ellipse cx="50" cy="20" rx="48" ry="17" transform="rotate(-2 50 20)" /></svg>
          <svg className="heart" viewBox="0 0 18 16"><path d="M9 15C2 10 1 5 4 3c2-1.5 4.5 0 5 2 .5-2 3-3.5 5-2 3 2 2 7-5 12z" /></svg>
        </span>
      </div>
      <div className="hand-note"><svg className="arrow" viewBox="0 0 40 30"><path d="M3 26c13 2 25-5 31-20" /><path d="M26 7l8-2 1 8" /></svg><span>{note}</span></div>
    </div>
  );
}

export function WhatWorked({ m }: { m: Machine }) {
  if (m.live) return <LiveWorked m={m} />;
  return (
    <div className="card worked"><div className="muted sm">What worked</div>
      {m.rows.map(r => {
        const ratio = r.d ? r.n / r.d : 0;
        return (
          <div className="wrow" key={r.heat}>
            <div className="wl"><b>{HEAT_LABEL[r.heat]}</b><span>{rowSub(m.kind, r)}</span></div>
            <div className="bar"><i style={{ width: `${Math.round(ratio * 100)}%`, background: ratio >= 0.75 ? 'var(--green)' : 'var(--coral)' }} /></div>
            <div className="wv">{r.d ? `${r.n}/${r.d}` : '–'}</div>
          </div>
        );
      })}
    </div>
  );
}

/** Live machines: how many students said each setting worked fine, from the last 20 reports. */
function LiveWorked({ m }: { m: Machine }) {
  const max = Math.max(0, ...m.rows.map(r => r.n));
  if (!max) return (
    <div className="card worked"><div className="muted sm">What worked</div>
      <p className="sm m0">No one has reported a setting that worked on this {m.kind} yet. After your load, tap <b>Report</b> → <b>Worked fine</b> and pick the setting you used.</p>
    </div>
  );
  return (
    <div className="card worked"><div className="muted sm">What worked · from {m.reports.length} recent {m.reports.length === 1 ? 'report' : 'reports'}</div>
      {m.rows.map(r => (
        <div className="wrow" key={r.heat}>
          <div className="wl"><b>{HEAT_LABEL[r.heat]}</b><span>{r.n ? `Worked fine ${r.n} ${r.n === 1 ? 'time' : 'times'}` : 'No reports'}</span></div>
          <div className="bar"><i style={{ width: `${Math.round((r.n / max) * 100)}%`, background: 'var(--green)' }} /></div>
          <div className="wv">{r.n || '–'}</div>
        </div>
      ))}
    </div>
  );
}

/** Hottest first, as on the machine's dial labels. */
const HEAT_ORDER: Record<Kind, Heat[]> = { dryer: ['high', 'medium', 'low', 'none'], washer: ['hot', 'warm', 'cold', 'delicate'] };

/**
 * Best setting: which setting students found worked, per heat, and (dryers) the extra time.
 * Sample machines have "worked N of M loads"; live machines only "worked fine N times" (problem
 * reports don't name a setting), so live tiles show counts, never rates. Tapping a tile or a step
 * picks that setting for the timer when `onSet` is given.
 */
export function SettingCard({ m, set, onSet }: { m: Machine; set?: Setting; onSet?: (s: Setting) => void }) {
  const live = !!m.live, rows = HEAT_ORDER[m.kind].map(h => rowFor(m, h)).filter((r): r is NonNullable<typeof r> => !!r);
  const has = rows.some(r => r.d), best = has ? bestRow(m) : null, max = Math.max(1, ...rows.map(r => r.n));
  const total = live ? m.reportCount ?? m.reports.length : rows.reduce((t, r) => t + r.d, 0);
  const dots = total >= 15 ? 3 : total >= 6 ? 2 : total ? 1 : 0;
  const extras = EXTRAS[m.kind], dryer = m.kind === 'dryer';
  const extraLabel = (e: number) => e ? `+${e}` : 'None';
  const pick = (heat: Heat) => { if (!onSet) return; const r = rowFor(m, heat); onSet({ heat, extra: !live && r && r.d ? r.extra : set?.extra ?? 0 }); };
  const unit = 'worked';
  return (
    <div className="card setcard">
      <div className="sc-top"><b>Best setting</b>
        <span className="sc-conf" aria-label={`${total} ${total === 1 ? 'report' : 'reports'}`}>{[0, 1, 2].map(i => <i key={i} className={i < dots ? 'on' : ''} />)}{total ? `${total} ${total === 1 ? 'report' : 'reports'}` : 'No reports yet'}</span>
      </div>
      {best ? <div className="sc-best"><h3>{HEAT_LABEL[best.heat]}</h3>{dryer && best.extra ? <span className="sc-pill">+{best.extra} min</span> : null}</div>
        : <div className="sc-best"><h3>Not enough reports</h3></div>}
      <p className="sc-sub">{!has ? (live ? `No one has said a setting worked on this ${m.kind} yet. After your load, tap Report → Worked fine.` : 'Few reports yet.')
        : live ? 'Times students said it worked fine' : dryer ? 'Dry in one cycle' : 'Clean in one wash'}</p>
      <div className="sc-tiles" role={onSet ? 'radiogroup' : undefined} aria-label="Heat">
        {rows.map(r => {
          const sel = set?.heat === r.heat, isBest = best?.heat === r.heat;
          const ratio = !r.d ? 0 : live ? r.n / max : r.n / r.d;
          const body = <>
            {isBest ? <span className="sc-badge">Best</span> : null}
            <span className="sc-name">{heatShort(r.heat)}</span>
            <span className="sc-val">{r.d ? <>{live ? r.n : `${r.n}/${r.d}`}{live ? <em>{unit}</em> : null}</> : <em>None yet</em>}</span>
            <span className="sc-bar"><i style={{ width: `${Math.round(ratio * 100)}%` }} /></span>
          </>;
          return onSet
            ? <button type="button" key={r.heat} role="radio" aria-checked={sel ? 'true' : 'false'} className={'sc-tile' + (sel ? ' sel' : '') + (isBest ? ' best' : '')} onClick={() => pick(r.heat)}>{body}</button>
            : <div key={r.heat} className={'sc-tile' + (isBest ? ' best' : '')}>{body}</div>;
        })}
      </div>
      {dryer ? <><p className="sc-sub mt12">Extra time needed</p>
      <div className={'sc-track n' + extras.length} role={onSet ? 'radiogroup' : undefined} aria-label="Extra time">
        <span className="sc-line" style={{ ['--fill' as string]: `${(extras.findIndex(([e]) => e === (set?.extra ?? best?.extra ?? 0)) / Math.max(1, extras.length - 1)) * 100}%` }} />
        {extras.map(([e]) => {
          const on = (set?.extra ?? best?.extra ?? 0) === e;
          const label = <><i /><span>{extraLabel(e)}{dryer && e === extras[extras.length - 1][0] ? ' min' : ''}</span></>;
          return onSet
            ? <button type="button" key={e} role="radio" aria-checked={on ? 'true' : 'false'} className={'sc-step' + (on ? ' on' : '')} onClick={() => onSet({ heat: set?.heat ?? best?.heat ?? rows[0].heat, extra: e })}>{label}</button>
            : <span key={e} className={'sc-step' + (on ? ' on' : '')}>{label}</span>;
        })}
      </div></> : null}
    </div>
  );
}

type Day = ('w' | 'p' | 'n')[];
/** Loads per day and how they went, per setting. API machines use GET /machines/{id}'s
 *  history; sample machines get a generated one. */
export function History({ m }: { m: Machine }) {
  const [range, setRange] = useState<'1W' | '2W' | '1M'>('2W');
  const days = range === '1W' ? 7 : range === '2W' ? 14 : 30;
  const data = useMemo<Day[]>(() => {
    if (m.history?.length) return m.history.slice(-days).map(h => m.rows.map(row => h.marks[row.heat] || 'n'));
    let s = m.num * 13 + m.room.length; const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    return Array.from({ length: days }, () => m.rows.map(row => { const use = row.d ? row.d / 14 : 0.05; if (r() > Math.min(0.85, use)) return 'n'; return r() < (row.d ? row.n / row.d : 1) ? 'w' : 'p'; }));
  }, [m.history, m.num, m.room, m.rows, days]);
  const step = 252 / Math.max(1, data.length), dot = Math.min(10, step - 2), lab = m.rows.map(x => HEAT_LABEL[x.heat].replace(' heat', ''));
  return (
    <div className="hist">
      <div className="sec-head"><h3>History</h3><div className="seg">{(['1W', '2W', '1M'] as const).map(k => <Chip key={k} sel={range === k} onClick={() => setRange(k)}>{k}</Chip>)}</div></div>
      <div className="card">
        <svg viewBox="0 0 330 150" className="histsvg" aria-label="Loads per day and how they went">
          {data.map((d, i) => {
            const n = d.filter(x => x !== 'n').length, p = d.filter(x => x === 'p').length, x = 64 + i * step + (step - dot) / 2;
            if (!n) return <rect key={i} x={x} y="45" width={dot} height="3" rx="1.5" fill="rgba(17,17,17,.12)" />;
            return <g key={i}><rect x={x} y={48 - n * 11} width={dot} height={n * 11} rx="3" style={{ fill: 'var(--green)' }} />{p ? <rect x={x} y={48 - n * 11} width={dot} height={p * 8} rx="3" style={{ fill: 'var(--coral)' }} /> : null}</g>;
          })}
          {lab.map((l, ri) => (
            <g key={l}><text x="0" y={70 + ri * 20} className="hl">{l}</text>
              {data.map((d, i) => {
                const k = d[ri], cx = 64 + i * step + step / 2, cy = 66 + ri * 20;
                return k === 'n' ? <circle key={i} cx={cx} cy={cy} r={dot / 2 - 0.6} fill="none" stroke="rgba(17,17,17,.25)" strokeWidth="1.2" /> : <circle key={i} cx={cx} cy={cy} r={dot / 2} style={{ fill: k === 'w' ? 'var(--green)' : 'var(--coral)' }} />;
              })}
            </g>
          ))}
        </svg>
        <div className="legend"><span><i style={{ background: 'var(--green)' }} />Worked</span><span><i style={{ background: 'var(--coral)' }} />Problem</span><span><i className="o" />None</span></div>
      </div>
    </div>
  );
}
