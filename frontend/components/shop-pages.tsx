import Link from "next/link";
import { notFound } from "next/navigation";
import { getCatalog, getProduct } from "../lib/catalog";
import { getLanguage } from "../lib/i18n";
import { motionProps } from "../lib/scroll-motion";
import { KitConfigurator } from "./checkout";
import { ShopCartLink, ShopCatalog, ShopImageGallery, ShopRetry } from "./shop-catalog";
import { ScrollMotionRoot } from "./scroll-motion-root";
import { commercePaths, type CommerceContext } from "../lib/commerce-context";
import { productKind, productTitle, withoutRepeatedTitle } from "../lib/product-display";
import { CustomerIcon } from "./customer-icon";

/** Which layout owns the page; see lib/commerce-context.ts. */
type ContextProps = { context: CommerceContext };

export async function ShopCatalogPage({
  searchParams,
  context,
}: ContextProps & {
  searchParams: Promise<{ q?: string; category?: string }>;
}) {
  const [catalog, language, query] = await Promise.all([getCatalog(), getLanguage(), searchParams]);
  return (
    <ShopCatalog
      catalog={catalog}
      ur={language === "ur"}
      initialQuery={typeof query.q === "string" ? query.q : ""}
      initialCategory={typeof query.category === "string" ? query.category : ""}
      context={context}
    />
  );
}

export async function ShopProductPage({
  params,
  context,
}: ContextProps & { params: Promise<{ sku: string }> }) {
  const paths = commercePaths(context);
  const { sku } = await params;
  const [product, language] = await Promise.all([getProduct(sku), getLanguage()]);
  const ur = language === "ur";
  if (product === null) notFound();
  const kind = product ? productKind(product, ur) : null, description = product ? withoutRepeatedTitle(product.description, product.name) : "";
  if (product === undefined) {
    return (
      <section className="shop-screen">
        <div className="shop-empty">
          <h1>{ur ? "مصنوعہ لوڈ نہیں ہو سکی۔" : "Product could not be loaded. Please try again."}</h1>
          <ShopRetry ur={ur} />
          <Link href={paths.shop}>{ur ? "تمام مصنوعات" : "All Products"}</Link>
        </div>
      </section>
    );
  }
  return (
    <section className="shop-screen shop-detail">
      <ScrollMotionRoot />
      <div className="shop-detail-nav" {...motionProps("fade")}>
        <Link className="shop-back-link" href={paths.shop}>
          <span aria-hidden="true">{ur ? "→" : "←"}</span>
          <span>{ur ? "واپس دکان" : "Back to Shop"}</span>
        </Link>
        <div className="shop-detail-nav-cart">
          <ShopCartLink ur={ur} context={context} />
        </div>
      </div>
      <div className="shop-detail-grid">
        <div className="shop-product-story" {...motionProps("left")}>
          <div className="shop-detail-image-wrap">
            <ShopImageGallery key={product.product_id} product={product} ur={ur} />
          </div>
          <span className={"shop-category" + (kind ? " shop-category--" + kind.kind : "")} {...motionProps("up", { delay: 80 })}>{kind ? <><CustomerIcon name={kind.icon} />{kind.label}</> : product.category.name}</span>
          <h1 className="shop-product-title" {...motionProps("up", { delay: 130 })}>{productTitle(product.name)}</h1>
          <p className="shop-product-price"><strong><bdi>{product.variants[0].currency_code} {Number(product.price_per_copy).toFixed(2)}</bdi></strong> <small>{ur ? "فی کاپی" : "per copy"}</small></p>
          {description && <div className="shop-description rich-description" dangerouslySetInnerHTML={{ __html: description }} />}
          <p className="shop-model-note">
            {product.commerce_model === "single_qr"
              ? (ur ? "اس آئٹم کی تمام کاپیاں ایک QR پروفائل استعمال کرتی ہیں۔" : "Every copy of this item uses the same QR profile.")
              : (ur ? "ایک جوڑا، الگ Lost اور Emergency پروفائل۔ اضافی کاپیاں وہی پروفائل استعمال کرتی ہیں۔" : "One pair provides separate Lost and Emergency profiles. Extra copies share those profiles.")}
          </p>
        </div>
        <div id="order" tabIndex={-1} className="shop-purchase" {...motionProps("right", { delay: 100 })}>
          <KitConfigurator product={product} language={language} premium context={context} />
        </div>
      </div>
    </section>
  );
}
