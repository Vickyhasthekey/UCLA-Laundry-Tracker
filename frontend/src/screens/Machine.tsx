import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, type MachineDetail, type Setting, type SettingStat } from '../api';
import { FloorMap } from '../components/FloorMap';
import { HistoryChart } from '../components/HistoryChart';
import { Icon } from '../components/Icon';
import { Knob } from '../components/Knob';
import { MachineIcon } from '../components/MachineIcon';
import { RateLoad } from '../components/RateLoad';
import { BackLink, Dots, ErrorNote, ExternalLink, Loading, Segmented, useToast } from '../components/ui';
import { setPrefs } from '../lib/device';
import { invalidate, useAsync, useNow, usePrefs } from '../lib/hooks';
import {
  WASH_REFUND_URL,
  WASH_REPAIR_URL,
  extraLabel,
  isInUse,
  machineName,
  reasonLabel,
  settingLine,
  settingShort,
  settingsFor,
  statusLabel,
  tileState,
} from '../lib/labels';
import { ago, agoLong, clock, minutesLeft } from '../lib/time';

export function MachineScreen() {
  const { machineId = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const prefs = usePrefs();
  const now = useNow(15_000);
  const { data: m, error, reload } = useAsync(() => api.machine(machineId), [machineId], 30_000);
  const { data: room } = useAsync(() => (m?.map ? api.room(m.roomId) : Promise.resolve(undefined)), [m?.roomId, !!m?.map]);
  const { data: loads } = useAsync(() => api.loads(), []);

  // QR stickers can link straight to the report form with ?r=1.
  useEffect(() => {
    if (params.get('r') === '1') navigate(`/m/${machineId}/report`, { replace: true });
  }, [params, machineId, navigate]);

  if (error && !m) return <ErrorNote error={error} onRetry={reload} />;
  if (!m) return <Loading label="Loading the machine" />;

  const backTo = m.roomId === prefs.homeRoomId ? '/' : `/rooms/${m.roomId}`;
  const st = tileState(m, now);
  const myLoad = loads ? [...loads.running, ...loads.done].find((l) => l.machineId === m.id && !l.rated && now - new Date(l.startedAt).getTime() < 4 * 3600_000) : undefined;

  return (
    <div className="screen screen--machine">
      <BackLink to={backTo} label={m.roomName} />

      <header className="mhero">
        <div className="mhero__art">
          <MachineIcon type={m.type} number={m.number} state={st.key} size={96} />
        </div>
        <div className="mhero__text">
          <h1>{machineName(m)}</h1>
          <span className="mhero__loc">
            <Icon name="pin" size={16} /> {m.location}
          </span>
        </div>
        <Link className="iconbtn" to={`/m/${m.id}/report`} aria-label={`Report a problem with ${machineName(m)}`}>
          <Icon name="flag" />
        </Link>
      </header>

      <StatusCard m={m} now={now} />

      <SettingCard m={m} initial={(params.get('setting') as Setting | null) ?? null} />

      {m.map && room && (
        <section className="card">
          <h2 className="card__title">{m.location}</h2>
          <p className="meta">{m.stackLabel}</p>
          <FloorMap machines={room.machines} highlight={m.id} compact now={now} />
        </section>
      )}

      <HistoryCard m={m} />

      <RecentReports m={m} />

      <section className="card links">
        <ExternalLink href={WASH_REFUND_URL}>Get your money back from WASH</ExternalLink>
        <ExternalLink href={WASH_REPAIR_URL}>Report a broken machine to WASH</ExternalLink>
        <p className="meta small">WASH's form asks for this machine's ID: {m.washId}</p>
      </section>

      {m.status !== 'out_of_order' && (
        <div className={`ratebar${myLoad ? ' ratebar--pinned' : ''}`}>
          <RateLoad
            key={`${m.id}-${myLoad?.id ?? 'none'}`}
            machineId={m.id}
            type={m.type}
            setting={myLoad?.setting ?? m.best ?? settingsFor(m.type)[0]}
            extraMin={myLoad?.extraMin ?? null}
            loadId={myLoad?.id ?? null}
            compact
          />
        </div>
      )}
    </div>
  );
}

function StatusCard({ m, now }: { m: MachineDetail; now: number }) {
  const toast = useToast();
  const prefs = usePrefs();
  const [busy, setBusy] = useState(false);
  const inUse = isInUse(m, now);
  const sameDone = !!m.openReportId && prefs.sameHere.includes(m.openReportId);

  const confirm = async (kind: 'same_here' | 'still_broken' | 'works_now') => {
    setBusy(true);
    try {
      const res = await api.confirm(m.id, { kind, reportId: m.openReportId });
      if (kind === 'same_here' && m.openReportId) setPrefs((p) => ({ sameHere: [...p.sameHere, m.openReportId!] }));
      setPrefs((p) => ({ answered: [...p.answered, m.id] }));
      invalidate();
      if (kind === 'works_now') toast(res.status === 'working' ? `Thanks! ${machineName(m)} is back to Working.` : 'Thanks! One more "works now" clears it.');
      else if (kind === 'still_broken') toast('Thanks! We kept the warning up.');
    } catch (e) {
      toast(`Couldn't send that: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  if (m.status === 'working') {
    return (
      <section className={`status status--${inUse ? 'inuse' : 'working'}`}>
        <span className="status__icon">
          <Icon name={inUse ? 'timer' : 'check'} size={20} />
        </span>
        <div className="status__text">
          <strong>{inUse ? 'In use' : 'Working'}</strong>
          <span>{inUse && m.inUseUntil ? `About ${minutesLeft(m.inUseUntil, now)} min left · free at ${clock(m.inUseUntil)}` : 'No recent problems'}</span>
          <span className="meta">{m.samples} loads rated</span>
        </div>
      </section>
    );
  }

  const reason = m.topReason ? reasonLabel(m.topReason) : null;
  return (
    <section className={`status status--${m.status}`}>
      <span className="status__icon">
        <Icon name={m.status === 'out_of_order' ? 'x' : 'alert'} size={20} />
      </span>
      <div className="status__text">
        <strong>{statusLabel(m.status)}</strong>
        {m.status === 'under_review' && <span>Staff are checking{reason ? ` · ${reason}` : ''}</span>}
        {m.status === 'out_of_order' && <span>{reason ?? 'Not working'}</span>}
        {(m.status === 'caution' || m.status === 'unconfirmed') && reason && <span className="status__reason">{reason}</span>}
        <span className="meta">
          {m.openReports} report{m.openReports === 1 ? '' : 's'} · {m.status === 'unconfirmed' ? `${agoLong(m.lastReportAt)} · nobody confirmed` : ago(m.lastReportAt)} <Dots n={m.confidence} />
        </span>
        {m.status === 'out_of_order' && <span className="status__note">{m.staffNote ? `Staff: ${m.staffNote}` : 'Sent to WASH for repair'}</span>}
      </div>
      {m.status === 'caution' && (
        <button className={`btn btn-sm ${sameDone ? 'btn-done' : 'btn-light'}`} disabled={busy || sameDone} onClick={() => confirm('same_here')}>
          {sameDone ? 'You +1 ✓' : 'Same here'}
        </button>
      )}
      {m.status === 'unconfirmed' && (
        <div className="status__ask">
          <span>Is it still broken?</span>
          <div className="row2">
            <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => confirm('still_broken')}>
              Still broken
            </button>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => confirm('works_now')}>
              Works now
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function SettingCard({ m, initial }: { m: MachineDetail; initial: Setting | null }) {
  const navigate = useNavigate();
  const toast = useToast();
  const options = settingsFor(m.type);
  const [value, setValue] = useState<Setting>(initial && options.includes(initial) ? initial : (m.best ?? options[0]));
  const [busy, setBusy] = useState(false);
  const stat: SettingStat | undefined = m.settings.find((s) => s.setting === value);
  const broken = m.status === 'out_of_order';

  const start = async () => {
    setBusy(true);
    try {
      const load = await api.startLoad({ machineId: m.id, setting: value, extraMin: m.type === 'dryer' ? (stat?.extraMin ?? 0) : 0 });
      invalidate();
      navigate(`/loads/${load.id}`);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const share = stat && stat.loads ? stat.worked / stat.loads : 0;
  const evidence = !stat || stat.loads === 0 ? 'No reports yet' : `Worked ${stat.worked} of ${stat.loads} times${value === m.best ? ' · most loads' : ''}`;

  return (
    <section className="card setting">
      <div className="card__head">
        <h2 className="card__title">Best setting</h2>
        <span className="meta">
          {m.samples} reports <Dots n={m.samples >= 10 ? 3 : m.samples >= 3 ? 2 : 1} />
        </span>
      </div>

      {m.type === 'dryer' ? (
        <>
          <Knob options={options} value={value} best={m.best} onChange={setValue} onStart={start} disabled={busy || broken} startLabel={broken ? '—' : 'Start'} />
          <div className="setting__now">
            <strong>{settingLine(stat, 'dryer', value)}</strong>
            <span className={share >= 0.5 ? 'good' : stat?.loads ? 'bad' : 'meta'}>{evidence}</span>
            <span className="bar" aria-hidden="true">
              <span className={share >= 0.5 ? 'good' : 'bad'} style={{ width: `${share * 100}%` }} />
            </span>
            <span className="meta">{broken ? "Out of order: you can't start a timer" : 'Turn to pick · tap Start'}</span>
          </div>
        </>
      ) : (
        <>
          <div className="setting__most">
            <span className="meta">Most loads</span>
            <strong>{m.best ? settingLine(m.settings.find((s) => s.setting === m.best), 'washer') : 'Not enough reports yet'}</strong>
          </div>
          <div className="srows" role="radiogroup" aria-label="Wash setting">
            {m.settings.map((s) => {
              const p = s.loads ? s.worked / s.loads : 0;
              return (
                <button key={s.setting} role="radio" aria-checked={s.setting === value} className={`srow${s.setting === value ? ' on' : ''}`} onClick={() => setValue(s.setting)}>
                  <span className="srow__name">
                    {settingShort(s.setting)} <span className="meta">· {extraLabel(s, 'washer')}</span>
                  </span>
                  <span className="srow__bar" aria-hidden="true">
                    <span className={p >= 0.5 ? 'good' : 'bad'} style={{ width: `${p * 100}%` }} />
                  </span>
                  <span className="srow__num">
                    {s.worked}/{s.loads}
                  </span>
                </button>
              );
            })}
          </div>
          <button className="btn btn-primary btn-block" onClick={start} disabled={busy || broken}>
            <Icon name="timer" size={18} /> {broken ? 'Out of order' : `Start laundry timer · ${settingShort(value)}`}
          </button>
        </>
      )}
      <Link className="textlink" to={`/m/${m.id}/tips`}>
        <Icon name="sparkle" size={16} /> Clothes tips (AI)
      </Link>
    </section>
  );
}

function HistoryCard({ m }: { m: MachineDetail }) {
  const [range, setRange] = useState<'7' | '14' | '30'>('14');
  return (
    <section className="card">
      <div className="card__head">
        <h2 className="card__title">History</h2>
        <Segmented
          label="History range"
          className="seg--sm"
          value={range}
          onChange={setRange}
          options={[
            { value: '7', label: '1W' },
            { value: '14', label: '2W' },
            { value: '30', label: '1M' },
          ]}
        />
      </div>
      <HistoryChart days={m.history.slice(-Number(range))} settings={settingsFor(m.type)} />
    </section>
  );
}

function RecentReports({ m }: { m: MachineDetail }) {
  const prefs = usePrefs();
  const toast = useToast();
  if (!m.recentReports.length) return null;
  const same = async (id: string) => {
    try {
      await api.confirm(m.id, { kind: 'same_here', reportId: id });
      setPrefs((p) => ({ sameHere: [...p.sameHere, id] }));
      invalidate();
      toast('Added your +1.');
    } catch (e) {
      toast(`Couldn't send that: ${(e as Error).message}`);
    }
  };
  return (
    <section className="card">
      <h2 className="card__title">Recent reports</h2>
      <ul className="reports">
        {m.recentReports.map((r) => {
          const text =
            r.kind === 'worked'
              ? ['Worked', r.setting && settingShort(r.setting), r.extraMin ? `+${r.extraMin} min` : null]
              : [r.reason ? reasonLabel(r.reason) : 'Problem', r.setting && settingShort(r.setting), r.extraMin ? `+${r.extraMin} min` : null];
          const mine = prefs.sameHere.includes(r.id);
          return (
            <li key={r.id} className={`report report--${r.kind}`}>
              <span className="report__icon" aria-hidden="true">
                <Icon name={r.kind === 'worked' ? 'check' : 'alert'} size={14} />
              </span>
              <span className="report__text">{text.filter(Boolean).join(' · ')}</span>
              {r.kind === 'problem' && m.status !== 'working' && (
                <button className={`btn btn-xs ${mine ? 'btn-done' : 'btn-light'}`} disabled={mine} onClick={() => same(r.id)} aria-label="Same here">
                  {mine ? '+1 ✓' : 'Same'}
                </button>
              )}
              <span className="meta">{ago(r.at)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
