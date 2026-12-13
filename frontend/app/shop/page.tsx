import { getCatalog } from "../../lib/catalog";
import { getLanguage } from "../../lib/i18n";
import { ProductCard } from "../../components/catalog";
import { RouteContentLoading } from "../../components/route-content-loading";
export default async function Shop({ searchParams }: { searchParams: Promise<{ q?: string; category?: string }> }) {
 const language = await getLanguage(), ur = language === "ur", query = await searchParams;
 return <section id="main" className="container section" tabIndex={-1}><h1>{ur ? "دستیاب مصنوعات" : "Available products"}</h1><p className="lead">{ur ? "تمام دستیاب مصنوعات دیکھیں۔ اپنی مطلوبہ مصنوعہ منتخب کریں، سائز اور کاپیاں چنیں اور کارٹ سے آرڈر مکمل کریں۔" : "Browse all available products. Choose a product, select sizes and copies, then complete your order through the cart."}</p><form method="get"><label>{ur ? "تلاش" : "Search"}<input name="q" defaultValue={query.q} maxLength={120}/></label><button>{ur ? "تلاش کریں" : "Search"}</button><a href="/shop">{ur ? "فلٹر ہٹائیں" : "Reset filters"}</a></form>
 <RouteContentLoading ur={ur} message={ur ? "مصنوعات لوڈ ہو رہی ہیں" : "Loading products…"}>
  <ProductGrid language={language} query={query}/>
 </RouteContentLoading></section>;
}

async function ProductGrid({ language, query }: { language: "en" | "ur"; query: { q?: string; category?: string } }) {
 const ur = language === "ur", catalog = await getCatalog();
 const products = catalog.products.filter(p => (!query.category || p.category.slug === query.category) && (!query.q || `${p.name} ${p.description ?? ""}`.toLowerCase().includes(query.q.toLowerCase())));
 return <><nav aria-label={ur ? "اقسام" : "Categories"}><a href="/shop">{ur ? "تمام" : "All"}</a>{Array.from(new Map(catalog.products.map(p=>[p.category.slug,p.category])).values()).map(c=><a key={c.slug} href={`/shop?category=${encodeURIComponent(c.slug)}`}>{c.name}</a>)}</nav><p role="status">{catalog.unavailable ? ur ? "مصنوعات لوڈ نہیں ہو سکیں۔ دوبارہ کوشش کریں۔" : "Products could not be loaded. Please try again." : `${products.length} ${ur ? "مصنوعات" : "products"}`}</p>{!catalog.unavailable && products.length === 0 && <p className="empty-state">{ur ? "کوئی مصنوعہ نہیں ملی۔ فلٹر ہٹا کر دوبارہ دیکھیں۔" : "No products found. Clear the filters to browse all available products."}</p>}<div className="catalog-grid">{products.map(p=><ProductCard product={p} language={language} key={p.product_id}/>)}</div></>;
}
