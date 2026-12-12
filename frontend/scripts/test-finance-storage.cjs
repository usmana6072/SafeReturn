const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {createHarness,id}=require('../tests/finance-storage-fixture.cjs');
const post=(body={id:id(1),confirmed:true})=>({method:'POST',headers:{Origin:'https://metadata.test','Content-Type':'application/json'},body:JSON.stringify(body)});
for(const storage of [false,true]){
 test(`${storage?'storage':'finance'} minimized read`,async()=>{const h=createHarness(),r=await h.dispatch(storage);assert.equal(r.status,200);const body=await r.text();assert(!body.includes('PRIVATE_CANARY'));assert(body.includes('unrecognized_failure'));assert.match(r.headers.get('cache-control'),/no-store/);assert.equal(h.state.calls.length,1);});
 test(`${storage} disabled gate makes zero auth/upstream calls`,async()=>{const h=createHarness();h.state.read=false;assert.equal((await h.dispatch(storage)).status,503);assert.equal(h.state.authCalls,0);assert.equal(h.state.calls.length,0);});
 for(const [field,value,code] of [['authorized',false,401],['mfa',false,403],['roles',['support'],403],['capabilities',[],403],['revoke',true,403]])test(`${storage} ${field} enforcement`,async()=>{const h=createHarness();h.state[field]=value;assert.equal((await h.dispatch(storage)).status,code);});
 for(const status of [401,403,404,409,422,429,500])test(`${storage} safe ${status}`,async()=>{const h=createHarness();h.state.status=status;const r=await h.dispatch(storage);assert.equal(r.status,status===500?503:status);assert(!(await r.text()).includes('PRIVATE_CANARY'));});
 for(const field of ['network','malformed','attachment','oversized'])test(`${storage} rejects ${field}`,async()=>{const h=createHarness();h.state[field]=true;assert.equal((await h.dispatch(storage)).status,503);});
 for(const q of ['?limit=101','?limit=1&limit=2','?path=/admin/orders','?order_id=bad','?cursor=bad'])test(`${storage} closed query ${q}`,async()=>{const h=createHarness();assert.equal((await h.dispatch(storage,{},q)).status,422);assert.equal(h.state.calls.length,0);});
}
test('retry exact empty upstream POST, no fabricated idempotency',async()=>{const h=createHarness(),r=await h.dispatch(false,post());assert.equal(r.status,202);assert.equal((await r.json()).status,'retry');const c=h.state.calls[0];assert(c.url.endsWith('/'+id(1)+'/retry'));assert.equal(c.options.body,undefined);assert.equal(c.options.headers['Idempotency-Key'],undefined);});
test('retry independent gate',async()=>{const h=createHarness();h.state.retry=false;assert.equal((await h.dispatch(false,post())).status,503);assert.equal(h.state.authCalls,0);assert.equal((await h.dispatch(false)).status,200);});
for(const body of [{id:id(1),confirmed:false},{id:id(1),confirmed:true,reason:'test'},{id:id(1),confirmed:true,expected_attempt_count:2},{id:'../orders',confirmed:true}])test('reject invented retry envelope '+JSON.stringify(body),async()=>{const h=createHarness();assert.equal((await h.dispatch(false,post(body))).status,422);assert.equal(h.state.calls.length,0);});
test('CSRF rejected before upstream',async()=>{const h=createHarness(),p=post();p.headers.Origin='https://other.invalid';assert.equal((await h.dispatch(false,p)).status,403);assert.equal(h.state.calls.length,0);});
for(const method of ['POST','DELETE','PATCH','PUT','HEAD','OPTIONS'])test('storage quarantines '+method+' including missing reason',async()=>{const h=createHarness();assert.equal((await h.dispatch(true,{method})).status,405);assert.equal(h.state.authCalls,0);assert.equal(h.state.calls.length,0);});
for(const role of ['finance','security_admin','superadmin','operations'])test('actual role matrix '+role,async()=>{const h=createHarness();h.state.roles=[role];assert.equal((await h.dispatch(true)).status,200);assert.equal((await h.dispatch(false)).status,role==='operations'?403:200);});
test('production admits finance and artifact reads and keeps mutation gates closed',()=>{
  const h=createHarness(),g=h.load(path.resolve(__dirname,'../lib/finance-storage-gate.ts'));
  assert.deepEqual(Object.fromEntries(Object.entries(g).map(([name, gate])=>[name, gate()])), {
    financeSyncReadAdmitted:true,
    financeSyncRetryAdmitted:false,
    storageReadAdmitted:true,
    retentionHoldCreateAdmitted:false,
    retentionHoldReleaseAdmitted:false,
    cleanupRetryAdmitted:false,
  });
});
test('pages never mount legacy finance/storage console',()=>{for(const p of ['app/admin/finance/sheet-sync/page.tsx','app/admin/finance/sheet-sync/[syncId]/page.tsx','app/admin/storage/page.tsx','app/admin/storage/[recordId]/page.tsx']){const s=fs.readFileSync(path.resolve(__dirname,'..',p),'utf8');assert(!/FinanceStorageAdmin|view=live|localStorage/.test(s));}});
