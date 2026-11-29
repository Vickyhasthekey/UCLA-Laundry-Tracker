// Shapes of the API described in the v2 handoff doc ("API endpoints" and
// "Data model"). The fake API in ./mock returns exactly these, so swapping to
// the real backend only means setting VITE_API_BASE_URL.

export type MachineType = 'washer' | 'dryer';

/** Set by the status rules in the doc. "In use" is NOT a status: see inUseUntil. */
export type MachineStatus = 'working' | 'caution' | 'unconfirmed' | 'under_review' | 'out_of_order';

/** Dryer heats and washer cycles. */
export type DryerSetting = 'high' | 'medium' | 'low' | 'none';
export type WasherSetting = 'hot' | 'warm' | 'cold' | 'delicate';
export type Setting = DryerSetting | WasherSetting;

/** How dry? for dryers; How did it wash? for washers. */
export type DryerResult = 'soaking' | 'damp' | 'dry' | 'too_hot';
export type WasherResult = 'soaking' | 'dirty' | 'clean';
export type OutcomeResult = DryerResult | WasherResult;

export type ReportReason =
  | 'still_wet'
  | 'too_hot'
  | 'wont_start'
  | 'took_payment'
  | 'leaking_or_smells'
  | 'something_else';

export interface MapSpot {
  aisle: number;
  /** 'left' row, 'right' row, or the 'wall' row in the last aisle; 'block' for 41–44. */
  side: 'left' | 'right' | 'wall' | 'block';
  /** e.g. "33/34" */
  stack: string;
  pos: 'top' | 'bottom';
}

export interface RoomSummary {
  id: string;
  name: string;
  washers: { total: number; working: number; free: number };
  dryers: { total: number; working: number; free: number };
}

export interface MachineSummary {
  id: string;
  number: number;
  type: MachineType;
  status: MachineStatus;
  /** ISO time the current load ends, or null when free. */
  inUseUntil: string | null;
  topReason: ReportReason | null;
  openReports: number;
  map: MapSpot | null;
}

export interface RoomDetail extends RoomSummary {
  hasMap: boolean;
  machines: MachineSummary[];
}

export interface SettingStat {
  setting: Setting;
  worked: number;
  loads: number;
  /** Typical extra minutes on loads that worked (dryers). */
  extraMin: number | null;
  /** Extra rinses that worked (washers). */
  extraRinse?: number;
}

export interface HistoryDay {
  date: string; // YYYY-MM-DD
  worked: number;
  problem: number;
  /** One mark per setting: what most loads on that day got. */
  bySetting: Partial<Record<Setting, 'worked' | 'problem'>>;
}

export interface RecentReport {
  id: string;
  kind: 'problem' | 'worked';
  reason: ReportReason | null;
  setting: Setting | null;
  extraMin: number | null;
  at: string;
  sameCount: number;
}

export interface MachineDetail extends MachineSummary {
  roomId: string;
  roomName: string;
  /** "Aisle 3 · right wall" */
  location: string;
  /** "Stack 33/34 · top" */
  stackLabel: string;
  washId: string;
  statusUpdatedAt: string;
  lastReportAt: string | null;
  /** 1–3 dots */
  confidence: 1 | 2 | 3;
  staffNote: string | null;
  /** Most recent open report, for "Still broken / Works now". */
  openReportId: string | null;
  cycleMinutes: number;
  best: Setting | null;
  samples: number;
  settings: SettingStat[];
  history: HistoryDay[];
  recentReports: RecentReport[];
}

export interface LoadProfile {
  need: 'wash' | 'dry' | 'wash_dry';
  thickness: 'thin' | 'mixed' | 'thick';
  fabric: 'cotton' | 'synthetic' | 'mixed' | 'delicate';
  size: 'small' | 'half' | 'full';
  colors: 'darks' | 'lights' | 'mixed';
  avoidShrink: boolean;
}

export interface Pick {
  machineId: string;
  number: number;
  type: MachineType;
  setting: Setting;
  extraMin: number | null;
  worked: number;
  loads: number;
  confidence: 1 | 2 | 3;
  free: boolean;
}

export interface Recommendations {
  washers: Pick[];
  dryers: Pick[];
  /** Machines to avoid for now. */
  problems: { machineId: string; number: number; type: MachineType; status: MachineStatus }[];
}

export interface ClothesTips {
  setting: Setting;
  extraMin: number | null;
  worked: number;
  loads: number;
  why: string;
  faster: { setting: Setting; extraMin: number | null; worked: number; loads: number; note: string } | null;
  beforeYouStart: string[];
  hangToDry: string | null;
}

export interface Load {
  id: string;
  machineId: string;
  machineNumber: number;
  machineType: MachineType;
  roomName: string;
  setting: Setting;
  extraMin: number;
  startedAt: string;
  endsAt: string;
  state: 'running' | 'done' | 'cancelled';
  rated: boolean;
}

export interface LoadsResponse {
  running: Load[];
  done: Load[];
  week: { loads: number; firstTry: number; firstTryOf: number; avgCycleMin: number };
}

export interface DeviceSettings {
  homeRoomId: string | null;
  notifications: { cycleDone: boolean; reportedFixed: boolean };
}
