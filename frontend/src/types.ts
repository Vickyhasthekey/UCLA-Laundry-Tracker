// Shared types for the Laundry Tracker frontend.

export type Kind = 'washer' | 'dryer';

// The handoff doc's statuses (working, caution, unconfirmed, under_review, out_of_order),
// plus inuse for a working machine with a load running (the API's inUseUntil).
export type Status = 'free' | 'inuse' | 'caution' | 'review' | 'out' | 'unconfirmed' | 'working' | 'unknown';

export type Heat = 'high' | 'medium' | 'low' | 'none' | 'hot' | 'warm' | 'cold' | 'delicate';

export interface Setting { heat: Heat; extra: number }

/** How often a setting worked on one machine: n good loads out of d. */
export interface Row extends Setting { n: number; d: number }

export type ReportKind = 'worked' | 'problem' | 'broken';


export interface MachineReport {
  id: string;
  kind: ReportKind;
  text: string;
  at: number;
  same: number;
  mine: boolean;
  mineSame?: boolean;
}

/** One day of history: per setting, whether most loads worked ('w'), had a problem ('p') or none ('n'). */
export interface HistoryDay { date: string; marks: Partial<Record<Heat, 'w' | 'p'>> }

export interface Issue { text: string; count: number; since: number }

export interface Machine {
  id: string;
  room: string;
  kind: Kind;
  num: number;
  /** Short code for QR stickers, opened by /m/:code. */
  code: string;
  label?: string;
  washId?: string | null;
  /** Cycle time staff set for this machine (minutes), used to pre-fill timers. */
  cycleMin?: number | null;
  /** Where the machine sits on its room's floor plan (from the staff layout API). */
  spot?: import('./lib/staff').Spot | null;
  /** Set by staff; wins over the report-based status. */
  staffStatus?: import('./lib/staff').StaffStatus | null;
  /** False until staff confirm number, type and position in the real room. */
  verified?: boolean;
  /** True when the machine came from the API rather than the sample data. */
  live?: boolean;
  /** Sample color for display only; actions continue to use the original machine. */
  demoInventory?: boolean;
  status: Status;
  loc: string;
  stack: string | null;
  rows: Row[];
  reports: MachineReport[];
  issue: Issue | null;
  note: string;
  backendReason?: string;
  availability?: import('./lib/availability').Availability;
  availabilityAt?: string | null;
  availabilityState?: import('./lib/availability').AvailabilityResult['state'];
  loads2w: number;
  /** Live: how many reports the What worked counts come from. */
  reportCount?: number;
  /** /demo: this status comes from generated demo reports, not the API. */
  demoStatus?: boolean;
  updatedAt: number;
  endsAt: number | null;
  startedAt?: number | null;
  fixedAt?: number | null;
  was?: string | null;
  confirmedAt?: number;
  /** Id of the user's own load running on this machine. */
  mine?: string | null;
  sameMine?: boolean;
  /** From GET /machines/{id}: the open report "Still broken / Works now" answers. */
  openReportId?: string | null;
  /** From GET /machines/{id}; sample machines draw a generated history instead. */
  history?: HistoryDay[];
  /** True once GET /machines/{id} has filled in settings, history and reports. */
  detailed?: boolean;
}

export interface Room { id: string; name: string; slug: string; hasMap?: boolean; live?: boolean; demo?: boolean; plan?: import('./lib/staff').FloorPlan | null; verified?: boolean }

export interface LoadPrefs { need: string; thick: string; fabric: string; full: string; colors: string; avoid: boolean }

export interface Load {
  id: string;
  machineId: string;
  kind: Kind;
  setting: Setting;
  startedAt: number;
  endsAt: number;
  done: boolean;
  doneAt?: number;
  ping: boolean;
  /** API scope for a personal timer; never a physical-machine command. */
  scope?: string;
  previousStatus?: Status;
  /** A push alert is scheduled on the server for this timer's end. */
  push?: boolean;
  /** Minutes added with +9 min while the timer ran. */
  addedMin?: number;
}

export type AdminStatus = 'New' | 'Needs a check' | 'Sent to WASH' | 'Fixed' | 'Removed';

