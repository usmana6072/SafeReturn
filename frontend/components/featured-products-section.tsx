import { getCatalog } from "../lib/catalog";
import { HomeShowcase } from "./home-showcase";

export async function FeaturedProductsSection({
  language,
  emptyText,
}: {
  language: "en" | "ur";
  emptyText?: string;
}) {
  const featured = await getCatalog(true);
  const catalog = !featured.unavailable && featured.products.length === 0 ? await getCatalog() : featured;
  return (
    <HomeShowcase
      products={catalog.products}
      unavailable={catalog.unavailable}
      language={language}
      emptyText={emptyText}
    />
  );
}
