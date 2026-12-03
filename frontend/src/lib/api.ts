import type { Heat, Kind } from '../types';
import { reportingAdapter } from './reporting-adapter';
export { API_BASE, apiEnabled, ApiError, deviceId, call } from './transport';

// ---------- shapes from the handoff doc ----------
export type MachineStatus = 'working' | 'caution' | 'unconfirmed' | 'under_review' | 'out_of_order' | 'unknown';
export type Setting = Heat;
export type DryerResult = 'soaking' | 'damp' | 'dry' | 'too_hot';
export type WasherResult = 'soaking' | 'dirty' | 'clean';
export type ReportReason = 'still_wet' | 'too_hot' | 'wont_start' | 'took_payment' | 'leaking_or_smells' | 'something_else' | 'wont_drain' | 'clothes_still_dirty' | 'unusual_noise' | 'no_heat';

export interface MapSpot { aisle: number; side: 'left' | 'right' | 'wall' | 'block'; stack: string; pos: 'top' | 'bottom' }
export interface Counts { total: number; working: number; free: number }
export interface RoomSummary { id: string; name: string; washers: Counts; dryers: Counts }
export interface MachineSummary {
  id: string; number: number; type: Kind; status: MachineStatus;
  /** ISO time the current load ends, or null when free. "In use" is not a status. */
  inUseUntil: string | null;
  topReason: ReportReason | null; openReports: number; map: MapSpot | null;
}
export interface RoomDetail extends RoomSummary { hasMap: boolean; machines: MachineSummary[] }
export interface SettingStat { setting: Setting; worked: number; loads: number; extraMin: number | null; extraRinse?: number }
export interface HistoryDayDto { date: string; worked: number; problem: number; bySetting: Partial<Record<Setting, 'worked' | 'problem'>> }
export interface RecentReport { id: string; kind: 'problem' | 'worked'; reason: ReportReason | null; setting: Setting | null; extraMin: number | null; at: string; sameCount: number; description?: string }
export interface MachineDetail extends MachineSummary {
  backendReason?: string;
  roomId: string; roomName: string; location: string; stackLabel: string; washId: string;
  statusUpdatedAt: string; lastReportAt: string | null; confidence: 1 | 2 | 3; staffNote: string | null;
  openReportId: string | null; cycleMinutes: number; best: Setting | null; samples: number;
  settings: SettingStat[]; history: HistoryDayDto[]; recentReports: RecentReport[];
  /** Reports behind `settings` (the API returns the last 20; demo data adds more). */
  reportCount?: number;
}
export interface LoadProfile {
  need: 'wash' | 'dry' | 'wash_dry'; thickness: 'thin' | 'mixed' | 'thick'; fabric: 'cotton' | 'synthetic' | 'mixed' | 'delicate';
  size: 'small' | 'half' | 'full'; colors: 'darks' | 'lights' | 'mixed'; avoidShrink: boolean;
}
export interface Pick { machineId: string; number: number; type: Kind; setting: Setting; extraMin: number | null; worked: number; loads: number; confidence: 1 | 2 | 3; free: boolean }
export interface Recommendations { washers: Pick[]; dryers: Pick[]; problems: { machineId: string; number: number; type: Kind; status: MachineStatus }[] }
export interface ClothesTips {
  setting: Setting; extraMin: number | null; worked: number; loads: number; why: string;
  faster: { setting: Setting; extraMin: number | null; worked: number; loads: number; note: string } | null;
  beforeYouStart: string[]; hangToDry: string | null; airDry?: boolean; source?: string;
  /** Answered from the 24-hour cache (tag-only questions): no AI request used. */
  cached?: boolean;
  /** AI tips this phone can still get today, or null if unknown. */
  remainingToday?: number | null;
}
export interface ApiLoad {
  id: string; machineId: string; machineNumber: number; machineType: Kind; roomName: string; setting: Setting; extraMin: number;
  startedAt: string; endsAt: string; state: 'running' | 'done' | 'cancelled'; rated: boolean;
}
export interface LoadsResponse { running: ApiLoad[]; done: ApiLoad[]; week: { loads: number; firstTry: number; firstTryOf: number; avgCycleMin: number } }
export interface DeviceSettings { homeRoomId: string | null; notifications: { cycleDone: boolean; reportedFixed: boolean } }

export const api = reportingAdapter;

// ---------- wording <-> the API's fixed lists ----------
export const REASON_TEXT: Record<ReportReason, string> = {
  still_wet: 'Still wet', too_hot: 'Too hot', wont_start: 'Won’t start',
  took_payment: 'Took payment but didn’t run', leaking_or_smells: 'Leaking or smells', something_else: 'Something else',
  wont_drain: 'Won’t drain', clothes_still_dirty: 'Clothes still dirty', unusual_noise: 'Unusual noise', no_heat: 'No heat',
};
const REASON_OF: Record<string, ReportReason> = Object.fromEntries(Object.entries(REASON_TEXT).map(([k, v]) => [v, k as ReportReason]));
/** The report form's wording to the API's reason; anything unknown is "something_else". */
export const reasonFor = (text: string): ReportReason => REASON_OF[text] || 'something_else';
