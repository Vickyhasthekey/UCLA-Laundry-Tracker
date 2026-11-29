import { Link } from 'react-router-dom';
import { api, type Load } from '../api';
import { Icon } from '../components/Icon';
import { MachineIcon } from '../components/MachineIcon';
import { Loading } from '../components/ui';
import { useAsync, useNow } from '../lib/hooks';
import { loadLine, machineName } from '../lib/labels';
import { clock, minutesLeft } from '../lib/time';

// Screen 13 · My loads → GET /loads?deviceId=
export function MyLoadsScreen() {
  const now = useNow(5000);
  const { data } = useAsync(() => api.loads(), [], 20_000);
  if (!data) return <Loading />;
  const toRate = data.done.filter((l) => !l.rated && now - new Date(l.endsAt).getTime() < 24 * 3600_000);
  const running = data.running.filter((l) => new Date(l.endsAt).getTime() > now);

  return (
    <div className="screen">
      <h1 className="screen-title">My loads</h1>
      <Link className="btn btn-glass btn-block" to="/">
        <Icon name="plus" size={18} /> Start a load
      </Link>

      <h2 className="section-title">Running</h2>
      {running.length === 0 ? (
        <p className="onsky-meta">Nothing running. Open a machine and tap Start.</p>
      ) : (
        running.map((l) => <LoadCard key={l.id} l={l} now={now} />)
      )}

      {toRate.length > 0 && (
        <>
          <h2 className="section-title">Done</h2>
          {toRate.map((l) => (
            <Link key={l.id} to={`/loads/${l.id}`} className="card loadrow">
              <MachineIcon type={l.machineType} number={l.machineNumber} state="free" size={36} />
              <span>
                <strong>{machineName({ type: l.machineType, number: l.machineNumber })} is done</strong>
                <span className="meta block">{l.machineType === 'dryer' ? 'How dry was it?' : 'How did it wash?'} Tap to rate.</span>
              </span>
              <Icon name="out" />
            </Link>
          ))}
        </>
      )}

      <h2 className="section-title">This week</h2>
      <div className="stats">
        <div className="card stat">
          <span className="meta">Loads</span>
          <strong>{data.week.loads}</strong>
        </div>
        <div className="card stat">
          <span className="meta">Dry 1st try</span>
          <strong>
            {data.week.firstTry} <small>/{data.week.firstTryOf}</small>
          </strong>
        </div>
        <div className="card stat">
          <span className="meta">Avg cycle</span>
          <strong>
            {data.week.avgCycleMin} <small>min</small>
          </strong>
        </div>
      </div>
    </div>
  );
}

function LoadCard({ l, now }: { l: Load; now: number }) {
  const start = new Date(l.startedAt).getTime();
  const end = new Date(l.endsAt).getTime();
  const p = Math.min(1, Math.max(0, (now - start) / (end - start)));
  const name = machineName({ type: l.machineType, number: l.machineNumber });
  return (
    <Link to={`/loads/${l.id}`} className="card runcard">
      <div className="runcard__top">
        <MachineIcon type={l.machineType} number={l.machineNumber} state="inuse" size={40} />
        <span>
          <strong>{name}</strong>
          <span className="meta block">{loadLine(l.machineType, l.setting, l.extraMin)}</span>
        </span>
        <span className="iconbtn iconbtn--sm" aria-hidden="true">
          <Icon name="out" size={18} />
        </span>
      </div>
      <div className="runcard__state">
        <span className="pill">{l.machineType === 'dryer' ? 'Drying' : 'Washing'}</span>
        <strong>{minutesLeft(l.endsAt, now)} min left</strong>
      </div>
      <div className="progress" aria-label={`${Math.round(p * 100)}% done`}>
        <span style={{ width: `${p * 100}%` }} />
        <i style={{ left: `${p * 100}%` }} />
      </div>
      <div className="runcard__times meta">
        <span>Started {clock(l.startedAt)}</span>
        <span>Done ~{clock(l.endsAt)}</span>
      </div>
    </Link>
  );
}
