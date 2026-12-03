# Reporting backend integration (Member C)

Update December 1: the React frontend now uses A's white-cards design and is
connected to this API. See [frontend verification](frontend-integration.md).
The same reporting website URL now serves the React app rather than the minimal
API test page.

## Goal and boundary

Deploy and verify Grace's reporting backend independently of the frontend's
larger v2 contract. The existing `laundry-dev` stack, website and demo API remain
unchanged. The new stack is `laundry-reporting-dev`, in `us-east-2`.
These environments do not share tables, secrets, or active reports.

## Multiple-problem reports

The Vicky branch applies `infra/backend-patches/multiple-symptoms.patch` on top
of Grace's pinned commit. Builds use a separate commit-plus-patch-digest artifact
directory, so the original source and Grace's branch remain unchanged.

Problem requests accept `symptoms: ["no_heat", "clothes_still_wet"]`. Send a
nonempty, duplicate-free list of allowed symptoms for that machine. Do not send
both symptom and symptoms. Legacy single `symptom` requests still work. Worked-fine
reports still require one setting and reject symptom fields. All selected problems
are stored and returned together in one report and consume one submission limit.
Status weighting counts the report once, sharing its symptom-reason weight across
the selected issues. Undo removes the whole report. The patch digest is saved in
ignored reporting-state.json for deployment provenance. No database key changes.

## Verified November 30, 2026 (Pacific time)

- Reporting API: https://o3vjp2ag51.execute-api.us-east-2.amazonaws.com
- Health: https://o3vjp2ag51.execute-api.us-east-2.amazonaws.com/health
- Reporting test page: https://d155jtb0j4oz9c.cloudfront.net
- Original demo remains https://d3bvrtwy8zl95x.cloudfront.net with its original API.
- Candidate stack reached UPDATE_COMPLETE; project plan was FREE when checked.
- Grace's pinned backend: typecheck and packaging passed; 90 tests passed.
- Infrastructure tests: 9 passed (6 existing demo tests + 3 candidate overlay tests).
- SAM lint passed; four project-specific cfn-guard rules passed on the overlay.
- Guarded seed applied: one demo room and four demo machines; sample reports skipped.
- 22 live HTTP checks passed, including report/status readback, owner-only undo,
  idempotent undo, persistent rate limits after undo, validation/privacy and CORS.
- Browser at 390x844: no-heat report changed dryer status to broken; reload and
  another independent browser saw it; owner undo restored unknown. No horizontal
  overflow or uncaught page errors. Synthetic test reports were soft-undone.

This verifies B's reporting implementation against the real AWS services. A's
React frontend is not deployed here yet. WASH data access, strict latest-wins
status changes and AI photo advice are not implemented by this work.

`infra/backend-source.json` pins Grace's exact commit. The preparation script
exports only backend/, data/, and docs/api.md into ignored `infra/.artifacts/`.
It does not check out another branch, modify teammates' folders, or merge main.
Before updating that commit, review the new contract and rerun the checks.

## Prepare locally, without AWS credentials

Prerequisites: Git, Node.js 22, npm, uv, SAM CLI and Python 3.13.

```sh
git fetch origin
uv run --with boto3 --with 'botocore[crt]' --with pyyaml infra/reporting.py --prepare-only
```

This installs the pinned backend's locked npm dependencies, typechecks it, runs
its tests, bundles index.handler and validates the generated SAM template.
No AWS resources are created. It does require network access for dependencies.
The generated template is `infra/.artifacts/reporting-template.json`.

The overlay derives from the demo template; it preserves table keys, indexes,
TTL, retention, OAC, private S3 and the secret-ARN environment convention. It
changes Lambda to nodejs22.x/index.handler and adds the six reporting routes.
IAM additions come from Grace's integration requirements: Rooms GetItem,
Machines UpdateItem, and Reports GetItem. Resources stay scoped to these tables,
their explicit indexes and the one Secrets Manager secret. Transaction actions
are authorized via their constituent item operations. The static IAM Autopilot
baseline was checked; its generic wildcard output is not installed as-is.

## Deploy the isolated candidate

Confirm selected Region in AWS Settings > View all projects > Overview >
Additional Info > Region. Use the existing laundry-dev CLI profile:

