import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Machine } from '../src/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const fetchMock = vi.fn();
let saved: Map<string,string>;
beforeEach(() => {
 vi.resetModules(); vi.useFakeTimers(); vi.stubEnv('VITE_API_BASE_URL','https://api.example.test');
 saved = new Map(); vi.stubGlobal('localStorage',{getItem:(key:string)=>saved.get(key)||null,setItem:(key:string,value:string)=>saved.set(key,value),removeItem:(key:string)=>saved.delete(key)});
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
 it('reset removes personal timers and machine references immediately while preserving shared health',async()=>{
  const {m,A}=await setup();await A.startLoad(m,{heat:'cold',extra:0},10);
  const store=await import('../src/store');store.resetAll();
  expect(store.S.loads).toHaveLength(0);
  expect(store.S.machines[0]).toMatchObject({id:m.id,status:'caution',mine:null,startedAt:null,endsAt:null});
  const {canStart}=await import('../src/lib/machines');expect(canStart(store.S.machines[0])).toBe(true);
  const persisted=JSON.parse(saved.get('laundry-tracker-v5')!);
  expect(persisted.loads).toHaveLength(0);expect(persisted.machines[0].mine).toBe(null);
  expect(fetchMock).not.toHaveBeenCalled();
 });
 it('clears a failed refresh message after a successful room retry',async()=>{
  await setup();const {UI}=await import('../src/store');UI.live={state:'ok'};
  const {api,ApiError}=await import('../src/lib/api');
  const roomCall=vi.spyOn(api,'room').mockRejectedValueOnce(new ApiError(503,'Please retry.')).mockResolvedValue({machines:[]} as Awaited<ReturnType<typeof api.room>>);
  fetchMock.mockImplementation(()=>Promise.resolve(new Response(JSON.stringify({state:'not_configured',machines:{},fetchedAt:null}))));
  const {refreshRoom}=await import('../src/lib/live');await refreshRoom('r-demo');expect(UI.live.error).toContain('Please retry.');
  await refreshRoom('r-demo');expect(UI.live.error).toBeUndefined();expect(UI.live.state).toBe('ok');roomCall.mockRestore();
 });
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
  // Only "worked fine" counts: problem reports name no setting, so no failure count (or rate) is invented.
  expect(detail.settings.every(s=>s.worked===s.loads)).toBe(true);expect(detail.samples).toBe(0);expect(detail.recentReports[1].description).toBe('Won’t start · Won’t drain');
 });
 it('Best setting shows how many students said each setting worked, from the reports the API returns',async()=>{
  const dry=(setting:string,i:number)=>({id:'w'+i,machineCode:'rw15',outcome:'worked_fine',setting,createdAt:new Date().toISOString()});
  fetchMock.mockResolvedValue(new Response(JSON.stringify({machine,recentReports:[success,dry('cold',2),dry('warm',3),problem]})));
  const {reportingAdapter}=await import('../src/lib/reporting-adapter');const detail=await reportingAdapter.machine('rw15');
  expect(detail.settings).toEqual(expect.arrayContaining([{setting:'cold',worked:2,loads:2,extraMin:null},{setting:'warm',worked:1,loads:1,extraMin:null}]));
  const {m}=await setup();const {SettingCard}=await import('../src/components/MachineInfo');
  m.live=true;m.kind='washer';m.reports=[{id:'a',kind:'worked',text:'x',at:0,same:0,mine:false},{id:'b',kind:'worked',text:'x',at:0,same:0,mine:false},{id:'c',kind:'problem',text:'x',at:0,same:0,mine:false}];
  m.rows=(['warm','cold','hot','delicate'] as const).map(heat=>({heat,extra:0,n:heat==='cold'?2:0,d:heat==='cold'?2:0}));
  const html=renderToStaticMarkup(createElement(SettingCard,{m}));
  expect(html).toContain('Times students said it worked fine');expect(html).toContain('3 reports');expect(html).toMatch(/>Cold<\/h3>/);expect(html).not.toContain('2/2');expect(html).toContain('Best');
  m.rows=m.rows.map(r=>({...r,n:0,d:0}));
  const none=renderToStaticMarkup(createElement(SettingCard,{m}));expect(none).toContain('Not enough reports');expect(none).toContain('No one has said a setting worked');expect(none).not.toContain('>Best<');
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
 it('builds the Hedrick map, positions and staff status from the layout API',async()=>{
  const {S}=await setup();
  const machines=Array.from({length:44},(_,i)=>{const n=i+1;return {...machine,roomId:'hedrick-summit',code:`hs-${n}`,label:`${n<=40 && n%2===0 ? 'Washer' : 'Dryer'} ${n}`,type:n<=40 && n%2===0 ? 'washer' : 'dryer',status:'unknown'};});
  const plan={width:330,height:360,labels:[{text:'Folding',x:22,y:6,w:80}],aisles:[{text:'Aisle 1',x:61,y:46}],outlines:[],door:{x:8,y:314}};
  const layout={roomId:'hedrick-summit',verified:false,floorPlan:plan,machines:machines.map((m,i)=>({code:m.code,number:i+1,type:m.type,label:m.label,location:'Aisle 1 · left wall',stack:`Stack ${i+1}`,spot:{x:8,y:58+i},washId:i===12?'IKW644':null,
    staffStatus:i===6?'out_of_order':null,staffNote:i===6?'Technician coming Thursday':null,verified:i===12}))};
  layout.machines[12]={...layout.machines[12],type:'washer',label:'Washer 13'}; // staff corrected it
  fetchMock.mockImplementation((url:string)=>Promise.resolve(new Response(JSON.stringify(
    url.endsWith('/hedrick-summit/layout') ? layout : url.endsWith('/r-demo/layout') ? {roomId:'r-demo',verified:false,floorPlan:null,machines:[]}
    : url.endsWith('/machines') ? {machines:url.includes('/r-demo/') ? [] : machines} : url.endsWith('/rooms') ? {rooms:[{roomId:'r-demo',hall:'Demo Hall',name:'Laundry Room'},{roomId:'hedrick-summit',hall:'Hedrick Summit',name:'Laundry Room'}]} : {machine:machines[11],recentReports:[]}))));
  const {syncLive}=await import('../src/lib/live');await syncLive();
  expect(S.liveRooms.map(r=>r.id)).toEqual(['hedrick-summit','r-demo']);
  expect(S.liveRooms[0]).toMatchObject({hasMap:true,verified:false});expect(S.liveRooms[0].plan).toEqual(plan);expect(S.liveRooms[1].hasMap).toBe(false);
  expect(S.viewRoom).toBe('hedrick-summit');expect(S.machines).toHaveLength(44);
  const m13=S.machines.find(m=>m.id==='hs-13')!;expect(m13).toMatchObject({kind:'washer',num:13,washId:'IKW644',verified:true,loc:'Aisle 1 · left wall',spot:{x:8,y:70}});
  const m7=S.machines.find(m=>m.id==='hs-7')!;expect(m7.status).toBe('out');expect(m7.note).toBe('Technician coming Thursday');
  const {refreshMachine}=await import('../src/lib/live');await refreshMachine('hs-7');
  expect(S.machines.find(m=>m.id==='hs-7')!.status).toBe('out'); // staff status survives a report refresh
  const {planFor}=await import('../src/lib/floorplan');expect(planFor('hedrick-summit')!.spot(m13)).toEqual({x:8,y:70});expect(planFor('r-demo')).toBe(null);
 });
 it('keeps Demo Hall (r-demo) as the home room and room link after a sync',async()=>{
  const {S}=await setup();const {UI}=await import('../src/store');S.home='r-demo';S.viewRoom='r-demo';UI.web.room='r-demo';
  fetchMock.mockImplementation((url:string)=>Promise.resolve(new Response(JSON.stringify(url.endsWith('/machines')?{machines:[machine]}:url.endsWith('/layout')?{roomId:'x',verified:false,floorPlan:null,machines:[]}:{rooms:[{roomId:'r-demo',hall:'Demo Hall',name:'Laundry Room'},{roomId:'hedrick-summit',hall:'Hedrick Summit',name:'Laundry Room'}]}))));
  const {syncLive}=await import('../src/lib/live');await syncLive();
  expect(S.home).toBe('r-demo');expect(S.viewRoom).toBe('r-demo');expect(UI.web.room).toBe('r-demo');
 });
 it('keeps old map links working',async()=>{
  const {canonicalCode,canonicalRoom}=await import('../src/lib/hedrick-layout');
  expect(canonicalCode('map-demo-hs-12')).toBe('hs-12');expect(canonicalRoom('map-demo-hedrick-summit')).toBe('hedrick-summit');expect(canonicalRoom('r-demo')).toBe('r-demo');
 });
 it('offers the WASH repair form only for machines staff have verified',async()=>{
  const {m}=await setup();const {UI}=await import('../src/store');UI.sheet={type:'info',topic:'wash',id:m.id};
  const {SheetHost}=await import('../src/student/Overlays');
  let html=renderToStaticMarkup(createElement(SheetHost));
  expect(html).toContain('hasn’t been checked in the room yet');expect(html).not.toContain('Copy and open');
  Object.assign(m,{verified:true,washId:'IKW644'});html=renderToStaticMarkup(createElement(SheetHost));
  expect(html).toContain('Copy and open');expect(html).toContain('IKW644');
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

describe('Best setting card (sample data)',()=>{
 it('shows worked-of-loads per heat, marks the best, and picks a setting when tapped',async()=>{
  vi.resetModules();vi.stubEnv('VITE_API_BASE_URL','');
  const {S}=await import('../src/store');const {SettingCard}=await import('../src/components/MachineInfo');const {bestRow}=await import('../src/lib/machines');
  const d=S.machines.find(x=>x.kind==='dryer'&&x.rows.some(r=>r.d))!;const best=bestRow(d);
  const html=renderToStaticMarkup(createElement(SettingCard,{m:d,set:{heat:best.heat,extra:best.extra},onSet:()=>{}}));
  expect(html).toContain('Dry in one cycle');expect(html).toContain(`${best.n}/${best.d}`);expect(html).toContain('role="radiogroup"');
  expect(html).toMatch(/aria-checked="true"[^>]*class="sc-tile sel best"/);
  expect(html).toContain('Extra time needed');expect(html).toContain('+27 min');
 });
});
