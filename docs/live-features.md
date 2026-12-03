# Availability, AI suggestions, and personal timers

Development stack: `laundry-reporting-dev`, selected Region `us-east-2`.
Frontend: https://d155jtb0j4oz9c.cloudfront.net
Source changes belong to the `Vicky` branch. Hedrick Summit now uses these same
features directly from its map: see [Hedrick integration](hedrick-integration.md).

## Personal timers

Choose a machine, choose a setting, enter the duration shown on the physical
machine (1–180 base minutes), and tap **Start timer**. For dryers, selected
extra minutes are added automatically: 30 base + 9 extra starts a 39-minute
timer. The total is shown before starting. Start the machine yourself.
The timer uses an absolute end timestamp saved in this browser, survives reload,
and supports cancellation and extensions up to 240 total minutes.

A timer never changes shared machine health or WASH availability, and does not
send a machine-start command. The reminder appears while the page is open;
there are no background push notifications, cross-device synchronization, or
claims that the physical cycle has actually ended. After the timer finishes,
**Report how it went** opens the normal reporting form; completion alone never
creates a successful report. Timers are scoped to the configured API URL so
old prototype timers do not enter the live environment.

## AI clothing suggestions

Choose **Clothes tips (AI)** on a machine, select clothing categories and/or type
a description, then **Get tips**. This invokes Amazon Bedrock's
`amazon.nova-lite-v1:0` directly within `us-east-2` using Converse. There is no
cross-Region inference, browser API key, user WASH login, or photo upload.

The feature Lambda is separate from Grace's pinned reporting Lambda. It can
read the machine-code index, read its HMAC secret, use the rate-limit table, and
invoke that one Bedrock model. It has no permission to edit reports or machines.
The prompt uses only machine type and clothing details, not invented success
statistics. Structured output is checked against allowed machine settings.
Errors are displayed explicitly; sample/rule-based tips do not masquerade as AI.

The request is limited to 300 description characters and eight short tags;
output is capped at 650 tokens. Atomic rate limits are 3 requests/browser/minute,
10/browser/day, 30/IP/day, and 100 for the whole app/day (UTC buckets).
Limits include failed model attempts. Device IDs and IPs are HMAC-hashed;
clothing descriptions, model output, and identifiers are not logged by our code.
The screen explains that details go to Amazon Bedrock and that care labels take
priority. No clothing details are stored in DynamoDB. Bedrock's own project
logging/retention settings are independent of application logging.

These are general suggestions, not machine-specific recommendations. A returned
air-dry recommendation disables the use-setting/timer action for that answer.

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