```sh
aws login --profile laundry-dev --region us-east-2
uv run --with boto3 --with 'botocore[crt]' --with pyyaml infra/reporting.py --deploy
```

This repeats preparation, verifies identity and current plan, deploys the isolated
stack, configures CORS for its own CloudFront origin, runs Grace's guarded seed,
and publishes the minimal reporting/undo test page on a new stack. On an existing
stack it preserves the current frontend; --publish-test-page explicitly restores
the minimal test page. This is a new dev
environment and uses credits/can incur charges. No production promotion occurs.

The seed checks project identity and Region and rejects conflicting machine
codes. It inserts missing rooms/machines only, does not reset existing status,
and skips sample reports. Credentials are passed only to the seed subprocess's
environment; credentials and device-hash secret values are never logged or
persisted. The hash secret is read by Lambda from Secrets Manager at runtime.

Demo inventory: r-demo; washers rw15/rw16; dryers rd15/rd16. These are not verified
UCLA machines. Grace's seed code is left unchanged.

The script prints a new API and website URL and records public outputs in ignored
`infra/reporting-state.json`. The original `infra/deployment-state.json` stays
unchanged. Re-running deploy updates the same candidate stack and uses conditional
seed writes. A failed seed/publish can be retried without deleting the stack.

## Verify

```sh
uv run --with boto3 --with pyyaml --with 'moto[dynamodb,secretsmanager]' python -m unittest discover -s infra/tests -v
uv run --with certifi python infra/verify_reporting.py
```

The HTTP verifier refuses a state file naming a different stack or Region. It
creates one demo report and soft-undoes it, checks status/readback, structured
validation, privacy, cooldowns, owner-only/idempotent undo, CORS, the hosted test
page, and that the original API still responds. It does not hard-delete records.

The browser test page can submit problem or successful-cycle reports, refresh
from the server and undo its own latest report. It clearly identifies itself as
an integration test, not A's final frontend. API calls send X-Device-Id. A saved
report is not shown as failed merely because a follow-up refresh fails.

For infrastructure security rules, run cfn-guard against the generated template
using infra/security.guard. These project-specific rules are limited checks,
not a complete compliance certification. CloudTrail custom-trail configuration
is unchanged; existing reduced-auditability caveats still apply.

## API to give A

Use [Grace's pinned API contract](https://github.com/Vickyhasthekey/UCLA-Laundry-Tracker/blob/cccd2b70dd2d0d7ed656b0607253a85884b7d5f3/docs/api.md)
as the integration contract. The historical untracked local docs/api.md is not
the candidate contract. Preparation also exports the correct document under
infra/.artifacts/<commit>/docs/api.md.
The candidate API supports:

- GET /health
- GET /rooms -> `{ "rooms": [...] }`
- GET /rooms/{roomId}/machines -> machines and status summary
- GET /machines/{code} -> `{ "machine": ..., "recentReports": [...] }`
- POST /machines/{code}/reports -> outcome + setting OR symptom + empty honeypot
- DELETE /reports/{id} -> owner-only soft undo

Errors are `{ "error": { "code": "...", "message": "..." } }`.
Status values are works/caution/broken/unknown. Machine identifiers are codes,
not the frontend's sample hs-33 style IDs. Do not map unknown to working/free.
CORS currently permits the candidate hosted origin; coordinate local dev origins
before changing it. It permits content-type, X-Device-Id, GET/POST/DELETE/OPTIONS.

There are no v2 confirmations, outcomes, loads, recommendations, clothes-tips,
device-preference or staff endpoints. Grace's algorithm uses time decay and
extra weight for newest evidence; it is not strict newest-report-wins.

## Before final frontend integration

1. A confirms frontend-white-cards vs frontend-v2.
2. A adapts the core API layer to the reporting contract and hides/labels unsupported controls.
3. Review seed inventory/IDs and build the chosen frontend with the candidate API URL.
4. Publish to this candidate stack's bucket and invalidate this distribution,
   using its reporting-state outputs. Do not use infra/deploy.py --publish-only
   because that script targets the old demo stack by default.
5. Verify full student flow, then obtain a teammate review before merging Vicky.

Keep both development stacks until the team chooses a promotion/cleanup plan.
Retained tables, versioned buckets and secrets survive stack deletion and can
continue incurring charges; never blanket-delete them during cleanup.
