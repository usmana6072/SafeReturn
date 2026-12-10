"use client";
import { canOrder, checkoutUnavailableMessage } from "../lib/checkout-availability";
import { useEffect, useRef, useState } from "react";
import type { Catalog, CatalogProduct } from "../lib/catalog";
import { motionGroup, motionItem, motionProps } from "../lib/scroll-motion";
import { HomeIcon } from "./home-visual";
function homeProductTitle(name:string){return name.split(/\s[–—-]\s/)[0].replace(/^SafeReturn\s+/i,"").trim()||name;}
function plainText(html:string){return html.replace(/<[^>]*>/g," ").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g," ").trim();}
export function ProductCard({ product, language, home=false }: { product: CatalogProduct; language: "en" | "ur"; home?:boolean }) {
 const image = product.images.find(i => i.is_primary) ?? product.images[0];
 const detail = `/shop/${encodeURIComponent(product.variants[0].sku)}`;
 const ordering = canOrder(product);
 if(home){
  const ur=language==="ur";
  const cheapest=product.variants.reduce((current,variant)=>BigInt(variant.unit_price_pkr.replace(".",""))<BigInt(current.unit_price_pkr.replace(".",""))?variant:current);
  const single=product.commerce_model==="single_qr";
  const sizes=product.variants.length;
  const price=single?product.price_per_copy:cheapest.unit_price_pkr;
  const priceNote=single?(ur?"فی کاپی":"per copy"):(ur?"سے شروع":"from");
  const sizeNote=sizes>1?(ur?`${sizes} سائز`:`${sizes} sizes`):"";
  return <article className="catalog-card home-product" {...motionItem()} {...motionProps("up")}><div className="home-product-image" aria-hidden="true">{image?<img src={image.url} alt="" width="480" height="360" loading="lazy"/>:<span className="home-product-fallback"><HomeIcon name={product.qr_type==="ice"?"medical":"tag"}/><bdi>SafeReturn</bdi></span>}</div>
   <div className="home-product-body"><h3><a className="home-product-link" href={detail}>{homeProductTitle(product.name)}</a></h3>{product.description&&<p className="home-product-description">{plainText(product.description)}</p>}
   <p className="home-product-price"><strong><bdi>PKR {price}</bdi></strong> <span>{priceNote}{sizeNote&&<> · {sizeNote}</>}</span></p>
   {ordering?<a className="button home-product-order" href={detail+'#order'}>{ur?"آرڈر کریں":"Order"}</a>:<><button className="button home-product-order" disabled>{ur?"آرڈر کریں":"Order"}</button><p className="home-product-availability">{checkoutUnavailableMessage(product,language)}</p></>}</div></article>;
 }
 return <article className="catalog-card">{image && <img src={image.url} alt={image.alt_text} width="480" height="320" loading="lazy" />}<h3>{product.name}</h3>{product.commerce_model==="single_qr"&&<p><span className="pill">{product.qr_type==="ice"?(language==="ur"?"ہنگامی":"Emergency"):(language==="ur"?"گمشدہ":"Lost")}</span> <bdi>PKR {product.price_per_copy}</bdi> {language==="ur"?"فی کاپی":"per copy"}</p>}{product.description && <div className="rich-description" dangerouslySetInnerHTML={{__html:product.description}}/>}<ul>{product.variants.map(v => <li key={v.sku}>{v.name}: <bdi>{v.currency_code} {v.unit_price_pkr}</bdi></li>)}</ul> <div style={{display:"flex",gap:"10px",alignItems:"center",flexWrap:"wrap",marginBlockStart:"1rem"}}><a className="button secondary" href={detail}>{language === "ur" ? "تفصیلات دیکھیں" : "View details"}</a><div className="catalog-order-action">{ordering ? <a className="button" href={detail + '#order'}>{language === 'ur' ? 'آرڈر کریں' : 'Order now'}</a> : <><button type="button" className="button" disabled>{language === 'ur' ? 'آرڈر کریں' : 'Order now'}</button><p>{checkoutUnavailableMessage(product, language)}</p></>}</div></div></article>;
}
export function FeaturedCatalog({ catalog, language, home=false,emptyText }: { catalog: Catalog; language: "en" | "ur"; home?:boolean;emptyText?:string }) {
 const ref = useRef<HTMLDivElement>(null), ur = language === "ur";
 const [scroll,setScroll]=useState({before:false,after:false,overflows:false});
 useEffect(()=>{
  const element=ref.current;if(!element||!home)return;
  const update=()=>{const maximum=element.scrollWidth-element.clientWidth,position=Math.abs(element.scrollLeft);setScroll({before:position>2,after:position<maximum-2,overflows:maximum>2});};
  const observer=new ResizeObserver(update);observer.observe(element);element.addEventListener('scroll',update,{passive:true});update();
  return()=>{observer.disconnect();element.removeEventListener('scroll',update);};
 },[home,catalog.products.length,ur]);
 if (!catalog.products.length) return <div className="empty-state" role="status"><p>{catalog.unavailable ? ur ? "مصنوعات ابھی لوڈ نہیں ہو سکیں۔ براہ کرم دوبارہ کوشش کریں۔" : "Products could not be loaded. Please try again." : emptyText??(ur ? "فی الحال کوئی نمایاں مصنوعات دستیاب نہیں۔" : "No featured products are available yet.")}</p><a href="/shop">{ur ? "تمام مصنوعات" : "All products"}</a></div>;
 if(home)return <><div className="home-product-grid" role="region" aria-label={ur ? "نمایاں مصنوعات" : "Featured products"} {...motionGroup()}>{catalog.products.map(p => <ProductCard key={p.product_id} product={p} language={language} home/> )}</div><a className="home-all-products" href="/shop">{ur ? "تمام مصنوعات" : "All products"}<HomeIcon name="arrow"/></a></>;
 function move(direction: number) { const el = ref.current; if (el) el.scrollBy({ left: direction * (ur ? -1 : 1) * el.clientWidth * .8, behavior: "instant" }); }
 return <><div className="catalog-controls">{(!home||scroll.overflows)&&<div className="home-carousel-buttons"><button type="button" disabled={home&&!scroll.before} onClick={() => move(-1)} aria-label={ur ? "پچھلی مصنوعات" : "Previous products"}>←</button><button type="button" disabled={home&&!scroll.after} onClick={() => move(1)} aria-label={ur ? "اگلی مصنوعات" : "Next products"}>→</button></div>}<a href="/shop">{ur ? "تمام مصنوعات" : "All products"}{home&&<HomeIcon name="arrow"/>}</a></div><div ref={ref} className="featured-scroll" tabIndex={0} role="region" aria-label={ur ? "نمایاں مصنوعات" : "Featured products"} {...(home?motionGroup():{})}>{catalog.products.map(p => <ProductCard key={p.product_id} product={p} language={language} home={home}/> )}</div></>;
}
