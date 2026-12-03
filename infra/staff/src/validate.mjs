// Pure input validation and response shaping for the staff API (docs/staff-api.md).
export const TILE = { w: 32, h: 20 };
export const STAFF_STATUSES = ['working', 'under_review', 'out_of_order'];
export const ADMIN_STATUSES = ['new', 'needs_check', 'sent_to_wash', 'fixed'];
/** Set only by Remove (moderation), never by PATCH. */
export const REMOVED = 'removed';
export const REMOVE_REASONS = ['spam', 'duplicate', 'mistake', 'abusive', 'other'];
const MACHINE_FIELDS = ['type', 'number', 'label', 'location', 'stack', 'spot', 'washId', 'cycleMinutes', 'staffStatus', 'staffNote', 'verified'];
const CREATE_FIELDS = ['roomId', 'code', 'type', 'number', 'label', 'location', 'stack', 'spot'];

export class ApiError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}
const invalid = message => { throw new ApiError(400, 'VALIDATION_ERROR', message); };

export const isRoomId = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(value);
export const isCode = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(value);

function text(value, name, max, nullable) {
  if (value === null && nullable) return null;
  if (typeof value !== 'string') invalid(`${name} must be text`);
  const trimmed = value.trim();
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) invalid(`${name} has control characters`);
  if (trimmed.length > max) invalid(`${name} must be ${max} characters or fewer`);
  if (!trimmed) {
    if (nullable) return null;
    invalid(`${name} is required`);
  }
  return trimmed;
}

function number(value) {
  if (!Number.isInteger(value) || value < 1 || value > 999) invalid('number must be a whole number from 1 to 999');
  return value;
}

function type(value) {
  if (value !== 'washer' && value !== 'dryer') invalid('type must be washer or dryer');
  return value;
}

/** A spot is the tile's top-left corner and must keep the whole 32×20 tile inside the floor plan. */
export function spot(value, floorPlan) {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => k !== 'x' && k !== 'y')) invalid('spot must be { x, y } or null');
  const { x, y } = value;
  if (!Number.isFinite(x) || !Number.isFinite(y)) invalid('spot x and y must be numbers');
  if (!floorPlan) invalid('This room has no floor plan, so spot must be null');
  if (x < 0 || y < 0 || x > Number(floorPlan.width) - TILE.w || y > Number(floorPlan.height) - TILE.h) invalid('spot must be inside the floor plan');
  return { x, y };
}

function object(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('Body must be a JSON object');
  return body;
}

function onlyKnown(body, allowed) {
  const unknown = Object.keys(body).filter(key => !allowed.includes(key));
  if (unknown.length) invalid('Unknown field: ' + unknown[0]);
}

/** Returns DynamoDB attribute values for a staff machine edit. Number uniqueness is checked by the caller. */
export function machinePatch(body, floorPlan) {
  object(body);
  onlyKnown(body, MACHINE_FIELDS);
  if (!Object.keys(body).length) invalid('Nothing to update');
  const set = {};
  if ('type' in body) set.type = type(body.type);
  if ('number' in body) set.number = number(body.number);
  if ('label' in body) set.label = text(body.label, 'label', 80, false);
  if ('location' in body) set.location = text(body.location, 'location', 80, true);
  if ('stack' in body) set.stack = text(body.stack, 'stack', 80, true);
  if ('spot' in body) set.spot = spot(body.spot, floorPlan);
  if ('washId' in body) {
    if (body.washId !== null && (typeof body.washId !== 'string' || !/^[A-Za-z0-9]{1,12}$/.test(body.washId))) invalid('washId must be up to 12 letters or digits');
    set.washId = body.washId;
  }
  if ('cycleMinutes' in body) {
    if (body.cycleMinutes !== null && (!Number.isInteger(body.cycleMinutes) || body.cycleMinutes < 1 || body.cycleMinutes > 180)) invalid('cycleMinutes must be a whole number from 1 to 180, or null');
    set.cycleMinutes = body.cycleMinutes;
  }
  if ('staffStatus' in body) {
    if (body.staffStatus !== null && !STAFF_STATUSES.includes(body.staffStatus)) invalid('staffStatus must be working, under_review, out_of_order or null');
    set.staffStatus = body.staffStatus;
  }
  if ('staffNote' in body) set.staffNote = text(body.staffNote, 'staffNote', 140, true);
  if ('verified' in body) {
    if (typeof body.verified !== 'boolean') invalid('verified must be true or false');
    set.inventoryVerified = body.verified;
  }
  return set;
}

