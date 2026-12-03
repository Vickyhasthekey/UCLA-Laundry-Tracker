# Frontend — white cards design, integrated reporting

Based on Member A's `frontend-white-cards` branch at
`bcb87c7f0ec44ad17cc6bda4bf9307b58c62f0d1`.
The original black room screen, white cards, phone/QR views, fonts, controls and
machine dial are retained. The reporting flow now uses Grace's deployed backend.

## Run locally

Node.js 22.12+ and npm:

```sh
cd frontend
npm ci
VITE_API_BASE_URL=/api API_PROXY_TARGET=https://o3vjp2ag51.execute-api.us-east-2.amazonaws.com npm run dev
```

Open http://127.0.0.1:5175. The development proxy avoids changing cloud CORS.
Alternatively set these public URLs in ignored .env.local. Do not put AWS secrets
or credentials in Vite variables; they are visible to the browser.

No API URL means the original sample-only design prototype. With an API URL,
loading/errors/retry are explicit: it never switches to fake machines on failure.
Connected rooms are demo inventory, not verified UCLA facilities.

## Teammate design integration

Day/night themes, the Hedrick Summit map, and the WASH repair-form helper are
integrated. Hedrick map machines now use shared AWS reports, real Bedrock tips
and browser-local timers. The layout/inventory remain labelled demo data. See
[Hedrick integration](../docs/hedrick-integration.md). See [frontend sync](../docs/frontend-sync.md)
for the source commit and regression checks.

## What works against AWS

- Room list and washer/dryer cards.
- Machine detail and recent report history.
- Problem reports accept multiple symptoms in one submission; worked-fine accepts one setting.
- Server-computed status; unknown stays unknown. Condition is separate from
  availability, which needs a verified WASH room code and machine mapping.
- Device UUID and backend rate-limit/error messages.
- Owner-only undo, including after reload; server enforces ownership.
- Addresses: / is the student app full screen; /m/rw15 and /m/rd15?r=1 are QR links (also full screen); /admin is the staff preview; /demo is the demo page with the phone frame, guide and Student app / QR website / Admin tabs.

No free-text report notes are sent. Settings on successful reports use the
backend's exact choice lists, including washer normal and dryer low_heat, etc.
All selected symptoms appear in report history. Raw device IDs and hashes are not displayed.

## Additional features

Personal timers run in this browser and survive reload. Clothing suggestions use
Amazon Bedrock through a separate feature Lambda. WASH availability has a read-only
adapter but stays unknown until a verified room code and machine mapping are added.
Push notifications and staff actions remain future work; Admin is a local preview.
See [live-features.md](../docs/live-features.md) for usage, limits, and deployment.
The original sample mode remains available for design review without an API URL.

## Code

- src/lib/transport.ts: fetch, stable device ID, timeout, structured errors.
- src/lib/reporting-api.ts: exact Grace contract and fixed choices.
- src/lib/reporting-adapter.ts: backend-to-existing-UI mapping, ownership cache.
- src/lib/live.ts: store updates; handles room/detail refresh races.
- src/student/ReportForm.tsx: original visual layout, fixed-choice reporting.
- src/student/MachinePage.tsx: original design plus undo and truthful capability labels.

Do not map unknown to free or call unsupported v2 endpoints as if they exist.
The pinned backend contract is linked from docs/backend-integration.md.

## Checks

```sh
npm test
npm run lint
npm run build
```

12 tests cover request formats, errors, identity, status semantics, room mapping
and the concurrent-room-refresh regression. Live browser verification is recorded
in docs/frontend-integration.md.

## Publish to the reporting development environment

From the repository root:

```sh
uv run --with boto3 --with 'botocore[crt]' infra/publish_frontend.py
```

This verifies the selected project and stable reporting stack, checks its CORS,
installs locked dependencies, runs tests/lint/build with the real API URL, uploads
hashed assets first and index.html last, then invalidates CloudFront. The old
laundry-dev demo is untouched. Generated outputs and build assets are ignored.

Backend updates via infra/reporting.py --deploy preserve this React frontend;
--publish-test-page is an explicit opt-in to restore the minimal API test page.
