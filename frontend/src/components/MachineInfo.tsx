// Pieces of the machine page: the handwritten best setting, what worked, and history.
import { useMemo, useState } from 'react';
import { HEAT_LABEL } from '../data/sample';
import { rowSub } from '../lib/machines';
import { Chip } from './ui';
import type { Machine } from '../types';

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

type Day = ('w' | 'p' | 'n')[];
/** Loads per day and how they went, per setting. API machines use GET /machines/{id}'s
 *  history; sample machines get a generated one. */
export function History({ m }: { m: Machine }) {
  const [range, setRange] = useState<'1W' | '2W' | '1M'>('2W');
  const days = range === '1W' ? 7 : range === '2W' ? 14 : 30;
  const data = useMemo<Day[]>(() => {
    // API machines show only what the reports say; sample machines draw a generated history.
    if (m.live || m.history?.length) return (m.history || []).slice(-days).map(h => m.rows.map(row => h.marks[row.heat] || 'n'));
    let s = m.num * 13 + m.room.length; const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    return Array.from({ length: days }, () => m.rows.map(row => { const use = row.d ? row.d / 14 : 0.05; if (r() > Math.min(0.85, use)) return 'n'; return r() < (row.d ? row.n / row.d : 1) ? 'w' : 'p'; }));
  }, [m.history, m.live, m.num, m.room, m.rows, days]);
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
