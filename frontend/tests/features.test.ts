import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const fetchMock=vi.fn();
beforeEach(()=>{
 vi.resetModules(); vi.stubEnv('VITE_API_BASE_URL','https://api.example.test');
 vi.stubGlobal('fetch',fetchMock); fetchMock.mockReset();
 vi.stubGlobal('localStorage',{getItem:()=>null,setItem:vi.fn()});
});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
async function setup(kind: 'washer' | 'dryer' = 'washer') {
 const {S}=await import('../src/store');
 const m={...S.machines[0],id:'rw15',code:'rw15',room:'r-demo',kind,live:true,status:'unknown' as const,mine:null,availability:'unknown' as const};
 S.source='live';S.clock=0;S.machines=[m];S.loads=[];
 return {S,m,A:await import('../src/lib/actions')};
}
describe('personal timers and live features',()=>{
 it('starts a local timer without a machine command or changing shared health',async()=>{
  const {S,m,A}=await setup(); await A.startLoad(m,{heat:'cold',extra:0},12);
  expect(S.loads).toHaveLength(1);expect(S.loads[0].endsAt-S.loads[0].startedAt).toBe(12*60000);
  expect(m.status).toBe('unknown');expect(m.availability).toBe('unknown');expect(m.mine).toBe(S.loads[0].id);
  expect(S.loads[0].scope).toBe('https://api.example.test');expect(fetchMock).not.toHaveBeenCalled();
  await A.startLoad(m,{heat:'cold',extra:0},12);expect(S.loads).toHaveLength(1);
 });
 it.each([0,9,18,27])('adds %s selected extra minutes to a 30-minute dryer timer',async(extra)=>{
  const {S,m,A}=await setup('dryer');
  await A.startLoad(m,{heat:'medium',extra},30);
  const load=S.loads[0];expect(load.endsAt-load.startedAt).toBe((30+extra)*60000);expect(load.setting.extra).toBe(extra);
  expect(m.endsAt).toBe(load.endsAt);expect(fetchMock).not.toHaveBeenCalled();
  A.addTime(load,9);expect(load.endsAt-load.startedAt).toBe((39+extra)*60000);expect(load.setting.extra).toBe(extra+9);
 });
 it('rejects invalid extra minutes before starting a timer',async()=>{
  const {S,m,A}=await setup('dryer');
  for(const extra of [-9,NaN,Infinity,0.5,240]) await A.startLoad(m,{heat:'medium',extra},30);
  expect(S.loads).toHaveLength(0);
 });
 it('persists a timer before an immediate reload can discard it',async()=>{
  const saved=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(key:string)=>saved.get(key)||null,setItem:(key:string,value:string)=>saved.set(key,value)});
  const {S,m,A}=await setup();await A.startLoad(m,{heat:'cold',extra:0},12);const id=S.loads[0].id;
  expect(JSON.parse(saved.get('laundry-tracker-v5')!).loads[0].id).toBe(id);
  vi.resetModules();const restored=await import('../src/store');expect(restored.S.loads[0].id).toBe(id);
 });
 it('rejects invalid durations and preserves health when extending, finishing or cancelling',async()=>{
  const {S,m,A}=await setup();
  for(const duration of [0,181,NaN,1.5])await A.startLoad(m,{heat:'cold',extra:0},duration);
  expect(S.loads).toHaveLength(0);
  await A.startLoad(m,{heat:'cold',extra:0},10);const load=S.loads[0],end=load.endsAt;
  A.addTime(load,9);expect(load.endsAt).toBe(end+9*60000);
  A.finishLoad(load);expect(load.done).toBe(true);expect(m.status).toBe('unknown');expect(m.mine).toBe(null);
  A.dismissTimer(load);expect(S.loads).toHaveLength(0);
  await A.startLoad(m,{heat:'cold',extra:0},10);A.cancelLoad(S.loads[0]);
  expect(S.loads).toHaveLength(0);expect(m.status).toBe('unknown');expect(fetchMock).not.toHaveBeenCalled();
 });
 it('retains only timers for the current API and valid inventory during refresh',async()=>{
  const {S,m,A}=await setup();await A.startLoad(m,{heat:'cold',extra:0},10);const id=S.loads[0].id;
  S.loads.push({...S.loads[0],id:'old',scope:'https://other.example'});
  fetchMock.mockImplementation((url:string)=>Promise.resolve(new Response(JSON.stringify(url.endsWith('/machines')?{machines:[{code:'rw15',roomId:'r-demo',label:'Washer 15',type:'washer',status:'unknown',reason:'No reports',lastReportAt:null}]}:{rooms:[{roomId:'r-demo',hall:'Demo',name:'Room'}]}))));
  const {syncLive}=await import('../src/lib/live');await syncLive();
  expect(S.loads.map(l=>l.id)).toEqual([id]);expect(S.machines[0].mine).toBe(id);expect(S.machines[0].status).toBe('unknown');
 });
 it('keeps WASH availability separate from student health and clears stale values on failure',async()=>{
  const {S}=await setup();const {refreshAvailability}=await import('../src/lib/live');
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({state:'connected',fetchedAt:new Date().toISOString(),machines:{rw15:'available'}})));
  await refreshAvailability('r-demo');expect(S.machines[0].availability).toBe('available');expect(S.machines[0].status).toBe('unknown');
  fetchMock.mockRejectedValueOnce(new Error('offline'));await refreshAvailability('r-demo');
  expect(S.machines[0].availability).toBe('unknown');expect(S.machines[0].availabilityState).toBe('unavailable');
 });
 it('sends Hedrick reports to the shared API with every selected symptom',async()=>{
  const {S,m}=await setup();m.id='hs-12';m.code='hs-12';m.room='hedrick-summit';
  const saved={id:'hedrick-report',machineCode:'hs-12',outcome:'problem',symptoms:['wont_start','wont_drain'],createdAt:new Date().toISOString()};
  const machine={code:'hs-12',roomId:'hedrick-summit',label:'Washer 12',type:'washer',status:'broken',reason:'Won’t start',lastReportAt:saved.createdAt};
  fetchMock.mockImplementation((_url:string,options:{method:string})=>Promise.resolve(new Response(JSON.stringify(options.method==='POST'?{report:saved,machine}:{machine,recentReports:[saved]}),{status:options.method==='POST'?201:200})));
  const {live}=await import('../src/lib/live');expect(await live.submit(m,'problem',['wont_start','wont_drain'])).toBe(null);
  const post=fetchMock.mock.calls.find(([,options])=>options.method==='POST')!;
  expect(post[0]).toBe('https://api.example.test/machines/hs-12/reports');expect(JSON.parse(post[1].body).symptoms).toEqual(['wont_start','wont_drain']);
  expect(S.machines[0].reports[0].mine).toBe(true);expect(S.machines[0].reports[0].text).toBe('Won’t start · Won’t drain');
 });
 it('uses the real AI endpoint and surfaces failures instead of sample tips',async()=>{
  const {m}=await setup();const {tips}=await import('../src/lib/tips');
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({setting:'cold',why:'Care labels first.',beforeYouStart:[],hangToDry:null,airDry:false,extraMin:null})));
  const result=await tips(m,['Jeans'],'',true);expect(result.ai).toBe(true);
  expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.test/clothes-tips');
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({machineId:'rw15',chips:['Jeans'],text:'',avoidShrinking:true});
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({message:'AI unavailable'}),{status:503}));
  await expect(tips(m,['Jeans'],'',true)).rejects.toThrow('AI unavailable');
 });
});
