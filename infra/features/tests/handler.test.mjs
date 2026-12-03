// The Lambda handler end to end with the AWS SDK clients faked: the report query, the 24-hour
// cache in the rate-limit table, quota counting and "tips left today". No AWS calls are made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

process.env.AWS_REGION = 'us-east-2';
Object.assign(process.env, { MACHINES_TABLE: 'M', RATE_LIMIT_TABLE: 'L', REPORTS_TABLE: 'P', DEVICE_HASH_SECRET_ARN: 'arn:secret' });

const table = new Map(), sent = [];
let modelCalls = 0;
DynamoDBDocumentClient.prototype.send = async function (command) {
  const name = command.constructor.name, input = command.input; sent.push({ name, input });
  if (name === 'QueryCommand' && input.TableName === 'M') return { Items: [{ code: 'hs-13', type: 'dryer', machineId: 'hedrick-summit:hs-13' }] };
  if (name === 'QueryCommand' && input.TableName === 'P') return { Items: [{ outcome: 'worked_fine', setting: 'low_heat', createdAt: new Date().toISOString() }] };
  if (name === 'TransactWriteCommand') { for (const { Update: u } of input.TransactItems) { const k = u.Key.bucketKey; table.set(k, { count: (table.get(k)?.count || 0) + 1 }); } return {}; }
  if (name === 'GetCommand') return { Item: table.get(input.Key.bucketKey) };
  if (name === 'PutCommand') { table.set(input.Item.bucketKey, input.Item); return {}; }
  throw new Error('unexpected ' + name);
};
SecretsManagerClient.prototype.send = async () => ({ SecretString: 'test-secret' });
BedrockRuntimeClient.prototype.send = async command => {
  modelCalls++;
  assert.match(command.input.messages[0].content[0].text, /studentReportsOnThisMachine/);
  return { output: { message: { content: [{ text: JSON.stringify({ setting: 'low', why: 'Low heat suits the towels; students report it working here.', beforeYouStart: ['Shake out the towels.', 'Leave room to tumble.'], hangToDry: null, airDry: false }) }] } } };
};
const { handler } = await import('../src/handler.mjs');
const event = (text = '') => ({ rawPath: '/clothes-tips', headers: { 'x-device-id': '11111111-1111-4111-8111-111111111111' }, body: JSON.stringify({ machineId: 'hs-13', chips: ['Towels'], text, avoidShrinking: true }), requestContext: { http: { method: 'POST', sourceIp: '127.0.0.1' } } });

test('first question asks the model; the repeat comes from the cache; tips left counts down only for model calls', async () => {
  const first = JSON.parse((await handler(event())).body);
  assert.deepEqual([first.setting, first.worked, first.cached, first.remainingToday], ['low', 1, false, 9]);
  const reportQuery = sent.find(s => s.name === 'QueryCommand' && s.input.TableName === 'P');
  assert.match(reportQuery.input.KeyConditionExpression, /machineId = :m AND reportKey >= :since/);
  assert.doesNotMatch(reportQuery.input.ProjectionExpression, /deviceHash/);
  const cached = [...table.keys()].filter(k => k.startsWith('features:tips-cache:'));
  assert.equal(cached.length, 1); assert.ok(table.get(cached[0]).expiresAt > Date.now() / 1000);
  const second = JSON.parse((await handler(event())).body);
  assert.deepEqual([second.cached, second.remainingToday, modelCalls], [true, 9, 1]);
  const typed = JSON.parse((await handler(event('striped towels'))).body);
  assert.deepEqual([typed.cached, typed.remainingToday, modelCalls], [false, 8, 2]);
  assert.equal([...table.keys()].filter(k => k.startsWith('features:tips-cache:')).length, 1, 'typed questions are not stored');
});
