import {test,expect} from "@playwright/test";
import { phoneCountries, phoneDraft, savedPhoneDraft } from "../lib/phone-number";
const bundle=require("./qa-browser-bundle.cjs");
const pid="00000000-0000-4000-8000-000000000010",v1="00000000-0000-4000-8000-000000000001",v2="00000000-0000-4000-8000-000000000002",qid="00000000-0000-4000-8000-000000000030",oid="00000000-0000-4000-8000-000000000040",aid="00000000-0000-4000-8000-000000000050";
const key="safereturn-item-cart-v2";
const product={product_id:pid,name:"Lost sticker",commerce_model:"single_qr",checkout_available:true,qr_type:"lost",price_per_copy:"12.30",max_order_copies:10,variants:[{variant_id:v1,name:"35 mm"},{variant_id:v2,name:"45 mm"}]};
const cart=[{product_id:pid,identity_group:null,sizes:[{variant_id:v1,copies:2},{variant_id:v2,copies:3}]}];
const instructions={version:"synthetic-v1",bank_name:"Synthetic Bank",account_title:"Synthetic payee",account_number:"SYNTHETIC-ACCOUNT",raast_id:"SYNTHETIC-RAAST",instructions_en:"Synthetic official instructions",instructions_ur:"منظور شدہ آزمائشی ہدایات",currency_code:"PKR"};

test("phone metadata normalizes national and international input and preserves stored numbers", () => {
 expect(phoneCountries.length).toBeGreaterThan(240);
 for (const input of ["03001234567", "3001234567", "+923001234567", "+92 (300) 123-4567", "۰۳۰۰۱۲۳۴۵۶۷"]) {
  expect(phoneDraft(input).canonical).toBe("+923001234567");
 }
 expect(phoneDraft("020 7946 0018", "GB").canonical).toBe("+442079460018");
 expect(phoneDraft("00442079460018")).toMatchObject({ country: "GB", canonical: "+442079460018" });
 expect(phoneDraft("+1 (416) 555-0100")).toMatchObject({ country: "CA", canonical: "+14165550100" });
 expect(phoneDraft("+1 (202) 555-0100")).toMatchObject({ country: "US", canonical: "+12025550100" });
 expect(phoneDraft("+80012345678", "PK", true)).toMatchObject({ code: "800", canonical: "+80012345678", text: "+80012345678" });
 for (const input of ["", "0300", "0300123ABC7", "03001234567 x10", "+999123456789", "+923003001234567"]) {
  expect(phoneDraft(input).canonical).toBe("");
 }
 expect(savedPhoneDraft("+442079460018")).toMatchObject({ country: "GB", text: "020 7946 0018", canonical: "+442079460018" });
 expect(phoneDraft("07700900123", "GB").canonical).toBe("");
 expect(savedPhoneDraft("+447700900123").canonical).toBe("+447700900123");
});
async function mount(page:any,exportName:string,props:any,storage:any=cart,addresses:any={items:[],book_version:0}){
 await page.route("https://item-checkout.test/**",(r:any)=>r.request().resourceType()!=="document"?r.fallback():r.fulfill({contentType:"text/html",body:'<!doctype html><html><head><style>*{box-sizing:border-box}body{margin:0;padding:16px;font:16px sans-serif}label{display:block;margin:8px 0}input{max-width:100%}fieldset{min-width:0;margin:12px 0}dd{margin:0;overflow-wrap:anywhere}</style></head><body><div id="root"></div></body></html>'}));
 await page.route("**/account/shipping-addresses/api",(r:any)=>r.fulfill({json:addresses}));
 await page.goto("https://item-checkout.test/");
 await page.evaluate(({props,key,storage}:any)=>{(window as any).qaProps=props;localStorage.setItem(key,JSON.stringify(storage));localStorage.setItem("safereturn-cart-v1","legacy-cart-canary");},{props,key,storage});
 const componentPath = ({
  KitConfigurator: "../components/checkout.tsx",
  PaymentForm: "../components/payments.tsx",
  PaymentInstructionsAdmin: "../components/payment-instructions-admin.tsx",
 } as Record<string,string>)[exportName] ?? "../components/item-checkout.tsx";
 await page.addScriptTag({content:bundle({componentPath,exportName})});
}
async function fillAddress(page:any){for(const [label,value] of [["Recipient Full Name","Synthetic"],["Street Address & House / Flat No.","Synthetic street"],["City","Lahore"]])await page.getByLabel(label,{exact:true}).fill(value);await page.getByRole("textbox",{name:"Contact Phone Number",exact:true}).fill("+923001234567");await page.getByLabel("I confirm that the shipping phone number and address are complete and correct.",{exact:true}).check();}