export interface AdminReport {
  id: string;
  machineId: string;
  problem: string;
  details: string;
  at: number;
  status: AdminStatus;
  fromMe?: boolean;
  setting?: string;
  /** Why staff removed it (moderation). */
  removedReason?: string | null;
  /** Older than the archive window (admin Settings). */
  archived?: boolean;
  /** Generated for /demo; changes stay in this browser. */
  demo?: boolean;
}

export type Rating = 'soaking' | 'damp' | 'dry' | 'hot' | 'worked' | 'problem';

/** A finished timer from this browser. Older entries (and the seeded sample history) only have
 *  kind, machineId, rating, minutes and at. */
export interface LoadHistoryItem {
  kind: Kind;
  machineId: string;
  /** Missing when the timer was dismissed without a rating. */
  rating?: Rating;
  minutes: number;
  /** When it was rated or dismissed. */
  at: number;
  startedAt?: number;
  /** When the timer finished (including added time). */
  endedAt?: number;
  /** Minutes added with +9 min while it ran. */
  addedMin?: number;
  /** The machine came from the API. */
  live?: boolean;
}

export interface Notice { title: string; body: string; machineId?: string }

export interface State {
  v: 5;
  /** 'live' once rooms and machines came from the API. */
  source: 'sample' | 'live';
  machines: Machine[];
  adminReports: AdminReport[];
  history: LoadHistoryItem[];
  loads: Load[];
  home: string | null;
  viewRoom: string;
  kindTab: Kind;
  view: 'grid' | 'map';
  load: LoadPrefs | null;
  lastLoad: LoadPrefs | null;
  watch: Record<string, boolean>;
  prefs: { cycleDone: boolean; fixed: boolean };
  /** Alert timers even when the page is closed (Web Push), remembered after the first yes. */
  pushTimers?: boolean;
  clock: number;
  admin: { signedIn: boolean };
  notices: Notice[];
  liveRooms: Room[];
  onboarded?: boolean;
  webHome?: string;
  preset?: Record<string, Setting>;
  /** Last timer duration (base minutes) used on each machine, to pre-fill the next timer. */
  durations?: Record<string, number>;
  /** AI tips left today on this phone, as the server last said. */
  aiLeft?: { n: number; day: string };
  myReports?: string[];
  lastClothes?: string[];
  /** The last answers on the clothes-tips form, for "Same as last time". */
  lastLoadForm?: import('./lib/loadform').LoadForm;
  demoNotice?: boolean;
}

export type Surface = 'app' | 'web' | 'admin';

export type ScreenName = 'machine' | 'timer' | 'helper' | 'suggest' | 'report';

export interface StackItem {
  screen: ScreenName;
  k: number;
  id?: string;
  loadId?: string;
  clothes?: string[];
  text?: string;
  avoid?: boolean;
}

export type SheetType = 'rooms' | 'load' | 'rate' | 'cancel' | 'info' | 'getApp' | 'location';
export type InfoTopic = 'refund' | 'wash';

export interface SheetState { type: SheetType; forHome?: boolean; loadId?: string; topic?: InfoTopic; id?: string }

export type AdminPage = 'inbox' | 'report' | 'rooms' | 'insights' | 'settings';

export interface UIState {
  surface: Surface;
  app: { tab: 'room' | 'loads' | 'account'; stack: StackItem[] };
  web: { stack: StackItem[]; room: string };
  sheet: SheetState | null;
  pop: { id: string } | null;
  toast: { msg: string; id: number } | null;
  lock: { loadId: string } | null;
  banner: (Notice & { id: number }) | null;
  admin: { page: AdminPage; tab: string; room: string; pageNo: number; reportId?: string; inboxRoom?: string; mfilter?: string; range?: number; insRoom?: string; msel?: string[]; rsel?: string[] };
  modal: { type: 'edit' | 'add' | 'qr' | 'addRoom' | 'bulk' | 'remove'; id?: string; ids?: string[]; mode?: 'status' | 'cycle' | 'fixed' } | null;
  live: { state: 'off' | 'loading' | 'ok' | 'error'; error?: string; machines?: number };
}
