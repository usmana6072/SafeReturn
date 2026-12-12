const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {harness}=require('../tests/quarantine-fixture.cjs');
const h=harness(),guard=h.load(path.resolve(__dirname,'../lib/api/quarantine.ts')),registry=h.load(path.resolve(__dirname,'../lib/api/quarantine-operations.ts')).quarantineOperations;
const id='00000000-0000-0000-0000-000000000001',fill=p=>p.replace(/\{[^}]+\}/g,id);
for(const [method,template] of registry)test(method+' '+template+' zero outbound calls',async()=>{const h=harness(),g=h.load(path.resolve(__dirname,'../lib/api/quarantine.ts'));for(const suffix of ['','?view=live&enabled=true','/','?path=/admin/order-metadata']){assert.throws(()=>g.guardedBackendFetch('https://api.containment.invalid'+fill(template)+suffix,{method}));}assert.equal(h.state.calls.length,0);});
test('registry matches historical inventory after the approved owner profile release',()=>{const s=fs.readFileSync(path.resolve(__dirname,'../ADMIN_BACKEND_API_INVENTORY.md'),'utf8');const rows=s.split(/\r?\n/).filter(l=>/^\|/.test(l)&&/\| (QR-PAIR EXCLUDED|QUARANTINED) \|\s*$/.test(l)).map(l=>l.split('|').slice(1,-1).map(c=>c.trim().replaceAll('`',''))).filter(c=>['GET','POST','PATCH','PUT','DELETE'].includes(c[0])).map(c=>[c[0],c[1]]);assert.equal(rows.length,70);const released=s.split(/\r?\n/).filter(l=>/^\| (GET|PUT|POST|PATCH|DELETE) \|/.test(l)&&/\| (OWNER PROFILE|PRIOR RELEASE) \|\s*$/.test(l)).map(l=>l.split('|').slice(1,-1).map(c=>c.trim().replaceAll('`',''))).map(c=>[c[0],c[1]]);assert.equal(released.length,14);for(const [m,p]of released)assert.doesNotThrow(()=>guard.assertBackendOperation(m,fill(p)));const excluded=rows.filter(r=>!released.some(a=>a[0]===r[0]&&a[1]===r[1]));assert.equal(JSON.stringify(registry),JSON.stringify(excluded));});
const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
for (const method of methods) for (const dir of ['inventory', 'orders', 'shipments']) {
  test(`retired admin ${dir} ${method} terminates locally`, async () => {
    const h = harness();
    for (const authorized of [true, false]) {
      h.state.authorized = authorized;
      const response = await h.route(`app/admin/${dir}/api/route.ts`, method);
      assert.equal(response.status, method === 'OPTIONS' ? 405 : 503);
      if (method === 'HEAD' || method === 'OPTIONS') assert.equal(await response.text(), '');
      else assert.deepEqual(await response.json(), { error: { code: 'NOT_IMPLEMENTED' } });
      if (method !== 'OPTIONS') assert.equal(response.headers.get('cache-control'), 'private, no-store');
    }
    assert.equal(h.state.auth, 0);
    assert.equal(h.state.calls.length, 0);
  });
}
for (const [file, name] of [
  ['inventory-relay', 'inventoryRelay'],
  ['orders-relay', 'ordersRelay'],
  ['qr-lifecycle-relay', 'qrLifecycleRelay'],
]) test(`legacy relay ${name} refuses every method`, async () => {
  const h = harness();
  const relay = h.load(path.resolve(__dirname, `../lib/api/${file}.ts`))[name];
  const statuses = [];
  for (const method of methods) {
    const response = await relay(new Request('https://containment.test/', { method }));
    statuses.push(response.status);
  }
  assert.equal(h.state.auth, 0);
  assert.equal(h.state.calls.length, 0);
  assert.deepEqual(statuses, methods.map(() => 403));
});
for(const target of ['/api/v1/admin/%74ag-pairs','/api/v1/admin/tag-pairs/../tag-pairs','/api/v1/admin//tag-pairs','/api/v1/admin/tag-pairs%2f'+id,'/api/v1/admin\\tag-pairs','/api/v1/admin/order-metadata#x'])test('reject ambiguous path '+target,()=>{assert.throws(()=>guard.assertBackendOperation('GET',target));});
test('HEAD inherits prohibited GET; method override header never grants access',()=>{assert.throws(()=>guard.assertBackendOperation('HEAD','/api/v1/admin/tag-pairs'));assert.throws(()=>guard.guardedBackendFetch('https://api.containment.invalid/api/v1/admin/tag-pairs',{headers:{'X-HTTP-Method-Override':'POST'}}));});
for(const [method,p] of [['GET','/api/v1/admin/order-metadata'],['GET','/api/v1/admin/orders/'+id+'/payment-attempts'],['GET','/api/v1/admin/shipments/'+id+'/items'],['GET','/api/v1/admin/print-jobs/'+id],['GET','/api/v1/admin/orders/'+id+'/print-jobs'],['GET','/api/v1/admin/support-case-metadata'],['GET','/api/v1/admin/notification-outbox'],['GET','/api/v1/admin/privacy/exports'],['GET','/api/v1/admin/storage/artifacts'],['GET','/api/v1/admin/finance/sheet-sync'],['POST','/api/v1/admin/finance/sheet-sync/'+id+'/retry'],['GET','/api/v1/admin/dashboard/trends'],['GET','/api/v1/me/staff-security'],['GET','/api/v1/health/live'],['POST','/api/v1/admin/products'],['GET','/api/v1/me/independent-qr'],['POST','/api/v1/me/checkout/item-quotes']])test('independent allowed '+method+' '+p,async()=>{const h=harness(),g=h.load(path.resolve(__dirname,'../lib/api/quarantine.ts'));const r=await g.guardedBackendFetch('https://api.containment.invalid'+p+'?cursor=a%3D',{method});assert.equal(r.status,200);assert.equal(h.state.calls.length,1);assert.equal(h.state.calls[0].init.redirect,'error');});
test('shared owner client blocks pair paths even with injected transport',async()=>{const h=harness(),{qrClient}=h.load(path.resolve(__dirname,'../lib/qr-contract.ts'));let count=0;const client=qrClient('https://api.containment.invalid','synthetic',async()=>{count++;return Response.json({});});for(const [m,p] of registry.filter(r=>r[1].startsWith('/api/v1/me/')||r[1].startsWith('/api/v1/public/qr/')))await assert.rejects(()=>client(fill(p).replace('/api/v1',''),m));assert.equal(count,0);});
test('old admin privacy branch refuses without auth',async()=>{const h=harness(),{privacyRelay}=h.load(path.resolve(__dirname,'../lib/api/privacy-export-relay.ts'));assert.equal((await privacyRelay(new Request('https://containment.test/',{method:'POST'}),true)).status,403);assert.equal(h.state.auth,0);assert.equal(h.state.calls.length,0);});
for(const method of ['POST','PUT','PATCH','DELETE','HEAD','OPTIONS'])test('print commands '+method+' zero-call',async()=>{const h=harness();assert.equal((await h.route('app/admin/print-jobs/api/route.ts',method)).status,403);assert.equal(h.state.auth,0);assert.equal(h.state.calls.length,0);});
for (const [file, target] of [
  ['app/checkout/api/route.ts', '/me/checkout/quotes'],
  ['app/admin/print-jobs/api/route.ts', '/admin/print-downloads'],
]) test(`legacy adapter denies quarantined ${target} locally`, async () => {
  const h = harness();
  const response = await h.route(file, 'POST', '', { path: target, key: 'synthetic-only-key', body: {} });
  assert(response.status >= 400);
  assert.equal(h.state.calls.length, 0);
});
// These three payment paths are recorded as PRIOR RELEASE in the API inventory.
for (const [method, target] of [
  ['POST', `/admin/payment-attempts/${id}/reviews`],
  ['POST', `/admin/orders/${id}/qr-allocation/retry`],
  ['GET', `/admin/orders/${id}/qr-allocation`],
]) test(`legacy payment ${method} ${target} requires a session and preserves backend denial`, async () => {
  const h = harness({ respond: () => Response.json({ error: { code: 'FORBIDDEN' } }, { status: 403 }) });
  const request = () => h.route('app/payments/api/route.ts', method,
    method === 'GET' ? '?path=' + encodeURIComponent(target) : '',
    method === 'POST' ? { path: target, key: 'synthetic-only-key', body: {} } : undefined);
  h.state.authorized = false;
  assert.equal((await request()).status, 401);
  assert.equal(h.state.calls.length, 0);
  h.state.authorized = true;
  assert.equal((await request()).status, 403);
  assert.equal(h.state.calls.length, 1);
});
test('mixed adapters preserve independent allowed operations',async()=>{for(const [file,method,p] of [['app/payments/api/route.ts','GET','/admin/orders/'+id+'/payment-attempts'],['app/checkout/api/route.ts','POST','/me/checkout/item-quotes'],['app/admin/print-jobs/api/route.ts','GET','/admin/orders/'+id+'/print-jobs']]){const h=harness();const r=await h.route(file,method,method==='GET'?'?path='+encodeURIComponent(p):'',method==='POST'?{path:p,key:'synthetic-only-key',body:{}}:undefined);assert.equal(r.status,200);assert.equal(h.state.calls.length,1);}});
test('all backend forwarding source uses guard; unsafe pages mount no legacy console',()=>{for(const file of fs.readdirSync(path.resolve(__dirname,'../lib/api')).filter(f=>f.endsWith('.ts')&&!['quarantine.ts','transport.ts'].includes(f))){const s=fs.readFileSync(path.resolve(__dirname,'../lib/api',file),'utf8');assert(!/\bfetch\(/.test(s),file);}for(const d of ['inventory','batches','qa','ready-to-ship','finance/reconciliation']){const walk=p=>fs.readdirSync(p,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(p,e.name)):[path.join(p,e.name)]);for(const p of walk(path.resolve(__dirname,'../app/admin',d)).filter(p=>p.endsWith('page.tsx'))){const s=fs.readFileSync(p,'utf8');assert(s.includes('<AdminQuarantined/>'));assert(!/view=live|InventoryConsole|FulfillmentAdmin|OrdersConsole|AdminQA/.test(s));}}});
test('all Next route outbound transports are guarded and no forwarding rewrite exists',()=>{const walk=p=>fs.readdirSync(p,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(p,e.name)):[path.join(p,e.name)]);for(const p of walk(path.resolve(__dirname,'../app')).filter(p=>p.endsWith('route.ts'))){const s=fs.readFileSync(p,'utf8');assert(!/\bfetch\(/.test(s),p);}for(const file of ['next.config.ts','next.config.js','next.config.mjs']){const p=path.resolve(__dirname,'..',file);if(fs.existsSync(p))assert(!/rewrites\s*\(/.test(fs.readFileSync(p,'utf8')));}});
