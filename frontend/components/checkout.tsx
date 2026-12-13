"use client";
import { InternationalPhoneInput } from "./international-phone-input";
import { SafeReturnLoader } from "./safereturn-loader";
import { canOrder, checkoutUnavailableMessage } from "../lib/checkout-availability";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CatalogProduct } from "../lib/catalog";
import { cartKey, cartLines, readCart, type CopyRow } from "../lib/cart";
import { SavedAddressSelector, type SavedAddress } from "./shipping-addresses";
import { ItemCheckoutCart, ItemConfigurator } from "./item-checkout";
import { readItemCart } from "../lib/item-cart";
import { commercePaths, type CommerceContext } from "../lib/commerce-context";
type Lang="en"|"ur";
export function KitConfigurator({product,language,premium=false,context="public"}:{product:CatalogProduct;language:Lang;premium?:boolean;context?:CommerceContext}) {
 const paths=commercePaths(context);
 if(!canOrder(product))return <section><h2>{language==='ur'?'اپنا آرڈر':'Your order'}</h2><button type="button" className="button" disabled>{language==='ur'?'آرڈر کریں':'Order now'}</button><p role="status">{checkoutUnavailableMessage(product, language)}</p><a href={paths.shop}>{language==="ur"?"مصنوعات دیکھیں":"Back to Shop"}</a></section>;
 return product.commerce_model==="single_qr"?<ItemConfigurator product={product} language={language} premium={premium} context={context}/>:<LegacyKitConfigurator product={product} language={language} context={context}/>;
}
function LegacyKitConfigurator({product,language,context}:{product:CatalogProduct;language:Lang;context:CommerceContext}) {
 const paths=commercePaths(context),ur=language==="ur",[rows,setRows]=useState<CopyRow[]>(product.variants.map(v=>({variant_id:v.variant_id,lost:0,ice:0}))),[status,setStatus]=useState("");
 const lost=rows.reduce((n,r)=>n+r.lost,0),ice=rows.reduce((n,r)=>n+r.ice,0);
 function handleAction(redirectUrl: string){
  try {
   if(lost+ice>product.max_order_copies){setStatus(ur?"تمام سائز ملا کر کاپیوں کی حد سے تجاوز ہے۔":"Combined copies across sizes exceed this product’s limit.");return;}
   const ids=new Set(product.variants.map(v=>v.variant_id));
   const merged=[...readCart().filter(r=>!ids.has(r.variant_id)),...rows.filter(r=>r.lost+r.ice>0)];
   if(merged.reduce((n,r)=>n+r.lost,0)<1||merged.reduce((n,r)=>n+r.ice,0)<1){setStatus(ur?"Lost اور ICE دونوں کی کم از کم ایک کاپی شامل کریں۔":"Include at least one Lost and one ICE copy.");return;}
   if(merged.length>25){setStatus(ur?"کارٹ میں بہت زیادہ ویریئنٹس ہیں۔":"Too many variants in this cart.");return;}
   localStorage.setItem(cartKey,JSON.stringify(merged));location.href=redirectUrl;
  }catch{setStatus(ur?"کارٹ محفوظ نہیں ہو سکا۔":"Cart could not be saved.");}
 }

 return <section aria-label={ur?"جوڑے کی ترتیب":"Configure kit"}><h2>{ur?"پرنٹ کی تعداد":"Printed copies"}</h2><p>PKR {product.price_per_copy} {ur?"فی کاپی، تمام سائز":"per copy, all sizes"} · {ur?"زیادہ سے زیادہ کاپیاں":"Maximum combined copies"}: {product.max_order_copies}</p><p>{ur?"ایک نیا جوڑا، دو QR پروفائل۔ اضافی کاپیاں نیا QR نہیں بناتیں۔":"One new pair, two QR profiles. Extra printed copies do not create new QR identities."}</p>{product.variants.map((v,i)=><fieldset key={v.variant_id}><legend>{v.name} · <bdi>{v.currency_code} {product.price_per_copy}</bdi></legend>{(["lost","ice"] as const).map(tag=><label key={tag} className="copy-count">{tag==="lost"?ur?"Lost کاپیاں":"Lost copies":ur?"ICE کاپیاں":"ICE copies"} — {v.name}<input type="number" min={0} max={100} value={rows[i][tag]} onChange={e=>setRows(rows.map((r,n)=>n===i?{...r,[tag]:Math.max(0,Math.min(100,Math.trunc(Number(e.target.value))||0))}:r))}/></label>)}</fieldset>)}<p>{ur?"کل کاپیاں":"Total copies"}: {lost+ice} · Lost {lost} · ICE {ice}</p><p role="status">{status}</p><div style={{display:"flex",gap:"12px",alignItems:"center",flexWrap:"wrap",marginBlockStart:"1rem"}}><button type="button" className="button secondary" onClick={()=>handleAction(paths.cart)}>{ur?"کارٹ میں شامل کریں":"Add to cart"}</button><button type="button" className="button" onClick={()=>handleAction(paths.checkout)}>{ur?"ابھی خریدیں":"Buy now"}</button></div><a href={paths.cart} style={{display:"inline-block",marginBlockStart:"1rem"}}>{ur?"کارٹ دیکھیں":"View cart"}</a></section>;
}
export function CheckoutCart({products,language,checkout=false,context="public"}:{products:CatalogProduct[];language:Lang;checkout?:boolean;context?:CommerceContext}) {
 const [legacy,setLegacy]=useState<boolean|null>(null);
 const [typed,setTyped]=useState(false);
 useEffect(()=>{const hasTyped=readItemCart().length>0;setTyped(hasTyped);setLegacy(readCart().length>0||!hasTyped);},[]);
 if(legacy===null)return <SafeReturnLoader ur={language === "ur"} message={language === "ur" ? "کارٹ لوڈ ہو رہا ہے" : "Loading cart…"}/>;
 return <>{typed&&<ItemCheckoutCart products={products} language={language} checkout={checkout} context={context}/>} {typed&&legacy&&<p>{language==="ur"?"پرانے جوڑے اور نئے QR آئٹمز کے آرڈر الگ جمع کریں۔":"Submit legacy pair items and independent QR items as separate orders."}</p>}{legacy&&<LegacyCheckoutCart products={products} language={language} checkout={checkout} context={context}/>}</>;
}
function LegacyCheckoutCart({products,language,checkout=false,context}:{products:CatalogProduct[];language:Lang;checkout?:boolean;context:CommerceContext}) {
 const paths=commercePaths(context),ur=language==="ur",[rows,setRows]=useState<CopyRow[]>([]),[loaded,setLoaded]=useState(false),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
 const [selectedAddress,setSelectedAddress]=useState<SavedAddress|null>(null);
 const selectAddress=useCallback((value:SavedAddress|null)=>{setSelectedAddress(value);setQuote(null);setPhoneConfirmed(false);setAccepted(false);},[]);
 const [address,setAddress]=useState({recipient_name:"",phone:"",address:"",city:"",province:"",postal_code:""}),[phoneConfirmed,setPhoneConfirmed]=useState(false),[accepted,setAccepted]=useState(false);
 type Quote={quote_id:string;expires_at:string;subtotal_pkr:string;shipping_pkr:string;tax_pkr:string;total_pkr:string;currency_code:string;new_pair_count:number;lines:{product_name:string;variant_name:string;quantity:number;unit_price:string;line_total:string}[]};
 const [quote,setQuote]=useState<Quote|null>(null),[now,setNow]=useState(Date.now()),[order,setOrder]=useState<string|null>(null);
 const retry=useRef<{signature:string;key:string}|null>(null);
 useEffect(()=>{setRows(readCart());setLoaded(true);},[]);
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
 const variants=new Map(products.flatMap(p=>p.variants.map(v=>[v.variant_id,{...v,product:p.name}] as const)));
 const missing=rows.some(r=>!variants.has(r.variant_id)),lost=rows.reduce((n,r)=>n+r.lost,0),ice=rows.reduce((n,r)=>n+r.ice,0),expired=quote?Date.parse(quote.expires_at)<=now:false;
 function invalidate(){setQuote(null);setAccepted(false);setStatus("");}
 function change(index:number,tag:"lost"|"ice",value:number){invalidate();const next=rows.map((r,i)=>i===index?{...r,[tag]:Math.max(0,Math.min(100,Math.trunc(value)||0))}:r);setRows(next);localStorage.setItem(cartKey,JSON.stringify(next));}
 function error(code:string){return code==="MAX_ORDER_COPIES_EXCEEDED"?(ur?"تمام سائز ملا کر کاپیوں کی حد سے تجاوز ہے۔":"Combined copies across sizes exceed the product limit."):code==="PRODUCT_PRICE_REQUIRED"?(ur?"مصنوعہ کی قیمت ابھی ترتیب نہیں دی گئی۔":"Product price is not configured yet."):code==="INSUFFICIENT_PAIR_STOCK"?(ur?"جوڑوں کا اسٹاک دستیاب نہیں۔ کارٹ محفوظ ہے۔":"Pair stock is unavailable. Your cart is preserved."):code==="QUOTE_UNAVAILABLE"?(ur?"قیمت کی میعاد ختم ہو گئی۔ نئی قیمت حاصل کریں۔":"Quote expired or already used. Request a new quote."):ur?"درخواست مکمل نہیں ہوئی۔ تفصیلات چیک کر کے دوبارہ کوشش کریں۔":"Request could not be completed. Check your details and try again.";}
 async function send(path:string,body:unknown){const signature=JSON.stringify({path,body});if(retry.current?.signature!==signature)retry.current={signature,key:crypto.randomUUID()};const response=await fetch("/checkout/api",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({path,body,key:retry.current!.key})});const data=await response.json();if(!response.ok)throw new Error(data.error?.code??"unavailable");return data;}
 async function requestQuote(e:React.FormEvent){e.preventDefault();if(missing||lost<1||ice<1)return;setBusy(true);setStatus("");if(quote)retry.current=null;try{const q=await send("/me/checkout/quotes",{lines:cartLines(rows),...(selectedAddress?{shipping_address_id:selectedAddress.id,shipping_address_version:selectedAddress.version}:{address:{...address,province:address.province||null,postal_code:address.postal_code||null}}),contact_phone_confirmation:phoneConfirmed});setQuote(q);setAccepted(false);setNow(Date.now());}catch(e){setStatus(error(e instanceof Error?e.message:"unavailable"));}finally{setBusy(false);}}
 async function confirm(){if(!quote||expired||!accepted)return;setBusy(true);try{const result=await send(`/me/checkout/quotes/${quote.quote_id}/confirm`,{accept_total:quote.total_pkr,accept_currency:quote.currency_code});setOrder(result.order_id);localStorage.removeItem(cartKey);}catch(e){setStatus(error(e instanceof Error?e.message:"unavailable"));}finally{setBusy(false);}}
 if(!loaded)return <SafeReturnLoader variant="section" ur={ur} message={ur?"کارٹ لوڈ ہو رہا ہے":"Loading cart…"}/>;
 if(order)return <div className="payment-status-card" role="status">
  <div className="payment-status-icon success">✓</div>
  <h2>{ur?"آرڈر محفوظ ہو گیا!":"Order Placed Successfully!"}</h2>
  <p>{ur?"آپ کا آرڈر درج ہو چکا ہے۔ ادائیگی کی تصدیق کے لیے رسید جمع کریں تاکہ QR تیاری شروع ہو سکے۔":"Your order has been recorded. Submit your payment receipt to begin QR manufacturing."}</p>
  <div className="payment-actions-row">
   <a className="button" href={paths.payment(order)}>{ur?"ادائیگی کی رسید جمع کریں":"Submit Payment Receipt"}</a>
   <a className="button secondary" href={`/orders/${order}`}>{ur?"آرڈر دیکھیں":"View Order"}</a>
  </div>
 </div>;
 if(!rows.length)return <div className="checkout-panel"><p role="status" style={{ margin: 0, color: "var(--checkout-muted)" }}>{ur?"کارٹ خالی ہے۔":"Your cart is empty."} <a className="button secondary" style={{ marginInlineStart: "0.5rem" }} href={paths.shop}>{ur?"مصنوعات دیکھیں":"Browse products"}</a></p></div>;
 return <div className="checkout-panel"><p style={{ color: "var(--checkout-muted)", fontSize: "0.9rem", margin: "0 0 1rem" }}>{ur?"ایک جوڑا، دو پروفائل۔ پرنٹ کی کاپیاں اپنا QR پروفائل شیئر کرتی ہیں۔":"One pair, two profiles. Printed copies share their QR profile."}</p>{rows.map((r,i)=><div className="checkout-item-card" key={r.variant_id}><div className="checkout-item-info"><h3 style={{ margin: "0 0 0.5rem" }}>{variants.get(r.variant_id)?.name??(ur?"ویریئنٹ دستیاب نہیں":"Variant unavailable")}</h3><div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", alignItems: "center" }}>{(["lost","ice"] as const).map(tag=><label className="copy-count" key={tag} style={{ margin: 0 }}>{tag==="lost"?"Lost":"ICE"} {ur?"کاپیاں":"copies"}<input type="number" min={0} max={100} value={r[tag]} disabled={busy} style={{ width: "4rem", padding: "0.2rem 0.5rem", borderRadius: "6px", border: "1px solid var(--checkout-line)" }} onChange={e=>change(i,tag,Number(e.target.value))}/></label>)}<button type="button" className="button secondary" style={{ minHeight: "34px", padding: "0.3rem 0.8rem", fontSize: "0.8rem" }} disabled={busy} onClick={()=>{const next=rows.filter((_,n)=>n!==i);setRows(next);localStorage.setItem(cartKey,JSON.stringify(next));invalidate();}}>{ur?"ہٹائیں":"Remove"}</button></div></div></div>)}<p style={{ fontWeight: 600, margin: "1rem 0 0.5rem" }}>{ur?"کل کاپیاں":"Total copies"}: {lost+ice} · Lost {lost} · ICE {ice}</p>{missing&&<p role="alert" style={{ color: "var(--danger)" }}>{ur?"کچھ ویریئنٹس اب دستیاب نہیں۔ انہیں ہٹا دیں۔":"Some variants are unavailable. Remove them before checkout."}</p>}{(lost<1||ice<1)&&<p role="alert" style={{ color: "var(--danger)" }}>{ur?"دونوں اقسام کی کم از کم ایک کاپی ضروری ہے۔":"At least one copy of each tag type is required."}</p>}
 {!checkout?<div style={{ marginTop: "1rem" }}><a className="button" href={paths.checkout}>{ur?"چیک آؤٹ":"Continue to checkout"}</a></div>:<div style={{ marginTop: "1.5rem" }}><SavedAddressSelector ur={ur} onSelect={selectAddress} disabled={busy}/><form className="account-form" onSubmit={requestQuote}>{!selectedAddress&&Object.entries(address).map(([field,value])=>{
 const id="legacy-checkout-"+field,required=!["province","postal_code"].includes(field);
 const label=({recipient_name:ur?"وصول کنندہ":"Recipient name",phone:ur?"فون نمبر":"Phone",address:ur?"پتہ":"Street address",city:ur?"شہر":"City",province:ur?"صوبہ":"Province",postal_code:ur?"پوسٹل کوڈ":"Postal code"} as Record<string,string>)[field];
 function update(next:string){setAddress({...address,[field]:next});invalidate();}
 return field==="phone"?<div key={field}>
  <label htmlFor={id}>{label} <span aria-hidden="true">*</span></label>
  <InternationalPhoneInput id={id} ur={ur} value={value} required disabled={busy} autoComplete="shipping tel" onChange={update}/>
 </div>:<label key={field}>{label}<input value={value} maxLength={field==="address"?500:160} required={required} disabled={busy} onChange={e=>update(e.target.value)}/></label>;
 })}<label className="checkout-notice-box" style={{ cursor: "pointer" }}><input type="checkbox" checked={phoneConfirmed} required disabled={busy} onChange={e=>{setPhoneConfirmed(e.target.checked);invalidate();}}/><span>{ur?"میں ترسیل کے فون اور پتے کی تصدیق کرتا ہوں۔":"I confirm the shipping phone and address."}</span></label><button className="button" style={{ minHeight: "48px" }} disabled={busy||missing||lost<1||ice<1}>{quote?ur?"نئی قیمت حاصل کریں":"Refresh quote":ur?"حتمی قیمت حاصل کریں":"Get final quote"}</button></form>{quote&&<section className="checkout-panel" style={{ marginTop: "1.5rem" }} aria-label={ur?"حتمی قیمت":"Final quote"}><h2>{ur?"آرڈر کا جائزہ":"Review order"}</h2><div style={{ marginBottom: "1rem" }}>{quote.lines.map((line,i)=><div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem", marginBottom: "0.4rem" }} key={i}><span>{line.product_name} · {line.variant_name} ({line.quantity}x)</span><strong><bdi>PKR {line.line_total}</bdi></strong></div>)}</div><dl className="checkout-summary-dl">{([["subtotal_pkr",ur?"مصنوعات":"Subtotal"],["shipping_pkr",ur?"ترسیل":"Shipping"],["tax_pkr",ur?"ٹیکس":"Tax"],["total_pkr",ur?"کل رقم":"Total"]] as const).map(([key,lbl])=><div key={key} className={key==="total_pkr"?"checkout-summary-total":""}><dt>{lbl}</dt><dd><bdi>PKR {quote[key]}</bdi></dd></div>)}</dl><p style={{ fontSize: "0.8rem", color: "var(--checkout-muted)", marginTop: "0.75rem" }}>{expired?(ur?"قیمت کی میعاد ختم ہو گئی۔":"Quote expired."):(ur?"قیمت کی میعاد":"Quote expires")+": "+new Date(quote.expires_at).toLocaleTimeString()}</p><label className="checkout-notice-box" style={{ cursor: "pointer", fontSize: "0.85rem", margin: "1rem 0" }}><input type="checkbox" checked={accepted} disabled={busy||expired} onChange={e=>setAccepted(e.target.checked)}/><span>{ur?"میں کل رقم اور ترسیل کی تفصیلات قبول کرتا ہوں۔":"I accept the total and shipping details."}</span></label><button className="button" style={{ width: "100%", minHeight: "50px", fontSize: "1rem" }} disabled={busy||expired||!accepted} onClick={()=>void confirm()}>{ur?"آرڈر کی تصدیق کریں":"Confirm order"}</button></section>}</div>}
 <p role="status" style={{ margin: "1rem 0 0" }}>{status}</p></div>;
}
