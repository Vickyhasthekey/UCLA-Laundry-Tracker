import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type Load } from '../api';
import { getPrefs } from '../lib/device';
import { useAsync, useNow } from '../lib/hooks';
import { machineName } from '../lib/labels';
import { Icon } from './Icon';

// Screen 8 · Done alert, web version. The phone app will get a real push
// from the backend at endsAt; on the web we watch the timer while the site
// is open and show a banner (plus a browser notification if allowed).
const SEEN_KEY = 'bl-done-seen';

function seen(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

export function DoneWatcher() {
  const navigate = useNavigate();
  const now = useNow(2000);
  const { data } = useAsync(() => api.loads(), [], 10_000);
  const [banner, setBanner] = useState<Load | null>(null);
  const notified = useRef(new Set(seen()));

  useEffect(() => {
    if (!data) return;
    const all = [...data.running, ...data.done];
    const justDone = all.find((l) => !l.rated && l.state !== 'cancelled' && new Date(l.endsAt).getTime() <= now && now - new Date(l.endsAt).getTime() < 30 * 60_000 && !notified.current.has(l.id));
    if (!justDone) return;
    notified.current.add(justDone.id);
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...notified.current]));
    setBanner(justDone);
    const name = machineName({ type: justDone.machineType, number: justDone.machineNumber });
    if (getPrefs().notifications.cycleDone && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(`${name} is done`, { body: justDone.machineType === 'dryer' ? 'How dry is it? Tap to rate.' : 'Move it to a dryer.' });
      } catch {
        /* some browsers only allow notifications from a service worker */
      }
    }
  }, [data, now]);

  if (!banner) return null;
  const name = machineName({ type: banner.machineType, number: banner.machineNumber });
  return (
    <div className="donebanner" role="alert">
      <span className="donebanner__icon">
        <Icon name="bell" size={20} />
      </span>
      <button
        className="donebanner__text"
        onClick={() => {
          setBanner(null);
          navigate(`/loads/${banner.id}`);
        }}
      >
        <strong>{name} is done</strong>
        <span>{banner.machineType === 'dryer' ? 'How dry is it? Tap to rate.' : 'How did it wash? Tap to rate.'}</span>
      </button>
      <button className="donebanner__x" aria-label="Dismiss" onClick={() => setBanner(null)}>
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}
