import type { MetadataRoute } from "next";
import { siteBaseUrl } from "../lib/site-url";
import { getCatalog } from "../lib/catalog";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = siteBaseUrl();
  const currentDate = new Date();

  // Core static public storefront pages
  const staticPages: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}/`,
      lastModified: currentDate,
      changeFrequency: "daily",
      priority: 1.0,
    },
    {
      url: `${baseUrl}/shop`,
      lastModified: currentDate,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/help`,
      lastModified: currentDate,
      changeFrequency: "weekly",
      priority: 0.7,
    },
  ];

  // Dynamic product detail pages
  let productPages: MetadataRoute.Sitemap = [];
  try {
    const catalog = await getCatalog();
    if (catalog && !catalog.unavailable && Array.isArray(catalog.products)) {
      // One canonical URL per product (its primary SKU); other size variants canonicalise to it.
      for (const product of catalog.products) {
        const sku = product.variants?.[0]?.sku;
        if (!sku) continue;
        productPages.push({
          url: `${baseUrl}/shop/${encodeURIComponent(sku)}`,
          lastModified: currentDate,
          changeFrequency: "weekly",
          priority: 0.8,
        });
      }
    }
  } catch {
    // If catalog fetch is unavailable at build or offline, static pages are returned
  }

  return [...staticPages, ...productPages];
}
