export function ProductsSkeleton({ language }: { language: "en" | "ur" }) {
  const ur = language === "ur";
  return (
    <div className="home-showcase products-skeleton-wrap" data-count="2">
      <SafeReturnLoader variant="section" ur={ur} message={ur ? "مصنوعات لوڈ ہو رہی ہیں" : "Loading featured products…"}/>
      <ol className="pp-list" aria-hidden="true">
        {[1, 2].map(key => (
          <li className="pp skeleton-product" key={key}>
            <div className="pp-visual skeleton-image"><div className="skeleton-shimmer" /></div>
            <div className="pp-title skeleton-line skeleton-title" />
            <div className="pp-foot">
              <div className="skeleton-line skeleton-price" />
              <div className="skeleton-line skeleton-actions" />
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}import { SafeReturnLoader } from "./safereturn-loader";