test('saved address quotes use its ID and version; deleted selections require a new confirmed address',async({page})=>{
 const saved={id:aid,version:4,is_default:true,recipient_name:"Saved customer",phone:"+923001234567",address:"Private saved street",city:"Lahore",province:null,postal_code:"00123"};
 const commands:any[]=[];
 await page.route('**/checkout/api',r=>{commands.push(r.request().postDataJSON());return r.fulfill({status:503,json:{error:{code:'PROVIDER_UNAVAILABLE'}}});});
 await mount(page,'ItemCheckoutCart',{products:[product],language:'en',checkout:true},cart,{book_version:8,items:[saved]});
 await expect(page.getByLabel('Choose shipping address')).toHaveValue(aid);
 await expect(page.getByLabel('Recipient Full Name',{exact:true})).toHaveCount(0);
 await page.getByLabel('I confirm that the shipping phone number and address are complete and correct.',{exact:true}).check();
 await page.getByRole('button',{name:'Get Final Quote',exact:true}).click();
 expect(commands[0].body).toMatchObject({shipping_address_id:aid,shipping_address_version:4,contact_phone_confirmation:true});
 expect(commands[0].body).not.toHaveProperty('address');
 await page.route('**/account/shipping-addresses/api',r=>r.fulfill({json:{book_version:9,items:[]}}));
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await expect(page.getByLabel('Choose shipping address')).toHaveValue('');
 await expect(page.getByLabel('I confirm that the shipping phone number and address are complete and correct.',{exact:true})).not.toBeChecked();
 await fillAddress(page);await page.getByRole('button',{name:'Get Final Quote',exact:true}).click();
 expect(commands[1].body).toHaveProperty('address');expect(commands[1].body).not.toHaveProperty('shipping_address_id');
});

