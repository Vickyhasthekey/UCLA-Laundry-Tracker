# API proposal: bringing back the original UI

Draft for review by Grace (backend) and Vicky (AWS). Proposed by Noah (frontend).

The current contract (`docs/api.md` on `grace/backend-reporting`) covers browsing, reports, status and undo, and the frontend is connected to it. This proposal adds what the original design (the white-cards Figma screens and the v2 handoff doc) needs on top of that. **Every change is additive:** the six current endpoints keep working as they are, so we can ship this milestone first and add these in phases.

## What's missing today

| Original UI | Today with the API | Needs |
|---|---|---|
| Floor map of Hedrick Summit (map view, "where it is" on each machine page) | The API's rooms have no map. For now the frontend adds Hedrick Summit as a hard-coded **DEMO** room with sample machines, kept on the device and never sent to the server | Phase 1: room `hasMap`, machine `number`, `location`, `stack`; real Hedrick data (then the demo room is removed) |
| "6 reports" on a problem, "Same here" | Each "Same here" becomes a separate report; no count | Phase 1: `reportCount` on the machine |
| "What worked" per setting (e.g. Medium + 9 min worked 7 of 8) | Only "worked fine" reports carry a setting, so problems can't be counted per setting | Phase 1: optional `setting` and `extraMin` on reports; `settings` stats |
| History chart (last 2–4 weeks) | Built from the latest 20 reports only | Phase 1: `history` daily counts |
| "Works now" on a broken machine | Must send a made-up setting, because `worked_fine` requires one | Phase 1: `setting` optional on `worked_fine` |
| Machines "in use" with minutes left; timers; My loads | Not in the API: timers run on each phone only, and other people's loads are invisible | Phase 2: `/loads` and `inUseUntil` |
| Staff site: report inbox, set status, mark fixed, Send to WASH, add machine | Demo only, saved in the browser | Phase 3: `/admin/*` routes and staff sign-in |
| "Under review" status and staff notes ("Technician coming Thursday") | Not in the API | Phase 3: staff status override and `staffNote` |
| WASH machine ID copied into WASH's service form | Saved in the browser only | Phase 3: `washId` on the machine |
| "Best for your load" picks, clothes tips, home room and alert settings | Run on the device from report data (marked DEMO) | Optional: can stay on the device |

## Phase 1: map and machine page (small, Grace + data)

### Rooms

`GET /rooms` adds `hasMap` and `mapId`:

```json
{ "rooms": [ { "roomId": "hedrick-summit", "hall": "Hedrick Summit", "name": "Laundry Room", "hasMap": true, "mapId": "hedrick-summit" } ] }
```

- `hasMap`: the frontend shows the map toggle only when true.
- `mapId`: which floor-map drawing to use. The frontend has the Hedrick Summit drawing now; other rooms come later.

### Machines (room list, machine page, report and undo responses)

Add fields to the machine object everywhere it appears:

```json
{
  "code": "hs33", "roomId": "hedrick-summit", "label": "Dryer 33", "type": "dryer",
  "number": 33,
  "location": "Aisle 3 · right wall",
  "stack": "Stack 33/34 · top",
  "status": "caution", "reason": "Clothes still wet", "lastReportAt": "2026-11-29T18:00:00Z",
  "reportCount": 6
}
```

- `number`: the number painted on the machine. The floor map places machines by number, so for Hedrick Summit it has to match the physical numbers 1–44.
- `location`, `stack`: short text shown under the machine name. Either can be null.
- `reportCount`: active (not undone, inside the 72-hour window) problem reports with the same symptom as `reason`. It powers "6 reports" and "Same here".

### Reports

Two loosened rules, everything else unchanged:

- `worked_fine`: `setting` becomes **optional** (for "Works now", where nobody knows the setting).
- `problem`: `setting` becomes **allowed** (optional). "Clothes still wet on medium heat" is the main thing the settings stats need.
- Both: optional `extraMin` for dryers, one of `0, 9, 18, 27`. Washers send nothing extra (no extra rinse).

```json
{ "outcome": "problem", "symptom": "clothes_still_wet", "setting": "medium_heat", "extraMin": 9, "honeypot": "" }
```

Validation stays strict: fixed lists only, settings must match the machine type, unknown fields rejected.

### Machine page

`GET /machines/{code}` adds `settings` and `history`:

```json
{
  "machine": { "...": "as above" },
  "recentReports": [ "...as today, plus setting/extraMin on problems" ],
  "settings": [ { "setting": "medium_heat", "extraMin": 9, "worked": 7, "problems": 1 } ],
  "history": [ { "date": "2026-11-29", "worked": 3, "problem": 1, "bySetting": { "medium_heat": "worked", "high_heat": "problem" } } ]
}
```

- `settings`: per setting over the last 14 days. `extraMin` is the most common extra time among its "worked" reports.
- `history`: one entry per day for the last 30 days, oldest first. `bySetting` is the majority outcome for each setting that day.

### Data (needed for the map to come back)

`data/rooms.json` and `data/machines.json` need Hedrick Summit with its real machines: codes, numbers 1–44, type, location and stack. Grace's doc already lists "Collect real UCLA Hill laundry data". The QR stickers will use the codes (`/m/hs33`), so codes should be final before stickers are printed.

## Phase 2: "in use" and timers (Grace + Vicky)

