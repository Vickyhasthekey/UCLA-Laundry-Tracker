import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from './Icon';

/** Confidence dots: 1–2 reports ●○○, 3–9 ●●○, 10+ ●●●. */
export function Dots({ n, label }: { n: 1 | 2 | 3; label?: string }) {
  return (
    <span className="dots" role="img" aria-label={label ?? `Confidence ${n} of 3`}>
      {[1, 2, 3].map((i) => (
        <span key={i} className={i <= n ? 'on' : ''} />
      ))}
    </span>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className = '',
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div className={`seg ${className}`} role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chips<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T | null;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="chips" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={o.value === value} className={`chip${o.value === value ? ' on' : ''}`} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} className={`toggle${on ? ' on' : ''}`} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

export function BackLink({ to, label }: { to: string | number; label: string }) {
  if (typeof to === 'number') {
    return (
      <button className="back" onClick={() => window.history.go(to)}>
        <Icon name="back" size={20} />
        {label}
      </button>
    );
  }
  return (
    <Link className="back" to={to}>
      <Icon name="back" size={20} />
      {label}
    </Link>
  );
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="row-link" href={href} target="_blank" rel="noreferrer">
      <span>{children}</span>
      <Icon name="out" size={18} />
    </a>
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <span className="spinner" />
      {label}…
    </div>
  );
}

export function ErrorNote({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  return (
    <div className="card error-note" role="alert">
      <strong>Couldn't load this.</strong>
      <span>{error.message}</span>
      {onRetry && (
        <button className="btn btn-secondary btn-sm" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

/** Bottom sheet with a dimmed backdrop. Closes on backdrop tap or Escape. */
export function Sheet({ open, onClose, title, children, label }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-wrap">
      <button className="sheet-dim" aria-label="Close" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={label ?? (typeof title === 'string' ? title : 'Sheet')} tabIndex={-1} ref={ref}>
        <button className="sheet-grab" aria-label="Close" onClick={onClose} />
        {title && <h2 className="sheet-title">{title}</h2>}
        {children}
      </div>
    </div>
  );
}

// ---------- Toasts ----------
interface ToastMsg {
  id: number;
  text: string;
  action?: { label: string; onClick: () => void };
}
const ToastCtx = createContext<(text: string, action?: ToastMsg['action']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msgs, setMsgs] = useState<ToastMsg[]>([]);
  const show = useCallback((text: string, action?: ToastMsg['action']) => {
    const id = Date.now() + Math.random();
    setMsgs((m) => [...m.slice(-1), { id, text, action }]);
    setTimeout(() => setMsgs((m) => m.filter((x) => x.id !== id)), action ? 6000 : 3200);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className="toasts" aria-live="polite">
        {msgs.map((m) => (
          <div key={m.id} className="toast">
            <span>{m.text}</span>
            {m.action && (
              <button
                onClick={() => {
                  m.action!.onClick();
                  setMsgs((x) => x.filter((y) => y.id !== m.id));
                }}
              >
                {m.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
