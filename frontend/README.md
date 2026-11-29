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
npm run dev          # http://localhost:5173
```

With no API URL set, it runs on sample data (Hedrick Summit follows the wireframes; the other rooms are made up). To use the backend, copy `.env.example` to `.env.local` and set `VITE_API_BASE_URL` to the API Gateway URL. If the API can't be reached, the app says so in the side panel and keeps the sample data.

## API

`src/lib/api.ts` is the only file that knows routes and field names. It follows the handoff doc's endpoint table and data model:

| Call | Used for |
|---|---|
| `GET /rooms`, `GET /rooms/{roomId}` | Room list, machine grid and map. In use comes from `inUseUntil`. The open room refreshes every 30 s |
| `GET /machines/{machineId}` | Machine page: status, staff note, location, settings stats, history, recent reports |
| `POST /machines/{id}/reports` | Report form: `reason`, `setting`, `extraMin`, `details` (max 140 characters) |
| `POST /machines/{id}/confirmations` | "Same here", and "Still broken / Works now" on unconfirmed machines |
| `POST /machines/{id}/outcomes` | "How dry?" / "How did it go?" after a timer |
| `POST /loads`, `PATCH /loads/{id}` | Start a timer, +9 min, cancel |
| `POST /recommendations` | "Best for your load" picks |
| `POST /clothes-tips` | Clothes tips |
| `PUT /devices/{deviceId}` | Home room and notification settings |

Every request sends `X-Device-Id`, a random UUID kept in localStorage. Errors (429 rate limits, 400s, no network) show as a toast and keep the form open. `src/lib/live.ts` turns the responses into the app's own `Machine` and `Room` types, so the screens don't change when the API does.

Room and machine IDs match the handoff doc and the other frontend version (`hedrick-summit`, `hs-33`), so QR links work in both.

### Small differences from the handoff doc

- **Washer results:** "It worked" sends `clean`; "Had a problem" opens the report form instead of sending `dirty` or `soaking`.
- **Washer rinse:** the timer and report send `extraMin` only, so "+1 rinse" isn't sent for washers yet.
- **Timers and My loads stats:** the timer list and "This week" numbers come from this browser. `GET /loads` isn't read yet.
- **Staff site:** there are no staff routes in the doc, so everything under `#admin` (status changes, Send to WASH, Mark fixed, add machine) is local demo data. Sign-in is a stand-in button.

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