- `POST /loads` `{ "machineCode": "hs33", "setting": "medium_heat", "extraMin": 9 }` → `{ "id", "machineCode", "setting", "extraMin", "startedAt", "endsAt" }`. The server sets `endsAt` from the cycle length (the app uses dryer 39 min + extra, washer 31 min; replace with the real cycle times).
- `PATCH /loads/{id}` `{ "addMin": 9 }` or `{ "cancel": true }`. Only the device that started it.
- `GET /loads`: this device's running and recent loads.
- Machine objects add `inUseUntil` (ISO time, or null). The frontend shows "In use · 12 min left" from it.
- Rate limit like reports, e.g. one running load per device per machine.

Stretch: WASH Connect's status endpoint (reverse-engineered, unofficial) reports `in_use` and `time_remaining` per machine for a laundry room. It could fill `inUseUntil` without students starting timers, but only after WASH or UCLA Housing says that's OK, and the backend would have to call it, not the browser.

## Phase 3: staff site (Grace + Vicky)

All under `/admin/`, only for signed-in staff (see Vicky's part).

| Route | Body | Does |
|---|---|---|
| `GET /admin/reports?status=new` | | Reports from every room, newest first, with `adminStatus` |
| `PATCH /admin/reports/{id}` | `{ "adminStatus": "needs_check" \| "sent_to_wash" \| "fixed" }` | Moves a report through the inbox |
| `PATCH /admin/machines/{code}` | `{ "staffStatus": null \| "working" \| "under_review" \| "out_of_order", "staffNote": "…", "washId": "123456" }` | Staff override and note; WASH ID |
| `POST /admin/machines` | `{ "roomId", "type", "number", "location" }` | Adds a machine |

- When `staffStatus` is set it wins over the computed status. Public responses add `under_review` to the status list, plus `staffNote` and `statusSource: "reports" | "staff"`.
- Marking a machine fixed clears the override and sets the reports before that time to no longer count, so old "broken" reports don't flip it back.
- `washId`: WASH's 6-digit machine ID from the machine's sticker. The app copies it into WASH's service form.
- Public responses never include device hashes, and admin responses don't need them either.

## Optional: can stay on the device

These work on the device today from the API's report data and are marked DEMO. They don't block anything.

- `POST /recommendations` ("Best for your load")
- `POST /clothes-tips`
- `PUT /devices/{deviceId}` (home room, alert settings). Real alerts would also need Web Push, which is a bigger project.

## Vicky: AWS changes

**Now (this milestone)**
- Switch the API's Lambda from the demo Python handler to Grace's Node bundle: `nodejs22.x`, handler `index.handler`, artifact `backend/build/lambda/`, payload format 2.0.
- Routes: add `GET /machines/{code}` and `DELETE /reports/{id}`. Today's template has `GET /machines/{machineId}/reports` instead, which the app doesn't use.
- CORS: allow `GET, POST, DELETE, OPTIONS`, headers `Content-Type, X-Device-Id`, origin = the CloudFront site (plus `http://localhost:5175` for testing, if that's OK).
- Lambda role permissions as listed in `docs/api.md`.
- Publish the frontend: `cd frontend && VITE_API_BASE_URL=<ApiUrl> npm run build`, then `dist/` to S3 and invalidate CloudFront. The template already sends unknown paths to `index.html`, which `/m/{code}` QR links rely on.

**Phase 1**
- No new tables. Machines items gain `number`, `location`, `stack`; rooms gain `hasMap`, `mapId`. Reports items gain optional `setting`, `extraMin`.
- Seed the real Hedrick Summit data once Grace's seed script has it.

**Phase 2**
- New `Loads` table: partition `machineId`, sort `loadKey` (`startedAt#uuid`), GSI `ByDevice` (`deviceHash`, `loadKey`), TTL on `expiresAt` (e.g. a day after `endsAt`). Routes `POST /loads`, `PATCH /loads/{id}`, `GET /loads`; add `PATCH` to CORS methods.

**Phase 3**
- Staff sign-in: a Cognito user pool for staff (ideally UCLA sign-in through SAML, if Housing allows), with an HTTP API JWT authorizer on `/admin/*` only. Add `Authorization` to CORS headers.
- Reports GSI `ByAdminStatus` (`adminStatus`, `reportKey`) for the inbox.
- Admin routes listed above, behind the authorizer.

## Noah: frontend changes

- Now: Hedrick Summit is a hard-coded DEMO room next to the API's rooms (`MAP_DEMO` in `frontend/src/lib/live.ts`), so the floor map can be shown. Its reports and timers stay on the device.
- Phase 1: remove the demo room; read `hasMap`, `number`, `location`, `stack`, `reportCount`, `settings`, `history`; send `setting`/`extraMin` with problems and "How dry?"; stop sending a made-up setting for "Works now". The map, "What worked" and history come back with no design changes.
- Phase 2: send timers to `/loads`, show other people's loads as "in use", read My loads from the server. Remove the DEMO tags there.
- Phase 3: connect the staff site to `/admin/*` with staff sign-in. Save WASH IDs on the server.

## Open questions

1. Who collects the real Hedrick Summit machine list (numbers, washer/dryer, positions)? Is anyone able to walk the room?
2. Machine code format for QR stickers: `hs33`, `hs-33`, or something else? It has to be final before printing.
3. Is staff admin in scope for this quarter, or a later milestone?
4. Can we ask UCLA Housing or WASH about using WASH Connect's machine status for "in use"?
