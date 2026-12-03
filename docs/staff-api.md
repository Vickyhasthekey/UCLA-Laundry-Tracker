# Staff and inventory API

Served by the `Staff` Lambda (`infra/staff/`), next to Grace's reporting backend and the
`Features` Lambda on the same HTTP API. It reads and writes the same DynamoDB tables. Grace's
code is not changed: her API still computes machine status from reports and returns `label`
and `type` from the Machines table, so edits to those two fields show up in her responses too.

All responses are JSON with `cache-control: no-store`. Errors are `{ "error": { "code", "message" } }`.

## Public

### `GET /staff-config`
What the admin page needs to start a staff sign-in.

```json
{ "authDomain": "https://laundry-staff-123456789012.auth.us-east-2.amazoncognito.com", "clientId": "abc123", "region": "us-east-2" }
```

### `GET /rooms/{roomId}/layout`
Inventory and floor plan for one room. 404 `ROOM_NOT_FOUND` if the room doesn't exist.

```json
{
  "roomId": "hedrick-summit",
  "verified": false,
  "floorPlan": {
    "width": 330, "height": 360,
    "labels": [ { "text": "Folding", "x": 22, "y": 6, "w": 80 } ],
    "aisles": [ { "text": "Aisle 1", "x": 61, "y": 46 } ],
    "outlines": [ { "x": 238, "y": 300, "w": 84, "h": 52 } ],
    "door": { "x": 8, "y": 314 }
  },
  "machines": [
    {
      "code": "hs-13", "number": 13, "type": "dryer", "label": "Dryer 13",
      "location": "Aisle 2 · left side", "stack": "Stack 13/14 · top",
      "spot": { "x": 120, "y": 58 },
      "washId": null, "cycleMinutes": 45,
      "staffStatus": null, "staffNote": null,
      "verified": false
    }
  ]
}
```

- `floorPlan` is null for rooms without a map. The app shows the map toggle only when it's set.
- `spot` is the top-left corner of the machine's 32×20 tile in floor-plan units (null = not on the map).
- `staffStatus`: null (reports decide), `working`, `under_review` or `out_of_order`. When set, the app
  shows it instead of the report-based status, with `staffNote` under it.
- `cycleMinutes`: the machine's normal cycle time set by staff (null = not set). Students' timers start at
  this time unless they used a different one on this machine before.
- `verified`: false until staff confirm the machine's number, type and position in the real room.
- Machines are sorted by `number`. Device hashes are never returned.

### `GET /settings`
`{ "archiveDays": 30 }`: staff's archive window (default 30). Reports older than this are archived: the app
leaves them off machine pages (Recent reports, What worked) and the inbox tabs (they move to an Archived
tab), and Insights and the AI tips' report counts ignore them. Nothing is deleted.

## Staff only

Every `/admin/*` route needs `Authorization: Bearer <Cognito ID token>`. API Gateway checks the
token (JWT authorizer: the staff user pool, audience = the app client) before the Lambda runs.
Staff accounts are created by an admin (no self sign-up).

### `GET /admin/me`
`{ "email": "staff@g.ucla.edu" }`. Used to check a saved sign-in.

### `GET /admin/reports?days=14`
Reports from every room, newest first, for the inbox. `days` 1–30, default 14.

```json
{ "reports": [ {
  "id": "96b6…", "machineCode": "hs-29", "roomId": "hedrick-summit",
  "outcome": "problem", "symptoms": ["wont_start", "no_heat"], "setting": null,
  "createdAt": "2026-12-02T23:19:21.044Z",
  "undoneAt": null, "resolvedBy": null,
  "adminStatus": "new", "fixedAt": null
} ] }
```

- `adminStatus`: `new` (default when missing), `needs_check`, `sent_to_wash`, `fixed`, or `removed` (moderation, below).
- `resolvedBy`: `student` (the reporter undid it), `staff` (cleared by Mark fixed) or null.
- `fixedAt`: when staff fixed it, by Mark fixed or by moving it to Fixed (the first time; moving it out
  of Fixed clears it). Older fixes fall back to `undoneAt`. Insights uses it for the median time to fix.

### `PATCH /admin/reports/{id}`
Body `{ "adminStatus": "needs_check" | "sent_to_wash" | "fixed" | "new" }` → the updated report.

### `PATCH /admin/machines/{code}`
Any subset of:

