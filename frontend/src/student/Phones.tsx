// The two student surfaces: the app, and the website a QR sticker opens.
import { S, UI } from '../store';
import { I } from '../components/ui';
import { room } from '../lib/machines';
import type { StackItem } from '../types';
import { Onboard } from './Onboard';
import { RoomView } from './RoomView';
import { MachinePage } from './MachinePage';
import { ReportForm } from './ReportForm';
import { MyLoads, Timer } from './Loads';
import { Account } from './Account';
import { Helper, Suggest } from './Tips';
import { Banner, Dock, Lock, QuickPop, SheetHost, Toast } from './Overlays';

function screenFor(top: StackItem, web: boolean) {
  const id = top.id || '';
  switch (top.screen) {
    case 'machine': return <MachinePage key={top.k} id={id} web={web} />;
    case 'timer': return <Timer key={top.k} loadId={top.loadId || ''} />;
    case 'helper': return <Helper key={top.k} id={id} />;
    case 'suggest': return <Suggest key={top.k} id={id} clothes={top.clothes} text={top.text} avoid={top.avoid} />;
    case 'report': return <ReportForm key={top.k} id={id} />;
    default: return null;
  }
}

export function AppPhone() {
  if (!S.onboarded) return <><Onboard /><Toast /></>;
  const top = UI.app.stack[UI.app.stack.length - 1];
  const body = top ? screenFor(top, false)
    : UI.app.tab === 'loads' ? <MyLoads key="loads" />
    : UI.app.tab === 'account' ? <Account key="acct" />
    : <RoomView key={'room-' + S.viewRoom} />;
  return (
    <>
      {body}
      {!top ? <Dock /> : null}
      <SheetHost />
      {UI.pop ? <QuickPop /> : null}
      <Banner />
      {UI.lock ? <Lock /> : null}
      <Toast />
    </>
  );
}

export function WebPhone() {
  const top = UI.web.stack[UI.web.stack.length - 1];
  const code = top?.id ? S.machines.find(m => m.id === top.id)?.code : undefined;
  const path = code ? `/m/${code}${top?.screen === 'report' ? '?r=1' : ''}` : `/${room(UI.web.room).slug}`;
  return (
    <>
      {top ? screenFor(top, true) : <RoomView key={'web-' + UI.web.room} mode="web" />}
      <div className="webchrome" aria-hidden="true"><span>aA</span><span className="url">{I('lock', 12)}{location.host || 'your-site.com'}{path}</span>{I('refresh', 16)}</div>
      <SheetHost />
      {UI.pop ? <QuickPop /> : null}
      <Toast />
    </>
  );
}
