// Timer alerts when the page is closed (docs/push.md). A student's browser subscribes to Web Push
// and asks for an alert at the timer's end; EventBridge Scheduler calls this Lambda back at that
// time with the subscription in the schedule's own payload, and the Lambda sends the push.
// Nothing is stored here: a schedule deletes itself after it fires.

export const MAX_MINUTES = 245;          // the app's timer limit (240) plus a little slack
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** Push services browsers use. Anything else is refused, so the Lambda never posts to arbitrary hosts. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^jmt\d{1,3}\.google\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/, /^[a-z0-9-]+\.push\.apple\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

export class ApiError extends Error {
  constructor(statusCode, message) { super(message); this.statusCode = statusCode; }
}
const bad = message => { throw new ApiError(400, message); };

export function subscription(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) bad('subscription is required');
  let url;
  try { url = new URL(value.endpoint); } catch { bad('subscription endpoint is invalid'); }
  if (url.protocol !== 'https:' || url.port || !PUSH_HOSTS.some(h => h.test(url.hostname)) || value.endpoint.length > 1000) bad('subscription endpoint is not a known push service');
  const keys = value.keys;
  const b64 = v => typeof v === 'string' && /^[A-Za-z0-9_-]{8,200}={0,2}$/.test(v);
  if (!keys || !b64(keys.p256dh) || !b64(keys.auth)) bad('subscription keys are invalid');
  return { endpoint: value.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

/** The alert text is built here from a short machine name, never sent as free text. */
export function machineName(value) {
  if (typeof value !== 'string') bad('machine is required');
  const v = value.replace(/[\u0000-\u001f\u007f<>]/g, '').trim();
  if (!v || v.length > 60) bad('machine must be 1 to 60 characters');
  return v;
}

export function timerRequest(body, now) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) bad('Body must be a JSON object');
  const unknown = Object.keys(body).find(k => !['subscription', 'endsAt', 'machine'].includes(k));
  if (unknown) bad('Unknown field: ' + unknown);
  if (!Number.isInteger(body.endsAt) || body.endsAt < now + 20e3 || body.endsAt > now + MAX_MINUTES * 60e3) bad('endsAt must be between now and 245 minutes from now');
  return { subscription: subscription(body.subscription), endsAt: body.endsAt, machine: machineName(body.machine) };
}

/** Scheduler's one-time expression, in UTC to the second: at(2026-12-03T21:15:00). */
export const atExpression = ms => `at(${new Date(Math.ceil(ms / 1000) * 1000).toISOString().slice(0, 19)})`;

/**
 * deps: deviceKey(device) → short stable hash; schedules: { put(name, at, payload), remove(name) };
 * allow(deviceKey) → false when this device made too many alerts today; send(subscription, payload);
 * publicKey() → VAPID public key; site: the app's URL for the notification click.
 */
export function createApp({ deviceKey, schedules, allow, send, publicKey, site, now = () => Date.now(), log = () => {} }) {
  const respond = (statusCode, body) => ({ statusCode, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body: body === null ? '' : JSON.stringify(body) });

  async function http(event) {
    if (event.routeKey === 'GET /push-config') return respond(200, { publicKey: await publicKey() });
    const device = Object.entries(event.headers || {}).find(([k]) => k.toLowerCase() === 'x-device-id')?.[1];
    if (!UUID.test(device || '')) return respond(400, { message: 'A valid device ID is required' });
    const id = event.pathParameters?.id;
    if (!UUID.test(id || '')) return respond(404, { message: 'Timer not found' });
    // The device's hash is part of the name, so one browser can never change another's alert.
    const name = `t-${await deviceKey(device)}-${id.toLowerCase()}`;
    if (event.routeKey === 'DELETE /timers/{id}') { await schedules.remove(name); return respond(204, null); }
    if (event.routeKey !== 'PUT /timers/{id}') return respond(404, { message: 'Not found' });
    if (typeof event.body !== 'string' || event.body.length > 4000) return respond(400, { message: 'Invalid request body' });
    let body;
    try { body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body); } catch { return respond(400, { message: 'Invalid JSON' }); }
    const t = timerRequest(body, now());
    if (!await allow(await deviceKey(device))) return respond(429, { message: 'Too many timer alerts today. Please try again tomorrow.' });
    await schedules.put(name, atExpression(t.endsAt), {
      kind: 'laundry-timer', subscription: t.subscription,
      notification: { title: 'Your laundry is done', body: `${t.machine}: your timer has finished. Check the machine.`, url: site, tag: 'timer-' + id.toLowerCase() },
    });
    return respond(200, { scheduled: true, endsAt: t.endsAt });
  }

  return async event => {
    try {
      // Called by EventBridge Scheduler (not reachable from the API): send the alert.
      if (event?.kind === 'laundry-timer') {
        try { await send(subscription(event.subscription), JSON.stringify(event.notification)); return { sent: true }; }
        catch (e) {
          // 404/410: the browser unsubscribed. Nothing to retry.
          log({ event: 'push_failed', status: e?.statusCode ?? null });
          return { sent: false };
        }
      }
      return await http(event);
    } catch (error) {
      if (error instanceof ApiError) return respond(error.statusCode, { message: error.message });
      log({ event: 'push_error', name: error?.name || 'Error' });
      return respond(503, { message: 'Timer alerts are unavailable right now. Keep this page open for the reminder.' });
    }
  };
}
