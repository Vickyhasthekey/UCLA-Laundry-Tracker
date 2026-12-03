// Cycle-time field for personal timers: − / + by 5 minutes, or type the time shown on the machine.
import { IconBtn } from './ui';
import type { Kind } from '../types';

export function MinutesField({ id, kind, minutes, setMinutes, extra = 0 }: { id: string; kind: Kind; minutes: string; setMinutes: (v: string) => void; extra?: number }) {
  const n = parseInt(minutes, 10) || 0, base = Number(minutes);
  const total = Number.isInteger(base) && base >= 1 && base <= 180 ? base + extra : null;
  return (
    <div className="px tip-timer">
      <label className="lf-h" htmlFor={id}>{kind === 'dryer' ? 'Cycle time on the dryer' : 'Cycle time on the washer'}</label>
      <div className="tip-min">
        <IconBtn icon="minus" label="5 minutes less" onClick={() => setMinutes(String(Math.max(1, n - 5)))} />
        <span className="tip-field"><input id={id} type="number" inputMode="numeric" min={1} max={180} value={minutes} onChange={e => setMinutes(e.target.value)} /><em>min</em></span>
        <IconBtn icon="plus" label="5 minutes more" onClick={() => setMinutes(String(Math.min(180, n + 5)))} />
      </div>
      <p className="sm muted m0">{total === null ? 'Enter 1 to 180 minutes.' : extra ? `Use the time shown on the machine. The ${extra} extra minutes are added, so the timer runs ${total} min.` : 'Use the time shown on the machine.'}</p>
    </div>
  );
}