export function newMachine(body, floorPlan) {
  object(body);
  onlyKnown(body, CREATE_FIELDS);
  if (!isRoomId(body.roomId)) invalid('roomId is invalid');
  if (!isCode(body.code)) invalid('code must be lowercase letters, digits and -');
  const kind = type(body.type);
  const n = number(body.number);
  const label = body.label === undefined ? `${kind === 'washer' ? 'Washer' : 'Dryer'} ${n}` : text(body.label, 'label', 80, false);
  return {
    roomId: body.roomId, code: body.code, type: kind, number: n, label,
    location: body.location === undefined ? null : text(body.location, 'location', 80, true),
    stack: body.stack === undefined ? null : text(body.stack, 'stack', 80, true),
    spot: body.spot === undefined ? null : spot(body.spot, floorPlan),
  };
}

export function adminStatus(body) {
  object(body);
  onlyKnown(body, ['adminStatus']);
  if (!ADMIN_STATUSES.includes(body.adminStatus)) invalid('adminStatus must be new, needs_check, sent_to_wash or fixed');
  return body.adminStatus;
}

/** Reports older than archiveDays are archived: out of the inbox tabs, machine pages and counts. */
export const DEFAULT_ARCHIVE_DAYS = 30, MAX_ARCHIVE_DAYS = 365, MAX_DAYS = 400;
export function settingsBody(body) {
  object(body);
  onlyKnown(body, ['archiveDays']);
  if (!Number.isInteger(body.archiveDays) || body.archiveDays < 1 || body.archiveDays > MAX_ARCHIVE_DAYS) invalid(`archiveDays must be a whole number from 1 to ${MAX_ARCHIVE_DAYS}`);
  return { archiveDays: body.archiveDays };
}
export const toSettings = item => ({ archiveDays: Number.isInteger(Number(item?.archiveDays)) && Number(item.archiveDays) >= 1 ? Number(item.archiveDays) : DEFAULT_ARCHIVE_DAYS });

export function days(query) {
  const raw = query?.days;
  if (raw === undefined || raw === '') return 14;
  if (!/^\d{1,3}$/.test(raw) || Number(raw) < 1 || Number(raw) > MAX_DAYS) invalid(`days must be from 1 to ${MAX_DAYS}`);
  return Number(raw);
}

/** Public machine shape. An explicit whitelist so internal attributes never leak. */
export function toLayoutMachine(item) {
  const spotValue = item.spot && Number.isFinite(Number(item.spot.x)) && Number.isFinite(Number(item.spot.y))
    ? { x: Number(item.spot.x), y: Number(item.spot.y) } : null;
  return {
    code: item.code,
    number: item.number === undefined || item.number === null ? null : Number(item.number),
    type: item.type, label: item.label,
    location: item.location ?? null, stack: item.stack ?? null,
    spot: spotValue,
    washId: item.washId ?? null,
    cycleMinutes: Number.isInteger(Number(item.cycleMinutes)) && Number(item.cycleMinutes) > 0 ? Number(item.cycleMinutes) : null,
    staffStatus: item.staffStatus ?? null, staffNote: item.staffNote ?? null,
    verified: item.inventoryVerified === true,
  };
}

export function byNumber(a, b) {
  const an = a.number ?? Infinity, bn = b.number ?? Infinity;
  return an - bn || String(a.code).localeCompare(String(b.code));
}

/** Report shape for the inbox; never includes deviceHash. */
export function toAdminReport(item) {
  const machineId = String(item.machineId ?? '');
  const split = machineId.indexOf(':');
  return {
    id: item.reportId,
    machineCode: item.machineCode,
    roomId: split > 0 ? machineId.slice(0, split) : null,
    outcome: item.outcome,
    symptoms: Array.isArray(item.symptoms) ? [...item.symptoms] : item.symptom ? [item.symptom] : [],
    setting: item.setting ?? null,
    createdAt: item.createdAt,
    undoneAt: item.undoneAt ?? null,
    resolvedBy: item.resolvedBy ?? (item.undoneAt ? 'student' : null),
    adminStatus: ADMIN_STATUSES.includes(item.adminStatus) || item.adminStatus === REMOVED ? item.adminStatus : 'new',
    // When staff fixed it: set by Mark fixed or by moving the report to Fixed. Older fixes only have undoneAt.
    fixedAt: item.adminStatus === REMOVED ? null : item.fixedAt ?? (item.resolvedBy === 'staff' ? item.undoneAt ?? null : null),
    removedReason: item.adminStatus === REMOVED ? item.removedReason ?? 'other' : null,
  };
}

