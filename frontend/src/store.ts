// One small global store: the app state S (saved to localStorage) and the screen state UI.
// Mutate S or UI, then call emit(); components re-render through useStore().
import { useSyncExternalStore } from 'react';
import { HOME_DEFAULT, seed } from './data/sample';
import type { State, UIState, SheetState, StackItem, ScreenName, Notice } from './types';

const KEY = 'laundry-tracker-v5';

function loadState(): State | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const s = JSON.parse(raw) as State; if (s && s.v === 5 && Array.isArray(s.machines)) return s; }
  } catch { /* storage blocked or corrupt: start fresh */ }
  return null;
}

export let S: State = loadState() || seed(Date.now());

export const UI: UIState = {
  surface: 'app',
  app: { tab: 'room', stack: [] },
  web: { stack: [], room: HOME_DEFAULT },
  sheet: null, pop: null, toast: null, lock: null, banner: null,
  admin: { page: 'inbox', tab: 'Open', room: HOME_DEFAULT, pageNo: 0 },
  modal: null,
  live: { state: 'off' },
};

let version = 0;
const subs = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

export function subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }
/** Persist user actions immediately; clock-only re-renders stay debounced. */
export function persistState() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* keep working for this session */ }
}

export function emit() {
  version++;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistState, 250);
  subs.forEach(f => f());
}
/** Re-render the calling component whenever the store changes. */
export function useStore() { return useSyncExternalStore(subscribe, () => version); }

/** Demo clock: real time plus the "+5 min" skips. */
export const now = () => Date.now() + (S.clock || 0);

export function resetAll() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  const live = S.source === 'live' ? { rooms: S.liveRooms, machines: S.machines } : null;
  S = seed(Date.now());
  if (live) {
    S.liveRooms = live.rooms;
    S.machines = live.machines.map(m => m.mine ? { ...m, mine: null, startedAt: null, endsAt: null } : m);
    S.source = 'live'; S.viewRoom = live.rooms[0]?.id || S.viewRoom;
  }
  UI.app = { tab: 'room', stack: [] }; UI.web = { stack: [], room: UI.web.room };
  UI.sheet = UI.pop = UI.lock = UI.banner = UI.modal = null;
  UI.admin = { page: 'inbox', tab: 'All', room: S.viewRoom, pageNo: 0 };
  toast('Demo reset');
  persistState();
}

// ---------- screen helpers ----------
export function toast(msg: string) {
  const id = Date.now() + Math.random(); UI.toast = { msg, id }; emit();
  setTimeout(() => { if (UI.toast && UI.toast.id === id) { UI.toast = null; emit(); } }, 2600);
}
export function banner(b: Notice) {
  const id = Date.now() + Math.random(); UI.banner = { ...b, id }; emit();
  setTimeout(() => { if (UI.banner && UI.banner.id === id) { UI.banner = null; emit(); } }, 6000);
}
const nav = () => UI.surface === 'web' ? UI.web : UI.app;
const item = (screen: ScreenName, params: Partial<StackItem>): StackItem => ({ ...params, screen, k: Date.now() + Math.random() });
export function go(screen: ScreenName, params: Partial<StackItem> = {}) { nav().stack.push(item(screen, params)); UI.sheet = null; UI.pop = null; emit(); }
export function back() { nav().stack.pop(); UI.sheet = null; UI.pop = null; emit(); }
export function replaceTop(screen: ScreenName, params: Partial<StackItem> = {}) { const n = nav(); n.stack.pop(); n.stack.push(item(screen, params)); emit(); }
export function setTab(t: UIState['app']['tab']) { UI.app.tab = t; UI.app.stack = []; UI.sheet = null; UI.pop = null; emit(); }
export function sheet(type: SheetState['type'], params: Omit<SheetState, 'type'> = {}) { UI.sheet = { type, ...params }; UI.pop = null; emit(); }
export function closeSheet() { UI.sheet = null; emit(); }
