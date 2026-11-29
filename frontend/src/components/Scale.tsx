import { useRef, type PointerEvent } from 'react';

// The How dry? slider: tap a stop or slide the thumb. Starts unset.
export function Scale<T extends string>({
  options,
  value,
  onChange,
  label,
  disabled,
}: {
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
  label: string;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const idx = value ? options.findIndex((o) => o.value === value) : -1;
  const pct = (i: number) => (options.length === 1 ? 50 : (i / (options.length - 1)) * 100);

  const pick = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const i = Math.round(x * (options.length - 1));
    if (options[i].value !== value) onChange(options[i].value);
  };

  return (
    <div className={`scale${disabled ? ' is-disabled' : ''}`} role="radiogroup" aria-label={label}>
      <div
        className="scale__track"
        ref={ref}
        onPointerDown={(e) => {
          if (disabled) return;
          drag.current = true;
          (e.target as Element).setPointerCapture?.(e.pointerId);
          pick(e);
        }}
        onPointerMove={(e) => drag.current && pick(e)}
        onPointerUp={() => (drag.current = false)}
        onPointerCancel={() => (drag.current = false)}
      >
        <span className="scale__line" />
        {idx >= 0 && <span className="scale__fill" style={{ width: `${pct(idx)}%` }} />}
        {options.map((o, i) => (
          <span key={o.value} className={`scale__stop${i <= idx ? ' on' : ''}`} style={{ left: `${pct(i)}%` }} />
        ))}
        {idx >= 0 && <span className="scale__thumb" style={{ left: `${pct(idx)}%` }} />}
      </div>
      <div className="scale__labels">
        {options.map((o, i) => (
          <button
            key={o.value}
            role="radio"
            aria-checked={o.value === value}
            className={o.value === value ? 'on' : ''}
            style={{ left: `${pct(i)}%` }}
            disabled={disabled}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
