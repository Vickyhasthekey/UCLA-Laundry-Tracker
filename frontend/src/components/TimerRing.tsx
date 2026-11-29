import { useRef, type PointerEvent } from 'react';
import { countdown } from '../lib/time';

// Countdown ring. The handle sits at the end of the time left; dragging it
// clockwise by a bit adds 9 minutes (one add per drag).
const SIZE = 300;
const C = SIZE / 2;
const R = 126;
const CIRC = 2 * Math.PI * R;

export function TimerRing({ msLeft, totalMs, onAdd, done }: { msLeft: number; totalMs: number; onAdd: () => void; done: boolean }) {
  const frac = totalMs > 0 ? Math.min(1, Math.max(0, msLeft / totalMs)) : 0;
  const ref = useRef<SVGSVGElement>(null);
  const start = useRef<number | null>(null);
  const added = useRef(false);

  const angle = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const x = e.clientX - (r.left + r.width / 2);
    const y = e.clientY - (r.top + r.height / 2);
    return (Math.atan2(x, -y) * 180) / Math.PI;
  };

  const handleA = frac * 360; // clockwise from 12
  const hx = C + R * Math.sin((handleA * Math.PI) / 180);
  const hy = C - R * Math.cos((handleA * Math.PI) / 180);

  return (
    <div className="ring">
      <svg ref={ref} viewBox={`0 0 ${SIZE} ${SIZE}`} className="ring__svg">
        <circle cx={C} cy={C} r={R} fill="none" stroke="rgba(255,255,255,.55)" strokeWidth="22" />
        {frac > 0 && (
          <circle
            cx={C}
            cy={C}
            r={R}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="22"
            strokeLinecap="round"
            strokeDasharray={`${CIRC * frac} ${CIRC}`}
            transform={`rotate(-90 ${C} ${C})`}
            className="ring__arc"
          />
        )}
        <circle cx={C} cy={C} r={100} fill="rgba(255,255,255,.55)" stroke="#fff" strokeWidth="3" />
        {!done && (
          <g
            className="ring__handle"
            role="button"
            aria-label="Turn the ring to add 9 minutes"
            onPointerDown={(e) => {
              (e.target as Element).setPointerCapture?.(e.pointerId);
              start.current = angle(e);
              added.current = false;
            }}
            onPointerMove={(e) => {
              if (start.current == null || added.current) return;
              let d = angle(e) - start.current;
              if (d < -180) d += 360;
              if (d > 180) d -= 360;
              if (d > 18) {
                added.current = true;
                onAdd();
              }
            }}
            onPointerUp={() => (start.current = null)}
            onPointerCancel={() => (start.current = null)}
          >
            <circle cx={hx} cy={hy} r="22" fill="transparent" />
            <circle cx={hx} cy={hy} r="12" fill="#fff" stroke="var(--accent)" strokeWidth="5" />
          </g>
        )}
      </svg>
      <div className="ring__center">
        <div className="ring__time" aria-live="off">
          {done ? 'Done' : countdown(msLeft)}
        </div>
        <div className="ring__left">{done ? 'pick up your load' : 'left'}</div>
      </div>
    </div>
  );
}
