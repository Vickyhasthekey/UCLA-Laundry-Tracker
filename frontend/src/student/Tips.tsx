// Clothes tips: pick what's in the load, then see the best setting for this machine.
import { useEffect, useState, type ReactNode } from 'react';
import { S, go, back } from '../store';
import { Btn, Chip, I, IconBtn, Toggle } from '../components/ui';
import { HandNote } from '../components/MachineInfo';
import { byId, canStart, handParts, mName, rowFor, settingText, shortSetting } from '../lib/machines';
import { tips, type Tips } from '../lib/tips';
import { CARE, CLOTHES, COLORS, DELICATE, MAX_NOTE, SIZES, SWEATER, canAsk, emptyForm, summary, toRequest, type LoadForm } from '../lib/loadform';
import * as A from '../lib/actions';
import { Screen } from './Screen';
import type { Machine } from '../types';

const EMPTY_CLOTHES: string[] = [];

const toggle = (list: string[], v: string) => list.includes(v) ? list.filter(x => x !== v) : [...list, v];
/** Single choice: tap the chosen one again to clear it. */
const one = (cur: string | undefined, v: string) => cur === v ? undefined : v;

function Choices({ label, opts, sel, onPick }: { label: string; opts: readonly string[]; sel: (string | undefined)[]; onPick: (v: string) => void }) {
  return <div className="chips" role="group" aria-label={label}>{opts.map(c => <Chip key={c} sel={sel.includes(c)} onClick={() => onPick(c)}>{c}</Chip>)}</div>;
}
function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return <><h2 className="lf-h px24">{title}{note ? <span> {note}</span> : null}</h2><div className="px">{children}</div></>;
}
function FollowUp({ label, opts, sel, onPick }: { label: string; opts: readonly string[]; sel?: string; onPick: (v: string) => void }) {
  return <div className="px"><div className="lf-follow"><span>{label}</span><Choices label={label} opts={opts} sel={[sel]} onPick={onPick} /></div></div>;
}

export function Helper({ id }: { id: string }) {
  const m = byId(id);
  const [f, setF] = useState<LoadForm>(emptyForm);
  if (!m) return null;
  const kind = m.kind, washer = kind === 'washer', set = (p: Partial<LoadForm>) => setF({ ...f, ...p });
  const last = S.lastLoadForm && canAsk(S.lastLoadForm) ? S.lastLoadForm : null;
  const untouched = !canAsk(f) && !f.color && !f.size && !f.care.length && !f.bleed;
  const n = f.clothes.length;
  const goTips = () => { A.rememberLoadForm(f); const r = toRequest(f, kind); go('suggest', { id, clothes: r.chips, text: r.text, avoid: f.avoid }); };
  const care = <Section title="Care label says" note="optional"><Choices label="Care label says" opts={CARE[kind]} sel={f.care} onPick={c => set({ care: toggle(f.care, c) })} /></Section>;
  return (
    <Screen pb={130} overlay={<div className="bottom-fixed grey"><Btn full icon="sparkles" disabled={!canAsk(f)} onClick={goTips}>{n ? `Get tips · ${n} ${n === 1 ? 'item' : 'items'}` : 'Get tips'}</Btn></div>}>
      <div className="topbar"><div className="tb-l"><IconBtn icon="chevron-left" label="Back" onClick={back} /><span className="muted">{mName(m)}</span></div></div>
      <h1 className="title48">What’s in<br />this load?</h1>
      {last && untouched ? <div className="px"><button type="button" className="trow grey lf-last" onClick={() => setF({ ...emptyForm(), ...last })}><span className="lf-ri">{I('refresh', 18)}</span><span className="tcol"><b>Same as last time</b><em>{summary(last)}</em></span>{I('chevron-right', 20)}</button></div> : null}
      {washer ? null : care}
      <Section title="Clothes"><Choices label="Clothes" opts={CLOTHES} sel={f.clothes} onPick={c => set({ clothes: toggle(f.clothes, c) })} /></Section>
      {f.clothes.includes('Sweaters') ? <FollowUp label="Sweaters are made of" opts={SWEATER} sel={f.sweater} onPick={v => set({ sweater: one(f.sweater, v) })} /> : null}
      {f.clothes.includes('Delicates') ? <FollowUp label="Delicates label says" opts={DELICATE} sel={f.delicate} onPick={v => set({ delicate: one(f.delicate, v) })} /> : null}
      {washer ? <>
        <Section title="Colors"><Choices label="Colors" opts={COLORS} sel={[f.color]} onPick={v => set({ color: one(f.color, v) })} /></Section>
        <div className="px mt12"><div className="trow grey"><span className="tcol"><b>New clothes</b><em>May bleed dye on the first wash</em></span><Toggle on={f.bleed} label="New clothes" onClick={() => set({ bleed: !f.bleed })} /></div></div>
      </> : null}
      <Section title="Load size"><Choices label="Load size" opts={SIZES} sel={[f.size]} onPick={v => set({ size: one(f.size, v) })} /></Section>
      {washer ? care : null}
      <h2 className="lf-h px24"><label htmlFor="lf-text">Anything else?</label></h2>
      <div className="inputbox lf-input"><textarea id="lf-text" rows={2} maxLength={MAX_NOTE} placeholder="e.g. white shirt with a coffee stain" value={f.text} onChange={e => set({ text: e.target.value })} /></div>
      <div className="px mt16"><div className="trow grey"><span className="tcol"><b>Avoid shrinking</b><em>Prefer lower temperatures when suitable</em></span><Toggle on={f.avoid} label="Avoid shrinking" onClick={() => set({ avoid: !f.avoid })} /></div></div>
      {m.live ? <p className="sm muted px24 mt16">Details go to Amazon Bedrock for AI guidance. Don’t include personal information.</p> : null}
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
      <div className="px mt12"><HandNote main={res.airDry ? 'Skip this machine' : main} circ={res.airDry ? 'Special care needed' : circ} note={m.live ? 'Suggested care for your load' : row && row.d ? `worked ${row.n} of ${row.d} times here` : 'few reports yet'} /></div>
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
