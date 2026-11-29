import type { MachineSummary } from '../api/types';
import { machineName, tileState } from '../lib/labels';

// Hedrick Summit floor plan, built from each machine's map spot
// (aisle, side, stack, top/bottom). Two sizes: 44px tap targets for the
// Map view, small tiles for the "where it is" card on a machine page.

function column(ms: MachineSummary[], aisle: number, side: string) {
  return ms.filter((m) => m.map?.aisle === aisle && m.map.side === side).sort((a, b) => a.number - b.number);
}

export function FloorMap({
  machines,
  onOpen,
  highlight,
  compact = false,
  now,
}: {
  machines: MachineSummary[];
  onOpen?: (m: MachineSummary) => void;
  highlight?: string;
  compact?: boolean;
  now: number;
}) {
  const tile = (m: MachineSummary) => {
    const st = tileState(m, now);
    const cls = `ftile ftile--${st.key}${m.id === highlight ? ' is-here' : ''}`;
    const label = `${machineName(m)}, ${st.label}`;
    return onOpen ? (
      <button key={m.id} className={cls} onClick={() => onOpen(m)} aria-label={label}>
        <span className="ftile__n">{m.number}</span>
        {st.key !== 'free' && <span className="ftile__badge" aria-hidden="true" />}
      </button>
    ) : (
      <span key={m.id} className={cls} role="img" aria-label={label}>
        <span className="ftile__n">{m.number}</span>
        {st.key !== 'free' && <span className="ftile__badge" aria-hidden="true" />}
      </span>
    );
  };

  const aisles = [1, 2, 3];
  return (
    <div className={`floormap${compact ? ' floormap--compact' : ''}`}>
      <div className="floormap__counters">
        {aisles.map((a) => (
          <span key={a}>Folding</span>
        ))}
      </div>
      <div className="floormap__aisles">
        {aisles.map((a) => (
          <div key={a} className="floormap__aisle">
            <div className="floormap__cols">
              <div className="floormap__col">{column(machines, a, 'left').map(tile)}</div>
              <div className="floormap__col">{column(machines, a, a === 3 ? 'wall' : 'right').map(tile)}</div>
            </div>
            <span className="floormap__label">Aisle {a}</span>
          </div>
        ))}
      </div>
      <div className="floormap__bottom">
        <span className="floormap__door">Door</span>
        <span className="floormap__sinks">Sinks</span>
        <span className="floormap__sinks">Sinks</span>
        <div className="floormap__block">{machines.filter((m) => m.map?.side === 'block').sort((a, b) => a.number - b.number).map(tile)}</div>
      </div>
    </div>
  );
}
