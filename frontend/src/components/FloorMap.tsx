// Floor map of a laundry room, drawn as SVG so it scales to any width. Rooms from the API draw from
// their floor plan and each machine's spot (staff layout API); the offline sample room uses the
// Hedrick Summit drawing below.
import { S } from '../store';
import { mName, room, tileCls, tileLabel } from '../lib/machines';
import { planFor } from '../lib/floorplan';
import { inventoryView, demoInventoryEnabled } from '../lib/demo-inventory';
import type { FloorPlan, Spot } from '../lib/staff';
import type { Machine } from '../types';

const FILL = { free: 'var(--green)', inuse: '#3A3A3A', caution: 'var(--amber)', out: 'var(--coral)', unconf: '#FFFFFF' };
// Free machines take their kind's color (matching the Washers / Dryers cards); problems keep the status color.
const fillFor = (m: Machine, c: keyof typeof FILL) => m.live && m.status === 'unknown' ? 'var(--unknown)' : c === 'free' && m.kind === 'dryer' ? 'var(--blue)' : FILL[c];
const KEY: [string, string][] = [['Free washer', 'var(--green)'], ['Free dryer', 'var(--blue)'], ['In use', '#3A3A3A'], ['Caution', 'var(--amber)'], ['Broken', 'var(--coral)']];
const LIVE_KEY: [string, string][] = [['Reported working washer', 'var(--green)'], ['Reported working dryer', 'var(--blue)'], ['Mixed reports', 'var(--amber)'], ['Problem reported', 'var(--coral)'], ['Unknown', 'var(--unknown)']];

function Label({ t, x, y, w }: { t: string; x: number; y: number; w: number }) {
  return <g><rect x={x} y={y} width={w} height="18" rx="5" fill="rgba(17,17,17,.06)" /><text x={x + w / 2} y={y + 12.5} textAnchor="middle" className="ml">{t}</text></g>;
}

/** The room's outline: labels, aisles, outlines and the door. Shared by the student map and the staff spot picker. */
export function PlanShapes({ plan }: { plan: FloorPlan }) {
  const d = plan.door;
  return <>
    {plan.labels.map((l, i) => <Label key={'l' + i} t={l.text} x={l.x} y={l.y} w={l.w} />)}
    {plan.aisles.map((a, i) => <text key={'a' + i} x={a.x} y={a.y} textAnchor="middle" className="ma">{a.text}</text>)}
    {plan.outlines.map((o, i) => <rect key={'o' + i} x={o.x} y={o.y} width={o.w} height={o.h} rx="10" fill="none" stroke="rgba(17,17,17,.18)" />)}
    {d ? <g><path d={`M${d.x} ${d.y}v40`} stroke="#111" strokeWidth="2.5" strokeLinecap="round" /><path d={`M${d.x} ${d.y}a40 40 0 0 1 40 40`} stroke="rgba(17,17,17,.45)" strokeWidth="1.3" strokeDasharray="3 3" fill="none" /><text x={d.x + 14} y={d.y + 36} className="ml">Door</text></g> : null}
  </>;
}

export function FloorMap({ roomId, selected, onPick }: { roomId: string; selected?: string; onPick?: (m: Machine) => void }) {
  const p = planFor(roomId); if (!p) return null;
  const { plan, spot } = p, R = room(roomId);
  const placed = S.machines.filter(m => m.room === roomId).map(m => [m, spot(m)] as const).filter((x): x is readonly [Machine, Spot] => !!x[1]);
  return (<>
    <svg className="floormap" viewBox={`0 0 ${plan.width} ${plan.height}`} role="group" aria-label={`Floor map of ${R.name}`}>
      <PlanShapes plan={plan} />
      {placed.map(([raw, { x, y }]) => {
        const m = inventoryView(raw);
        const c = tileCls(m), sel = selected === m.id;
        return (
          <g key={m.id} className="cell" role="button" tabIndex={0} aria-label={`${mName(m)}, ${tileLabel(m)}`} onClick={() => onPick && onPick(raw)} onKeyDown={e => { if (e.key === 'Enter' && onPick) onPick(raw); }}>
            {sel ? <rect x={x - 4} y={y - 4} width="40" height="28" rx="9" fill="none" stroke="#111" strokeWidth="2.5" /> : null}
            <rect x={x} y={y} width="32" height="20" rx="6" style={{ fill: fillFor(m, c) }} stroke={c === 'unconf' ? 'rgba(17,17,17,.55)' : 'none'} strokeDasharray={c === 'unconf' ? '3 2' : undefined} />
            <text x={x + 16} y={y + 14} textAnchor="middle" className={'mn' + (c === 'inuse' ? ' w' : '')}>{m.num}</text>
          </g>
        );
      })}
    </svg>
    <div className="legend mapkey">{(R.live && !demoInventoryEnabled(roomId) ? LIVE_KEY : KEY).map(([l, c]) => <span key={l}><i style={{ background: c }} />{l}</span>)}</div>
    {R.live && !R.verified ? <p className="sm muted map-unverified">Machine numbers and positions haven’t been checked in the room yet.</p> : null}
  </>);
}
