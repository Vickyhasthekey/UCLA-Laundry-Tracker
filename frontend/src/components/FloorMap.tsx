// Floor map of Hedrick Summit, drawn as SVG so it scales to any width.
import { S } from '../store';
import { inventoryView, demoInventoryEnabled } from '../lib/demo-inventory';
import { mName, tileCls, tileLabel } from '../lib/machines';
import type { Machine } from '../types';

const COLS: [number, [number, number][]][] = [
  [8, [[1, 2], [3, 4], [5, 6]]], [82, [[7, 8], [9, 10], [11, 12]]], [120, [[13, 14], [15, 16], [17, 18]]],
  [188, [[19, 20], [21, 22], [23, 24]]], [226, [[25, 26], [27, 28], [29, 30]]], [290, [[31, 32], [33, 34], [35, 36], [37, 38], [39, 40]]],
];
const ROWS_Y = [58, 106, 154, 202, 250];
const FILL = { free: 'var(--green)', inuse: '#3A3A3A', caution: 'var(--amber)', out: 'var(--coral)', unconf: '#FFFFFF' };
// Free machines take their kind's color (matching the Washers / Dryers cards); problems keep the status color.
const fillFor = (m: Machine, c: keyof typeof FILL) => m.live && m.status === 'unknown' ? 'var(--unknown)' : c === 'free' && m.kind === 'dryer' ? 'var(--blue)' : FILL[c];
const KEY: [string, string][] = [['Free washer', 'var(--green)'], ['Free dryer', 'var(--blue)'], ['In use', '#3A3A3A'], ['Caution', 'var(--amber)'], ['Broken', 'var(--coral)']];

const POS: [number, number, number][] = [];
for (const [x, pairs] of COLS) pairs.forEach((p, i) => { POS.push([p[0], x, ROWS_Y[i]]); POS.push([p[1], x, ROWS_Y[i] + 22]); });
POS.push([41, 244, 306], [42, 282, 306], [43, 244, 328], [44, 282, 328]);

function Label({ t, x, y, w }: { t: string; x: number; y: number; w: number }) {
  return <g><rect x={x} y={y} width={w} height="18" rx="5" fill="rgba(17,17,17,.06)" /><text x={x + w / 2} y={y + 12.5} textAnchor="middle" className="ml">{t}</text></g>;
}

export function FloorMap({ roomId, selected, onPick }: { roomId: string; selected?: string; onPick?: (m: Machine) => void }) {
  const live = S.machines.some(m => m.room === roomId && m.live);
  const legend: [string,string][] = live && !demoInventoryEnabled(roomId) ? [['Reported working washer','var(--green)'],['Reported working dryer','var(--blue)'],['Mixed reports','var(--amber)'],['Problem reported','var(--coral)'],['Unknown','var(--unknown)']] : KEY;
  return (<>
    <svg className="floormap" viewBox="0 0 330 360" role="group" aria-label="Floor map of Hedrick Summit">
      {[22, 130, 238].map(x => <Label key={x} t="Folding" x={x} y={6} w={80} />)}
      {([['Aisle 1', 61], ['Aisle 2', 170], ['Aisle 3', 274]] as const).map(([t, x]) => <text key={t} x={x} y="46" textAnchor="middle" className="ma">{t}</text>)}
      <rect x="238" y="300" width="84" height="52" rx="10" fill="none" stroke="rgba(17,17,17,.18)" />
      <Label t="Sinks" x={104} y={334} w={58} /><Label t="Sinks" x={170} y={334} w={58} />
      <path d="M8 314v40" stroke="#111" strokeWidth="2.5" strokeLinecap="round" /><path d="M8 314a40 40 0 0 1 40 40" stroke="rgba(17,17,17,.45)" strokeWidth="1.3" strokeDasharray="3 3" fill="none" />
      <text x="22" y="350" className="ml">Door</text>
      {POS.map(([n, x, y]) => {
        const raw = S.machines.find(x => x.room === roomId && x.num === n); if (!raw) return null;
        const m = inventoryView(raw);
        const c = tileCls(m), sel = selected === m.id;
        return (
          <g key={n} className="cell" role="button" tabIndex={0} aria-label={`${mName(m)}, ${tileLabel(m)}`} onClick={() => onPick && onPick(raw)} onKeyDown={e => { if (e.key === 'Enter' && onPick) onPick(raw); }}>
            {sel ? <rect x={x - 4} y={y - 4} width="40" height="28" rx="9" fill="none" stroke="#111" strokeWidth="2.5" /> : null}
            <rect x={x} y={y} width="32" height="20" rx="6" style={{ fill: fillFor(m, c) }} stroke={c === 'unconf' ? 'rgba(17,17,17,.55)' : 'none'} strokeDasharray={c === 'unconf' ? '3 2' : undefined} />
            <text x={x + 16} y={y + 14} textAnchor="middle" className={'mn' + (c === 'inuse' ? ' w' : '')}>{n}</text>
          </g>
        );
      })}
    </svg>
    <div className="legend mapkey">{legend.map(([l, c]) => <span key={l}><i style={{ background: c }} />{l}</span>)}</div>
  </>);
}
