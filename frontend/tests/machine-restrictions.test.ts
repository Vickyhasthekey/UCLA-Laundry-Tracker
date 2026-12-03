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
 S.source='live';S.machines=[m];
 return {S,m};
}
describe('machine page restrictions with live data',()=>{
 it.each([false,true])('shows one care-label reminder instead of the old AI heading (special care=%s)',async(airDry)=>{
  const {m}=await setup();
  const {SuggestionDetails}=await import('../src/student/Tips');
  const html=renderToStaticMarkup(createElement(SuggestionDetails,{m,res:{ai:true,set:{heat:'cold',extra:0},why:airDry?'This wool needs hand care.':'Cold water suits this load.',faster:null,steps:['Separate the clothes.','Use suitable detergent.'],hang:airDry?'Reshape and lay flat.':null,airDry}}));
  expect(html.match(/Reminder: follow the clothing care label and machine instructions\./g)).toHaveLength(1);
  expect(html).not.toContain('Check the care label');expect(html).not.toContain('General guidance · follow the clothing care label');
  expect(html).not.toContain('Air dry these items');expect(html).toContain(airDry?'Skip this machine':'Cold wash');
  expect(html).toContain(airDry?'Special care · no machine timer':'Start 30-min timer · Cold');
  if(!airDry){expect(html).toContain('Cycle time on the washer');expect(html).toContain('Change the setting first');}
 });
 it('keeps AI accessible and explains a broken machine timer restriction',async()=>{
  const {m}=await setup();m.status='out';
  const {MachinePage}=await import('../src/student/MachinePage');
  const html=renderToStaticMarkup(createElement(MachinePage,{id:m.id}));
  expect(html).toContain('Clothes tips (AI)');expect(html).toContain('shared reports mark this machine as out of order.');
  expect(html).not.toContain('id="timer-duration"');
  expect(m.status).toBe('out');expect(fetchMock).not.toHaveBeenCalled();
 });
 it.each(['in_use','out_of_service'] as const)('keeps AI accessible and explains WASH %s restrictions',async(availability)=>{
  const {m}=await setup();m.availability=availability;
  const {MachinePage}=await import('../src/student/MachinePage');
  const html=renderToStaticMarkup(createElement(MachinePage,{id:m.id}));
  expect(html).toContain('Clothes tips (AI)');expect(html).toContain(availability==='in_use'?'WASH marks this machine as in use.':'WASH marks this machine as out of service.');
  expect(html).not.toContain('id="timer-duration"');
 });
 it('shows the latest backend condition after a refresh',async()=>{
  const {m}=await setup();
  fetchMock.mockResolvedValue(new Response(JSON.stringify({machine:{code:m.code,roomId:m.room,label:'Washer 12',type:'washer',status:'broken',reason:'Won’t start',lastReportAt:null},recentReports:[]})));
  const {refreshMachine}=await import('../src/lib/live');await refreshMachine(m.id);
  expect(m.status).toBe('out');
 });
 it('calls real AI for a live machine',async()=>{
  const {m}=await setup();
  fetchMock.mockResolvedValue(new Response(JSON.stringify({setting:'cold',extraMin:null,why:'Care labels first.',beforeYouStart:[],hangToDry:null,airDry:false})));
  const {tips}=await import('../src/lib/tips');expect((await tips(m,['Jeans'],'',true)).ai).toBe(true);
  expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.test/clothes-tips');
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).machineId).toBe('hs-12');
 });
});
