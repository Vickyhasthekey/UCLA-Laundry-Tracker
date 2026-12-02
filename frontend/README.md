# frontend/ (Member A) · white cards version

React + Vite + TypeScript web app for the Laundry Tracker. This is the "white cards" design: black home screens, light grey pages with white cards (Figma pages **White cards · Student app** and **Style test · White cards**). It talks to the API in the v2 handoff doc.

It has three views on shared data, switched from the bar at the top:

| Address | What it shows |
|---|---|
| `/#app` (default) | Student app in a phone frame: rooms, machines, machine page, report form, timers, My loads, Account |
| `/#web` | The page a QR sticker opens (no install) |
| `/#admin` | Staff site: reports inbox, machine status, rooms and machines (local only, see below) |
| `/m/:machineId` | QR sticker for one machine, e.g. `/m/hs-33`. Add `?r=1` to open the report form directly |
| `/:roomId` | QR sticker for a room, e.g. `/hedrick-summit` |

On screens under 600px wide the app fills the screen. The top bar has demo controls: a clock, **+5 min**, **Finish my loads** and reset.

## Run it

Needs Node.js 20.19+ or 22.12+.

```sh
cd frontend
npm install
npm run dev          # http://localhost:5175
```

With no API URL set, it runs on sample data (Hedrick Summit follows the wireframes; the other rooms are made up). To use the backend, copy `.env.example` to `.env.local` and set `VITE_API_BASE_URL` to the API Gateway URL. If the API can't be reached, the app says so in the side panel and keeps the sample data.

## API

`src/lib/api.ts` is the only file that knows routes and field names. It follows Member B's contract in `docs/api.md` (Grace's `grace/backend-reporting` branch):

| Call | Used for |
|---|---|
| `GET /rooms`, `GET /rooms/{roomId}/machines` | Room list and machine grid. The open room refreshes every 30 s |
| `GET /machines/{code}` | Machine page: status, reason, recent reports. "What worked" and the history chart count the "worked fine" reports per setting |
| `POST /machines/{code}/reports` | Report form (`problem` + `symptom`), "How dry?" after a timer (`worked_fine` + `setting`, or a problem), "Same here" and "Still broken" (the same symptom again) |

Every request sends `X-Device-Id`, a random UUID kept in localStorage. Errors (429 rate limits, 400s, no network) show as a toast and keep the form open. `src/lib/live.ts` turns the responses into the app's own `Machine` and `Room` types, so the screens don't change when the API does.

Machine IDs are the API's codes (`rw15`), so QR links are `/m/rw15`.

How the app reads the API:

- **Status:** `works` and `unknown` show as free, `caution` as caution, `broken` as out of order. The API has no "in use", so only this browser's own timers show machines as busy.
- **Report form:** machines from the API offer the API's symptom list for that machine type. A problem report can't carry a setting or free text, so those fields are hidden for them.
- **Settings:** dryer `high/medium/low/no heat` ↔ `high_heat`, `medium_heat`, `low_heat`, `no_heat`; washer `hot/warm/cold/delicate` are the same names. Extra time isn't sent. Washers have no extra options (no extra rinse).
- **"Works now"** has to name a setting, so it sends the setting that has worked most on that machine (or medium heat / warm).

Not in the API yet, so these stay on this device for every machine: timers and My loads, "Best for your load" picks, clothes tips, home room and notification settings, and the whole staff site under `#admin` (sign-in is a stand-in button). `DELETE /reports/{id}` is in `api.ts` for an undo button the app doesn't have yet.

To try it against Grace's backend locally: run it from her branch (`cd backend && npm install && npm run dev`, port 3001), set `VITE_API_BASE_URL=http://localhost:3001` in `.env.local`, and restart `npm run dev`.

## Deploy

Build with the API URL, then publish `dist/` with Member C's script from the repo root (on the `Vicky` branch):

```sh
cd frontend && VITE_API_BASE_URL=<ApiUrl> npm run build && cd ..
uv run --with boto3 --with 'botocore[crt]' infra/deploy.py --publish-only --frontend-dir frontend/dist
```

CloudFront sends unknown paths to `index.html`, so `/m/:machineId` links work there. The API's CORS has to allow the site's origin and the `X-Device-Id` header.

## Checks

```sh
npm run build   # type-check (tsc -b) and production build
npm run lint    # oxlint
```

## Code map

```
src/
  App.tsx              top bar, routing (#app / #web / #admin, /m/:id), live clock
  store.ts             global state S (saved to localStorage) and screen state UI; useStore()
  types.ts
  data/sample.ts       sample rooms and machines
  data/icons.ts
  lib/api.ts           API client and shapes from the handoff doc
  lib/live.ts          API responses -> store, and the calls student actions make
  lib/actions.ts       everything a student or staff member can do
  lib/machines.ts      helpers: names, status wording, times, settings
  lib/tips.ts          clothes tips (API, or rules from the reports on sample data)
  components/          buttons, tiles, floor map, handwritten best-setting note, history chart
  student/             app and QR website screens
  admin/Admin.tsx      staff site
  styles.css
```

Fonts: Outfit and Caveat, bundled from Fontsource under the SIL Open Font License (`src/assets/fonts/OFL-*.txt`).
