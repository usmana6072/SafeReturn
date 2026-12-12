import {test,expect,type Page} from '@playwright/test';
import fs from 'node:fs';import path from 'node:path';
const bundle=require('./qa-browser-bundle.cjs'),{createHarness,content,tid,rid}=require('./templates-fixture.cjs');
function withDraft(h=createHarness()){h.state.revisions=[{revision_id:rid,template_id:tid,version:1,status:'draft',row_version:1,content:content(),fingerprint_sha256:null,created_at:'2026-10-23T00:00:00Z',published_at:null}];return h;}
async function setup(page:Page,component='list',h=createHarness()){
 const unexpected:string[]=[],errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const css=require('./compiled-admin-css.cjs')()+'\n'+fs.readFileSync(path.resolve('components/admin-templates.module.css'),'utf8').replace(/\.screen/g,'.qa-screen');
 await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin==='https://templates.test'&&url.pathname==='/admin/templates/api'){const response=await h.dispatch(req.url(),{method:req.method(),headers:{'Content-Type':'application/json'},body:req.postData()??undefined});return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});}if(url.origin==='https://templates.test'&&req.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><style>'+css+'</style></head><body><div id="root"></div></body></html>'});unexpected.push(req.method()+' '+req.url());await route.abort();});
 await page.goto('https://templates.test/admin/templates'+(component==='new'?'/new':component==='detail'?'/'+tid:''));
 await page.evaluate(({component,tid,role})=>Object.assign(window,{qaSecurity:{roles:[role],mfa_verified:true,capabilities:['printing.manage']},qaProps:component==='detail'?{keyParam:tid}:{}}),{component,tid,role:h.state.role});
 await page.addScriptTag({content:bundle({componentPath:'../components/admin-template-qa.tsx',exportName:'TemplateQA',wrapperPath:'../components/admin-shell.tsx'})});

 return {h,check:()=>{expect(unexpected).toEqual([]);expect(errors).toEqual([]);for(const c of h.state.calls)expect(c.path).not.toMatch(/qr-inventory|qr-pairs|qr-batches|qr-allocation|independent-qr|credential|reservation|assignment|export|\/publish/);}};
}

test('pending revision details and unavailable decisions',async({page})=>{
 const h=withDraft();h.state.revisions[0].status='pending_qa';h.state.revisions[0].fingerprint_sha256='a'.repeat(64);
 const s=await setup(page,'list',h);
 const candidate=page.getByRole('button',{name:'Synthetic design · Revision 1 · Lost'});
 await expect(candidate).toBeVisible();
 expect(h.state.calls.filter((call:any)=>call.path.endsWith('/qa'))).toHaveLength(0);
 await candidate.click();
 await expect(page.getByRole('button',{name:'Approve QA',exact:true})).toBeDisabled();
 await expect(page.getByRole('button',{name:'Reject QA',exact:true})).toBeDisabled();
 await page.getByText('Add a note (optional)',{exact:true}).click(); await page.getByLabel('Review note').fill('Manual review draft');
 await expect(page.getByText('QA reviews are temporarily unavailable',{exact:false})).toBeVisible();
 expect(h.state.calls.every((c:any)=>c.method==='GET')).toBeTruthy();s.check();
});
test('empty pending queue',async({page})=>{const s=await setup(page);await expect(page.getByText('No revisions pending QA on this page.')).toBeVisible();s.check();});
for(const status of [401,403,503])test('QA backend error '+status,async({page})=>{const h=createHarness();h.state.status=status;const s=await setup(page,'list',h);await expect(page.getByRole('alert')).toBeVisible();await expect(page.getByText('No revisions pending QA on this page.')).toHaveCount(0);s.check();});

function reviewer() {
 const h=withDraft();h.state.role='operations';h.state.revisions[0].status='pending_qa';h.state.revisions[0].fingerprint_sha256='a'.repeat(64);
 h.state.reviewState={revision_id:rid,revision_row_version:1,review_version:0,status:'pending',can_review:true,publication_status:'pending_qa',published_at:null,history:[]}; return h;
}
for (const decision of ['approved','rejected']) test('confirmed '+decision+' uses backend history',async({page})=>{
 const h=reviewer(),s=await setup(page,'list',h);
 await page.getByRole('button',{name:'Synthetic design · Revision 1 · Lost'}).click();
 await page.getByText('Add a note (optional)',{exact:true}).click(); await page.getByLabel('Review note').fill('Physical evidence reviewed');
 await page.getByRole('button',{name:'Get PDF for printing'}).click();
 await page.getByRole('button',{name:decision==='approved'?'Approve QA':'Reject QA',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Revision 1 · '+decision,exact:true})).toBeVisible();
 if(decision==='approved'){ await expect(page.getByText('QA approved and template published',{exact:false})).toBeVisible(); expect(h.state.revisions[0].status).toBe('published'); await page.screenshot({path:'../test-results/admin-phase5/template-published.png'}); await expect(page.getByRole('button',{name:'Approve QA',exact:true})).toBeDisabled(); }
 await expect(page.getByLabel('QA decision history')).toContainText('Physical evidence reviewed');
 await expect(page.getByLabel('QA decision history')).toContainText('00000000-0000-0000-0000-000000000602');s.check();
});
test('approval requires PDF but no note or upload',async({page})=>{const h=reviewer(),s=await setup(page,'list',h);await page.getByRole('button',{name:'Synthetic design · Revision 1 · Lost'}).click();await expect(page.getByRole('button',{name:'Approve QA',exact:true})).toBeDisabled();await page.getByRole('button',{name:'Get PDF for printing'}).click();await page.getByRole('button',{name:'Approve QA',exact:true}).click();await expect(page.getByRole('heading',{name:'Revision 1 · approved',exact:true})).toBeVisible();await expect(page.getByLabel('QA decision history')).toContainText('Staff confirmed manual review of the printed PDF');expect(h.state.calls.filter((c:any)=>c.path.endsWith('/qa-decision'))).toHaveLength(1);s.check();});
test('stale review disables decisions until refresh',async({page})=>{const h=reviewer(),s=await setup(page,'list',h);await page.getByRole('button',{name:'Synthetic design · Revision 1 · Lost'}).click();h.state.reviewConflict=true;await page.getByText('Add a note (optional)',{exact:true}).click(); await page.getByLabel('Review note').fill('Stale review attempt');await page.getByRole('button',{name:'Get PDF for printing'}).click();await page.getByRole('button',{name:'Reject QA',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Version conflict');await expect(page.getByRole('button',{name:'Reject QA',exact:true})).toBeDisabled();s.check();});
test('mobile details fit viewport',async({page})=>{await page.setViewportSize({width:390,height:844});const h=reviewer(),s=await setup(page,'list',h);await page.getByRole('button',{name:'Synthetic design · Revision 1 · Lost'}).click();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();s.check();});