test('local phone is normalized and an invalid phone blocks checkout; three copies use one identity',async({page})=>{
 const commands:any[]=[];
 await page.route('**/checkout/api',r=>{commands.push(r.request().postDataJSON());return r.fulfill({status:503,json:{error:{code:'PROVIDER_UNAVAILABLE'}}});});
 const threeCopies=[{product_id:pid,identity_group:null,sizes:[{variant_id:v1,copies:3}]}];
 await mount(page,'ItemCheckoutCart',{products:[product],language:'en',checkout:true},threeCopies);
 await fillAddress(page);
 const phone=page.getByRole('textbox',{name:'Contact Phone Number',exact:true});
 await expect(page.getByRole('button',{name:'Select country, Pakistan +92',exact:true})).toBeVisible();
 await phone.fill('30012');
 await page.getByLabel('I confirm that the shipping phone number and address are complete and correct.',{exact:true}).check();
 await page.getByRole('button',{name:'Get Final Quote',exact:true}).click();
 expect(await phone.evaluate((el:HTMLInputElement)=>el.validity.customError)).toBe(true);
 await expect(phone).toBeFocused();
 expect(commands).toHaveLength(0);
 await expect(page.locator('#checkout-phone-help')).toContainText('Select the country');
 await phone.fill('03001234567');
 await page.getByLabel('I confirm that the shipping phone number and address are complete and correct.',{exact:true}).check();
 await page.getByRole('button',{name:'Get Final Quote',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('preserved');
 expect(commands).toHaveLength(1);
 expect(commands[0].body.items).toEqual(threeCopies);
 expect(commands[0].body.address.phone).toBe('+923001234567');
});

test("quote confirmation opens the required payment step and preserves server totals",async({page},info)=>{
 const commands:any[]=[];let uncertain=true;
 await page.route("**/checkout/api",async r=>{const command=r.request().postDataJSON();commands.push(command);if(command.path.endsWith("/confirm")){if(uncertain){uncertain=false;return r.fulfill({status:503,json:{error:{code:"UNAVAILABLE",message:"PRIVATE_CANARY"}}});}return r.fulfill({status:201,json:{order_id:oid}});}return r.fulfill({status:201,json:{quote_id:qid,expires_at:new Date(Date.now()+60000).toISOString(),currency_code:"PKR",subtotal_pkr:"61.50",shipping_pkr:"50.00",tax_pkr:"2.50",total_pkr:"114.00",identity_count:1,payment_instructions:instructions,items:[{product_name:"Lost sticker",qr_type:"lost",quantity:5,unit_price:"12.30",line_total:"61.50",sizes:[{name:"35 mm",copies:2},{name:"45 mm",copies:3}]}]}});});
 await mount(page,"ItemCheckoutCart",{products:[product],language:"en",checkout:true});await fillAddress(page);await page.getByRole("button",{name:"Get Final Quote",exact:true}).click();
 const paymentRequests:unknown[]=[];
 const paymentStep=`https://item-checkout.test/checkout?orderId=${oid}`;
 await page.route(paymentStep, route => route.fulfill({contentType:'text/html',body:`<!doctype html><div id="root"></div><script>window.qaProps=${JSON.stringify({orderId:oid,language:'en'})};${bundle({componentPath:'../components/customer-payment.tsx',exportName:'PaymentForm'})}</script>`}));
 await page.route('**/payments/api**', route => {
  if (route.request().method() === 'POST') paymentRequests.push(route.request().postDataJSON());
  return route.fulfill({json:route.request().url().includes('payment-instructions')?instructions:{items:[],payment_due:'114.00',currency_code:'PKR',payment_open:true}});
 });
 await expect(page.getByRole("heading",{name:"Order Summary"})).toBeVisible();await expect(page.getByText("PKR 61.50",{exact:true}).first()).toBeVisible();await expect(page.getByText("PKR 50.00",{exact:true}).first()).toBeVisible();await expect(page.getByText("PKR 2.50",{exact:true}).first()).toBeVisible();await expect(page.getByText("PKR 114.00",{exact:true}).first()).toBeVisible(); // server totals shown as returned
 await page.screenshot({path:info.outputPath("quote-en.png"),fullPage:true});expect(commands[0].body).toMatchObject({commerce_model:"single_qr",items:cart});expect(JSON.stringify(commands[0].body)).not.toMatch(/price|qr_uses|public_token/);
 await page.getByLabel("I accept the order total and delivery terms.",{exact:true}).check();await page.getByRole("button",{name:"Continue to Payment",exact:true}).click();await expect(page.getByRole("status")).toContainText("preserved");expect(await page.evaluate(key=>localStorage.getItem(key),key)).not.toBeNull();
 await page.getByRole("button",{name:"Continue to Payment",exact:true}).click();
 await expect(page).toHaveURL(paymentStep);
 await expect(page.getByRole('heading',{name:'Complete Your Payment'})).toBeVisible();
 await expect(page.getByText('PKR 114.00',{exact:true}).first()).toBeVisible();await expect(page.getByText('Upload receipt here for manual review')).toBeVisible(); // payment evidence goes to manual review, it is not treated as verified payment
 await page.getByLabel('Sender Account Holder Name',{exact:true}).fill('Synthetic holder');
 await page.getByRole('textbox',{name:'Sender Account / IBAN / Phone',exact:true}).fill('SYNTHETIC');
 const file=page.locator('.upload-dropzone');
 await page.getByRole('button',{name:'Submit Payment for Verification'}).click();
 await expect(file).toBeFocused();await expect(page.getByRole('alert')).toContainText('Choose your payment receipt'); // a missing receipt is explained, never a silent block
 expect(paymentRequests).toHaveLength(0);
 expect(commands[1].key).toBe(commands[2].key);expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBeNull();expect(await page.evaluate(()=>localStorage.getItem("safereturn-cart-v1"))).toBe("legacy-cart-canary");expect(await page.locator("body").innerText()).not.toContain("PRIVATE_CANARY");
});

test("default product lines merge and explicit identity groups stay separate",async({page})=>{
 await page.route("https://item-checkout.test/cart",r=>r.fulfill({contentType:"text/html",body:"saved"}));
 await mount(page,"ItemConfigurator",{product,language:"en"},cart);
 await page.getByLabel("35 mm",{exact:true}).fill("1");await page.getByRole("button",{name:"Add to cart",exact:true}).click();await page.waitForURL("**/cart");let stored=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),key);expect(stored).toHaveLength(1);expect(stored[0].sizes[0].copies).toBe(3);
 await page.unroute("https://item-checkout.test/**");await mount(page,"ItemConfigurator",{product,language:"en"},cart);await page.getByLabel("45 mm",{exact:true}).fill("2");await page.getByLabel("Create a separate QR identity for this product",{exact:true}).check();await page.getByRole("button",{name:"Add to cart",exact:true}).click();await page.waitForURL("**/cart");stored=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),key);expect(stored).toHaveLength(2);expect(stored[1].identity_group).toMatch(/^[a-f0-9-]{36}$/);
});

