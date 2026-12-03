// Clothes tips: pick what's in the load, then see the best setting for this machine.
import { useEffect, useState } from 'react';
import { S, go, back } from '../store';
import { Btn, Chip, I, IconBtn, Toggle } from '../components/ui';
import { HandNote } from '../components/MachineInfo';
import { byId, canStart, handParts, mName, rowFor, settingText, shortSetting } from '../lib/machines';
import { tips, type Tips } from '../lib/tips';
import * as A from '../lib/actions';
import { Screen } from './Screen';
import type { Machine } from '../types';

const EMPTY_CLOTHES: string[] = [];
const CLOTHES = ['Jeans', 'Hoodies', 'Gym clothes', 'Towels', 'Sheets', 'Sweaters', 'Delicates', 'Dark colors'];

export function Helper({ id }: { id: string }) {
  const m = byId(id);
  const [sel, setSel] = useState<string[]>(S.lastClothes || []), [txt, setTxt] = useState(''), [avoid, setAvoid] = useState(true);
  if (!m) return null;
  const tog = (c: string) => setSel(sel.includes(c) ? sel.filter(x => x !== c) : [...sel, c]);
  const goTips = () => { S.lastClothes = sel; go('suggest', { id, clothes: sel, text: txt.trim(), avoid }); };
  return (
    <Screen pb={130} overlay={<div className="bottom-fixed grey"><Btn full icon="sparkles" disabled={!sel.length && !txt.trim()} onClick={goTips}>Get tips</Btn></div>}>
      <div className="topbar"><div className="tb-l"><IconBtn icon="chevron-left" label="Back" onClick={back} /><span className="muted">{mName(m)}</span></div></div>
      <h1 className="title48">What’s in<br />this load?</h1>
      <div className="inputbox"><textarea rows={2} maxLength={140} placeholder="e.g. new black jeans, wool sweater" aria-label="Describe your load" value={txt} onChange={e => setTxt(e.target.value)} /></div>
      {m.live ? <p className="sm muted px24">Your clothing details are sent to Amazon Bedrock for AI guidance. Don’t include personal information.</p> : null}
      <p className="sm muted px24 mt24">Or tap what you have</p>
      <div className="chips px">{CLOTHES.map(c => <Chip key={c} sel={sel.includes(c)} onClick={() => tog(c)}>{c}</Chip>)}</div>
      <div className="px mt16"><div className="trow grey"><span className="tcol"><b>Avoid shrinking</b><em>Prefer lower temperatures when suitable</em></span><Toggle on={avoid} label="Avoid shrinking" onClick={() => setAvoid(!avoid)} /></div></div>
    </Screen>
  );
}

export function Suggest({ id, clothes = EMPTY_CLOTHES, text = '', avoid = false }: { id: string; clothes?: string[]; text?: string; avoid?: boolean }) {
  const m = byId(id);
  const [res, setRes] = useState<Tips | null>(null), [error, setError] = useState('');
  useEffect(() => {
    const x = byId(id); if (!x) return;
    let off = false;
    tips(x, clothes, text, avoid).then(r => { if (!off) setRes(r); }).catch(e => { if (!off) setError(e instanceof Error ? e.message : 'AI suggestions are unavailable.'); });
    return () => { off = true; };
  }, [id, clothes, text, avoid]);
  if (!m) return null;
  const summary = [...clothes, text].filter(Boolean).join(' · ') + (avoid ? ' · avoid shrinking' : '');
  const head = (
    <>
      <div className="topbar"><div className="tb-l"><IconBtn icon="chevron-left" label="Back" onClick={back} /><span className="muted">{mName(m)}</span></div></div>
      <p className="sm muted px24 mt16">{summary}</p><h1 className="title44">{m.live ? 'Suggested care' : 'Best setting'}<br />for this load</h1>
    </>
  );
  if (error) return <Screen>{head}<p role="alert" className="px24">{error}</p><div className="px mt16"><Btn onClick={back}>Back to clothes details</Btn></div></Screen>;
  if (!res) return <Screen>{head}<div className="thinking"><span className="dotpulse" />Working out the best setting…</div></Screen>;
  return <Screen pb={40}>{head}<SuggestionDetails m={m} res={res} /></Screen>;
}

export function SuggestionDetails({ m, res }: { m: Machine; res: Tips }) {
  const [main, circ] = handParts(m.kind, res.set), row = rowFor(m, res.set.heat), fr = res.faster && rowFor(m, res.faster.heat);
  return (
    <>
      <div className="px mt12"><HandNote main={m.live && res.airDry ? 'Skip this machine' : main} circ={m.live && res.airDry ? 'Special care needed' : circ} note={m.live ? 'Suggested care for your load' : row && row.d ? `worked ${row.n} of ${row.d} times here` : 'few reports yet'} /></div>
      <p className="body px24">{res.why}</p>
      {res.faster ? <div className="px"><div className="card fast"><span><em>Faster</em><b>{settingText(m.kind, res.faster)}</b></span><span className="fr"><b>{fr && fr.d ? `${fr.n}/${fr.d}` : ''}</b><em className="coral-t">{res.faster.caveat}</em></span></div></div> : null}
      {res.steps.length ? <><h3 className="h3 px24 mt24">Before you start</h3><ol className="steps">{res.steps.map(s => <li key={s}>{s}</li>)}</ol></> : null}
      {res.hang ? <div className="px mt16"><div className="card blue hang"><b>{m.live ? 'Separate care' : 'Hang to dry'}</b><span>{res.hang}</span></div></div> : null}
      {m.live ? <p className="sm muted px24">Reminder: follow the clothing care label and machine instructions.</p> : null}
      <p className="src px24">{I('sparkles', 14)}<span>{m.live ? 'AI suggestions from Amazon Bedrock · no machine-specific success data.' : res.ai ? `AI tips · setting from student reports on ${mName(m)}` : `Tips from student reports on ${mName(m)}`}</span></p>
      <div className="px stack10 mt16">
        <Btn icon="timer" full disabled={!canStart(m) || !!res.airDry} onClick={() => A.chooseSuggestedSetting(m, res.set)}>{res.airDry ? 'Special care · no machine timer' : !canStart(m) ? 'Timer unavailable for this machine' : m.live ? 'Use this setting · choose timer duration' : `Start timer · ${shortSetting(m.kind, res.set)}`}</Btn>
        <Btn kind="grey" full onClick={back}>Ask about other clothes</Btn>
      </div>
    </>
  );
}
