// Helpers for reading machines, rooms and settings, and for wording times.
import { S, now } from '../store';
import { HEAT_LABEL, ROOMS } from '../data/sample';
import { inventoryView } from './demo-inventory';
import type { Heat, Kind, Machine, Room, Row, Setting } from '../types';

const H = 3600e3, M = 60e3, D = 24 * H;

export const byId = (id: string | undefined) => S.machines.find(m => m.id === id);
export const byCode = (code: string) => S.machines.find(m => m.code.toLowerCase() === code.toLowerCase());
/** The API's rooms when connected, otherwise the sample rooms. */
export const allRooms = (): Room[] => S.source === 'live' ? S.liveRooms : ROOMS;
export const room = (id: string): Room => allRooms().find(r => r.id === id) || allRooms()[0] || ROOMS[0];
export const kindName = (k: Kind) => k === 'dryer' ? 'Dryer' : 'Washer';
export const mName = (m: Machine) => m.label || `${kindName(m.kind)} ${m.num}`;
export const isWorking = (m: Machine) => ['free', 'working', 'inuse'].includes(m.status);
export const canStart = (m: Machine) => !m.mine && m.availability !== 'in_use' && m.availability !== 'out_of_service' && ['free', 'working', 'unknown', 'caution', 'review', 'unconfirmed'].includes(m.status);
/** A personal timer can start on any live machine: reports can be wrong and the student is at the
 *  machine. One running timer per machine per browser. Sample machines keep the demo's rules. */
export const canTime = (m: Machine) => m.live ? !m.mine : canStart(m);
/** Why a live machine might not be usable right now; shown next to the timer instead of blocking it. */
export function timerWarning(m: Machine): string | null {
  if (!m.live || m.mine) return null;
  if (m.availability === 'out_of_service') return 'WASH lists this machine as out of service. If it works for you, you can still time your load.';
  if (m.status === 'out') return 'Students reported this machine out of order. If it works for you, you can still time your load. Please report how it went.';
  if (m.availability === 'in_use' || m.status === 'inuse') return 'This machine may be in use. If it’s free, you can still time your load.';
  return null;
}
export const minsLeft = (ts: number | null | undefined) => Math.max(0, Math.ceil(((ts || 0) - now()) / M));
export const lower = (s: string | null | undefined) => s ? s.charAt(0).toLowerCase() + s.slice(1) : '';

