import { createHmac } from 'node:crypto';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import locations from '../wash-locations.json' with { type: 'json' };
import { createApp } from './app.mjs';
import { loadAvailability } from './wash.mjs';
import { prompt, validateTips } from './tips.mjs';
import { CACHE_SECONDS, EVIDENCE_DAYS, summarize } from './evidence.mjs';
const region = process.env.AWS_REGION;
if (region !== 'us-east-2') throw new Error('Features must run in the selected Region');
const db = DynamoDBDocumentClient.from(new DynamoDBClient({region,maxAttempts:2}));
const bedrock = new BedrockRuntimeClient({region,maxAttempts:1});
const secrets = new SecretsManagerClient({region,maxAttempts:2});
const table = process.env.RATE_LIMIT_TABLE;
let secretPromise;
async function secret() {
  if (!secretPromise) secretPromise = secrets.send(new GetSecretValueCommand({SecretId:process.env.DEVICE_HASH_SECRET_ARN})).then(r=>{if(!r.SecretString)throw Error('Missing secret');return r.SecretString;}).catch(e=>{secretPromise=undefined;throw e;});
  return secretPromise;
}
async function machine(code) {
  const result = await db.send(new QueryCommand({TableName:process.env.MACHINES_TABLE,IndexName:'ByCode',KeyConditionExpression:'code = :code',ExpressionAttributeValues:{':code':code},Limit:1}));
  return result.Items?.[0] || null;
}
async function buckets(device, ip) {
  const key = await secret(), now = Math.floor(Date.now()/1000), day = Math.floor(now/86400), minute=Math.floor(now/60);
  const hash = v=>createHmac('sha256',key).update(v).digest('hex');
  return { day, list: [[`device:${hash(device)}:minute:${minute}`,3],[`device:${hash(device)}:day:${day}`,10],[`ip:${hash(ip)}:day:${day}`,30],[`global:day:${day}`,100]] };
}
async function consume(device, ip) {
  const { day, list } = await buckets(device, ip);
  try {
    await db.send(new TransactWriteCommand({TransactItems:list.map(([bucket,limit])=>({Update:{TableName:table,Key:{bucketKey:'features:ai:'+bucket},UpdateExpression:'SET expiresAt = :ttl ADD #n :one',ConditionExpression:'attribute_not_exists(#n) OR #n < :limit',ExpressionAttributeNames:{'#n':'count'},ExpressionAttributeValues:{':ttl':(day+2)*86400,':one':1,':limit':limit}}}))}));
    return true;
  } catch(e) { if(e.name==='TransactionCanceledException' && e.CancellationReasons?.some(r=>r.Code==='ConditionalCheckFailed')) return false; throw e; }
}
/** AI tips this device can still get today: the smallest of its daily, network and app-wide limits. */
async function remaining(device, ip) {
  const { list } = await buckets(device, ip);
  const daily = list.slice(1);
  const counts = await Promise.all(daily.map(([bucket]) => db.send(new GetCommand({TableName:table,Key:{bucketKey:'features:ai:'+bucket},ConsistentRead:true})).then(r => Number(r.Item?.count || 0))));
  return Math.max(0, Math.min(...daily.map(([, limit], i) => limit - counts[i])));
}
/** This machine's reports from the last 30 days (key: machineId, reportKey starts with createdAt). */
/** Staff's archive window (admin Settings): reports older than this don't count. Read at most once a minute. */
let archive = { days: EVIDENCE_DAYS, at: 0 };
async function archiveDays() {
  if (Date.now() - archive.at < 60e3) return archive.days;
  try {
    const item = (await db.send(new GetCommand({TableName:table,Key:{bucketKey:'settings:staff'}}))).Item;
    const n = Number(item?.archiveDays);
    archive = { days: Number.isInteger(n) && n >= 1 && n <= 365 ? n : EVIDENCE_DAYS, at: Date.now() };
  } catch { archive = { ...archive, at: Date.now() }; }
  return archive.days;
}
async function evidence(m) {
  if (!process.env.REPORTS_TABLE || !m.machineId) return null;
  const days = await archiveDays();
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const items = []; let ExclusiveStartKey;
  do {
    const page = await db.send(new QueryCommand({TableName:process.env.REPORTS_TABLE,KeyConditionExpression:'machineId = :m AND reportKey >= :since',
      ExpressionAttributeValues:{':m':m.machineId,':since':since},ProjectionExpression:'outcome, setting, symptoms, symptom, createdAt, undoneAt',ExclusiveStartKey}));
    items.push(...(page.Items || [])); ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey && items.length < 2000);
  return summarize(m.type, items, Date.now(), days);
}
/** Answers to tag-only questions, kept 24 h in the rate-limit table (its TTL deletes them). */
const cache = {
  async get(key) { return (await db.send(new GetCommand({TableName:table,Key:{bucketKey:'features:tips-cache:'+key}}))).Item?.payload ?? null; },
  async put(key, tips) { const now=Math.floor(Date.now()/1000); await db.send(new PutCommand({TableName:table,Item:{bucketKey:'features:tips-cache:'+key,payload:tips,expiresAt:now+CACHE_SECONDS}})); },
};
async function generate(type,input,ev) {
  const p=prompt(type,input,ev);
  const result=await bedrock.send(new ConverseCommand({modelId:'amazon.nova-lite-v1:0',system:[{text:p.system}],messages:[{role:'user',content:[{text:p.user}]}],inferenceConfig:{maxTokens:650,temperature:0.2}}),{abortSignal:AbortSignal.timeout(14000)});
  const text=result.output?.message?.content?.map(c=>c.text || '').join('');
  return validateTips(text || '',type);
}
async function availability(roomId) {
  const config=locations[roomId];
  if (!config) return {state:'not_configured',source:'WASH Connect',fetchedAt:null,machines:{}};
  const now=Math.floor(Date.now()/1000), key={bucketKey:'features:wash:'+roomId};
  const cached=(await db.send(new GetCommand({TableName:table,Key:key,ConsistentRead:true}))).Item;
  if(cached?.payload && cached.refreshAfter > now) return cached.payload;
  try {
    await db.send(new UpdateCommand({TableName:table,Key:key,UpdateExpression:'SET lockUntil = :lock, expiresAt = :ttl',ConditionExpression:'attribute_not_exists(lockUntil) OR lockUntil < :now',ExpressionAttributeValues:{':lock':now+20,':ttl':now+3600,':now':now}}));
  } catch(e) { if(e.name==='ConditionalCheckFailedException')return {state:'refreshing',source:'WASH Connect',fetchedAt:null,machines:{}};throw e; }
  let payload;
  try { payload=await loadAvailability(config); }
  catch { payload={state:'unavailable',source:'WASH Connect',fetchedAt:null,machines:{}}; }
  await db.send(new PutCommand({TableName:table,Item:{...key,payload,refreshAfter:now+60,lockUntil:0,expiresAt:now+3600}}));
  return payload;
}
export const handler=createApp({machine,consume,generate,availability,evidence,cache,remaining});
