import { DEFAULT_ROOM_ID, apiMode } from '../api/mode';
import type { LoadProfile } from '../api/types';

// Everything here lives on this device only: there is no student sign-in.

const ID_KEY = 'bl-device-id';
// Each backend keeps its own settings, so switching backends never loses your home room.
const PREFS_KEY = apiMode === 'mock' ? 'bl-prefs' : `bl-prefs-${apiMode}`;

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode or storage full: the app still works for this visit */
  }
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

let cachedId: string | null = null;
/** Anonymous device ID, sent as X-Device-Id on every request. */
export function getDeviceId(): string {
  if (cachedId) return cachedId;
  let id = safeGet(ID_KEY);
  if (!id) {
    id = uuid();
    safeSet(ID_KEY, id);
  }
  cachedId = id;
  return id;
}

export type SkyChoice = 'auto' | 'morning' | 'day' | 'sunset' | 'night';

export interface Prefs {
  homeRoomId: string | null;
  /** True once the person picked a room or tapped "Skip for now". */
  onboarded: boolean;
  notifications: { cycleDone: boolean; reportedFixed: boolean };
  load: LoadProfile | null;
  /** Machines this device already answered "Is it still broken?" for. */
  answered: string[];
  /** Machines this device pressed "Same here" on (report ids). */
  sameHere: string[];
  sky: SkyChoice;
}

// The demo API has a single room, so it's hardcoded as home and the welcome screen is skipped.
const DEMO = apiMode === 'infra-demo';
const DEFAULT_PREFS: Prefs = {
  homeRoomId: DEMO ? DEFAULT_ROOM_ID : null,
  onboarded: DEMO,
  notifications: { cycleDone: true, reportedFixed: true },
  load: null,
  answered: [],
  sameHere: [],
  sky: 'auto',
};

type Listener = (p: Prefs) => void;
const listeners = new Set<Listener>();

export function getPrefs(): Prefs {
  const raw = safeGet(PREFS_KEY);
  if (!raw) return { ...DEFAULT_PREFS };
  try {
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function setPrefs(patch: Partial<Prefs> | ((p: Prefs) => Partial<Prefs>)): Prefs {
  const cur = getPrefs();
  const next = { ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) };
  safeSet(PREFS_KEY, JSON.stringify(next));
  listeners.forEach((l) => l(next));
  return next;
}

export function subscribePrefs(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function resetDevice() {
  try {
    localStorage.removeItem(PREFS_KEY);
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l(getPrefs()));
}
