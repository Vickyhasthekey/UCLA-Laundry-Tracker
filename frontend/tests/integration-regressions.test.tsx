import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Machine } from '../src/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const fetchMock = vi.fn();
let saved: Map<string,string>;
beforeEach(() => {
 vi.resetModules(); vi.useFakeTimers(); vi.stubEnv('VITE_API_BASE_URL','https://api.example.test');
 saved = new Map(); vi.stubGlobal('localStorage',{getItem:(key:string)=>saved.get(key)||null,setItem:(key:string,value:string)=>saved.set(key,value)});
 vi.stubGlobal('fetch',fetchMock); fetchMock.mockReset();
});
afterEach(()=>{vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();});
const machine = {code:'rw15',roomId:'r-demo',label:'Washer 15',type:'washer',status:'works',reason:'Reported working',lastReportAt:null};
const success = {id:'success',machineCode:'rw15',outcome:'worked_fine',setting:'cold',createdAt:new Date().toISOString()};
const problem = {id:'problem',machineCode:'rw15',outcome:'problem',symptom:'wont_start',symptoms:['wont_start','wont_drain'],createdAt:new Date().toISOString()};
async function setup(live=true) {
 const {S}=await import('../src/store');
 const m: Machine={...S.machines[0],id:'rw15',code:'rw15',room:'r-demo',kind:'washer' as const,status:'caution' as const,live,mine:null,reports:[]};
 S.machines=[m];S.loads=[];S.source='live';S.liveRooms=[{id:'r-demo',name:'Demo Hall',slug:'r-demo',live:true}];
 return {S,m,A:await import('../src/lib/actions')};
}
describe('reviewed frontend regressions stay fixed',()=>{
 it('Same on a successful report cannot submit a false problem',async()=>{
  const {m,A}=await setup(); await A.sameHere(m,{id:'success',kind:'worked',text:'Worked · Cold',at:Date.now(),same:0,mine:false});
  expect(fetchMock).not.toHaveBeenCalled();
  const {MachinePage}=await import('../src/student/MachinePage');
  m.reports=[{id:'success',kind:'worked',text:'Worked · Cold',at:Date.now(),same:0,mine:false}];
  expect(renderToStaticMarkup(createElement(MachinePage,{id:m.id}))).not.toContain('Same here:');
 });
 it('reported working never becomes free without availability evidence',async()=>{
  const {S}=await setup();
  fetchMock.mockImplementation((url:string)=>Promise.resolve(new Response(JSON.stringify(url.endsWith('/machines')?{machines:[machine]}:{rooms:[{roomId:'r-demo',hall:'Demo',name:'Room'}]}))));
  const {syncLive}=await import('../src/lib/live');await syncLive();
  const {counts,tileLabel}=await import('../src/lib/machines');
  expect(S.machines.find(m=>m.id==='rw15')?.status).toBe('working');
  expect(counts('r-demo','washer').free).toBe(0);expect(tileLabel(S.machines[0])).toBe('Reported working');
 });
 it.each([true,false])('timer cancellation and completion preserve caution (live=%s)',async(live)=>{
  const {S,m,A}=await setup(live);await A.startLoad(m,{heat:'cold',extra:0},10);A.cancelLoad(S.loads[0]);expect(m.status).toBe('caution');
  await A.startLoad(m,{heat:'cold',extra:0},10);A.finishLoad(S.loads[0]);expect(m.status).toBe('caution');expect(fetchMock).not.toHaveBeenCalled();
 });
 it('success-only evidence cannot fabricate setting success rates',async()=>{
  fetchMock.mockResolvedValue(new Response(JSON.stringify({machine,recentReports:[success,problem]})));
  const {reportingAdapter}=await import('../src/lib/reporting-adapter');const detail=await reportingAdapter.machine('rw15');
  expect(detail.settings).toEqual([]);expect(detail.samples).toBe(0);expect(detail.recentReports[1].description).toBe('Won’t start · Won’t drain');
 });
 it('report ownership and the Undo action survive a fresh module load',async()=>{
  fetchMock.mockResolvedValue(new Response(JSON.stringify({report:problem,machine}),{status:201}));
  const first=await import('../src/lib/reporting-adapter');await first.reportingAdapter.submit('rw15','washer','problem',['wont_start','wont_drain']);
  vi.resetModules();const next=await import('../src/lib/reporting-adapter');expect(next.isOwnReport('problem')).toBe(true);
  const {m}=await setup();m.reports=[{id:'problem',kind:'problem',text:'Won’t start · Won’t drain',at:Date.now(),same:0,mine:next.isOwnReport('problem')}];
  const {MachinePage}=await import('../src/student/MachinePage');expect(renderToStaticMarkup(createElement(MachinePage,{id:m.id}))).toContain('Undo report');
 });
 it('the live reporting form retains multiple issue choices and both outcomes',async()=>{
  const {m}=await setup();const {ReportForm}=await import('../src/student/ReportForm');const html=renderToStaticMarkup(createElement(ReportForm,{id:m.id}));
  expect(html).toContain('role="checkbox"');expect(html).toContain('Had a problem');expect(html).toContain('Worked fine');expect(html).not.toContain('role="radio"');
 });
});
describe('selective teammate contributions',()=>{
 it('map demo IDs are separate and its reports never hit the API',async()=>{
  const {S,A}=await setup();const {mapDemo,MAP_DEMO_ID}=await import('../src/lib/map-demo');const demo=mapDemo();
  S.machines.push(...demo.machines);S.liveRooms.push(demo.room);const m=demo.machines.find(m=>m.kind==='washer')!;
  expect(demo.room.demo).toBe(true);expect(demo.room.id).toBe(MAP_DEMO_ID);expect(demo.machines.every(m=>!m.live&&m.id.startsWith('map-demo-'))).toBe(true);
  expect(A.submitDemo(m,'problem',['wont_start','wont_drain'])).toBe(null);const id=m.reports[0].id;
  expect(m.reports[0].text).toBe('Won’t start · Won’t drain');A.undoDemo(m,id);expect(m.reports.some(r=>r.id===id)).toBe(false);expect(fetchMock).not.toHaveBeenCalled();
 });
 it('does not offer real repair submission for the reporting demo inventory',async()=>{
  const {m}=await setup();const {UI}=await import('../src/store');UI.sheet={type:'info',topic:'wash',id:m.id};
  const {SheetHost}=await import('../src/student/Overlays');const html=renderToStaticMarkup(createElement(SheetHost));
  expect(html).toContain('sample machine in demo inventory');expect(html).not.toContain('Copy and open');
 });
 it('opens the repair form before waiting for clipboard permission, without sending anything',async()=>{
  const calls:string[]=[];let resolve!:(value:void)=>void;
  const popup={opener:{}};const open=vi.fn(()=>{calls.push('open');return popup;});
  vi.stubGlobal('window',{open});vi.stubGlobal('navigator',{clipboard:{writeText:()=>{calls.push('copy');return new Promise<void>(done=>{resolve=done;});}}});
  const {openWash,WASH_FORM}=await import('../src/lib/wash');const pending=openWash('Verified details');
  expect(calls).toEqual(['open','copy']);expect(open).toHaveBeenCalledWith(WASH_FORM,'_blank');expect(popup.opener).toBe(null);
  resolve();expect(await pending).toEqual({copied:true,opened:true});expect(fetchMock).not.toHaveBeenCalled();
 });
 it('retains manual-copy fallback when the clipboard is unavailable',async()=>{
  vi.stubGlobal('window',{open:()=>({opener:null})});vi.stubGlobal('navigator',{clipboard:{writeText:()=>Promise.reject(Error('denied'))}});
  const {openWash}=await import('../src/lib/wash');expect(await openWash('Details')).toEqual({copied:false,opened:true});
 });
});
