import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, type ClothesTips } from '../api';
import { Icon } from '../components/Icon';
import { BackLink, ErrorNote, Loading, Toggle, useToast } from '../components/ui';
import { invalidate, useAsync } from '../lib/hooks';
import { machineName, settingLine } from '../lib/labels';

const CHIPS = ['Jeans', 'Hoodies', 'Gym clothes', 'Towels', 'Sheets', 'Sweaters', 'Delicates', 'Dark colors'];

// Screens 4 + 5 · Clothes tips (AI) → POST /clothes-tips.
// The setting comes from this machine's reports; the AI only writes care tips.
export function TipsScreen() {
  const { machineId = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: m, error, reload } = useAsync(() => api.machine(machineId), [machineId]);
  const [text, setText] = useState('');
  const [chips, setChips] = useState<string[]>([]);
  const [avoid, setAvoid] = useState(true);
  const [tips, setTips] = useState<ClothesTips | null>(null);
  const [busy, setBusy] = useState(false);

  if (error && !m) return <ErrorNote error={error} onRetry={reload} />;
  if (!m) return <Loading />;

  const toggle = (c: string) => setChips((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]));
  const ask = async () => {
    setBusy(true);
    try {
      setTips(await api.clothesTips({ machineId: m.id, text, chips, avoidShrinking: avoid }));
    } catch (e) {
      toast(`Couldn't get tips: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const start = async (setting = tips!.setting, extraMin = tips!.extraMin) => {
    const load = await api.startLoad({ machineId: m.id, setting, extraMin: m.type === 'dryer' ? (extraMin ?? 0) : 0 });
    invalidate();
    navigate(`/loads/${load.id}`);
  };

  if (tips) {
    const line = settingLine({ setting: tips.setting, worked: tips.worked, loads: tips.loads, extraMin: tips.extraMin }, m.type);
    return (
      <div className="screen">
        <BackLink to={`/m/${m.id}`} label={machineName(m)} />
        <h1 className="screen-title">{machineName(m)}</h1>
        <p className="onsky-meta">{[...chips, text.trim()].filter(Boolean).join(' · ') || 'Your load'}{avoid ? ' · avoid shrinking' : ''}</p>

        <section className="card">
          <span className="eyebrow eyebrow--card">Best setting for this load</span>
          <strong className="big">{line}</strong>
          {tips.loads ? (
            <span className="good">
              Worked for {tips.worked} of {tips.loads} loads on this {m.type}
            </span>
          ) : (
            <span className="meta">No ratings on this {m.type} yet</span>
          )}
          <p>{tips.why}</p>
          {tips.faster && (
            <div className="faster">
              <span className="meta">Faster</span>
              <span>{settingLine({ setting: tips.faster.setting, worked: tips.faster.worked, loads: tips.faster.loads, extraMin: tips.faster.extraMin }, m.type)}</span>
              <span className="meta">
                {tips.faster.worked}/{tips.faster.loads} · {tips.faster.note}
              </span>
            </div>
          )}
        </section>

        <section className="card">
          <h2 className="card__title">Before you start</h2>
          <ol className="steps">
            {tips.beforeYouStart.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ol>
        </section>

        {tips.hangToDry && (
          <section className="card card--warn">
            <h2 className="card__title">Hang to dry</h2>
            <p>{tips.hangToDry}</p>
          </section>
        )}

        <p className="onsky-meta small">
          <Icon name="sparkle" size={14} /> AI tips · setting from student reports on {machineName(m)}
        </p>
        <button className="btn btn-primary btn-block" onClick={() => start()}>
          <Icon name="timer" size={18} /> Start timer · {line.replace(' heat', '').replace(' wash', '')}
        </button>
        <button className="btn btn-ghost btn-block" onClick={() => setTips(null)}>
          Ask about other clothes
        </button>
      </div>
    );
  }

  return (
    <div className="screen">
      <BackLink to={`/m/${m.id}`} label={machineName(m)} />
      <h1 className="screen-title">What's in this load?</h1>
      <section className="card">
        <label className="sr-only" htmlFor="what">
          Describe your load
        </label>
        <input id="what" className="input" placeholder="e.g. new black jeans, wool sweater" value={text} onChange={(e) => setText(e.target.value)} maxLength={120} />
        <h2 className="form__label">Or tap what you have</h2>
        <div className="chips">
          {CHIPS.map((c) => (
            <button key={c} className={`chip${chips.includes(c) ? ' on' : ''}`} aria-pressed={chips.includes(c)} onClick={() => toggle(c)}>
              {c}
            </button>
          ))}
        </div>
        <div className="option-row">
          <span>
            Avoid shrinking
            <span className="meta block">Lower heat when it still dries here</span>
          </span>
          <Toggle label="Avoid shrinking" on={avoid} onChange={setAvoid} />
        </div>
      </section>
      <button className="btn btn-primary btn-block" disabled={busy || (!text.trim() && !chips.length)} onClick={ask}>
        {busy ? 'Getting tips…' : 'Get tips'}
      </button>
      <p className="onsky-meta small center">Text only. No photos of your clothes.</p>
    </div>
  );
}
