import type { HistoryDay, Setting } from '../api/types';
import { settingShort } from '../lib/labels';

// Loads per day (worked vs problem) with one row of marks per setting.
export function HistoryChart({ days, settings }: { days: HistoryDay[]; settings: Setting[] }) {
  const max = Math.max(1, ...days.map((d) => d.worked + d.problem));
  const n = days.length;
  const worked = days.reduce((s, d) => s + d.worked, 0);
  const problems = days.reduce((s, d) => s + d.problem, 0);
  return (
    <div className="history" style={{ ['--n' as string]: n }}>
      <p className="sr-only">
        {worked} loads worked and {problems} had a problem in the last {n} days.
      </p>
      <div className="history__bars" aria-hidden="true">
        {days.map((d) => {
          const total = d.worked + d.problem;
          return (
            <div key={d.date} className="history__bar" title={`${d.date}: ${d.worked} worked, ${d.problem} problem`}>
              {d.problem > 0 && <span className="p" style={{ height: `${(d.problem / max) * 100}%` }} />}
              {d.worked > 0 && <span className="w" style={{ height: `${(d.worked / max) * 100}%` }} />}
              {total === 0 && <span className="z" />}
            </div>
          );
        })}
      </div>
      <div className="history__rows" aria-hidden="true">
        {settings.map((s) => (
          <div key={s} className="history__row">
            <span className="history__name">{settingShort(s)}</span>
            <div className="history__marks">
              {days.map((d) => (
                <span key={d.date} className={`mark mark--${d.bySetting[s] ?? 'none'}`} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="history__legend" aria-hidden="true">
        <span>
          <i className="mark mark--worked" /> Worked
        </span>
        <span>
          <i className="mark mark--problem" /> Problem
        </span>
        <span>
          <i className="mark mark--none" /> None
        </span>
      </div>
    </div>
  );
}
