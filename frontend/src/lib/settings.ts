// App-wide settings staff choose on /admin (GET /settings, PUT /admin/settings).
import { call, apiEnabled } from './transport';

export const DEFAULT_ARCHIVE_DAYS = 30;
/** Reports older than this are archived: off machine pages and the inbox tabs, left out of counts. */
export const settings = { archiveDays: DEFAULT_ARCHIVE_DAYS };
export const archiveCutoff = (now = Date.now()) => now - settings.archiveDays * 864e5;
export const isArchived = (createdAt: string | number, now = Date.now()) => (typeof createdAt === 'number' ? createdAt : Date.parse(createdAt)) < archiveCutoff(now);

/** Reads the settings; keeps the defaults if the API is off or doesn't answer. */
export async function loadSettings() {
  if (!apiEnabled) return settings;
  try {
    const s = await call<{ archiveDays: number }>('GET', '/settings');
    if (Number.isInteger(s.archiveDays) && s.archiveDays >= 1 && s.archiveDays <= 365) settings.archiveDays = s.archiveDays;
  } catch { /* defaults */ }
  return settings;
}