test("stale quotes and denial preserve cart and hide private errors",async({page})=>{
 const commands:any[]=[];
 await page.route("**/checkout/api",r=>{const c=r.request().postDataJSON();commands.push(c);return c.path.endsWith("/confirm")?r.fulfill({status:409,json:{error:{code:"QUOTE_STALE",message:"PRIVATE_CANARY"}}}):r.fulfill({json:{quote_id:qid,expires_at:new Date(Date.now()+60000).toISOString(),items:[],payment_instructions:instructions,subtotal_pkr:"61.50",shipping_pkr:"50.00",tax_pkr:"2.50",total_pkr:"114.00",currency_code:"PKR"}});});
 await mount(page,"ItemCheckoutCart",{products:[product],language:"en",checkout:true});await fillAddress(page);await page.getByRole("button",{name:"Get Final Quote",exact:true}).click();await page.getByLabel("I accept the order total and delivery terms.",{exact:true}).check();await page.getByRole("button",{name:"Continue to Payment",exact:true}).click();await expect(page.getByRole("status")).toContainText("fresh quote");expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),key)).toEqual(cart);expect(await page.locator("body").innerText()).not.toContain("PRIVATE_CANARY");await page.getByRole("button",{name:"Get Final Quote",exact:true}).click();await expect(page.getByRole("heading",{name:"Order Summary"})).toBeVisible();expect(commands[0].key).not.toBe(commands[2].key);
});