export function ago(ts: number, short?: boolean) {
  const d = Math.max(0, now() - ts);
  if (short) { if (d < H) return Math.max(1, Math.round(d / M)) + 'm'; if (d < D) return Math.round(d / H) + 'h'; return Math.round(d / D) + 'd'; }
  if (d < 90e3) return 'just now';
  if (d < H) return Math.round(d / M) + ' min ago';
  if (d < D) return Math.round(d / H) + ' hr ago';
  if (d < 2 * D) return 'yesterday';
  return Math.round(d / D) + ' days ago';
}
export function span(ts: number) {
  const d = now() - ts;
  if (d < 1.5 * H) { const n = Math.max(1, Math.round(d / M)); return n + (n === 1 ? ' minute' : ' minutes'); }
  if (d < 2 * D) { const h = Math.round(d / H); return h + (h === 1 ? ' hour' : ' hours'); }
  return Math.round(d / D) + ' days';
}
export function clock(ts: number) { const d = new Date(ts); const h = ((d.getHours() + 11) % 12) + 1; return `${h}:${String(d.getMinutes()).padStart(2, '0')}`; }
export function mmss(ms: number) { const t = Math.ceil(Math.max(0, ms) / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; }

/** The setting that worked most often (at least 60% of the time) on this machine. */
export function bestRow(m: Machine): Row {
  let best: Row | null = null, sc = -1;
  for (const r of m.rows) { if (!r.d) continue; const s = r.d + r.n / r.d; if (r.n / r.d >= 0.6 && s > sc) { sc = s; best = r; } }
  return best || m.rows.find(r => r.d) || m.rows[1];
}
export const rowFor = (m: Machine, heat: Heat) => m.rows.find(r => r.heat === heat);
export const heatShort = (k: Heat) => k === 'none' ? 'No heat' : HEAT_LABEL[k].replace(' heat', '');
export function handParts(kind: Kind, s: Setting): [string, string] {
  if (kind === 'dryer') return [HEAT_LABEL[s.heat], s.extra ? `+${s.extra} min` : 'No extra time'];
  return [`${HEAT_LABEL[s.heat]} wash`, 'Normal cycle']; // washers have no extra rinse
}
export const settingText = (kind: Kind, s: Setting) => handParts(kind, s).join(' · ');
export function shortSetting(kind: Kind, s: Setting) {
  if (kind === 'dryer') return `${heatShort(s.heat)}${s.extra ? ' · +' + s.extra + ' min' : ''}`;
  return HEAT_LABEL[s.heat];
}
export const rowSub = (kind: Kind, r: Row) => !r.d ? 'No reports' : kind === 'dryer' ? (r.extra ? `+${r.extra} min` : 'No extra time') : 'Normal cycle';

export function tileLabel(m: Machine) {
  if (m.demoInventory) return ({free:'Free',working:'Working',inuse:'In use',caution:'Caution',review:'Under review',out:'Out of order',unconfirmed:'Unconfirmed',unknown:'Unknown'}[m.status]) + ' · demo';
  switch (m.status) {
    case 'working': return 'Reported working';
    case 'unknown': return 'Unknown';
    case 'free': return 'Free';
    case 'inuse': return m.mine ? `You · ${minsLeft(m.endsAt)} min` : `${minsLeft(m.endsAt)} min left`;
    case 'caution': return m.issue ? m.issue.text : 'Caution';
    case 'review': return 'Under review';
    case 'out': return m.live ? 'Problem reported' : 'Out of order';
    default: return 'Unconfirmed';
  }
}
export type TileClass = 'free' | 'inuse' | 'caution' | 'out' | 'unconf';
export const tileCls = (m: Pick<Machine, 'status'>): TileClass => ({ free: 'free', working: 'free', unknown: 'unconf', inuse: 'inuse', caution: 'caution', review: 'caution', out: 'out', unconfirmed: 'unconf' } as const)[m.status];

/** The status line on a machine page: [bold lead, rest]. */
export function sentence(m: Machine): [string, string] {
  if (m.demoInventory) return ['Demo inventory.', tileLabel(m).replace(' · demo','') + '. Shared reports below still come from the API.'];
  const i = m.issue;
  if (m.live) {
    if (m.staffStatus) {
      const lead = m.staffStatus === 'working' ? 'Working.' : m.staffStatus === 'under_review' ? 'Under review: staff are checking.' : 'Out of order.';
      return [lead, m.note ? `Staff: ${m.note}${/[.!?]$/.test(m.note) ? '' : '.'}` : 'Set by staff.'];
    }
    const lead = m.status === 'working' ? 'Reported working.' : m.status === 'out' ? 'Problem reported.' : m.status === 'caution' ? 'Mixed reports.' : 'Unknown.';
    return [lead, (m.backendReason || 'Open reports for the latest student experiences.')];
  }
  switch (m.status) {
    case 'free':
      if (m.fixedAt && now() - m.fixedAt < 2 * D) return [`Working: fixed by staff ${ago(m.fixedAt)}.`, m.was ? `Was: ${m.was}.` : ''];
      if (m.confirmedAt && now() - m.confirmedAt < 2 * D) return ['Working.', `A student confirmed it works ${ago(m.confirmedAt)}.`];
      return ['Working.', `No recent problems · ${m.loads2w} loads in the last 2 weeks.`];
    case 'inuse':
      if (m.mine) return ['Your load.', `${minsLeft(m.endsAt)} min left · done at ${clock(m.endsAt || now())}.`];
      return ['In use.', `About ${minsLeft(m.endsAt)} min left${m.startedAt ? ` · started ${Math.max(1, Math.round((now() - m.startedAt) / M))} min ago` : ''}.`];
    case 'caution': return [`Caution: ${lower(i ? i.text : 'reported problem')}.`, i ? `${i.count} report${i.count > 1 ? 's' : ''} in the last ${span(i.since)}.` : ''];
    case 'review': return ['Under review: staff are checking.', m.note && m.note !== 'Staff are checking' ? `${m.note}.` : (i ? `Reported: ${lower(i.text)}.` : '')];
    case 'out': return [`Out of order: ${lower(i ? i.text : 'not working')}.`, m.note ? `Staff: ${m.note}.` : 'Staff know about it.'];
    default: return ['Unconfirmed: reported broken.', i ? `${i.count} report · ${ago(i.since)}.` : ''];
  }
}
export function counts(roomId: string, kind: Kind) {
  const ms = S.machines.filter(m => m.room === roomId && m.kind === kind).map(inventoryView);
  return { total: ms.length, free: ms.filter(m => m.status === 'free').length, working: ms.filter(isWorking).length };
}
export const roomSub = (r: Room, suffix = '') => { const w = counts(r.id, 'washer'), d = counts(r.id, 'dryer'); return `${w.working}/${w.total} washers · ${d.working}/${d.total} dryers${suffix}`; };
