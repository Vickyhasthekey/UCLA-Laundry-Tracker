# UCLA Laundry Tracker

UCLA Hill laundry machines are often broken or have inconsistent settings. This app lets residents **see which machines work**, **report broken ones**, **find the setting that actually dries**, and **time their loads**.

**Design (v2):** [Figma, page "Wireframes"](https://www.figma.com/design/62ZPh9nwmNqOjZyBEHYXJX) · [backend wireframes with notes](https://www.figma.com/design/IKAhvJFjoyuZXkiDoSsp6k) · [handoff doc](https://claude.ai/artifact/PgcgzfMtGQuvWFkwEQFfFd) (data model, endpoints, status rules, tokens). Where this README and the handoff doc disagree, the doc wins; tell the team if you change either.

**Current goal:** the student web app on real data. The frontend already runs on fake data shaped like the API (`frontend/`, see its README). Next the backend serves the same shapes.

## Stack

React + Vite (frontend) · Node.js/TypeScript on AWS Lambda · API Gateway · DynamoDB · S3 + CloudFront · Bedrock (clothes tips, phase 2) · deployed with AWS SAM

## Repo layout

| Folder | Owner | What goes there |
|---|---|---|
| `frontend/` | Member A | React + Vite web app |
| `backend/` | Member B | Lambda handlers + seed script |
| `data/` | Member B | Mock/seed data (rooms, machines, sample reports) |
| `infra/` | Member C | SAM template + config |
| `docs/` | B + C | `api.md` (B), `deployment.md` (C) |

## How it works (v2)

There is **no student sign-in**. Every student write carries an anonymous device ID (`X-Device-Id` header).

**Machine status** (set by the rules below, never typed by students):

| Status | When |
|---|---|
| Working | Default: no open problem reports |
| Caution | A student problem report in the last 48h. "Same here" adds to it |
| Unconfirmed | A report older than 48h that nobody confirmed. The app asks "Is it still broken?" |
| Under review | Staff moved the report to "Needs a check" |
| Out of order | Set by staff, usually after "Send to WASH". Stays until staff press "Mark fixed" |

Under review and Out of order need the admin site (a later phase), so for now the status function only produces Working, Caution and Unconfirmed.

- **In use is not a status.** It's `inUseUntil`, set by app timers (and WASH-Connect data later).
- **Clearing:** 2 "Works now" answers or 2 Dry/Clean ratings clear Caution or Unconfirmed. "Mark fixed" sets Working right away (once push exists, it also notifies everyone who reported it). There is no "Just fixed" status.
- **Reports** pick a reason from a fixed list (Still wet, Too hot, Won't start, Took payment but didn't run, Leaking or smells, Something else), plus the setting and extra time. Dryers don't offer Leaking or smells; washers don't offer Too hot. Details are optional, at most 140 characters, with no names or photos.
- **Ratings:** after a load, students rate it: **How dry?** (Soaking / Damp / Dry / Too hot) for dryers, and **How did it wash?** for washers (Soaking / Still dirty / Clean, not final). Dry or Clean counts as "worked".
- **Best setting** = the heat (or wash + rinse) with the highest share of loads that worked, shown as "Worked 7 of 8 times · most loads". Each setting also keeps its typical extra time ("Medium heat · +9 min").
- **Repairs and refunds are WASH's job.** The app links out to wash.com/service-request and WASH-Connect help; it never files repairs itself.
- Each machine has a short code (e.g. `hs-33`) so a QR sticker can open `/m/hs-33` directly. The code is also the machine's `machineId` in the API.
- **No push notifications in v1.** The "load done" alert shows as a banner while the site is open; real push comes with the phone app (later).

## Task split

### Member A: frontend (`frontend/`)
- [x] Initialize React/Vite
- [x] All student screens from the v2 design on fake data: home room, room grid + map, machine page (dryer knob, washer settings), report, How dry?, timer, My loads, account, clothes tips, best machines for your load
- [x] Anonymous device ID sent as `X-Device-Id`
- [x] Loading / empty / error / submitting / success states
- [x] Day/night theme, Reduce Motion
- [x] Demo mode against Member C's deployed API: fake data with 2 Hedrick machines wired to it (`VITE_API_CONTRACT=infra-demo`, see `frontend/README.md`)
- [ ] Connect to the v2 API through `VITE_API_BASE_URL` once it's deployed, and fix any shape differences
- [ ] Admin site (A1–A4), later phase, after the student app is on the real API

**Done when:** you can scan-or-tap to a machine, report or rate in a few taps, and see its status update, on a phone against the deployed API.

### Member B: backend + data (`backend/`, `data/`, `docs/api.md`)
- [ ] **First:** API contract in `docs/api.md`, matching the handoff doc's endpoint table and the shapes in `frontend/src/api/types.ts` (rename freely, but tell A)
- [ ] Mock data in `data/`: real Hill rooms, machines with codes + sticker numbers + WASH IDs + map spots, sample reports
- [ ] Phase 1 endpoints (reporting):
  - `GET /rooms`: halls with working and free counts
  - `GET /rooms/{roomId}`: machines with status, `inUseUntil`, map spot, counts
  - `GET /machines/{machineId}`: status card, setting stats, history, recent reports
  - `POST /machines/{machineId}/reports`
  - `POST /machines/{machineId}/confirmations`: same here / still broken / works now
  - `POST /machines/{machineId}/outcomes`: How dry? ratings, which feed setting stats
  - `GET /health`
- [ ] Phase 2 endpoints: `POST /loads`, `PATCH /loads/{loadId}` (+9 min, cancel), `GET /loads?deviceId=`, `PUT /devices/{deviceId}`, `POST /recommendations`, `POST /clothes-tips` (Bedrock, text only)
- [ ] **Status function** (pure + unit-tested): the rules above. Recompute on each write and save the result on the machine.
- [ ] Validation: only accept values from the fixed reason / setting / rating lists (reasons depend on machine type, see above); details ≤ 140 chars. Server sets ID, `createdAt`, and `deviceHash` (hash of `X-Device-Id` + a secret).
- [ ] Rate limits: 1 report per device per machine per 3 min, 30 per device per day, 300 per IP per day (IP from API Gateway). Also a honeypot field.
- [ ] Seed script that loads `data/` into DynamoDB
- [ ] Test valid and invalid requests; add example requests and responses to `docs/api.md`

**Done when:** phase 1 endpoints work on the deployed API, status changes correctly as reports and ratings come in, and the data is seeded.

### Member C: AWS + integration (`infra/`)
- [x] Initialize repo structure
- [ ] SAM template:
  - DynamoDB: rooms, machines (key = code, e.g. `hs-33`; lookup by room), reports (by machine + time, by device + time), outcomes, loads (by device), and a rate-limit table with TTL
  - API Gateway with throttling
  - Lambdas
  - S3 + CloudFront, with 403/404 → `/index.html` so deep links like `/m/hs-33` work
- [ ] EventBridge: hourly, set machines whose problem report is over 48h old and unconfirmed to Unconfirmed (later, with push: at a load's end time, send "Dryer 33 is done")
- [ ] Store the device-hash secret in SSM Parameter Store or Secrets Manager; pass it to the Lambdas
- [ ] Deploy the dev stack early and share the API URL
- [ ] Configure IAM (least privilege, plus Bedrock invoke for clothes tips in phase 2), CORS (allow the `X-Device-Id` header), logs
- [ ] Deploy the frontend (build → S3 sync → CloudFront invalidation)
- [ ] Write `docs/deployment.md`
- [ ] Run the full browser demo

**Done when:** there's a public HTTPS URL and the deploy steps are repeatable.

### Later phases (not now)
Admin site (reports inbox, Send to WASH, Mark fixed with push), push alerts and the phone app, busy hours.

## Order of work

1. B writes `docs/api.md` from the handoff doc + `frontend/src/api/types.ts`, and the seed data
2. B builds phase 1 endpoints + status function · C sets up AWS · A keeps polishing on fake data
3. C deploys the dev API → A sets `VITE_API_BASE_URL` and connects
4. C deploys the frontend → full demo

## How we work

- Only edit the folders you own.
- Work on a branch, open a PR, and get one review before merging.
- If the API contract changes, tell the team first.