export function toFloorPlan(value) {
  if (!value || typeof value !== 'object') return null;
  const num = v => Number(v);
  const box = ({ text, x, y, w }) => ({ text, x: num(x), y: num(y), w: num(w) });
  return {
    width: num(value.width), height: num(value.height),
    labels: (value.labels ?? []).map(box),
    aisles: (value.aisles ?? []).map(({ text, x, y }) => ({ text, x: num(x), y: num(y) })),
    outlines: (value.outlines ?? []).map(({ x, y, w, h }) => ({ x: num(x), y: num(y), w: num(w), h: num(h) })),
    door: value.door ? { x: num(value.door.x), y: num(value.door.y) } : null,
  };
}

/** Fields staff can change on many machines at once; per-machine fields (number, spot…) are excluded. */
const BULK_FIELDS = ['staffStatus', 'staffNote', 'verified', 'cycleMinutes'];
export const BULK_MAX = 100;

function codes(value, name, check) {
  if (!Array.isArray(value) || !value.length) invalid(`${name} must be a non-empty list`);
  if (value.length > BULK_MAX) invalid(`${name} can have at most ${BULK_MAX} items`);
  if (!value.every(check)) invalid(`${name} has an invalid item`);
  if (new Set(value).size !== value.length) invalid(`${name} has duplicates`);
  return value;
}
const isReportId = value => typeof value === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(value);

/** { codes, set } edits the same fields on every machine; { codes, fixed: true } marks them all fixed. */
export function bulkMachines(body) {
  object(body);
  onlyKnown(body, ['codes', 'set', 'fixed']);
  const list = codes(body.codes, 'codes', isCode);
  if (body.fixed !== undefined) {
    if (body.fixed !== true || body.set !== undefined) invalid('Send either set or fixed: true');
    return { codes: list, fixed: true };
  }
  object(body.set);
  onlyKnown(body.set, BULK_FIELDS);
  return { codes: list, set: machinePatch(body.set, null) };
}

export function removeReason(body) {
  object(body ?? {});
  onlyKnown(body ?? {}, ['reason']);
  const reason = body?.reason ?? 'other';
  if (!REMOVE_REASONS.includes(reason)) invalid('reason must be spam, duplicate, mistake, abusive or other');
  return reason;
}

/** { ids, adminStatus } moves reports in the inbox; { ids, action: "remove", reason } or { ids, action: "restore" } moderates. */
export function bulkReports(body) {
  object(body);
  onlyKnown(body, ['ids', 'adminStatus', 'action', 'reason']);
  const ids = codes(body.ids, 'ids', isReportId);
  if (body.action !== undefined) {
    if (body.adminStatus !== undefined) invalid('Send either adminStatus or action');
    if (body.action === 'remove') return { ids, action: 'remove', reason: removeReason({ reason: body.reason }) };
    if (body.action === 'restore' && body.reason === undefined) return { ids, action: 'restore' };
    invalid('action must be remove or restore');
  }
  if (body.reason !== undefined) invalid('reason goes with action: remove');
  return { ids, adminStatus: adminStatus({ adminStatus: body.adminStatus }) };
}

/** A new room: hall name (e.g. "Sproul Hall") and room name (default "Laundry Room"). */
export function newRoom(body) {
  object(body);
  onlyKnown(body, ['hall', 'name']);
  const hall = text(body.hall, 'hall', 60, false);
  const name = body.name === undefined ? 'Laundry Room' : text(body.name, 'name', 60, false);
  const slug = (hall + (name === 'Laundry Room' ? '' : ' ' + name)).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
  if (!isRoomId(slug)) invalid('hall must contain letters or digits');
  return { roomId: slug, hall, name };
}
