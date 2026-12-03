import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWash, lookupLocation, loadAvailability } from '../src/wash.mjs';
import { validateInput, validateTips } from '../src/tips.mjs';
import { createApp } from '../src/app.mjs';
const input={machineId:'rw15',chips:['Jeans'],text:'',avoidShrinking:true};
const answer={setting:'cold',why:'Read the care label first.',beforeYouStart:['Empty pockets.'],hangToDry:null,airDry:false};
const event=(body=input)=>({rawPath:'/clothes-tips',headers:{'x-device-id':'11111111-1111-4111-8111-111111111111'},body:JSON.stringify(body),requestContext:{http:{method:'POST',sourceIp:'127.0.0.1'}}});
test('WASH normalization deduplicates and removes personal information',()=>{
 const m={bt_name:'bt1',machine_number:'001',type:'washer',status:'in_use',last_user:'private',time_remaining:'99'};
 assert.deepEqual(normalizeWash({data:{'1':{machines:[m]},'2':{machines:[m,{...m,bt_name:'bt2',status:'surprise'}]}}}),[{btName:'bt1',number:'001',type:'washer',status:'in_use'},{btName:'bt2',number:'001',type:'washer',status:'unknown'}]);
 assert.throws(()=>normalizeWash({data:null}));
});
test('site lookup trims location code and sends only the public header',async()=>{
 const r=await lookupLocation('W001274',async(url,options)=>{assert.equal(url.searchParams.get('srcode'),'W001274');assert.deepEqual(options.headers,{provider:'kiosoft'});return new Response(JSON.stringify({location:{uln:' CA123 ',location_name:'Test'}}));});
 assert.equal(r.uln,'CA123');
 await assert.rejects(()=>lookupLocation('../bad'));
});
test('WASH maps only explicitly matched machines and does not invent availability',async()=>{
 const fetcher=async url=>new Response(JSON.stringify(url.pathname.endsWith('/locations')?{location:{uln:'CA123'}}:{data:{'1':{machines:[{bt_name:'bt1',type:'washer',machine_number:'001',status:'available'}]}}}));
 const result=await loadAvailability({siteCode:'W001274',machines:{rw15:{btName:'bt1',type:'washer'},rd15:{btName:'bt1',type:'dryer'},rw16:{btName:'missing',type:'washer'}}},fetcher);
 assert.deepEqual(result.machines,{rw15:'available',rd15:'unknown',rw16:'unknown'});
});
test('WASH failures do not become free machines',async()=>{
 await assert.rejects(()=>lookupLocation('W001274',async()=>new Response('',{status:503})));
 await assert.rejects(()=>lookupLocation('W001274',async()=>new Response(JSON.stringify({status:401}))));
});
test('clothes input rejects oversized and empty requests before inference',()=>{
 assert.deepEqual(validateInput(input),input);
 for(const bad of [{...input,text:'x'.repeat(301)},{...input,chips:[]},{...input,unknown:1},{...input,avoidShrinking:'true'}])assert.throws(()=>validateInput(bad));
});
test('AI output is validated and has no invented student evidence',()=>{
 assert.equal(validateTips(JSON.stringify(answer),'washer').source,'amazon-bedrock');
 assert.equal(validateTips(JSON.stringify(answer),'washer').loads,0);
 assert.equal(validateTips(JSON.stringify({...answer,hangToDry:'null'}),'washer').hangToDry,null);
 for(const bad of [{...answer,setting:'boiling'},{...answer,beforeYouStart:[{}]},{...answer,airDry:'false'}])assert.throws(()=>validateTips(JSON.stringify(bad),'washer'));
 assert.throws(()=>validateTips('not json','washer'));
});
test('no-machine dryer advice cannot include a heat setting',()=>{
 for(const setting of ['low','medium','high'])assert.throws(()=>validateTips(JSON.stringify({...answer,setting,airDry:true}),'dryer'));
 assert.equal(validateTips(JSON.stringify({...answer,setting:'none',airDry:true,hangToDry:'Reshape wool and lay flat to dry.'}),'dryer').airDry,true);
 assert.equal(validateTips(JSON.stringify({...answer,setting:'delicate',airDry:false,hangToDry:'Lay flat after washing.'}),'washer').airDry,false);
});
const app=(overrides={})=>createApp({machine:async()=>({type:'washer'}),consume:async()=>true,generate:async()=>answer,availability:async()=>({state:'not_configured',machines:{}}),...overrides});
test('API requires device identity, validates JSON and recognizes machines',async()=>{
 const e=event();e.headers={};assert.equal((await app()(e)).statusCode,400);
 const e2=event();e2.body='{';assert.equal((await app()(e2)).statusCode,400);
 assert.equal((await app()(event({...input,text:'x'.repeat(400)}))).statusCode,400);
 assert.equal((await app({machine:async()=>null})(event())).statusCode,404);
});
test('AI limits stop requests before model calls',async()=>{
 let calls=0;
 assert.equal((await app({consume:async()=>false,generate:async()=>{calls++;}})(event())).statusCode,429);
 assert.equal(calls,0);
});
test('AI errors are explicit instead of silently substituting tips',async()=>{
 assert.equal((await app({generate:async()=>{throw Error('offline');}})(event())).statusCode,503);
 assert.equal((await app()(event())).statusCode,200);
});
test('unconfigured WASH room remains unknown',async()=>{
 const result=await app()({pathParameters:{roomId:'r-demo'},requestContext:{http:{method:'GET'}}});
 assert.deepEqual(JSON.parse(result.body),{state:'not_configured',machines:{}});
});
