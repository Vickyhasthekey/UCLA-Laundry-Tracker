import { createHmac } from 'node:crypto';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import locations from '../wash-locations.json';
import { createApp } from './app.mjs';
import { loadAvailability } from './wash.mjs';
import { prompt, validateTips } from './tips.mjs';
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
async function consume(device, ip) {
  const key = await secret(), now = Math.floor(Date.now()/1000), day = Math.floor(now/86400), minute=Math.floor(now/60);
  const hash = v=>createHmac('sha256',key).update(v).digest('hex');
  const buckets = [[`device:${hash(device)}:minute:${minute}`,3],[`device:${hash(device)}:day:${day}`,10],[`ip:${hash(ip)}:day:${day}`,30],[`global:day:${day}`,100]];
  try {
    await db.send(new TransactWriteCommand({TransactItems:buckets.map(([bucket,limit])=>({Update:{TableName:table,Key:{bucketKey:'features:ai:'+bucket},UpdateExpression:'SET expiresAt = :ttl ADD #n :one',ConditionExpression:'attribute_not_exists(#n) OR #n < :limit',ExpressionAttributeNames:{'#n':'count'},ExpressionAttributeValues:{':ttl':(day+2)*86400,':one':1,':limit':limit}}}))}));
    return true;
  } catch(e) { if(e.name==='TransactionCanceledException' && e.CancellationReasons?.some(r=>r.Code==='ConditionalCheckFailed')) return false; throw e; }
}
async function generate(type,input) {
  const p=prompt(type,input);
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
export const handler=createApp({machine,consume,generate,availability});
