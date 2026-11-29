# frontend/ (Member A)

The student web app, React + Vite + TypeScript. It follows the v2 design ([Figma](https://www.figma.com/design/62ZPh9nwmNqOjZyBEHYXJX), page **Wireframes**) and the API in the v2 handoff doc.

## Run it

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173, also on your phone via the Network URL
```

With no API URL set, the app runs on **fake data** (a "Fake data" tag shows in the corner). To use a real backend, copy `.env.example` to `.env.local` and set `VITE_API_BASE_URL` to the API Gateway URL.

### Against Member C's demo API (for now)

The deployed dev stack (Vicky's `infra/demo`, see `docs/deployment-status.md` on the `Vicky` branch) still speaks the old v1 API and only has two demo machines. Demo mode keeps the whole UI on the fake data (all rooms, the Hedrick map, setting stats, history, timers) and wires two Hedrick machines to that server. Put this in `.env.local`:

```bash
VITE_API_CONTRACT=infra-demo
VITE_API_BASE_URL=/api-proxy        # the dev server forwards to the API below,
API_PROXY_TARGET=https://fq3o8fahel.execute-api.us-east-2.amazonaws.com   # because its CORS only allows the CloudFront site
```

For a build that goes on that stack's CloudFront site, set `VITE_API_BASE_URL` to the API URL itself (no proxy needed there). A "Demo API" tag shows in the corner.

| Machine | Wired to | What's live |
|---|---|---|
| Hedrick Dryer 33 (`/m/hs-33`, also `/m/demod01`) | `demo-room:D01` | Status and problem reports come from the server; Report, Same here and Still broken are sent to it |
| Hedrick Washer 28 (`/m/hs-28`, also `/m/demow01`) | `demo-room:W01` | Same |
| Everything else | nothing | Fake data, exactly as without an API URL |

Limits of that server: it only takes a report's reason (setting, extra time and details stay local), and it can't store "Works now" or How dry? ratings, so those are counted on this device. Status follows v2 (Caution for 48h, then Unconfirmed); with no way to clear reports there, they stop counting after 14 days. The links are hardcoded in `LINKS` in `src/api/infraDemo.ts`. Delete that file and the `infra-demo` option once the v2 backend is deployed.

Other scripts: `npm run build` (type-check + production build into `dist/`), `npm run typecheck`, `npm run lint`, `npm run preview`.

Handy for testing:
- `?sky=night` (or `morning`, `day`, `sunset`) on any URL forces the day/night theme.
- On a running timer, "Demo: finish this load in 3 seconds" shows the done alert and the How dry? rating.
- Account → "Demo: reset fake data and this device" starts over (on the demo API it resets your timers).

## Screens

| Route | Screen in Figma |
|---|---|
| `/welcome` | 1 · Set your home room |
| `/` and `/rooms/:roomId` | 2 · Room view (grid or map), 2b switch room, 2c another room, 2e your load, 2h quick check |
| `/picks?room=` | 2f · Machines for your load |
| `/m/:machineId` | 3 · Machine page (dryers get the knob, washers the settings list), 3c–3h states |
| `/m/:machineId/report` | 10 · Report an issue (`?r=1` on a machine link opens it straight away, for QR stickers) |
| `/m/:machineId/tips` | 4 + 5 · Clothes tips (AI) |
| `/loads` | 13 · My loads |
| `/loads/:loadId` | 7 · Laundry timer, and the "done" rating (9) |
| `/account` | 12 · Account |

The done alert (8) shows as a banner while the site is open. Real push alerts need the phone app (later).

## Where things live

```
src/
  api/
    types.ts      shapes from the handoff doc (rooms, machines, loads, ...)
    api.ts        one method per endpoint
    http.ts       the real backend: fetch + X-Device-Id header
    infraDemo.ts  adapter for Member C's demo API (temporary)
    mock/         fake backend that follows the doc's status rules
  components/     Knob, Scale (How dry?), FloorMap, TimerRing, tiles, sheets...
  screens/        one file per screen
  lib/            labels, time formatting, device ID + saved settings, day/night
  styles/         theme.css (tokens + the 4 sky modes), app.css
```

- **Device ID:** a random UUID in localStorage, sent as `X-Device-Id`. Home room, your load and notification settings stay on the device. Home room and notification settings are also sent with `PUT /devices/{deviceId}`.
- **Swapping to the real API:** every call goes through `src/api/http.ts`. If a route or field name changes, change it there and in `types.ts`. `src/api/index.ts` picks the backend: fake data, v2 (default), or the demo API adapter.
- **Day/night:** `src/lib/sky.ts` picks Morning 5–9, Day 9–17, Sunset 17–20, Night otherwise (the hours are a proposal). The colors match the Figma Theme variables.
- **Motion:** in-use machines spin; everything respects Reduce Motion.

## Not done yet
- Admin site (A1–A4)
- Web push / the phone app; Live Activity
- Undo after sending a report (the old README had it; the v2 design doesn't)
- Washer version of the How dry? bar is a guess: **Soaking · Still dirty · Clean**. Change `WASHER_RESULTS` in `src/lib/labels.ts` once the team decides.
