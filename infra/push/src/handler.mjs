// AWS wiring for the timer-alert Lambda (src/app.mjs).
import { createHmac } from 'node:crypto';
import { SchedulerClient, CreateScheduleCommand, UpdateScheduleCommand, DeleteScheduleCommand } from '@aws-sdk/client-scheduler';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import webpush from 'web-push';
import { createApp } from './app.mjs';

const region = process.env.AWS_REGION;
if (region !== 'us-east-2') throw new Error('Push must run in the selected Region');
const scheduler = new SchedulerClient({ region, maxAttempts: 2 });
const secrets = new SecretsManagerClient({ region, maxAttempts: 2 });
const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region, maxAttempts: 2 }));
const DAILY_LIMIT = 30, APP_DAILY_LIMIT = 3000;

const cached = {};
function secret(arn) {
  cached[arn] ||= secrets.send(new GetSecretValueCommand({ SecretId: arn })).then(r => {
    if (!r.SecretString) throw new Error('Missing secret'); return r.SecretString;
  }).catch(e => { delete cached[arn]; throw e; });
  return cached[arn];
}
async function vapid() {
  const v = JSON.parse(await secret(process.env.VAPID_SECRET_ARN));
  if (!v.publicKey || !v.privateKey) throw new Error('VAPID keys not set up');
  return v;
}
const deviceKey = async device => createHmac('sha256', await secret(process.env.DEVICE_HASH_SECRET_ARN)).update('push:' + device).digest('hex').slice(0, 16);

/** At most 30 alerts per device and 3000 for the app each day (rate-limit table, TTL cleans up). */
async function allow(key) {
  const day = Math.floor(Date.now() / 86400000), ttl = (day + 2) * 86400;
  try {
    for (const [bucket, limit] of [[`push:device:${key}:day:${day}`, DAILY_LIMIT], [`push:global:day:${day}`, APP_DAILY_LIMIT]]) {
      await db.send(new UpdateCommand({ TableName: process.env.RATE_LIMIT_TABLE, Key: { bucketKey: 'features:' + bucket },
        UpdateExpression: 'SET expiresAt = :ttl ADD #n :one', ConditionExpression: 'attribute_not_exists(#n) OR #n < :limit',
        ExpressionAttributeNames: { '#n': 'count' }, ExpressionAttributeValues: { ':ttl': ttl, ':one': 1, ':limit': limit } }));
    }
    return true;
  } catch (e) { if (e.name === 'ConditionalCheckFailedException') return false; throw e; }
}

let target = null; // this function's own ARN, learned from the first invocation
const schedules = {
  async put(name, at, payload) {
    const input = { Name: name, GroupName: process.env.SCHEDULE_GROUP, ScheduleExpression: at, ScheduleExpressionTimezone: 'UTC',
      FlexibleTimeWindow: { Mode: 'OFF' }, ActionAfterCompletion: 'DELETE',
      Target: { Arn: target, RoleArn: process.env.SCHEDULER_ROLE_ARN, Input: JSON.stringify(payload), RetryPolicy: { MaximumRetryAttempts: 2, MaximumEventAgeInSeconds: 300 } } };
    try { await scheduler.send(new CreateScheduleCommand(input)); }
    catch (e) { if (e.name !== 'ConflictException') throw e; await scheduler.send(new UpdateScheduleCommand(input)); }
  },
  async remove(name) {
    try { await scheduler.send(new DeleteScheduleCommand({ Name: name, GroupName: process.env.SCHEDULE_GROUP })); }
    catch (e) { if (e.name !== 'ResourceNotFoundException') throw e; }
  },
};

async function send(subscription, payload) {
  const v = await vapid();
  await webpush.sendNotification(subscription, payload, { TTL: 900, urgency: 'high',
    vapidDetails: { subject: process.env.SITE_URL, publicKey: v.publicKey, privateKey: v.privateKey } });
}

const app = createApp({ deviceKey, schedules, allow, send, publicKey: async () => (await vapid()).publicKey, site: process.env.SITE_URL,
  log: entry => console.log(JSON.stringify(entry)) });
export const handler = (event, context) => { target ||= context?.invokedFunctionArn ?? null; return app(event); };
