// Small building blocks shared by every screen.
import type { ReactNode } from 'react';
import { ICONS } from '../data/icons';
import { S, now } from '../store';
import { inventoryView } from '../lib/demo-inventory';
import { availabilityText } from '../lib/availability';
import { clock, mName, tileCls, tileLabel } from '../lib/machines';
import type { Machine } from '../types';

/** Icon from data/icons.ts. Call it like I('timer', 16). */
export function I(name: string, size = 20, cls = '') {
  return <svg className={'ic ' + cls} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] || '' }} />;
}

type BtnKind = 'black' | 'grey' | 'dark' | 'yellow';
export function Btn({ kind = 'black', icon, full, onClick, children, disabled, small }: { kind?: BtnKind; icon?: string; full?: boolean; onClick?: () => void; children: ReactNode; disabled?: boolean; small?: boolean }) {
  return <button type="button" className={`btn b-${kind}${full ? ' full' : ''}${small ? ' small' : ''}`} onClick={onClick} disabled={disabled}>{icon ? I(icon, small ? 16 : 19) : null}<span>{children}</span></button>;
}

export function IconBtn({ tone = 'grey', icon, onClick, label, size }: { tone?: 'grey' | 'dark'; icon: string; onClick?: () => void; label?: string; size?: number }) {
  return <button type="button" className={`ibtn t-${tone}`} style={size ? { width: size, height: size } : undefined} onClick={onClick} aria-label={label || icon}>{I(icon, size && size < 40 ? 17 : 20)}</button>;
}

export function Chip({ sel, dark, onClick, children, count }: { sel?: boolean; dark?: boolean; onClick?: () => void; children: ReactNode; count?: ReactNode }) {
  return <button type="button" className={`chip${dark ? ' dark' : ''}${sel ? ' sel' : ''}`} aria-pressed={sel ? 'true' : 'false'} onClick={onClick}>{children}{count != null ? <span className="cnt">{count}</span> : null}</button>;
}

export function Toggle({ on, dark, onClick, label }: { on: boolean; dark?: boolean; onClick: () => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on ? 'true' : 'false'} aria-label={label} className={`tog${dark ? ' dark' : ''}${on ? ' on' : ''}`} onClick={onClick}><span /></button>;
}

const STK: Record<Machine['status'], [string, string]> = { free: ['free', 'check'], working: ['free', 'check'], unknown: ['unconf', 'help'], inuse: ['inuse', 'timer'], caution: ['caution', 'alert'], review: ['caution', 'alert'], out: ['out', 'flag'], unconfirmed: ['unconf', 'help'] };
export function Sticker({ m }: { m: Machine }) { const [c, i] = STK[m.status]; return <span className={'sticker s-' + c}>{I(i, 22)}</span>; }

const TILE_ICON = { free: 'check', inuse: 'timer', caution: 'alert', out: 'flag', unconf: 'help' } as const;
export function Tile({ m: raw, onClick }: { m: Machine; onClick: () => void }) {
  const m = inventoryView(raw), c = tileCls(m);
  return (
    <button type="button" className={'tile t-' + c + (m.mine ? ' mine' : '')} onClick={onClick} aria-label={`${mName(m)}, ${tileLabel(m)}`}>
      <span className="tab" />
      <span className="tile-head"><span className="kind">{m.kind === 'dryer' ? 'Dryer' : 'Washer'}</span><span className="badge">{I(TILE_ICON[c], 14)}</span></span>
      <span className="num">{m.num}</span><span className="st">{tileLabel(m)}{m.live && !m.demoInventory ? <small style={{ display: 'block', marginTop: 4 }}>WASH: {availabilityText(m.availability)}</small> : null}</span>
    </button>
  );
}

/** Explicit boundary for the separate map demonstration. */
export function DemoNote({ children, dark }: { children: ReactNode; dark?: boolean }) {
  if (S.source !== 'live') return null;
  return <p className={'demo-note' + (dark ? ' dark' : '')}><b>Demo</b><span>{children}</span></p>;
}

export function StatusBar({ dark }: { dark?: boolean }) {
  return (
    <div className={'sbar' + (dark ? ' dark' : '')}>
      <span>{clock(now())}</span>
      <svg width="68" height="13" viewBox="0 0 68 13" fill="currentColor" aria-hidden="true">
        <rect x="0" y="8" width="3" height="5" rx="1" /><rect x="5" y="5.5" width="3" height="7.5" rx="1" /><rect x="10" y="3" width="3" height="10" rx="1" /><rect x="15" y=".5" width="3" height="12.5" rx="1" />
        <path d="M29.5 4.6a8.5 8.5 0 0 1 11 0M32 7.4a4.8 4.8 0 0 1 6 0" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" /><circle cx="35" cy="10.6" r="1.5" />
        <rect x="44.5" y=".75" width="20.5" height="11.5" rx="3.4" fill="none" stroke="currentColor" strokeOpacity=".45" strokeWidth="1.2" /><rect x="46.6" y="2.8" width="16.3" height="7.4" rx="1.8" />
      </svg>
    </div>
  );
}

export function Sheet({ dark, onClose, label, children }: { dark?: boolean; onClose: () => void; label: string; children: ReactNode }) {
  return <><div className="scrim" onClick={onClose} /><div className={'sheet' + (dark ? ' dark' : '')} role="dialog" aria-label={label}><span className="grab" />{children}</div></>;
}