```json
{ "type": "washer", "number": 13, "label": "Washer 13", "location": "Aisle 2 · left side",
  "stack": "Stack 13/14 · top", "spot": { "x": 120, "y": 58 }, "washId": "IKW644", "cycleMinutes": 31,
  "staffStatus": "out_of_order", "staffNote": "Technician coming Thursday", "verified": true }
```

Returns the machine as in the layout response. Validation: `type` washer/dryer; `number` 1–999 and
unique in the room; text fields ≤ 80 characters (`staffNote` ≤ 140); `washId` ≤ 12 letters/digits;
`spot` numbers inside the floor plan or null; `cycleMinutes` 1–180 or null; `staffStatus` as above or null.

### `POST /admin/machines/{code}/fixed`
Mark fixed: clears `staffStatus` and `staffNote`, marks every active report on the machine as undone
by staff (`undoneAt` now, `resolvedBy: "staff"`, `adminStatus: "fixed"`, `fixedAt` now), and bumps the machine's
`reportVersion` so the reporting API recomputes its status (→ unknown until new reports arrive).
Returns `{ "machine": …, "cleared": 3 }`.

### `POST /admin/machines`
Add a machine: `{ "roomId", "code", "type", "number", "label"?, "location"?, "stack"?, "spot"? }`.
`code` is lowercase letters, digits and `-`, unique across rooms (409 `CODE_TAKEN`). Starts with status
unknown and no reports. Returns the machine (201).

### `POST /admin/machines/bulk`
Many machines at once (up to 100 codes per request; the admin page sends larger selections in batches).
Either `{ "codes": [...], "set": { ... } }` with any of `staffStatus`, `staffNote`, `verified`,
`cycleMinutes` (same rules as PATCH), or `{ "codes": [...], "fixed": true }` to Mark fixed each one.
Per-machine fields (number, type, spot, WASH ID…) can't be set in bulk. Each machine succeeds or fails
on its own: `{ "updated": 19, "failed": 1, "results": [{ "code", "ok", "error"?, "cleared"? }] }`.

### `POST /admin/reports/bulk`
`{ "ids": [...], "adminStatus": "needs_check" }` (up to 100) → the same `{ updated, failed, results }`.
Fixed records `fixedAt` like the single-report route.

### `POST /admin/reports/{id}/remove` and `/restore`
Moderation. Remove: `{ "reason": "spam" | "duplicate" | "mistake" | "abusive" | "other" }` (default other).
Sets the same `undoneAt` the reporting API ignores, plus `resolvedBy: "staff"`, `adminStatus: "removed"`,
`removedReason`, `removedAt`, `removedBy` (staff email), then bumps the machine's `reportVersion` so its
status is recomputed: students stop seeing the report and it stops counting. 409 `ALREADY_CLEARED` if the
student undid it or it was already fixed or removed. Restore (no body) undoes a removal only (409
`NOT_REMOVED` otherwise) and returns the report to `new`. `removed` can't be set through PATCH.
Bulk: `POST /admin/reports/bulk` with `{ "ids": [...], "action": "remove", "reason": "spam" }` or
`{ "ids": [...], "action": "restore" }`.

### `PUT /admin/settings`
`{ "archiveDays": 1–365 }` → the saved settings. Stored as one item (`settings:staff`) in the rate-limit
table; the Staff Lambda may only read and write that key. `GET /admin/reports?days=` accepts up to 400 so
the inbox can show the Archived tab.

### `POST /admin/rooms`
Add a room: `{ "hall": "Sproul Landing", "name"?: "Laundry Room" }` → 201 `{ "roomId", "hall", "name" }`.
The id is made from the names (`sproul-landing`; a room name other than "Laundry Room" is added:
`rieber-basement`). 409 `ROOM_TAKEN` if it exists. The room starts with no floor plan and no machines;
the reporting API lists it right away (it scans the Rooms table).

## Where the data lives

No new tables. Extra attributes on existing items:

- Rooms: `floorPlan`, `layoutVerified`.
- Machines: `number`, `location`, `stack`, `spot`, `washId`, `cycleMinutes`, `staffStatus`, `staffNote`,
  `staffUpdatedAt`, `inventoryVerified`.
- Reports: `adminStatus`, `resolvedBy`, `fixedAt`, `removedReason`, `removedAt`, `removedBy`.

`infra/seed_hedrick.py` fills the layout attributes for Hedrick Summit only where they're missing
(`if_not_exists`), so a redeploy never overwrites what staff edited.
