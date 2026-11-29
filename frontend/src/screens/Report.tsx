import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, type ReportReason, type Setting } from '../api';
import { BackLink, Chips, ErrorNote, Loading, useToast } from '../components/ui';
import { invalidate, useAsync } from '../lib/hooks';
import { machineName, reasonLabel, reasonsFor, settingShort, settingsFor } from '../lib/labels';

const EXTRA = [0, 9, 18, 27];

// Screen 10 · Report an issue → POST /machines/{id}/reports
export function ReportScreen() {
  const { machineId = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: m, error, reload } = useAsync(() => api.machine(machineId), [machineId]);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [setting, setSetting] = useState<Setting | null>(null);
  const [extra, setExtra] = useState<number | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  if (error && !m) return <ErrorNote error={error} onRetry={reload} />;
  if (!m) return <Loading />;

  const counts = new Map<ReportReason, number>();
  if (m.topReason && m.status !== 'working') counts.set(m.topReason, m.openReports);

  const send = async () => {
    if (!reason) return;
    setBusy(true);
    try {
      await api.report(m.id, { reason, setting, extraMin: m.type === 'dryer' ? extra : null, details: details.trim() || null });
      invalidate();
      toast('Report sent. Thanks for the heads-up!');
      navigate(`/m/${m.id}`, { replace: true });
    } catch (e) {
      toast(`Couldn't send it: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <BackLink to={-1} label={machineName(m)} />
      <h1 className="screen-title">Report {machineName(m)}</h1>

      <section className="card">
        <h2 className="card__title">What's wrong?</h2>
        <div className="options" role="radiogroup" aria-label="What's wrong">
          {reasonsFor(m.type).map((r) => (
            <button key={r} role="radio" aria-checked={reason === r} className={`option${reason === r ? ' on' : ''}`} onClick={() => setReason(r)}>
              <span>{reasonLabel(r)}</span>
              {counts.get(r) ? <span className="meta">{counts.get(r)} reports</span> : null}
            </button>
          ))}
        </div>
      </section>

      <section className="card">
        <h2 className="card__title">{m.type === 'dryer' ? 'Setting used' : 'Cycle used'}</h2>
        <Chips label="Setting used" value={setting} onChange={setSetting} options={settingsFor(m.type).map((s) => ({ value: s, label: settingShort(s) }))} />
        {m.type === 'dryer' && (
          <>
            <h3 className="form__label">Extra time</h3>
            <Chips label="Extra time" value={extra === null ? null : String(extra)} onChange={(v) => setExtra(Number(v))} options={EXTRA.map((x) => ({ value: String(x), label: x === 0 ? 'None' : `+${x}` }))} />
          </>
        )}
        <label className="form__label" htmlFor="details">
          Details (optional)
        </label>
        <textarea id="details" className="input" rows={3} maxLength={140} placeholder="e.g. door won't lock" value={details} onChange={(e) => setDetails(e.target.value)} />
        <p className="meta small">No names or photos. Reports are anonymous.</p>
      </section>

      <button className="btn btn-primary btn-block" disabled={!reason || busy} onClick={send}>
        {busy ? 'Sending…' : 'Send report'}
      </button>
    </div>
  );
}
