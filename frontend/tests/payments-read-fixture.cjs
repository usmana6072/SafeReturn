// Read-only finance fixture; no workers, settlement, credentials or external network.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');const {NextRequest}=require('next/server');
const oid='00000000-0000-0000-0000-000000000701',aid='00000000-0000-0000-0000-000000000702',eid='00000000-0000-0000-0000-000000000703',pdfId='00000000-0000-0000-0000-000000000704';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jcdkAAAAASUVORK5CYII=','base64');
const pageStream = color => {
  const drawing = `${color} rg 0 0 200 200 re f\n`;
  return `<< /Length ${drawing.length} >>\nstream\n${drawing}endstream`;
};
const pdfObjects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 5 0 R >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 6 0 R >>',
  pageStream('0 0 1'),
  pageStream('0 1 0'),
];
let document = '%PDF-1.4\n';
let crossReference = '0000000000 65535 f \n';
for (const [index, body] of pdfObjects.entries()) {
  crossReference += String(document.length).padStart(10, '0') + ' 00000 n \n';
  document += `${index + 1} 0 obj\n${body}\nendobj\n`;
}
const pdf = Buffer.from(document + `xref\n0 ${pdfObjects.length + 1}\n${crossReference}trailer\n<< /Root 1 0 R /Size ${pdfObjects.length + 1} >>\nstartxref\n${document.length}\n%%EOF`);
function createHarness(){const state={authorized:true,mfa:true,roles:['finance'],status:0,malformed:false,calls:[],empty:false,missingOrder:false,revoke:false,type:'image/png',data:png,metadataSize:png.length,items:null},cache=new Map();
 function load(file){file=path.resolve(file);if(cache.has(file))return cache.get(file).exports;const module={exports:{}};cache.set(file,module);const sandbox={module,exports:module.exports,URL,URLSearchParams,AbortSignal,TextDecoder,TextEncoder,Request,Response,Uint8Array,Set,Map,Date,JSON,process:{env:{SAFERETURN_API_ORIGIN:'https://api.payments.invalid'}},require(name){if(name==='next/server')return require(name);if(name.endsWith('/auth/server'))return {verifiedSession:async()=>state.authorized?{token:'synthetic-token'}:null};if(name.endsWith('/auth/staff')){class StaffAccessError extends Error{}return {StaffAccessError,staffState:async()=>({mfa_verified:state.mfa,roles:state.roles,capabilities:['payments.review','orders.read']})};}if(name.endsWith('/auth/config'))return {authConfig:()=>({origin:'https://payments.test'})};if(name.startsWith('.'))return load(path.resolve(path.dirname(file),name)+'.ts');throw Error('Unapproved import '+name);},fetch:upstream};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,sandbox,{filename:file});return module.exports;}
 async function upstream(url,options){const u=new URL(url);if(u.origin!=='https://api.payments.invalid'||options.method!=='GET'||!['/api/v1/admin/order-metadata','/api/v1/admin/order-metadata/single-qr','/api/v1/admin/orders/'+oid+'/payment-attempts','/api/v1/admin/payment-evidence/'+eid,'/api/v1/admin/payment-evidence/'+pdfId].includes(u.pathname))throw Error('Excluded request');state.calls.push({url,options});if(state.revoke)state.roles=[];if(state.status)return Response.json({private:'NEVER_RENDER'},{status:state.status});if(state.malformed)return Response.json({private:'NEVER_RENDER'});
 if(u.pathname==='/api/v1/admin/order-metadata/single-qr')return Response.json({items:state.missingOrder?[]:[{order_id:oid,order_number:'SR-PAYMENT',order_status:'placed',payment_status:'under_review',fulfillment_status:'unallocated',currency_code:'USD',total_amount:'19.25',created_at:'2026-10-23T00:00:00Z',placed_at:null}],next_cursor:null,as_of:'2026-10-23T00:00:00Z',counts:null});
 if(u.pathname==='/api/v1/admin/order-metadata')return Response.json({items:state.missingOrder?[]:[{order_id:oid,order_number:'SR-PAYMENT',order_status:'placed',payment_status:'under_review',currency_code:'USD',total_amount:'19.25',created_at:'2026-10-23T00:00:00Z',placed_at:null}],next_cursor:null,as_of:'2026-10-23T00:00:00Z'});
 if(u.pathname.endsWith('/payment-attempts')) {
  if(u.searchParams.get('view')!=='evidence')throw Error('Missing evidence projection');
  return Response.json({items:state.empty?[]:state.items??[{attempt_id:aid,state:'under_review',amount:'19.25',currency_code:'USD',provider_key:'manual_bank',sender_account:'PRIVATE_ACCOUNT',sender_holder:{holder:'PRIVATE_NAME',transfer_reference:'PRIVATE_REFERENCE'},evidence:[{id:eid,content_type:state.type,bytes_size:state.metadataSize,created_at:'2026-12-13T09:15:00Z'},...(state.multiple?[{id:pdfId,content_type:'application/pdf',bytes_size:pdf.length}]:[])]}]});
 }
 if(u.searchParams.get('order_id')!==oid||u.searchParams.get('attempt_id')!==aid)return Response.json({}, {status:404});
 const second=u.pathname.endsWith(pdfId);
 const binding=state.legacyEvidence?{}:{'X-Payment-Order-Id':oid,'X-Payment-Attempt-Id':aid};
 return new Response(second?pdf:state.data,{headers:{'Content-Type':second?'application/pdf':state.type,...binding}});}
 const relay=load(path.resolve(__dirname,'../app/admin/payments/read-api/route.ts')),metadata=load(path.resolve(__dirname,'../app/admin/orders/metadata-api/route.ts'));
 async function dispatch(url,init={}){const u=new URL(url);return (u.pathname==='/admin/orders/metadata-api'?metadata:relay)[init.method??'GET'](new NextRequest(url,init));}
 return {state,load,relay,dispatch};}
module.exports={createHarness,oid,aid,eid,pdfId,png,pdf};
