import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import webpush from 'web-push';
import { atExpression, createApp, subscription } from '../src/app.mjs';

const NOW = Date.parse('2026-12-03T20:00:00Z');
const DEVICE = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222';
const TIMER = '33333333-3333-4333-8333-333333333333';
const b64 = buf => buf.toString('base64url');
function browserSubscription(endpoint = 'https://fcm.googleapis.com/fcm/send/abc123') {
  const ecdh = createECDH('prime256v1'); ecdh.generateKeys();
  return { endpoint, expirationTime: null, keys: { p256dh: b64(ecdh.getPublicKey()), auth: b64(randomBytes(16)) } };
}
function harness(over = {}) {
  const made = new Map(), sent = [], logs = [];
  const app = createApp({
    deviceKey: async d => d.slice(0, 8), now: () => NOW, site: 'https://d1.cloudfront.net', log: e => logs.push(e),
    schedules: { put: async (name, at, payload) => made.set(name, { at, payload }), remove: async name => made.delete(name) },
    allow: async () => true, send: async (s, p) => sent.push({ s, p: JSON.parse(p) }), publicKey: async () => 'PUBLIC',
    ...over,
  });
  const call = (routeKey, { id = TIMER, device = DEVICE, body } = {}) => app({ routeKey, pathParameters: { id }, headers: { 'X-Device-Id': device },
    body: body === undefined ? undefined : JSON.stringify(body), requestContext: { http: { method: routeKey.split(' ')[0] } } });
  return { app, call, made, sent, logs };
}
const good = { subscription: browserSubscription(), endsAt: NOW + 35 * 60e3, machine: 'Dryer 13 · Hedrick Summit' };

test('only known push services and real keys are accepted', () => {
  for (const endpoint of ['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/QK', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-by3p.notify.windows.com/w/?token=x', 'https://jmt17.google.com/fcm/send/x'])
    assert.equal(subscription(browserSubscription(endpoint)).endpoint, endpoint);
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://169.254.169.254/latest', 'https://evil.example.com/push', 'https://fcm.googleapis.com:8443/x', 'https://fcm.googleapis.com.evil.com/x', 'https://evil.google.com/x', 'https://jmt17.google.com.evil.com/x'])
    assert.throws(() => subscription(browserSubscription(endpoint)), /push service/);
  assert.throws(() => subscription({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'a b', auth: 'x' } }), /keys/);
});

test('a timer alert is scheduled at the end time with a message built on the server', async () => {
  const { call, made } = harness();
  const res = await call('PUT /timers/{id}', { body: good });
  assert.equal(res.statusCode, 200);
  const [[name, s]] = [...made];
  assert.equal(name, `t-11111111-${TIMER}`);
  assert.equal(s.at, 'at(2026-12-03T20:35:00)');
  assert.deepEqual(s.payload.notification, { title: 'Your laundry is done', body: 'Dryer 13 · Hedrick Summit: your timer has finished. Check the machine.', url: 'https://d1.cloudfront.net', tag: 'timer-' + TIMER });
  assert.equal(atExpression(NOW + 1500), 'at(2026-12-03T20:00:02)');
});

test('bad requests are refused before anything is scheduled', async () => {
  const { call, made } = harness();
  const cases = [
    [{ ...good, endsAt: NOW - 1 }, /endsAt/], [{ ...good, endsAt: NOW + 300 * 60e3 }, /endsAt/], [{ ...good, endsAt: 1.5 }, /endsAt/],
    [{ ...good, machine: 'x'.repeat(61) }, /machine/], [{ ...good, extra: 1 }, /Unknown field/],
  ];
  for (const [body, msg] of cases) { const r = await call('PUT /timers/{id}', { body }); assert.equal(r.statusCode, 400); assert.match(JSON.parse(r.body).message, msg); }
  assert.equal((await call('PUT /timers/{id}', { body: good, device: 'nope' })).statusCode, 400);
  assert.equal((await call('PUT /timers/{id}', { body: good, id: 'not-a-uuid' })).statusCode, 404);
  assert.equal(made.size, 0);
  assert.match(JSON.parse((await call('PUT /timers/{id}', { body: { ...good, machine: '<b>Dryer</b>' } })).body).scheduled ? 'ok' : 'x', /ok/);
});

test('another device cannot cancel or replace your alert; re-sending updates it', async () => {
  const { call, made } = harness();
  await call('PUT /timers/{id}', { body: good });
  await call('DELETE /timers/{id}', { device: OTHER });
  assert.equal(made.size, 1, 'other device deletes a different name');
  await call('PUT /timers/{id}', { body: { ...good, endsAt: NOW + 44 * 60e3 } });
  assert.equal(made.size, 1); assert.equal([...made.values()][0].at, 'at(2026-12-03T20:44:00)');
  assert.equal((await call('DELETE /timers/{id}')).statusCode, 204); assert.equal(made.size, 0);
});

test('daily limits, config, and sending', async () => {
  const limited = harness({ allow: async () => false });
  assert.equal((await limited.call('PUT /timers/{id}', { body: good })).statusCode, 429);
  assert.equal(limited.made.size, 0);
  const { app, sent, logs } = harness();
  assert.deepEqual(JSON.parse((await app({ routeKey: 'GET /push-config' })).body), { publicKey: 'PUBLIC' });
  assert.deepEqual(await app({ kind: 'laundry-timer', subscription: good.subscription, notification: { title: 'T', body: 'B', url: 'u', tag: 't' } }), { sent: true });
  assert.equal(sent[0].p.title, 'T');
  const gone = harness({ send: async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); } });
  assert.deepEqual(await gone.app({ kind: 'laundry-timer', subscription: good.subscription, notification: {} }), { sent: false });
  assert.deepEqual(gone.logs, [{ event: 'push_failed', status: 410 }]);
  assert.equal(logs.length, 0);
  const down = harness({ schedules: { put: async () => { throw new Error('scheduler down'); }, remove: async () => {} } });
  const r = await down.call('PUT /timers/{id}', { body: good });
  assert.equal(r.statusCode, 503); assert.doesNotMatch(r.body, /scheduler down/);
});

test('web-push can build an encrypted request for a browser subscription with our VAPID keys', () => {
  const keys = webpush.generateVAPIDKeys();
  const req = webpush.generateRequestDetails(browserSubscription(), JSON.stringify({ title: 'Your laundry is done' }), {
    TTL: 900, vapidDetails: { subject: 'https://d1.cloudfront.net', publicKey: keys.publicKey, privateKey: keys.privateKey } });
  assert.equal(req.method, 'POST'); assert.equal(req.headers['Content-Encoding'], 'aes128gcm');
  assert.match(req.headers.Authorization, /^vapid t=.+, k=/);
  assert.ok(req.body.length > 30);
});