test("private evidence retry never declares verified payment",async({page})=>{
 let uploaded=0,finalized=0;const commands:any[]=[];
 await page.route("**/payments/api**",async r=>{if(r.request().method()==="GET")return r.fulfill({json:r.request().url().includes("payment-instructions")?instructions:{items:[],payment_due:'114.00',currency_code:'PKR',payment_open:true}});const c=r.request().postDataJSON();commands.push(c);if(c.path.endsWith("/payment-attempts"))return r.fulfill({json:{attempt_id:aid,state:"initiated"}});if(c.path.endsWith("/evidence-uploads"))return r.fulfill({json:{upload_url:"https://item-checkout.test/synthetic-storage/evidence",upload_token:"synthetic-private-grant"}});finalized++;return r.fulfill({status:finalized===1?503:200,json:finalized===1?{error:{code:"UNAVAILABLE"}}:{received:true,payment_state:'under_review'}});});
 await page.route("**/synthetic-storage/evidence",r=>{uploaded++;return r.fulfill({status:200,body:""});});
 await mount(page,"PaymentForm",{orderId:oid,language:"en"});
 await expect(page.getByText("Synthetic Bank",{exact:true})).toBeVisible();
 await page.getByLabel("Sender Account Holder Name",{exact:true}).fill("Synthetic holder");
 const sender = page.getByRole("textbox", { name: "Sender Account / IBAN / Phone", exact: true });
 await sender.fill("SYNTHETIC");
 await page.getByRole("button", { name: "Use a phone number", exact: true }).click();
 await expect(page.getByRole("button", { name: "Select country, Pakistan +92" })).toBeVisible();
 await page.getByRole("button", { name: "Use an account or IBAN", exact: true }).click();
 await expect(sender).toHaveValue("SYNTHETIC");
 await page.getByRole("button", { name: "Use a phone number", exact: true }).click();
 await sender.fill("+1 (416) 555-0100");
 await page.locator("input[type=file]").setInputFiles({name:"Bank receipt (1).png",mimeType:"image/png",buffer:Buffer.from("synthetic-proof")});
 const submit=page.getByRole('button',{name:'Submit Payment for Verification'});
 await submit.click();
 await expect(page.getByRole('alert')).toContainText('could not be confirmed');
 await expect(submit).toBeEnabled(); // the saved attempt can be retried; nothing is declared paid
 await submit.click();
 await expect(page.getByRole('status')).toContainText('Our finance team will review and verify');
 await expect(page.getByRole('status')).not.toContainText(/payment (is )?verified|payment confirmed/i);
 expect(uploaded).toBe(1);
 expect(commands.filter(c=>c.path.endsWith('payment-attempts'))).toHaveLength(1);
 expect(commands.find(c=>c.path.endsWith('payment-attempts')).body.sender_account).toBe("+14165550100");
 const final=commands.filter(c=>c.path.endsWith('evidence-finalize'));
 expect(final[0].key).toBe(final[1].key);
 expect(await page.evaluate(()=>localStorage.getItem('safereturn-item-cart-v2'))).not.toContain('synthetic-private-grant');
});

test("Raast payment instructions keep aliases and publish international phone identifiers", async ({ page }) => {
 const attempts: { raast_id: string; confirm_publish: boolean }[] = [];
 const approved = { ...instructions, version: "1", approved_at: "2026-12-01T00:00:00Z" };
 await page.route("**/admin/payment-instructions-api", (route) => {
  if (route.request().method() === "GET") return route.fulfill({ json: approved });
  const body = route.request().postDataJSON();
  attempts.push(body);
  return route.fulfill({ json: { ...approved, raast_id: body.raast_id, version: "2" } });
 });
 await mount(page, "PaymentInstructionsAdmin", { ur: false });
 const raast = page.getByRole("textbox", { name: "Raast ID", exact: true });
 await expect(raast).toHaveValue(approved.raast_id);
 await page.getByRole("button", { name: "Use a phone number", exact: true }).click();
 await page.getByRole("button", { name: "Reset changes", exact: true }).click();
 await expect(raast).toHaveValue(approved.raast_id);
 await page.getByRole("button", { name: "Use a phone number", exact: true }).click();
 await expect(page.getByRole("button", { name: "Select country, Pakistan +92" })).toBeVisible();
 await raast.fill("+1 (416) 555-0100");
 await page.getByRole("button", { name: "Review and publish", exact: true }).click();
 await page.getByRole("dialog").getByRole("button", { name: "Publish instructions", exact: true }).click();
 await expect(page.getByRole("status")).toContainText("New instructions published.");
 expect(attempts).toMatchObject([{ raast_id: "+14165550100", confirm_publish: true }]);
 await expect(raast).toHaveValue("(416) 555-0100");
});

test("Urdu single-QR cart fits mobile and unavailable size blocks quote",async({page},info)=>{
 await page.setViewportSize({width:375,height:900});await mount(page,"ItemCheckoutCart",{products:[],language:"ur",checkout:true});await expect(page.getByRole("alert")).toBeVisible();await expect(page.getByRole("button",{name:"حتمی قیمت حاصل کریں",exact:true})).toBeDisabled();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:info.outputPath("cart-ur-mobile.png"),fullPage:true});
});

