import type {
  DryerResult,
  LoadProfile,
  MachineStatus,
  MachineSummary,
  MachineType,
  ReportReason,
  Setting,
  SettingStat,
  WasherResult,
} from '../api/types';

export const DRYER_SETTINGS: Setting[] = ['high', 'medium', 'low', 'none'];
export const WASHER_SETTINGS: Setting[] = ['hot', 'warm', 'cold', 'delicate'];

export const settingsFor = (type: MachineType) => (type === 'dryer' ? DRYER_SETTINGS : WASHER_SETTINGS);

const SETTING_SHORT: Record<Setting, string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  none: 'No heat',
  hot: 'Hot',
  warm: 'Warm',
  cold: 'Cold',
  delicate: 'Delicate',
};

const SETTING_LONG: Record<Setting, string> = {
  high: 'High heat',
  medium: 'Medium heat',
  low: 'Low heat',
  none: 'No heat',
  hot: 'Hot wash',
  warm: 'Warm wash',
  cold: 'Cold wash',
  delicate: 'Delicate',
};

export const settingShort = (s: Setting) => SETTING_SHORT[s];
export const settingLong = (s: Setting) => SETTING_LONG[s];

/** "+9 min", "no extra time", "+1 rinse" */
export function extraLabel(stat: Pick<SettingStat, 'extraMin' | 'extraRinse'>, type: MachineType): string {
  if (type === 'washer') {
    const r = stat.extraRinse ?? 0;
    return r > 0 ? `+${r} rinse` : 'no extra rinse';
  }
  if (stat.extraMin == null) return 'no data yet';
  return stat.extraMin > 0 ? `+${stat.extraMin} min` : 'no extra time';
}

/** "Medium heat · +9 min" / "Warm wash · Normal" */
export function settingLine(stat: SettingStat | undefined, type: MachineType, setting?: Setting): string {
  const s = stat?.setting ?? setting;
  if (!s) return '';
  if (type === 'washer') {
    const r = stat?.extraRinse ?? 0;
    return `${settingLong(s)} · ${r > 0 ? `+${r} rinse` : 'Normal'}`;
  }
  if (!stat || stat.extraMin == null || stat.extraMin === 0) return s === 'none' ? 'No heat' : `${settingLong(s)} · no extra time`;
  return `${settingLong(s)} · +${stat.extraMin} min`;
}

/** A running load's setting: "Medium heat · +9 min" / "Warm wash". */
export const loadLine = (type: MachineType, setting: Setting, extraMin: number) =>
  type === 'dryer' ? `${settingLong(setting)}${extraMin > 0 ? ` · +${extraMin} min` : ''}` : settingLong(setting);

export const REASONS: ReportReason[] = ['still_wet', 'too_hot', 'wont_start', 'took_payment', 'leaking_or_smells', 'something_else'];

const REASON_LABEL: Record<ReportReason, string> = {
  still_wet: 'Still wet',
  too_hot: 'Too hot',
  wont_start: "Won't start",
  took_payment: "Took payment but didn't run",
  leaking_or_smells: 'Leaking or smells',
  something_else: 'Something else',
};
export const reasonLabel = (r: ReportReason) => REASON_LABEL[r];

/** Washers can't be "too hot"; dryers can't leak. Keep the list short for each type. */
export const reasonsFor = (type: MachineType): ReportReason[] =>
  type === 'dryer' ? REASONS.filter((r) => r !== 'leaking_or_smells') : REASONS.filter((r) => r !== 'too_hot');

const STATUS_LABEL: Record<MachineStatus, string> = {
  working: 'Working',
  caution: 'Caution',
  unconfirmed: 'Unconfirmed',
  under_review: 'Under review',
  out_of_order: 'Out of order',
};
export const statusLabel = (s: MachineStatus) => STATUS_LABEL[s];

export const isInUse = (m: Pick<MachineSummary, 'inUseUntil'>, now = Date.now()) =>
  !!m.inUseUntil && new Date(m.inUseUntil).getTime() > now;

/** The word under a tile: Free / In use / Caution / ... */
export function tileState(m: MachineSummary, now = Date.now()): { key: string; label: string } {
  if (m.status === 'working') return isInUse(m, now) ? { key: 'inuse', label: 'In use' } : { key: 'free', label: 'Free' };
  return { key: m.status, label: statusLabel(m.status) };
}

export const machineName = (m: { type: MachineType; number: number }) =>
  `${m.type === 'washer' ? 'Washer' : 'Dryer'} ${m.number}`;

export const DRYER_RESULTS: { value: DryerResult; label: string }[] = [
  { value: 'soaking', label: 'Soaking' },
  { value: 'damp', label: 'Damp' },
  { value: 'dry', label: 'Dry' },
  { value: 'too_hot', label: 'Too hot' },
];

/** Washer version of the How dry? bar. "Too hot" doesn't apply to washers. */
export const WASHER_RESULTS: { value: WasherResult; label: string }[] = [
  { value: 'soaking', label: 'Soaking' },
  { value: 'dirty', label: 'Still dirty' },
  { value: 'clean', label: 'Clean' },
];

export const WASH_REPAIR_URL = 'https://www.wash.com/service-request/';
export const WASH_REFUND_URL = 'https://www.wash.com/wash-connect-help/';

export function describeLoad(l: LoadProfile): string {
  const need = { wash: 'Wash', dry: 'Dry', wash_dry: 'Wash + dry' }[l.need];
  const thick = { thin: 'Thin', mixed: 'Mixed', thick: 'Thick' }[l.thickness];
  const fabric = { cotton: 'cotton', synthetic: 'synthetic', mixed: 'mixed fabric', delicate: 'delicates' }[l.fabric];
  const size = { small: 'Small', half: 'Half', full: 'Full' }[l.size];
  return `${thick} ${fabric} · ${size} · ${need}${l.avoidShrink ? ' · no shrinking' : ''}`;
}
