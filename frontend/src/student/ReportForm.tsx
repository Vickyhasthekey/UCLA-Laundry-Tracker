// Original white-cards layout, connected to Grace's fixed-choice reporting API.
import { useState } from 'react';
import { back, toast } from '../store';
import { Btn, I, IconBtn } from '../components/ui';
import { byId, mName } from '../lib/machines';
import { CHOICES } from '../lib/reporting-api';
import { live } from '../lib/live';
import { Screen } from './Screen';

export function ReportForm({ id }: { id: string }) {
  const m = byId(id);
  const [outcome, setOutcome] = useState<'problem' | 'worked_fine'>('problem');
  const [choice, setChoice] = useState<string | null>(null);
  const [sending, setSending] = useState(false), [error, setError] = useState('');
  if (!m) return <Screen><div className="topbar"><IconBtn icon="x" label="Close" onClick={back} /></div><p className="px24">This machine isn’t here anymore.</p></Screen>;
  const options = CHOICES[m.kind][outcome];
  const send = async () => {
    if (!choice || sending) return;
    setSending(true); setError('');
    const problem = await live.submit(m, outcome, choice);
    if (problem) { setError(problem); setSending(false); }
    else { back(); toast('Report saved. You can undo it in Recent reports.'); }
  };
  return <Screen pb={48}>
    <div className="topbar"><IconBtn icon="x" label="Close" onClick={() => { if (!sending) back(); }} /></div>
    <h1 className="title48">Report<br />{mName(m)}</h1>
    <div className="chips px" role="group" aria-label="Report outcome">{(['problem', 'worked_fine'] as const).map(value => <button type="button" key={value} className={'chip' + (outcome === value ? ' sel' : '')} aria-pressed={outcome === value} disabled={sending} onClick={() => { setOutcome(value); setChoice(null); }}>{value === 'problem' ? 'Had a problem' : 'Worked fine'}</button>)}</div>
    <h3 className="h3 px24 mt24">{outcome === 'problem' ? 'What’s wrong?' : 'Which setting did you use?'}</h3>
    <div className="px stack8" role="radiogroup" aria-label={outcome === 'problem' ? 'What’s wrong' : 'Setting used'}>{options.map(([value, label]) => <button type="button" key={value} role="radio" aria-checked={choice === value} disabled={sending} className={'opt' + (choice === value ? ' sel' : '')} onClick={() => setChoice(value)}><span className="radio">{choice === value ? I('check', 13) : null}</span><b>{label}</b></button>)}</div>
    {error ? <p role="alert" className="px24 mt16" style={{ color: '#9d2717' }}>{error}</p> : null}
    <div className="px mt24"><Btn full icon="send" disabled={!choice || sending} onClick={send}>{sending ? 'Sending…' : choice ? 'Send report' : 'Pick an option'}</Btn></div>
    <p className="sm muted px24 mt12">Shared anonymously. Only this browser can undo your report. No names or free-text details needed.</p>
  </Screen>;
}
