import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, type Pick } from '../api';
import { MachineIcon } from '../components/MachineIcon';
import { BackLink, Dots, Loading } from '../components/ui';
import { useAsync, usePrefs } from '../lib/hooks';
import { describeLoad, machineName, settingLine, statusLabel } from '../lib/labels';
import { LoadSheet } from './Room';

// Screen 2f · Machines for your load → POST /recommendations
export function PicksScreen() {
  const [params] = useSearchParams();
  const prefs = usePrefs();
  const chosen = params.get('room') ?? prefs.homeRoomId;
  const { data: rooms } = useAsync(() => (chosen ? Promise.resolve(undefined) : api.rooms()), [chosen]);
  const roomId = chosen ?? rooms?.[0]?.id ?? '';
  const [editing, setEditing] = useState(false);
  const load = prefs.load;
  const { data } = useAsync(() => (load && roomId ? api.recommendations({ roomId, load }) : Promise.resolve(undefined)), [roomId, JSON.stringify(load)]);
  const back = roomId === prefs.homeRoomId ? '/' : `/rooms/${roomId}`;

  if (!load) {
    return (
      <div className="screen">
        <BackLink to={back} label="Room" />
        <h1 className="screen-title">Best for your load</h1>
        <button className="btn btn-primary btn-block" onClick={() => setEditing(true)}>
          Tell us about your load
        </button>
        <LoadSheet open={editing} onClose={() => setEditing(false)} roomId={roomId} />
      </div>
    );
  }

  return (
    <div className="screen">
      <BackLink to={back} label="Room" />
      <h1 className="screen-title">Best for your load</h1>
      <p className="onsky-meta">
        {describeLoad(load)}{' '}
        <button className="textlink textlink--inline" onClick={() => setEditing(true)}>
          Edit
        </button>
      </p>
      {!data ? (
        <Loading label="Finding machines" />
      ) : (
        <>
          {data.washers.length > 0 && (
            <>
              <h2 className="section-title">Washer</h2>
              {data.washers.map((p, i) => (
                <PickCard key={p.machineId} p={p} best={i === 0} />
              ))}
            </>
          )}
          {data.dryers.length > 0 && (
            <>
              <h2 className="section-title">Dryers</h2>
              {data.dryers.map((p, i) => (
                <PickCard key={p.machineId} p={p} best={i === 0} />
              ))}
            </>
          )}
          {data.problems.length > 0 && (
            <section className="card">
              <h2 className="card__title">Skip these for now</h2>
              <ul className="plain">
                {data.problems.map((p) => (
                  <li key={p.machineId}>
                    <Link to={`/m/${p.machineId}`}>{machineName(p)}</Link> <span className="meta">· {statusLabel(p.status)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="onsky-meta small">Picked from what worked for loads on each machine. Choose opens the machine with that setting ready.</p>
        </>
      )}
      <LoadSheet open={editing} onClose={() => setEditing(false)} roomId={roomId} />
    </div>
  );
}

function PickCard({ p, best }: { p: Pick; best: boolean }) {
  return (
    <section className={`card pick${best ? ' pick--best' : ''}`}>
      <MachineIcon type={p.type} number={p.number} state={p.free ? 'free' : 'inuse'} size={40} />
      <div className="pick__text">
        <strong>
          {machineName(p)} {best && <span className="tag tag--accent">Best</span>}
        </strong>
        <span className="pill pill--soft">{settingLine({ setting: p.setting, worked: p.worked, loads: p.loads, extraMin: p.extraMin }, p.type)}</span>
        <span className="meta">
          {p.loads ? `${p.worked} of ${p.loads} loads worked` : 'No ratings yet'} <Dots n={p.confidence} /> · {p.free ? 'free now' : 'in use'}
        </span>
      </div>
      <Link className="btn btn-primary btn-sm" to={`/m/${p.machineId}?setting=${p.setting}`}>
        Choose
      </Link>
    </section>
  );
}
