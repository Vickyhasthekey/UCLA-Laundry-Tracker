import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Machine } from '../src/types';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const fetchMock=vi.fn();
beforeEach(()=>{
 vi.resetModules();vi.stubEnv('VITE_API_BASE_URL','https://api.example.test');
 vi.stubGlobal('localStorage',{getItem:()=>null,setItem:vi.fn()});vi.stubGlobal('fetch',fetchMock);fetchMock.mockReset();
});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
async function setup(number=12) {
 const {S}=await import('../src/store');
 const m:Machine={...S.machines[0],id:`hs-${number}`,code:`hs-${number}`,num:number,room:'hedrick-summit',live:true,status:'unknown',kind:number%2===0?'washer':'dryer',reports:[]};
 S.source='live';S.demoNotice=false;S.machines=[m];
 return {S,m};
}
describe('demo inventory presentation',()=>{
 it.each([false,true])('keeps AI accessible and explains a broken machine timer restriction (demo=%s)',async(demo)=>{
  const {S,m}=await setup();S.demoNotice=demo;m.status='out';
  const {MachinePage}=await import('../src/student/MachinePage');
  const html=renderToStaticMarkup(createElement(MachinePage,{id:m.id}));
  expect(html).toContain('Clothes tips (AI)');expect(html).toContain('shared reports mark this machine as out of order.');
  expect(html).not.toContain('id="timer-duration"');
  expect(html.includes('Demo colors do not change its shared status.')).toBe(demo);
  expect(m.status).toBe('out');expect(fetchMock).not.toHaveBeenCalled();
 });
 it.each(['in_use','out_of_service'] as const)('keeps AI accessible and explains WASH %s restrictions in demo mode',async(availability)=>{
  const {S,m}=await setup();S.demoNotice=true;m.availability=availability;
  const {MachinePage}=await import('../src/student/MachinePage');
  const html=renderToStaticMarkup(createElement(MachinePage,{id:m.id}));
  expect(html).toContain('Clothes tips (AI)');expect(html).toContain(availability==='in_use'?'WASH marks this machine as in use.':'WASH marks this machine as out of service.');
  expect(html).not.toContain('id="timer-duration"');
 });
 it('uses the original colored states while preserving API IDs and live features',async()=>{
  const {S,m}=await setup();const {inventoryView}=await import('../src/lib/demo-inventory');
  expect(inventoryView(m)).toBe(m);S.demoNotice=true;
  expect(inventoryView(m)).toMatchObject({status:'free',demoInventory:true,id:'hs-12',live:true});
  expect(m.status).toBe('unknown');
  expect(inventoryView({...m,num:7} as Machine).status).toBe('out');
  expect(inventoryView({...m,num:15} as Machine).status).toBe('caution');
  expect(inventoryView({...m,num:3} as Machine).status).toBe('inuse');
  expect(fetchMock).not.toHaveBeenCalled();
 });
 it('never applies the Hedrick preview to other rooms',async()=>{
  const {S,m}=await setup();S.demoNotice=true;const {inventoryView}=await import('../src/lib/demo-inventory');
  const other={...m,room:'r-demo'};expect(inventoryView(other)).toBe(other);
 });
 it('turns off to show the latest backend condition, including refreshes during demo mode',async()=>{
  const {S,m}=await setup();S.demoNotice=true;
  fetchMock.mockResolvedValue(new Response(JSON.stringify({machine:{code:m.code,roomId:m.room,label:'Washer 12',type:'washer',status:'broken',reason:'Won’t start',lastReportAt:null},recentReports:[]})));
  const {refreshMachine}=await import('../src/lib/live');await refreshMachine(m.id);
  const {inventoryView}=await import('../src/lib/demo-inventory');expect(m.status).toBe('out');expect(inventoryView(m).status).toBe('free');
  S.demoNotice=false;expect(inventoryView(m).status).toBe('out');
 });
 it('continues to call real AI for the same machine in demo mode',async()=>{
  const {S,m}=await setup();S.demoNotice=true;const {inventoryView}=await import('../src/lib/demo-inventory');
  fetchMock.mockResolvedValue(new Response(JSON.stringify({setting:'cold',extraMin:null,why:'Care labels first.',beforeYouStart:[],hangToDry:null,airDry:false})));
  const {tips}=await import('../src/lib/tips');expect((await tips(inventoryView(m),['Jeans'],'',true)).ai).toBe(true);
  expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.test/clothes-tips');
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).machineId).toBe('hs-12');
 });
});