test('published browse-only product cannot request checkout and preserves its cart',async({page})=>{let writes=0;await page.route('**/checkout/api',r=>{writes++;return r.fulfill({status:503,json:{error:{code:'SINGLE_QR_CHECKOUT_NOT_RELEASED'}}});});await mount(page,'ItemCheckoutCart',{products:[{...product,checkout_available:false}],language:'en',checkout:true});await fillAddress(page);await expect(page.getByRole('button',{name:'Get Final Quote',exact:true})).toBeDisabled();await expect(page.getByRole('alert')).toContainText('unavailable for ordering');expect(writes).toBe(0);expect(await page.evaluate(key=>localStorage.getItem(key),key)).not.toBeNull();});

test('missing availability fails closed and both backend blockers are explained',async({page})=>{
 await mount(page,'KitConfigurator',{product:{...product,checkout_available:undefined,checkout_unavailable_reasons:['SINGLE_QR_CHECKOUT_NOT_RELEASED','PAYMENT_INSTRUCTIONS_UNAVAILABLE']},language:'en'},[]);
 await expect(page.getByRole('button',{name:'Order now',exact:true})).toBeDisabled();
 await expect(page.getByRole('status')).toHaveText('Online purchasing has not been enabled, and approved Bank / Raast payment instructions are not available.');
});

test('fractional copies are rejected without saving or rounding',async({page})=>{
 await mount(page,'ItemConfigurator',{product,language:'en'},[]);
 await page.getByLabel('35 mm',{exact:true}).fill('1.5');
 await page.getByRole('button',{name:'Add to cart',exact:true}).click();
 await expect(page.getByRole('status')).toHaveText('Enter whole copy counts within the product limit.');
 expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),key)).toEqual([]);
});

for(const [code,message] of [['SINGLE_QR_CHECKOUT_NOT_RELEASED','Online purchasing has not been enabled.'],['PAYMENT_INSTRUCTIONS_UNAVAILABLE','Approved Bank / Raast payment instructions are unavailable.'],['AUTH_REQUIRED','Please sign in again.']]){
 test(`quote failure explains ${code} and preserves cart`,async({page})=>{
  await page.route('**/checkout/api',r=>r.fulfill({status:503,json:{error:{code}}}));
  await mount(page,'ItemCheckoutCart',{products:[product],language:'en',checkout:true});await fillAddress(page);
  await page.getByRole('button',{name:'Get Final Quote',exact:true}).click();
  await expect(page.getByRole('status')).toContainText(message);
  expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),key)).toEqual(cart);
 });
}

test('browse-only published product shows order availability instead of an Add to cart button',async({page})=>{await mount(page,'KitConfigurator',{product:{...product,checkout_available:false},language:'en'},[]);await expect(page.getByText('Online ordering is not available yet.')).toBeVisible();await expect(page.getByRole('button',{name:'Order now',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Add to cart',exact:true})).toHaveCount(0);await expect(page.getByRole('link',{name:'Back to Shop'})).toHaveAttribute('href','/shop');});

test("shop configuration keeps QR options readable and validates whole copy counts", async ({ page }) => {
 await page.setViewportSize({width:320,height:844});
 await mount(page,"ItemConfigurator",{product,language:"en",premium:true},[]);
 const fs=require("node:fs");
 await page.addStyleTag({content:require("./compiled-admin-css.cjs")()+fs.readFileSync("components/customer-portal.css","utf8")+fs.readFileSync("components/shop.css","utf8")});
 await page.evaluate(()=>{document.body.classList.add("customer-portal");document.getElementById("root")!.classList.add("shop-screen");});
 await expect(page.getByLabel("35 mm",{exact:true})).toHaveValue("1");
 await expect(page.getByRole("button",{name:"Decrease copies for 35 mm"})).toBeDisabled();
 await expect(page.locator(".shop-identity input").first()).toHaveCSS("width","20px");
 expect((await page.locator(".shop-identity label > span").first().boundingBox())!.width).toBeGreaterThan(100);
 await page.getByLabel("45 mm",{exact:true}).fill("2");
 await expect(page.locator(".shop-price-summary")).toContainText("PKR 36.90");
 await page.getByLabel("35 mm",{exact:true}).fill("1.5");
 await expect(page.getByRole("button",{name:"Add to Cart",exact:true})).toBeDisabled();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
