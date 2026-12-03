# Architecture

How the Laundry Tracker runs on AWS, as deployed by `infra/reporting.py` (stack
`laundry-reporting-dev`, `us-east-2`). Device IDs are hashed with a key kept in AWS Secrets Manager.

![Architecture](architecture.png)


## What each part does

| Part | Routes | Notes |
|---|---|---|
| **Reporting** (Grace, pinned commit + `infra/backend-patches`) | `GET /rooms`, `GET /rooms/{id}/machines`, `GET /machines/{code}`, `POST /machines/{code}/reports`, `DELETE /reports/{id}`, `GET /health` | Status comes from reports in the last 72 hours (newer ones count more). Anonymous: the browser's random device ID is stored only as a keyed hash. One report per machine per 3 minutes per device. |
| **Features** (Vicky, `infra/features`) | `POST /clothes-tips`, `GET /rooms/{id}/availability` | Tips use Bedrock Nova Lite with a quota (3/min and 10/day per device, 100/day for the app). WASH availability stays "unknown" until a room's WASH site code is added. |
| **Staff & inventory** (`infra/staff`, [docs/staff-api.md](staff-api.md)) | `GET /rooms/{id}/layout`, `GET /staff-config`, `/admin/*` | Floor plans, machine numbers, positions and WASH IDs are data that staff edit, not code. A staff status (working, under review, out of order) wins over the report-based status. Mark fixed clears a machine's active reports. |
| **Cognito** | hosted sign-in page | Staff accounts only, created by an admin (no self sign-up). The admin page signs in with the authorization code flow + PKCE; API Gateway checks the ID token before any `/admin` route runs. |
| **Browser only** | — | Personal timers and alerts (while the page is open), Your load and its picks, home room, and which reports this browser can undo. Nothing here is sent to the server. |

## What changed from the first design

- **Timers stay in the browser.** There's no timer Lambda, EventBridge alert or cycle-outcome table yet; a timer only alerts while the page is open.
- **One HTTP API**, not a REST API: cheaper and simpler, with a JWT authorizer only on `/admin/*`.
- **Reports and status are one Lambda.** Status is computed from reports when a room or machine is read.
- **"Best for your load" runs on the phone** from reported status. There's no server-side suggestion service; the AI is used only for clothes tips.
- **The room map is data** (Rooms `floorPlan`, Machines `spot`) that staff edit on the admin page. Hedrick Summit's 44 machines start as unverified placeholders until someone checks them in the room.

## Open items

- Check Hedrick Summit in person: which numbers are washers or dryers, positions, WASH IDs. (Washer 13 is WASH `IKW644`, which the placeholder rule gets wrong.) Fix them on `/admin` and tick "checked".
- WASH site code for Hedrick, for availability (`docs/live-features.md`).
- Staff sign-in through UCLA Logon (SAML) needs UCLA IT; Cognito accounts work until then.
- Push alerts when the page is closed would need Web Push and a server-side timer.
