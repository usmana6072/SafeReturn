import { HomeIcon } from "./home-visual";

export function ProductsSkeleton({ language }: { language: "en" | "ur" }) {
  const ur = language === "ur";
  return (
    <div className="products-skeleton-wrap" aria-busy="true" aria-live="polite">
      <div className="home-product-grid" role="region" aria-label={ur ? "مصنوعات لوڈ ہو رہی ہیں" : "Loading products"}>
        {[1, 2].map((key) => (
          <article className="catalog-card home-product skeleton-product" key={key} aria-hidden="true">
            <div className="home-product-image skeleton-image">
              <div className="skeleton-shimmer" />
            </div>
            <div className="home-product-body skeleton-body">
              <div className="skeleton-line skeleton-title" />
              <div className="skeleton-line skeleton-text" />
              <div className="skeleton-line skeleton-price" />
              <div className="skeleton-button primary" />
            </div>
          </article>
        ))}
      </div>
      <a className="home-all-products" href="/shop">
        {ur ? "تمام مصنوعات" : "All products"}
        <HomeIcon name="arrow" />
      </a>
    </div>
  );
}
