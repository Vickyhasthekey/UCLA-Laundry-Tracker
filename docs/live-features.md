# Availability, AI suggestions, and personal timers

Development stack: `laundry-reporting-dev`, selected Region `us-east-2`.
Frontend: https://d155jtb0j4oz9c.cloudfront.net
Source changes belong to the `Vicky` branch. Hedrick Summit now uses these same
features directly from its map: see [Hedrick integration](hedrick-integration.md).

## Personal timers

Choose a machine, choose a setting, enter the duration shown on the physical
machine (1–180 base minutes), and tap **Start timer**. The duration starts at the
last time this browser used on that machine, else the machine's normal cycle time
set by staff on `/admin`, else 30 minutes. Clothes tips can also start the timer
directly from their answer (see below). For dryers, selected
extra minutes are added automatically: 30 base + 9 extra starts a 39-minute
timer. The total is shown before starting. Start the machine yourself.
The timer uses an absolute end timestamp saved in this browser, survives reload,
and supports cancellation and extensions up to 240 total minutes.

A timer never changes shared machine health or WASH availability, and does not
send a machine-start command. The reminder appears while the page is open.
Students can also turn on **Alert me even if I close this page** for a Web Push
notification at the end time: see [push.md](push.md). There is no cross-device
synchronization, and no claim that the physical cycle has actually ended. After the timer finishes,
**Report how it went** opens the normal reporting form; completion alone never
creates a successful report. Timers are scoped to the configured API URL so
old prototype timers do not enter the live environment.

## AI clothing suggestions

