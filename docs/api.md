# UCLA Laundry Tracker API Contract

Version: 1.0 (Draft)

## General

- All requests and responses use JSON.
- Timestamps use ISO 8601 UTC.
- Frontend sends X-Device-Id on every request.
- Device IDs must be UUIDs.
- Reports contain fixed choices only.

## Fixed Choices

### Machine Types

- washer
- dryer

### Machine Status

- works
- caution
- broken
- unknown

### Report Outcomes

- worked_fine
- problem

### Washer Settings

- cold
- warm
- hot
- delicate
- normal

### Dryer Settings

- low_heat
- medium_heat
- high_heat
- no_heat

### Washer Symptoms

- wont_start
- wont_drain
- clothes_still_dirty
- leaking
- unusual_noise

### Dryer Symptoms

- wont_start
- no_heat
- clothes_still_wet
- overheating
- unusual_noise

## Endpoints

### GET /health

Response: 200

{
  "status": "ok"
}

### GET /rooms

Response: 200

{
  "rooms": [
    {
      "roomId": "r-demo",
      "hall": "Demo Hall",
      "name": "Laundry Room"
    }
  ]
}

### GET /rooms/{roomId}/machines

Response: 200

{
  "roomId": "r-demo",
  "machines": [
    {
      "code": "rw15",
      "roomId": "r-demo",
      "label": "Washer 15",
      "type": "washer",
      "status": "works",
      "reason": "Recent successful report",
      "lastReportAt": "2026-11-29T18:00:00Z"
    }
  ],
  "summary": {
    "washer": {
      "total": 1,
      "works": 1,
      "caution": 0,
      "broken": 0,
      "unknown": 0
    },
    "dryer": {
      "total": 0,
      "works": 0,
      "caution": 0,
      "broken": 0,
      "unknown": 0
    }
  }
}

### GET /machines/{code}

Response: 200

{
  "machine": {
    "code": "rw15",
    "roomId": "r-demo",
    "label": "Washer 15",
    "type": "washer",
    "status": "works",
    "reason": "Recent successful report",
    "lastReportAt": "2026-11-29T18:00:00Z"
  },
  "recentReports": [
    {
      "id": "example-report-id",
      "machineCode": "rw15",
      "outcome": "worked_fine",
      "setting": "cold",
      "createdAt": "2026-11-29T18:00:00Z"
    }
  ]
}

### POST /machines/{code}/reports

Headers:

Content-Type: application/json
X-Device-Id: <UUID>

Successful report request:

{
  "outcome": "worked_fine",
  "setting": "cold",
  "honeypot": ""
}

Problem report request:

{
  "outcome": "problem",
  "symptom": "wont_start",
  "honeypot": ""
}

Response: 201

{
  "report": {
    "id": "example-report-id",
    "machineCode": "rw15",
    "outcome": "worked_fine",
    "setting": "cold",
    "createdAt": "2026-11-29T18:00:00Z"
  },
  "machine": {
    "code": "rw15",
    "roomId": "r-demo",
    "label": "Washer 15",
    "type": "washer",
    "status": "works",
    "reason": "Recent successful report",
    "lastReportAt": "2026-11-29T18:00:00Z"
  }
}

### DELETE /reports/{id}

Headers:

X-Device-Id: <UUID>

Only the device that created the report may undo it.

Reports are soft-deleted by setting undoneAt.
Repeated undo requests by the owner are idempotent.

Response: 200

{
  "undone": true,
  "machine": {
    "code": "rw15",
    "roomId": "r-demo",
    "label": "Washer 15",
    "type": "washer",
    "status": "unknown",
    "reason": "No recent reports",
    "lastReportAt": null
  }
}

## Validation

- Reject unknown request fields.
- Reject values outside the fixed lists.
- Settings and symptoms must match the machine type.
- worked_fine requires setting and forbids symptom.
- problem requires symptom and forbids setting.
- Honeypot must be an empty string if provided.
- Server generates report ID and createdAt.
- Server hashes device IDs using HMAC-SHA256.
- Never expose deviceHash in public responses.

## Status Calculation

- Exclude undone reports.
- Only the latest active report per device counts.
- Older reports receive less weight.
- The newest report receives extra weight.
- Stale evidence eventually produces unknown.
- Recompute and save status after every report or undo.
- Check evidence age when reading machine status.

Exact scoring parameters will be documented before implementation.

## Rate Limits

- 1 report per device per machine per 3 minutes.
- 30 reports per device per UTC day.
- 300 reports per IP per UTC day.
- IP is obtained from API Gateway request context.
- Undo does not reset submission limits.

## Error Format

{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid report input"
  }
}

HTTP status codes:

- 400: Invalid request
- 403: Report belongs to another device
- 404: Resource not found
- 429: Rate limit exceeded
- 500: Internal server error

## Example curl Commands

Set API_BASE to the deployed API URL.

curl "$API_BASE/health"

curl "$API_BASE/rooms"

curl "$API_BASE/rooms/r-demo/machines"

curl "$API_BASE/machines/rw15"

curl -X POST "$API_BASE/machines/rw15/reports" \
  -H "Content-Type: application/json" \
  -H "X-Device-Id: 550e8400-e29b-41d4-a716-446655440000" \
  -d '{"outcome":"worked_fine","setting":"cold","honeypot":""}'

curl -X DELETE "$API_BASE/reports/REPORT_ID" \
  -H "X-Device-Id: 550e8400-e29b-41d4-a716-446655440000"


## Status Scoring Parameters (Proposed)

- Evidence half-life: 24 hours.
- Reports aged 72 hours or more are excluded.
- Newest active report receives a 2x multiplier.
- Works: successful evidence ratio >= 0.60.
- Broken: problem evidence ratio >= 0.75.
- Caution: conflicting evidence between thresholds.
- Unknown: no eligible recent reports.
- Undo restores earlier active evidence.
- lastReportAt preserves the latest active report time,
  even when the evidence is stale.
