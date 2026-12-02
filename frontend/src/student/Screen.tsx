import type { ReactNode } from 'react';
import { I, StatusBar } from '../components/ui';
import { roomSub } from '../lib/machines';
import type { Room } from '../types';

/** One phone screen: status bar, scrolling body, and an optional fixed overlay (tray, button). */
export function Screen({ dark, pb = 120, overlay, children }: { dark?: boolean; pb?: number; overlay?: ReactNode; children: ReactNode }) {
  return (
    <div className={'screen ' + (dark ? 'dark' : 'grey')}>
      <StatusBar dark={dark} />
      <div className="scroll" style={{ paddingBottom: pb }}>{children}</div>
      {overlay || null}
    </div>
  );
}

export function RoomRow({ r, dark, sel, home, onClick, hideSub }: { r: Room; dark?: boolean; sel?: boolean; home?: boolean; onClick: () => void; hideSub?: boolean }) {
  return (
    <button type="button" className={'roomrow' + (dark ? ' dark' : '') + (sel ? ' sel' : '')} onClick={onClick} aria-pressed={sel ? 'true' : 'false'}>
      <span className="rr-i">{I('washer', 22)}</span>
      <span className="rr-t">
        <span className="rr-n">{r.name}{r.demo ? <em className="demobadge">Demo</em> : null}{home ? <em className="homebadge">Home</em> : null}</span>
        {hideSub ? null : <span className="rr-s">{roomSub(r)}</span>}
      </span>
      {sel ? <span className="rr-check">{I('check', 14)}</span> : dark ? <span className="rr-radio" /> : I('chevron-right', 18)}
    </button>
  );
}
