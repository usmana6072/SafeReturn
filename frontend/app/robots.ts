import type { MetadataRoute } from "next";
import { siteBaseUrl } from "../lib/site-url";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = siteBaseUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/shop", "/shop/*", "/help", "/login", "/signup"],
        disallow: [
          "/admin",
          "/admin/*",
          "/dashboard",
          "/dashboard/*",
          "/account",
          "/account/*",
          "/my-qr",
          "/my-qr/*",
          "/orders",
          "/orders/*",
          "/shipments",
          "/shipments/*",
          "/inbox",
          "/inbox/*",
          "/settings",
          "/settings/*",
          "/checkout",
          "/checkout/*",
          "/cart",
          "/portal",
          "/portal/*",
          "/auth/*",
          "/api/*",
          "/q/*",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
