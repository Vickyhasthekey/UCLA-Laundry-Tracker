import { useRef, useState, type ReactNode } from 'react';
import { I, StatusBar } from '../components/ui';
import { roomSub } from '../lib/machines';
import type { Room } from '../types';

const PULL_AT = 64; // how far the indicator has to come down before letting go refreshes

/** One phone screen: status bar, scrolling body, and an optional fixed overlay (tray, button).
 *  With onRefresh, pulling down from the top (touch, or a mouse drag in the desktop preview) refreshes. */
export function Screen({ dark, pb = 120, overlay, onRefresh, children }: { dark?: boolean; pb?: number; overlay?: ReactNode; onRefresh?: () => Promise<void>; children: ReactNode }) {
  const [pull, setPull] = useState(0), [busy, setBusy] = useState(false), [dragging, setDragging] = useState(false);
  const from = useRef<number | null>(null), dragged = useRef(false);
  const begin = (y: number, el: HTMLElement) => { if (onRefresh && !busy && el.scrollTop <= 0) { from.current = y; dragged.current = false; setDragging(true); } };
  const move = (y: number) => {
    if (from.current === null) return;
    const d = y - from.current;
    if (d > 8 && !dragged.current) { dragged.current = true; window.getSelection()?.removeAllRanges(); }
    setPull(d > 0 ? Math.min(96, d * 0.5) : 0);
  };
  const end = async () => {
    if (from.current === null) return;
    from.current = null; setDragging(false);
    if (pull < PULL_AT || !onRefresh) { setPull(0); return; }
    setBusy(true); setPull(0);
    try { await onRefresh(); } finally { setBusy(false); }
  };
  const ready = pull >= PULL_AT, grow = Math.min(1, pull / PULL_AT);
  const ptr = onRefresh ? (
    <div className={'ptr' + (dragging ? ' drag' : '')} style={{ height: busy ? 56 : pull }}>
      {busy || pull ? <>
        <span className={'ptr-badge' + (busy ? ' busy' : ready ? ' ready' : '')} style={busy ? undefined : { transform: `rotate(${pull * 4}deg) scale(${0.6 + 0.4 * grow})`, opacity: 0.4 + 0.6 * grow }}>{I('refresh', 18)}</span>
        <span className="ptr-t">{busy ? 'Refreshing…' : ready ? 'Release to refresh' : 'Pull to refresh'}</span>
      </> : null}
    </div>) : null;
  return (
    <div className={'screen ' + (dark ? 'dark' : 'grey')}>
      <StatusBar dark={dark} />
      <div className={'scroll' + (dragging ? ' pulling' : '')} style={{ paddingBottom: pb }}
        onTouchStart={onRefresh ? e => begin(e.touches[0].clientY, e.currentTarget) : undefined}
        onTouchMove={onRefresh ? e => move(e.touches[0].clientY) : undefined}
        onTouchEnd={onRefresh ? end : undefined} onTouchCancel={onRefresh ? end : undefined}
        onPointerDown={onRefresh ? e => { if (e.pointerType === 'mouse' && e.button === 0) begin(e.clientY, e.currentTarget); } : undefined}
        onPointerMove={onRefresh ? e => { if (e.pointerType === 'mouse') move(e.clientY); } : undefined}
        onPointerUp={onRefresh ? e => { if (e.pointerType === 'mouse') end(); } : undefined}
        onPointerLeave={onRefresh ? e => { if (e.pointerType === 'mouse') end(); } : undefined}
        onClickCapture={onRefresh ? e => { if (dragged.current) { dragged.current = false; e.preventDefault(); e.stopPropagation(); } } : undefined}>
        {ptr}
        {onRefresh ? <span className="sr-only" role="status">{busy ? 'Refreshing' : ''}</span> : null}
        {children}
      </div>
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
