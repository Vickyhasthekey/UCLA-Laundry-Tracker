import { useEffect } from 'react';
import { usePrefs } from './hooks';

// The Figma "Theme" variable collection has four modes. The CSS for each
// lives in styles/theme.css as [data-sky="..."]; this picks the mode.
export type Sky = 'morning' | 'day' | 'sunset' | 'night';

/** Proposed hours (an open question in the doc): 5–9 morning, 9–17 day, 17–20 sunset. */
export function skyForHour(h: number): Sky {
  if (h >= 5 && h < 9) return 'morning';
  if (h >= 9 && h < 17) return 'day';
  if (h >= 17 && h < 20) return 'sunset';
  return 'night';
}

export function useSky() {
  const { sky } = usePrefs();
  useEffect(() => {
    const url = new URLSearchParams(window.location.search).get('sky') as Sky | null;
    const apply = () => {
      const mode: Sky = url ?? (sky === 'auto' ? skyForHour(new Date().getHours()) : sky);
      document.documentElement.dataset.sky = mode;
      const meta = document.querySelector('meta[name="theme-color"]');
      const top = getComputedStyle(document.documentElement).getPropertyValue('--sky-top').trim();
      if (meta && top) meta.setAttribute('content', top);
    };
    apply();
    const t = setInterval(apply, 60_000);
    return () => clearInterval(t);
  }, [sky]);
}
