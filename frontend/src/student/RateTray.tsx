import { go } from '../store';
import { Btn, I } from '../components/ui';
import { byId, mName, settingText } from '../lib/machines';
import * as A from '../lib/actions';
import type { Load, Rating } from '../types';

/** "How dry?" / "How did it go?" after a load finishes. */
export function RateTray({ load, sheetMode }: { load: Load; sheetMode?: boolean }) {
  const m = byId(load.machineId); if (!m) return null;
  const opts: [Rating, string, string][] | null = load.kind === 'dryer' ? [['soaking', 'Soaking', 'droplet'], ['damp', 'Damp', 'droplet'], ['dry', 'Dry', 'check'], ['hot', 'Too hot', 'flame']] : null;
  // Live dryers: "How dry?" only feeds this device's My loads stats; reports still go through the form.
  if (m.live) return (
    <div className={'tray' + (sheetMode ? ' insheet' : '')}>
      <div className="tq"><b>{opts ? 'Your timer has finished · how dry?' : 'Your timer has finished'}</b><span>{opts ? `Check ${mName(m)} first. Your answer stays on this device for My loads.` : `Check ${mName(m)} to see whether the cycle is actually done.`}</span></div>
      {opts ? <div className="rate4">{opts.map(([v, l, ic]) => <button type="button" key={v} onClick={() => A.rateLocal(load, v)}>{I(ic, 18)}<span>{l}</span></button>)}</div> : null}
      <div className="row2"><Btn kind="yellow" full onClick={() => A.dismissTimer(load, true)}>Report how it went</Btn><Btn kind="dark" full onClick={() => A.dismissTimer(load)}>Dismiss</Btn></div>
    </div>
  );
  const problem = () => { A.rate(load, 'problem'); go('report', { id: m.id }); };
  return (
    <div className={'tray' + (sheetMode ? ' insheet' : '')}>
      {sheetMode ? <div className="th"><span className="thumb yellow">{m.num}</span><span className="tt"><b>{mName(m)} is done</b><em>{settingText(load.kind, load.setting)}</em></span></div> : null}
      <div className="tq"><b>{load.kind === 'dryer' ? 'How dry?' : 'How did it go?'}</b><span>{sheetMode ? 'Tap one' : `Your load on ${mName(m)}`}</span></div>
      {opts ? (
        <>
          <div className="rate4">{opts.map(([v, l, ic]) => <button type="button" key={v} onClick={() => A.rate(load, v)}>{I(ic, 18)}<span>{l}</span></button>)}</div>
          <button type="button" className="link light center" onClick={problem}>Something else went wrong</button>
        </>
      ) : (
        <div className="row2"><Btn kind="yellow" full onClick={() => A.rate(load, 'worked')}>It worked</Btn><Btn kind="dark" full onClick={problem}>Had a problem</Btn></div>
      )}
    </div>
  );
}
