/**
 * Commerce layout context (CP.01.03).
 *
 * Shared shopping content (catalog, product details, cart, checkout) renders inside either
 * the public storefront or the authenticated customer portal. Which one is decided by the
 * route that owns the page, never by authentication state or the navigation origin:
 *
 *   public  → /shop, /shop/[sku], /cart, /checkout          (StorefrontShell, indexable shop)
 *   portal  → /portal/shop, /portal/shop/[sku],
 *             /portal/cart, /portal/checkout                 ((customer) layout, auth-gated, noindex)
 *
 * Components receive the context as a plain string (serialisable across the server/client
 * boundary) and derive every internal commerce link from it, so a journey that starts in one
 * environment stays there. The cart itself lives in localStorage and is the same in both.
 */
export type CommerceContext = "public" | "portal";

export type CommercePaths = {
  context: CommerceContext;
  shop: string;
  cart: string;
  checkout: string;
  product: (sku: string) => string;
  payment: (orderId: string) => string;
};

const roots: Record<CommerceContext, string> = { public: "", portal: "/portal" };

export function commercePaths(context: CommerceContext = "public"): CommercePaths {
  const root = roots[context] ?? "";
  return {
    context,
    shop: `${root}/shop`,
    cart: `${root}/cart`,
    checkout: `${root}/checkout`,
    product: (sku) => `${root}/shop/${encodeURIComponent(sku)}`,
    payment: (orderId) => `${root}/checkout?orderId=${encodeURIComponent(orderId)}`,
  };
}

/** The public (canonical, indexable) URL of a product, whatever context links to it. */
export const publicProductPath = (sku: string) => commercePaths("public").product(sku);
