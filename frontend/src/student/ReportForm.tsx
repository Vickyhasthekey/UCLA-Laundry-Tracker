// Report a problem with one machine. Machines from the API take only a symptom from
// docs/api.md's fixed list (no setting, no free text). Sample machines also take the
// setting, extra time and an optional note (at most 140 characters, no names).
import { useState } from 'react';
import { back } from '../store';
import { Btn, Chip, I, IconBtn } from '../components/ui';
import { EXTRAS, HEAT_ORDER, PROBLEMS } from '../data/sample';
import { bestRow, byId, heatShort, mName } from '../lib/machines';
import * as A from '../lib/actions';
import { SYMPTOMS } from '../lib/api';
import { Screen } from './Screen';
import type { Setting } from '../types';

export function ReportForm({ id }: { id: string }) {
  const m = byId(id);
  const list = !m ? [] : m.live ? SYMPTOMS[m.kind].map(([, t]) => t) : PROBLEMS[m.kind];
  const best = m ? bestRow(m) : null;
  const [p, setP] = useState<string | null>(m?.issue && list.includes(m.issue.text) ? m.issue.text : null);
  const [set, setSet] = useState<Setting>({ heat: best?.heat || 'medium', extra: best?.extra || 0 });
  const [det, setDet] = useState('');
  const [sending, setSending] = useState(false);
  if (!m) return <Screen><div className="topbar"><IconBtn icon="x" label="Close" onClick={back} /></div><p className="px24">This machine isn’t here anymore.</p></Screen>;
  const cnt = (t: string) => m.issue && m.issue.text === t ? `${m.issue.count} report${m.issue.count > 1 ? 's' : ''}` : null;
  const send = async () => {
    if (!p || sending) return;
    setSending(true);
    const ok = await A.sendReport(m, p, det, set);
    if (ok) back(); else setSending(false);
  };
  return (
    <Screen pb={48}>
      <div className="topbar"><IconBtn icon="x" label="Close" onClick={back} /></div>
      <h1 className="title48">Report<br />{mName(m)}</h1>
      <h3 className="h3 px24 mt24">What’s wrong?</h3>
      <div className="px stack8" role="radiogroup" aria-label="What’s wrong">
        {list.map(t => (
          <button type="button" key={t} role="radio" aria-checked={p === t ? 'true' : 'false'} className={'opt' + (p === t ? ' sel' : '')} onClick={() => setP(t)}>
            <span className="radio">{p === t ? I('check', 13) : null}</span><b>{t}</b>{cnt(t) ? <em>{cnt(t)}</em> : null}
          </button>))}
      </div>
      {m.live ? null : <>
          <h3 className="h3 px24 mt24">Setting</h3>
          <div className="chips px">{HEAT_ORDER[m.kind].map(k => <Chip key={k} sel={set.heat === k} onClick={() => setSet({ ...set, heat: k })}>{heatShort(k)}</Chip>)}</div>
          {m.kind === 'dryer' ? <>
            <h3 className="h3 px24 mt24">Extra time</h3>
            <div className="chips px">{EXTRAS.dryer.map(([v, l]) => <Chip key={v} sel={set.extra === v} onClick={() => setSet({ ...set, extra: v })}>{l}</Chip>)}</div>
          </> : null}
          <div className="px mt24"><textarea className="ta" placeholder="Add details (optional)" aria-label="Add details (optional)" value={det} onChange={e => setDet(e.target.value)} rows={3} maxLength={140} /></div>
      </>}
      <div className="px mt16"><Btn full icon="send" disabled={!p || sending} onClick={send}>{sending ? 'Sending…' : p ? 'Send report' : 'Pick what’s wrong'}</Btn></div>
      <p className="sm muted px24 mt12">Shared anonymously with other students. Please don’t include names.</p>
    </Screen>
  );
}
