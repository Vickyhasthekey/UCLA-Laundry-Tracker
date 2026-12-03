# Timer alerts when the page is closed

Students can get a phone or desktop notification when their timer ends, even after closing the
page. The in-page reminder still works without this.

## How it works

1. On the timer screen, the student turns on **Alert me even if I close this page**. The browser
   asks for notification permission and subscribes to Web Push with the app's public VAPID key
   (`GET /push-config`).
2. The app sends `PUT /timers/{timerId}` with the push subscription, the timer's end time and a
   short machine name. The `Push` Lambda (`infra/push/`) creates a one-time **EventBridge
   Scheduler** schedule for that time. The subscription is kept only inside the schedule's payload.
3. At the end time, Scheduler invokes the same Lambda, which sends the Web Push ("Your laundry is
   done · Dryer 13 · Hedrick Summit: your timer has finished"). The schedule then deletes itself.
4. **+9 min** moves the alert. **Cancel**, or finishing early with **Finish my loads**, deletes it
   (`DELETE /timers/{timerId}`).

After a student says yes once, later timers get an alert automatically (the browser remembers).
The service worker (`frontend/public/sw.js`) only shows notifications; it caches nothing.

## API

| Route | Body | Result |
|---|---|---|
| `GET /push-config` | – | `{ "publicKey": "<VAPID public key>" }` |
| `PUT /timers/{id}` | `{ "subscription": { "endpoint", "keys": { "p256dh", "auth" } }, "endsAt": <epoch ms>, "machine": "Dryer 13 · Hedrick Summit" }` | `{ "scheduled": true, "endsAt" }` |
| `DELETE /timers/{id}` | – | 204 |

All routes need the usual `X-Device-Id` header except `/push-config`. `id` is the timer's UUID.

## Safety and limits

- **Only real push services.** The subscription endpoint must be HTTPS on a known push service
  (Google FCM, Mozilla, Apple, Windows), so the Lambda never posts to arbitrary hosts.
- **The message is built on the server** from the machine name (60 characters, no markup).
- **One browser can't touch another's alert.** Schedule names include a keyed hash of the device ID.
- **Limits:** the end time must be within 245 minutes; 30 alerts per device and 3,000 for the app
  per day (rate-limit table, UTC days).
- **Nothing else is stored.** No table of subscriptions; each schedule deletes itself after it
  fires. Logs record only failures and the push service's status code.
- **Keys:** the VAPID key pair is generated on the first deploy (`ensure_vapid()` in
  `infra/reporting.py`) straight into the `PushVapidSecret` secret. It's never printed or committed.

## iPhone

iOS sends web push only to sites added to the Home Screen (iOS 16.4+). On an iPhone in Safari, the
toggle explains: **Share → Add to Home Screen**, then open Laundry from the Home Screen and turn the
alert on there. The app ships a web manifest and icons for this.

## Not covered

- Alerts don't sync across devices: they go to the browser that set the timer.
- The alert says the timer ended, not that the machine finished; that would need WASH data.
