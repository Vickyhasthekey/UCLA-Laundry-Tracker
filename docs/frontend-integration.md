# Frontend integration — updated December 2, 2026 (Pacific)

Hedrick Summit now connects the static map to shared reports, AI tips and personal
timers. See [Hedrick integration](hedrick-integration.md).

Themes, static map, and repair-form helper were selectively imported from
`frontend`, preserving the tested reporting layer. See [frontend sync](frontend-sync.md).

## URLs and source

- Student app: https://d155jtb0j4oz9c.cloudfront.net
- Direct machine / QR page: https://d155jtb0j4oz9c.cloudfront.net/m/rw15?solo
- Report shortcut: https://d155jtb0j4oz9c.cloudfront.net/m/rd15?solo&r=1
- API: https://o3vjp2ag51.execute-api.us-east-2.amazonaws.com
- Stack: laundry-reporting-dev, us-east-2.
- Frontend design: Member A's frontend-white-cards, commit bcb87c7f0ec44ad17cc6bda4bf9307b58c62f0d1.
- Backend: Grace's pinned cccd2b70dd2d0d7ed656b0607253a85884b7d5f3 plus the tracked infra/backend-patches/multiple-symptoms.patch extension.

Work is on Vicky; main and teammate branches were not merged or modified. The
original laundry-dev demo remains separate. The old local frontend files were
backed up under /tmp/laundry-frontend-backup-20261201 before importing A's design.

## Design and behavior

The original room screen, white cards, machine page, handwritten accents, fonts,
phone/QR layout and setting dial are retained. The styles and day/night themes now
follow the teammate's frontend commit 0d1eff2. The live API is adapted into those
existing view models. Hedrick is a connected API room whose static layout and
inventory remain explicitly labelled demo.

The existing report layout now supports fixed-choice problem and worked-fine
reports using Grace's exact lists. Had a problem now uses independent checkboxes:
select all applicable symptoms and send them together as one report. Worked fine
still takes one setting. History shows every selected symptom, and Undo removes
the entire report. Legacy single-symptom API submissions remain supported.
The right-side guide explicitly says to choose a machine before tapping Report.
Undo appears in the existing recent-report
row only for reports created by this browser. Ownership survives reload and is
also enforced by the server. Student-reported working is distinct from free;
unknown stays unknown, and live availability is not inferred.

No free-text report notes are submitted. AI clothing descriptions go to the
separate Bedrock endpoint; personal timers are stored in the browser. WASH
availability is separate from health and awaits a verified room mapping.
See [live-features.md](live-features.md). The staff site at `/admin` is connected: Cognito sign-in, the
reports inbox, machine inventory and Insights ([staff-api.md](staff-api.md)). Unsupported v2 endpoints are
not called as if they exist. Backend failures produce errors and retry rather
than silently substituting sample machines. The sample design prototype remains
available locally when no API URL is set.

A race in the original refresh flow was fixed: when room refresh replaces a
machine object while detail fetch is pending, the response is applied to the
current store object. Otherwise a report could be saved but disappear from the
page after reload. A regression test covers that behavior.

## Verification

- npm test: 31 tests passed after connecting Hedrick.
- Feature backend: 10 tests passed; separate from the reporting backend.
- Patched backend: TypeScript check and all 100 tests passed.
- npm run build: TypeScript and Vite production build passed.
- npm run lint: passed without warnings.
- Local proxy browser: problem and worked-fine submissions, status update,
  reload, owner undo and persistent cooldown error verified.
- Washer Normal setting is sent as normal, not silently converted to warm.
- Separate browser can read reports but has no Undo action for another device.
- Simulated API 500: error shown, no fake-room fallback, retry recovers.
- Hosted HTTPS browser at 390x844: no-heat report on rd15 persisted through
  reload, was visible independently, owner undo restored unknown; no horizontal
  page overflow. The original machine dial remained in the interface.
- Hosted multi-selection: independent mouse/keyboard toggles, both symptoms saved
  in one report, history retained after reload, and owner undo verified.
- Worked fine remains single-select. Cooldown errors preserve selected issues.
- Live API: empty/duplicate/wrong-machine symptom arrays rejected; two issues
  persisted as one report; repeat blocked; owner undo removed the report.
- Updated desktop guide verified on the hosted app.
- Synthetic browser/API verification reports were soft-undone after testing.
- The 22 live backend HTTP checks still pass with the React site hosted.

## Repeatable publication

```sh
uv run --with boto3 --with 'botocore[crt]' infra/publish_frontend.py
```

This targets only laundry-reporting-dev, verifies CORS, tests and builds with its
API URL, uploads hashed assets and then the uncached entry point, and invalidates
CloudFront. It creates no new stack or database. Public outputs go to ignored
infra/frontend-state.json. No secrets enter the frontend.

Backend deployments through infra/reporting.py --deploy now preserve the existing
frontend on an existing stack. --publish-test-page explicitly restores the minimal
test harness when needed. Avoid the legacy infra/deploy.py for this environment.

## Remaining team work

- Review this integration on Vicky before merging.
- Collect verified UCLA room/machine inventory; the current four machines are demo data.
- Decide whether to change weighted status scoring to strict latest-report-wins.
- WASH live data awaits a verified UCLA site code and machine mapping.
- AI photo guidance remains future work. The staff backend is in [staff-api.md](staff-api.md); timer
  alerts when the page is closed are in [push.md](push.md).
- Text-based AI and browser-local timers are now connected; see live-features.md.
