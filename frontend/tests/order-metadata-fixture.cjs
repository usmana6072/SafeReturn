// Orders metadata only, in memory; no actual auth, database, legacy fixture or network.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const {NextRequest}=require('next/server');
const stamp='2026-10-23T00:00:00Z';
const row=(n=1)=>({order_id:'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),order_number:'SR-'+n,order_status:'placed',payment_status:'awaiting_transfer',currency_code:n===2?'USD':'PKR',total_amount:n===2?'99.99':'12.50',created_at:stamp,placed_at:null});
function createHarness(){const state={authorized:true,mfa:true,roles:['operations'],status:0,malformed:false,revoke:false,calls:[],rows:[row(1),row(2),row(3)]},cache=new Map();
 function load(file){file=path.resolve(file);if(cache.has(file))return cache.get(file).exports;const module={exports:{}};cache.set(file,module);const sandbox={module,exports:module.exports,URL,URLSearchParams,AbortSignal,TextDecoder,TextEncoder,Request,Response,Uint8Array,Set,Map,Date,JSON,process:{env:{SAFERETURN_API_ORIGIN:'https://api.metadata.invalid'}},require(name){if(name==='next/server')return require(name);if(name.endsWith('/auth/server'))return {verifiedSession:async()=>state.authorized?{token:'synthetic-test-token'}:null};if(name.endsWith('/auth/staff')){class StaffAccessError extends Error{}return {StaffAccessError,staffState:async()=>({mfa_verified:state.mfa,roles:state.roles,capabilities:['orders.read']})};}if(name.endsWith('/auth/config'))return {authConfig:()=>({origin:'https://metadata.test'})};if(name.startsWith('.'))return load(path.resolve(path.dirname(file),name)+'.ts');throw Error('Unapproved import '+name);},fetch:upstream};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,sandbox,{filename:file});return module.exports;}
 async function upstream(url,options){
    const u=new URL(url), single=u.pathname==='/api/v1/admin/order-metadata/single-qr';
    if(u.origin!=='https://api.metadata.invalid'||(!single&&u.pathname!=='/api/v1/admin/order-metadata')||options.method!=='GET')throw Error('Excluded request');
    state.calls.push({url,options});
    const q=new URLSearchParams(u.searchParams);
    if(single)q.set('model','single_qr');
    load(path.resolve(__dirname,'../lib/admin-order-metadata.ts')).metadataQuery(q);
    if(state.revoke)state.roles=[];
    if(state.status)return Response.json({private:'NEVER_RENDER'},{status:state.status});
    if(state.malformed)return Response.json({private:'NEVER_RENDER'});
    if(q.get('cursor')==='expired')return Response.json({},{status:422});
    let rows=state.rows.filter(r=>['order_number','order_status','payment_status'].every(key=>!q.has(key)||r[key]===q.get(key)));
    if(q.get('sort')==='oldest')rows=[...rows].reverse();
    const offset=q.has('cursor')?2:0;
    const page=rows.slice(offset,offset+2);
    return Response.json({items:single?page.map(row=>({...row,fulfillment_status:row.payment_status==='verified'?'allocated':'unallocated'})):page,
      next_cursor:rows.length>offset+2?'opaque_next':null,as_of:stamp,...(single?{counts:null}:{})});
 }
 const relay=load(path.resolve(__dirname,'../app/admin/orders/metadata-api/route.ts'));
 async function dispatch(url,init={}){return relay[init.method??'GET'](new NextRequest(url,init));}
 return {state,relay,load,dispatch};
}
module.exports={createHarness,row};