Choose **Clothes tips (AI)** on a machine and answer **What's in this load?**:
clothes (Sweaters asks what they're made of; Delicates asks what the label says),
colors and **New clothes** (washers only), load size, optional care-label answers
(shown first on dryers), and anything else as free text. **Same as last time**
restores the previous answers. The answers become short tags for the API (at most
8 tags of 40 characters, care labels first; any overflow joins the text), e.g.
`Sweaters (wool or cashmere)`, `Label: do not tumble dry`, `Load: full`. Then **Get tips**. This invokes Amazon Bedrock's
`amazon.nova-lite-v1:0` directly within `us-east-2` using Converse. There is no
cross-Region inference, browser API key, user WASH login, or photo upload.

The feature Lambda is separate from Grace's pinned reporting Lambda. It can
read the machine-code index, read its HMAC secret, use the rate-limit table, and
invoke that one Bedrock model, and **read** (query only) the asking machine's
reports. It has no permission to edit reports or machines. The prompt gets the
machine type, the clothing details, and this machine's real report counts when
there are any: "worked fine" per setting over 30 days and problems over 7 days
(reports a student undid are left out). The model may say students report a
setting working here but must not quote numbers or invent evidence; the answer's
`worked`/`loads` counts come from the reports, never from the model. Structured output is checked against allowed machine settings.
Errors are displayed explicitly; sample/rule-based tips do not masquerade as AI.

The request is limited to 300 description characters and eight short tags;
output is capped at 650 tokens. Atomic rate limits are 3 requests/browser/minute,
10/browser/day, 30/IP/day, and 100 for the whole app/day (UTC buckets).
Limits include failed model attempts. Each answer says how many AI tips this
browser has left today (`remainingToday`), and the form shows it.

**Repeat questions are cached.** A question with tags only (no typed text) on the
same machine type, with the same shrink preference and the same report counts,
reuses an answer from the last 24 hours (`cached: true`) without a model call or
using quota. Typed questions are never cached, so nothing a student types is stored.
Cached answers live in the rate-limit table and expire by TTL. Device IDs and IPs are HMAC-hashed;
clothing descriptions, model output, and identifiers are not logged by our code.
The screen explains that details go to Amazon Bedrock and that care labels take
priority. Only answers to tag-only questions are stored (24 hours); no typed
clothing details are stored in DynamoDB. Bedrock's own project
logging/retention settings are independent of application logging.

The answer screen shows this machine's student reports for the suggested setting
("students say Low heat worked 4 of 5 times on Dryer 13", or that there are none
yet), and a cycle-time field with **Start N-min timer**, which starts the timer
with the suggested setting in one tap. **Change the setting first** goes to the
machine page instead. A returned air-dry recommendation disables the timer for
that answer.

## WASH availability: configuration required

The adapter and endpoint are implemented, but the demo inventory has no verified
WASH room code or physical-machine mapping. Therefore availability remains
**Unknown** until real inventory is supplied. Do not map demo IDs to real machines
just because their numbers resemble each other.

Reference: https://github.com/yostinso/wash-connect/blob/main/WASH_API.md
This is an unofficial reverse-engineered interface, with no guaranteed service
contract. The implementation uses only documented public read endpoints with
`provider: kiosoft`; it does not log in, collect passwords, expose balances, or
operate machines. Current UCLA coverage must be checked with a real site code.

1. Obtain the room's site code from its sign and verify the actual room name.
2. Run `node infra/features/lookup-wash.mjs SITE_CODE`. This looks up the location
   and lists sanitized machine identifiers/types/statuses, excluding `last_user`.
3. Match physical inventory to the app's permanent machine codes. Enter confirmed
   mappings in `infra/features/wash-locations.json`, for example:

```json
{
  "REAL_ROOM_ID": {
    "siteCode": "VERIFIED_SITE_CODE",
    "machines": {
      "REAL_APP_MACHINE_CODE": {"btName": "VERIFIED_BT_NAME", "type": "washer"}
    }
  }
}
```

4. Redeploy the backend. Check available/in-use/out-of-service status against
   WASH Connect before presenting the integration as live.

`GET /rooms/{roomId}/availability` returns a state, source, fetch timestamp,
and machine-code-to-status map. Results are cached for 60 seconds in the existing
TTL table, with a short refresh lock and backoff on upstream failure. Unmapped,
unconfigured, and failed statuses remain unknown. The upstream's duplicate
Bluetooth names are deduplicated before explicit matching. Unreliable remaining
time is intentionally omitted: personal timers use the student's cycle duration.

Availability is a separate field from student-reported health. A machine can
be available yet have a report that it did not heat. Expiring a personal timer
does not mark the physical machine available.

## Build and deploy

```sh
uv run --with boto3 --with 'botocore[crt]' --with pyyaml infra/reporting.py --deploy
uv run --with boto3 --with 'botocore[crt]' infra/publish_frontend.py
```

The reporting workflow builds/tests both the pinned reporting source and
`infra/features`, then updates the same stack. Existing data schemas and website
URL are retained. No manual AWS Console configuration is required.

## Verification — December 1, 2026 (Pacific)

- Reporting backend: 100 tests; features backend: 10 tests; frontend: 17 tests.
- SAM lint, frontend lint and TypeScript/Vite build pass.
- All 22 existing live reporting checks still pass after adding the feature routes.
- Real public AI endpoint returns Bedrock guidance; missing device identity and
  oversized descriptions are rejected. Wool/do-not-tumble-dry input produces an
  air-dry answer rather than a heated machine setting.
- Live AI rate-limit check returned 200, 200, 200, then 429 for one browser
  within a minute.
- Public WASH route returns not_configured for the demo room. Normalization,
  deduplication, explicit mapping, and failure behavior tested with fixtures;
  no real UCLA upstream status has been verified without a site code.
- Hosted mobile browser: AI selection and applying the suggested setting, timer
  start, persistence through reload, extension and cancellation verified.
- Browser clock simulation: elapsed timer shows completion and the reporting
  prompt without writing a report or changing shared machine health.
- Mobile screens tested at 390 by 844 without horizontal overflow.

## Report archive window

Staff set how long reports stay up on `/admin` → Settings (default 30 days). Older reports are archived:
off machine pages and the inbox tabs (Archived tab instead), left out of What worked, Insights and the AI
tips' report counts. Machine status already uses only the last 3 days. Demo data always fits inside the
window, so `/demo` keeps all 1,000 reports.

## Demo data for presentations

Turning on the **Demo** switch in Hedrick Summit's room header, or opening the site at `/demo`, mixes 1,000 generated reports (last 30 days, every live machine) into
what the API returns, in that browser tab only: Best setting cards, recent reports, the admin inbox
and Insights. They stay on for the tab (e.g. `/admin` after `/demo`) with a "Demo data · Turn off"
banner. Nothing is sent to the server; staff actions on demo reports change only that browser
(`frontend/src/lib/demo-reports.ts`). The same reports appear on every load.
Machines the API calls unknown also get a status from their demo reports in the last 3 days
(reported working, mixed reports, or problem reported, marked "demo data"), so the room map and counts
are filled; real and staff statuses are kept. With the Demo switch on, Hedrick's demo reports follow
the switch's sample colors (a machine shown broken gets recent problem reports), so the map, status lines
and cards agree.
