import { S, sheet, resetAll } from '../store';
import * as A from '../lib/actions';
import { Btn, Chip, DemoNote, I, Toggle } from '../components/ui';
import { room, roomSub } from '../lib/machines';
import { appearance, setAppearance, type Appearance } from '../lib/appearance';
import { Screen } from './Screen';

export function Account() {
  const home = S.home ? room(S.home) : null;
  return (
    <Screen dark pb={140}>
      <h1 className="title56 light">Account</h1>
      <p className="lbl">Home laundry room</p>
      <div className="px">{home
        ? <div className="homecard"><span className="rr-i">{I('washer', 22)}</span><span className="rr-t"><b>{home.name}</b><span className="rr-s">{roomSub(home)}</span></span><Chip sel onClick={() => sheet('rooms', { forHome: true })}>Change</Chip></div>
        : <Btn kind="grey" full onClick={() => sheet('rooms', { forHome: true })}>Choose a home room</Btn>}</div>
      <p className="lbl">Appearance</p>
      <div className="chips px" role="group" aria-label="Appearance">
        {([['auto', 'Auto'], ['day', 'Day'], ['night', 'Night']] as [Appearance, string][]).map(([k, l]) => <Chip key={k} dark sel={appearance() === k} onClick={() => setAppearance(k)}>{l}</Chip>)}
      </div>
      <p className="sub px24">Auto follows your phone’s light or dark mode.</p>
      <p className="lbl">Notifications</p>
      <DemoNote dark>Your home room and alerts are saved on this device only.</DemoNote>
      <div className="px"><div className="dcard">
        <div className="drow2"><span>Cycle done</span><Toggle dark on={S.prefs.cycleDone} label="Cycle done" onClick={() => A.togglePref('cycleDone')} /></div>
        <div className="drow2"><span>Reported machine fixed</span><Toggle dark on={S.prefs.fixed} label="Reported machine fixed" onClick={() => A.togglePref('fixed')} /></div>
      </div></div>
      <p className="lbl">Help</p>
      <div className="px stack8">
        <button type="button" className="linkrow dark" onClick={() => sheet('info', { topic: 'refund' })}><span>Get your money back from WASH</span>{I('arrow-up-right', 18)}</button>
        <button type="button" className="linkrow dark" onClick={() => sheet('info', { topic: 'wash' })}><span>Report a broken machine to WASH</span>{I('arrow-up-right', 18)}</button>
      </div>
      <p className="lbl">Prototype</p>
      <div className="px"><button type="button" className="linkrow dark" onClick={resetAll}><span>Reset demo data</span>{I('reset', 18)}</button></div>
    </Screen>
  );
}
