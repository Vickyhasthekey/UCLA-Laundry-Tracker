import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, demoTools } from '../api';
import { RateLoad } from '../components/RateLoad';
import { TimerRing } from '../components/TimerRing';
import { BackLink, Loading, useToast } from '../components/ui';
import { invalidate, useAsync, useNow } from '../lib/hooks';
import { loadLine, machineName, settingShort } from '../lib/labels';
import { clock } from '../lib/time';

// Screen 7 · Laundry timer. PATCH /loads/{id} for +9 min and Cancel.
export function TimerScreen() {
  const { loadId = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const now = useNow(1000);
  const { data } = useAsync(() => api.loads(), [loadId], 15_000);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!data) return <Loading />;
  const load = [...data.running, ...data.done].find((l) => l.id === loadId);
  if (!load) {
    return (
      <div className="screen">
        <BackLink to="/loads" label="My loads" />
        <section className="card">
          <strong>This timer isn't running.</strong>
          <p className="meta">It ended or was cancelled.</p>
          <Link className="btn btn-secondary" to="/loads">
            Back to My loads
          </Link>
        </section>
      </div>
    );
  }

  const ends = new Date(load.endsAt).getTime();
  const total = ends - new Date(load.startedAt).getTime();
  const left = ends - now;
  const done = left <= 0;
  const m = { type: load.machineType, number: load.machineNumber };

  const add = async () => {
    setBusy(true);
    try {
      await api.updateLoad(load.id, { addMin: 9 });
      invalidate();
      toast('Added 9 minutes.');
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    setBusy(true);
    try {
      await api.updateLoad(load.id, { cancel: true });
      invalidate();
      toast('Timer cancelled.');
      navigate('/loads', { replace: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen screen--timer">
      <BackLink to="/loads" label="My loads" />
      <header className="timer-head">
        <h1>{machineName(m)}</h1>
        <p className="onsky-meta">
          {loadLine(load.machineType, load.setting, load.extraMin)} · {load.roomName}
        </p>
      </header>

      <TimerRing msLeft={left} totalMs={total} onAdd={add} done={done} />
      {!done && <p className="onsky-meta small center">Turn the ring to add 9 min</p>}

      {done ? (
        <section className="card">
          <strong className="big">{machineName(m)} is done</strong>
          <span className="meta">
            {settingShort(load.setting)}
            {load.extraMin > 0 ? ` · +${load.extraMin} min` : ''} · ended {clock(load.endsAt)}
          </span>
          {load.rated ? (
            <p className="good">Thanks, you rated this load.</p>
          ) : (
            <RateLoad machineId={load.machineId} type={load.machineType} setting={load.setting} extraMin={load.extraMin} loadId={load.id} />
          )}
        </section>
      ) : (
        <section className="card timer-card">
          <div className="timer-facts">
            <div>
              <span className="meta">Ends</span>
              <strong>{clock(load.endsAt)}</strong>
            </div>
            <div>
              <span className="meta">{load.machineType === 'dryer' ? 'Heat' : 'Cycle'}</span>
              <strong>{settingShort(load.setting)}</strong>
            </div>
            <div>
              <span className="meta">Extra</span>
              <strong>
                +{load.extraMin} <small>min</small>
              </strong>
            </div>
          </div>
          {confirmCancel ? (
            <div className="row2">
              <button className="btn btn-secondary" onClick={() => setConfirmCancel(false)}>
                Keep timer
              </button>
              <button className="btn btn-danger" disabled={busy} onClick={cancel}>
                Cancel timer
              </button>
            </div>
          ) : (
            <div className="row2">
              <button className="btn btn-secondary" disabled={busy} onClick={add}>
                +9 min
              </button>
              <button className="btn btn-ghost" onClick={() => setConfirmCancel(true)}>
                Cancel
              </button>
            </div>
          )}
        </section>
      )}

      {demoTools && !done && (
        <button
          className="demo-link"
          onClick={() => {
            demoTools?.finishSoon(load.id);
            invalidate();
          }}
        >
          Demo: finish this load in 3 seconds
        </button>
      )}
    </div>
  );
}
