import type { Metadata } from "next";
import { ShopProductPage } from "../../../../../components/shop-pages";
import { getProduct } from "../../../../../lib/catalog";
import { shortProductName } from "../../../../../lib/seo";
import { publicProductPath } from "../../../../../lib/commerce-context";

type Props = { params: Promise<{ sku: string }> };

// The portal copy of a product page is private (noindex via the (customer) layout) and points
// search engines at the single public URL, so no duplicate indexable product page exists.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { sku } = await params;
  const product = await getProduct(sku);
  if (!product) return { title: "Product | SafeReturn" };
  return {
    title: `${shortProductName(product.name)} | SafeReturn`,
    alternates: { canonical: publicProductPath(product.variants[0]?.sku ?? sku) },
  };
}

export default function Product({ params }: Props) {
  return <ShopProductPage params={params} context="portal" />;
}
