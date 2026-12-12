import type { Metadata } from "next";
import { ShopProductPage } from "../../../components/shop-pages";
import { getProduct } from "../../../lib/catalog";
import { jsonLdScript, metaDescription, productJsonLd, shortProductName } from "../../../lib/seo";
import { siteBaseUrl } from "../../../lib/site-url";

type Props = { params: Promise<{ sku: string }> };

// getProduct is fetch-cached, so the page and its metadata share a single request.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { sku } = await params;
  const product = await getProduct(sku);
  if (!product) return { title: "Product | SafeReturn", robots: { index: false, follow: true } };
  const title = `${shortProductName(product.name)} | SafeReturn`;
  const description = metaDescription(product.description);
  const image = (product.images.find(item => item.is_primary) ?? product.images[0])?.url;
  // Every size variant renders the same product page, so all of them canonicalise to the primary SKU.
  const path = `/shop/${encodeURIComponent(product.variants[0]?.sku ?? sku)}`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, siteName: "SafeReturn", type: "website", images: image ? [{ url: image }] : undefined },
  };
}

export default async function Product({ params }: Props) {
  const { sku } = await params;
  const product = await getProduct(sku);
  const image = product ? (product.images.find(item => item.is_primary) ?? product.images[0])?.url : undefined;
  return (
    <>
      {product && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(productJsonLd(product, `${siteBaseUrl()}/shop/${encodeURIComponent(product.variants[0]?.sku ?? sku)}`, image)) }} />
      )}
      <ShopProductPage params={params} context="public" />
    </>
  );
}
