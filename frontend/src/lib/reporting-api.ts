// Grace's pinned reporting contract. No sample fallback or unsupported v2 calls.
import { call } from './transport';

export type Kind = 'washer' | 'dryer';
export type Status = 'works' | 'caution' | 'broken' | 'unknown';
export interface Room { roomId: string; hall: string; name: string }
export interface Machine { code: string; roomId: string; label: string; type: Kind; status: Status; reason: string; lastReportAt: string | null }
export interface Report { id: string; machineCode: string; outcome: 'worked_fine' | 'problem'; setting?: string; symptom?: string; symptoms?: string[]; createdAt: string }
export interface Detail { machine: Machine; recentReports: Report[] }
export interface Submission { outcome: 'worked_fine' | 'problem'; setting?: string; symptom?: string; symptoms?: string[]; honeypot?: string }

export const CHOICES = {
  washer: {
    problem: [['wont_start', 'Won’t start'], ['wont_drain', 'Won’t drain'], ['clothes_still_dirty', 'Clothes still dirty'], ['leaking', 'Leaking'], ['unusual_noise', 'Unusual noise']],
    worked_fine: [['cold', 'Cold'], ['warm', 'Warm'], ['hot', 'Hot'], ['delicate', 'Delicate'], ['normal', 'Normal']],
  },
  dryer: {
    problem: [['wont_start', 'Won’t start'], ['no_heat', 'No heat'], ['clothes_still_wet', 'Clothes still wet'], ['overheating', 'Overheating'], ['unusual_noise', 'Unusual noise']],
    worked_fine: [['low_heat', 'Low heat'], ['medium_heat', 'Medium heat'], ['high_heat', 'High heat'], ['no_heat', 'No heat']],
  },
} as const;

export const STATUS: Record<Status, { label: string; tone: string }> = {
  works: { label: 'Reported working', tone: 'good' },
  caution: { label: 'Mixed reports', tone: 'caution' },
  broken: { label: 'Problem reported', tone: 'bad' },
  unknown: { label: 'Unknown', tone: 'unknown' },
};

export function submission(outcome: Submission['outcome'], value: string | string[], kind: Kind): Submission {
  const values = Array.isArray(value) ? value : [value];
  if (!values.length || new Set(values).size !== values.length || !values.every(item => CHOICES[kind][outcome].some(([choice]) => choice === item))) throw new Error('Choose valid options for this machine.');
  if (outcome === 'worked_fine' && (Array.isArray(value) || values.length !== 1)) throw new Error('Choose one setting.');
  return { outcome, ...(outcome === 'problem' ? { symptoms: values } : { setting: values[0] }), honeypot: '' };
}

const enc = encodeURIComponent;
export const reporting = {
  rooms: () => call<{ rooms: Room[] }>('GET', '/rooms'),
  machines: (roomId: string) => call<{ roomId: string; machines: Machine[] }>('GET', `/rooms/${enc(roomId)}/machines`),
  machine: (code: string) => call<Detail>('GET', `/machines/${enc(code)}`),
  report: (code: string, body: Submission) => call<{ report: Report; machine: Machine }>('POST', `/machines/${enc(code)}/reports`, body),
  undo: (id: string) => call<{ undone: boolean; machine: Machine }>('DELETE', `/reports/${enc(id)}`),
};

export function describeReport(report: Report): string {
  const values = report.symptoms?.length ? report.symptoms : [report.symptom || report.setting];
  const options = [...CHOICES.washer.problem, ...CHOICES.dryer.problem, ...CHOICES.washer.worked_fine, ...CHOICES.dryer.worked_fine];
  return values.map(value => options.find(([key]) => key === value)?.[1] || (report.outcome === 'worked_fine' ? 'Worked fine' : 'Problem reported')).join(' · ');
}
