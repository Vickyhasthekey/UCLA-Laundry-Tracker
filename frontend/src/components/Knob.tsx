import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { Setting } from '../api/types';
import { settingShort } from '../lib/labels';

// Setting knob (dryers only). Turn it or tap a label to pick the heat; tap the
// center to start the timer. Angles are degrees clockwise from 12 o'clock.
const ANGLE: Partial<Record<Setting, number>> = { high: -110, medium: -38, low: 38, none: 110 };
const W = 280;
const H = 236;
const CX = W / 2;
const CY = 124;

export function Knob({
  options,
  value,
  best,
  onChange,
  onStart,
  disabled,
  startLabel = 'Start',
}: {
  options: Setting[];
  value: Setting;
  best: Setting | null;
  onChange: (s: Setting) => void;
  onStart: () => void;
  disabled?: boolean;
  startLabel?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const angleOf = (s: Setting) => ANGLE[s] ?? 0;
  const nearest = (deg: number) =>
    options.reduce((best, s) => (Math.abs(angleOf(s) - deg) < Math.abs(angleOf(best) - deg) ? s : best), options[0]);

  const pointerAngle = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const x = e.clientX - (r.left + (CX / W) * r.width);
    const y = e.clientY - (r.top + (CY / H) * r.height);
    return (Math.atan2(x, -y) * 180) / Math.PI;
  };

  const onDown = (e: PointerEvent<SVGGElement>) => {
    dragging.current = true;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const s = nearest(pointerAngle(e));
    if (s !== value) onChange(s);
  };
  const onMove = (e: PointerEvent<SVGGElement>) => {
    if (!dragging.current) return;
    const s = nearest(pointerAngle(e));
    if (s !== value) onChange(s);
  };
  const onUp = () => {
    dragging.current = false;
  };
  const onKey = (e: KeyboardEvent) => {
    const i = options.indexOf(value);
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') onChange(options[Math.min(options.length - 1, i + 1)]);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') onChange(options[Math.max(0, i - 1)]);
    else return;
    e.preventDefault();
  };

  const rot = angleOf(value);
  const ticks = Array.from({ length: 41 }, (_, i) => -130 + i * 6.5);

  return (
    <div className="knob" ref={ref} style={{ aspectRatio: `${W} / ${H}` }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="knob__svg" aria-hidden="true">
        <defs>
          <radialGradient id="kn-dial" cx="45%" cy="35%" r="75%">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.7" stopColor="#eef3f9" />
            <stop offset="1" stopColor="#d9e2ee" />
          </radialGradient>
          <linearGradient id="kn-bezel" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#c8d4e3" />
          </linearGradient>
        </defs>
        {ticks.map((a) => {
          const r1 = 94;
          const r2 = Math.abs(a - rot) < 4 ? 86 : 90;
          const rad = (a * Math.PI) / 180;
          return (
            <line
              key={a}
              x1={CX + r1 * Math.sin(rad)}
              y1={CY - r1 * Math.cos(rad)}
              x2={CX + r2 * Math.sin(rad)}
              y2={CY - r2 * Math.cos(rad)}
              stroke={Math.abs(a - rot) < 4 ? 'var(--accent)' : 'rgba(22,50,79,.28)'}
              strokeWidth={Math.abs(a - rot) < 4 ? 3 : 1.5}
              strokeLinecap="round"
            />
          );
        })}
        <circle cx={CX} cy={CY} r={82} fill="url(#kn-bezel)" stroke="rgba(22,50,79,.12)" />
        <g
          className="knob__dial"
          style={{ transform: `rotate(${rot}deg)`, transformOrigin: `${CX}px ${CY}px` }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <circle cx={CX} cy={CY} r={72} fill="url(#kn-dial)" stroke="rgba(22,50,79,.10)" />
          {Array.from({ length: 36 }, (_, i) => (
            <line key={i} x1={CX} y1={CY - 72} x2={CX} y2={CY - 66} stroke="rgba(22,50,79,.10)" strokeWidth="2" transform={`rotate(${i * 10} ${CX} ${CY})`} />
          ))}
          <rect x={CX - 6} y={CY - 64} width={12} height={40} rx={6} fill="var(--ink)" />
        </g>
      </svg>
      {options.map((s) => {
        const a = (angleOf(s) * Math.PI) / 180;
        const R = 116;
        const left = ((CX + R * Math.sin(a)) / W) * 100;
        const top = ((CY - R * Math.cos(a)) / H) * 100;
        return (
          <button
            key={s}
            className={`knob__label${s === value ? ' on' : ''}`}
            style={{ left: `${left}%`, top: `${top}%` }}
            role="radio"
            aria-checked={s === value}
            onClick={() => onChange(s)}
            onKeyDown={onKey}
          >
            {settingShort(s)}
            {s === best && <span className="knob__best">Best</span>}
          </button>
        );
      })}
      <button className="knob__start" style={{ left: `${(CX / W) * 100}%`, top: `${(CY / H) * 100}%` }} onClick={onStart} disabled={disabled} aria-label={`${startLabel} on ${settingShort(value)}`}>
        {startLabel}
      </button>
    </div>
  );
}
