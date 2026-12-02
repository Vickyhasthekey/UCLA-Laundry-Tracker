import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const fetchMock=vi.fn();
beforeEach(()=>{
 vi.resetModules(); vi.stubEnv('VITE_API_BASE_URL','https://api.example.test');
 vi.stubGlobal('fetch',fetchMock); fetchMock.mockReset();
 vi.stubGlobal('localStorage',{getItem:()=>null,setItem:vi.fn()});
});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
async function setup() {
 const {S}=await import('../src/store');
 const m={...S.machines[0],id:'rw15',code:'rw15',room:'r-demo',kind:'washer' as const,live:true,status:'unknown' as const,mine:null,availability:'unknown' as const};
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
