// Day and night look. "auto" follows the phone's light/dark setting; "day" and "night" pin one.
// The look is applied as html[data-theme] (styles in src/themes/). ?theme=<key> in the address
// also picks one, which the screenshot scripts use.
import { emit } from '../store';
import { DAY_THEME, NIGHT_THEME } from '../themes/list';

export type Appearance = 'auto' | 'day' | 'night';
const KEY = 'laundry-appearance';
const dark = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

function saved(): Appearance {
  try { const v = localStorage.getItem(KEY); return v === 'day' || v === 'night' ? v : 'auto'; } catch { return 'auto'; }
}
let mode: Appearance = saved();

export const appearance = () => mode;
/** True when the night look is showing (in auto, when the phone is in dark mode). */
export const isNight = () => mode === 'night' || (mode === 'auto' && !!dark?.matches);

function apply() {
  const night = isNight();
  document.documentElement.dataset.theme = night ? NIGHT_THEME : DAY_THEME;
  // Phone status-bar colour follows the top of each look's sky.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', night ? '#06142A' : '#1758AB');
}

export function setAppearance(m: Appearance) {
  mode = m;
  try { localStorage.setItem(KEY, m); } catch { /* private mode: still applies for this visit */ }
  apply(); emit();
}

/** Call once at startup. */
export function initAppearance() {
  const t = new URLSearchParams(location.search).get('theme');
  if (t === DAY_THEME || t === NIGHT_THEME) mode = t === NIGHT_THEME ? 'night' : 'day';
  apply();
  dark?.addEventListener('change', () => { if (mode === 'auto') { apply(); emit(); } });
}
