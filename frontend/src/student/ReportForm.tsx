// Original white-cards layout, connected to Grace's fixed-choice reporting API.
import { useState } from 'react';
import { back, toast } from '../store';
import { Btn, I, IconBtn } from '../components/ui';
import { byId, mName } from '../lib/machines';
import { CHOICES } from '../lib/reporting-api';
import { submitDemo } from '../lib/actions';
import { live } from '../lib/live';
import { Screen } from './Screen';

export function ReportForm({ id }: { id: string }) {
  const m = byId(id);
  const [outcome, setOutcome] = useState<'problem' | 'worked_fine'>('problem');
  const [choice, setChoice] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [sending, setSending] = useState(false), [error, setError] = useState('');
  if (!m) return <Screen><div className="topbar"><IconBtn icon="x" label="Close" onClick={back} /></div><p className="px24">This machine isn’t here anymore.</p></Screen>;
  const options = CHOICES[m.kind][outcome];
  const hasSelection = outcome === 'problem' ? problems.length > 0 : !!choice;
  const send = async () => {
    if (!hasSelection || sending) return;
    setSending(true); setError('');
    const values = outcome === 'problem' ? problems : choice!;
    const problem = m.live ? await live.submit(m, outcome, values) : submitDemo(m, outcome, values);
    if (problem) { setError(problem); setSending(false); }
    else { back(); toast(m.live ? 'Report saved. You can undo it in Recent reports.' : 'Demo report saved in this browser only.'); }
  };
  return <Screen pb={48}>
    <div className="topbar"><IconBtn icon="x" label="Close" onClick={() => { if (!sending) back(); }} /></div>
    {!m.live ? <p className="px24"><b>Demo machine</b> · reports stay in this browser.</p> : null}
    <h1 className="title48">Report<br />{mName(m)}</h1>
    <div className="chips px" role="group" aria-label="Report outcome">{(['problem', 'worked_fine'] as const).map(value => <button type="button" key={value} className={'chip' + (outcome === value ? ' sel' : '')} aria-pressed={outcome === value} disabled={sending} onClick={() => { setOutcome(value); setChoice(null); setProblems([]); setError(''); }}>{value === 'problem' ? 'Had a problem' : 'Worked fine'}</button>)}</div>
    <h3 className="h3 px24 mt24">{outcome === 'problem' ? 'What’s wrong?' : 'Which setting did you use?'}</h3>
    <p className="sm muted px24">{outcome === 'problem' ? 'Select all that apply. These issues are sent together as one report.' : 'Choose one setting.'}</p>
    <div className="px stack8" role={outcome === 'problem' ? 'group' : 'radiogroup'} aria-label={outcome === 'problem' ? 'What’s wrong' : 'Setting used'}>{options.map(([value, label]) => {
      const selected = outcome === 'problem' ? problems.includes(value) : choice === value;
      return <button type="button" key={value} role={outcome === 'problem' ? 'checkbox' : 'radio'} aria-checked={selected} disabled={sending} className={'opt' + (selected ? ' sel' : '')} onClick={() => outcome === 'problem' ? setProblems(previous => previous.includes(value) ? previous.filter(item => item !== value) : [...previous, value]) : setChoice(value)}><span className="radio" style={outcome === 'problem' ? { borderRadius: 6 } : undefined}>{selected ? I('check', 13) : null}</span><b>{label}</b></button>;
    })}</div>
    {error ? <p role="alert" className="px24 mt16" style={{ color: '#9d2717' }}>{error}</p> : null}
    <div className="px mt24"><Btn full icon="send" disabled={!hasSelection || sending} onClick={send}>{sending ? 'Sending…' : hasSelection ? 'Send report' : outcome === 'problem' ? 'Pick at least one issue' : 'Pick a setting'}</Btn></div>
    <p className="sm muted px24 mt12">Shared anonymously. Only this browser can undo your report. No names or free-text details needed.</p>
  </Screen>;
}
