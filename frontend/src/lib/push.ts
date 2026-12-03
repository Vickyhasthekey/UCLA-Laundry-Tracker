// Timer alerts when the page is closed (docs/push.md): this browser subscribes to Web Push, and the
// API schedules one push for the timer's end. Without push support, the in-page reminder still works.
import { call, apiEnabled } from './transport';

export type PushState = 'ready' | 'unsupported' | 'install' | 'denied';

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Whether alerts can work here: iPhones need the site added to the Home Screen first. */
export function pushState(): PushState {
  if (!apiEnabled || typeof window === 'undefined' || !('serviceWorker' in navigator)) return 'unsupported';
  if (!('PushManager' in window) || !('Notification' in window)) return isIos() && !standalone() ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'ready';
}

/** Registers the service worker that shows the alerts. Safe to call on every load. */
export function registerWorker() {
  if (!apiEnabled || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch(() => { /* alerts stay off; in-page reminders still work */ });
}

const b64ToBytes = (s: string) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); };

/** Asks permission (must follow a tap) and returns this browser's push subscription. */
async function subscribe(): Promise<PushSubscriptionJSON> {
  // 'denied' = blocked for this site; 'default' = the student closed the prompt without choosing.
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') throw new Error(permission);
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  if (existing) return existing.toJSON();
  const { publicKey } = await call<{ publicKey: string }>('GET', '/push-config');
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
  return sub.toJSON();
}

/** Schedules (or moves) the alert for one timer. */
export async function schedule(timerId: string, endsAt: number, machine: string) {
  const subscription = await subscribe();
  await call('PUT', `/timers/${encodeURIComponent(timerId)}`, { subscription: { endpoint: subscription.endpoint, keys: subscription.keys }, endsAt: Math.round(endsAt), machine: machine.slice(0, 60) });
}

export async function unschedule(timerId: string) {
  await call('DELETE', `/timers/${encodeURIComponent(timerId)}`);
}
