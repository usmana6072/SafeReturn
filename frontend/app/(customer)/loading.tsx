import { getLanguage } from "../../lib/i18n";

// Generic portal loading state for sections without their own skeleton (CP.01.12).
// Rendered inside the persistent (customer) layout, so the header, sidebar and tab bar stay put;
// only the content area shimmers, using the design-system skeleton (static under reduced motion).
export default async function CustomerLoading() {
  const ur = (await getLanguage()) === "ur";
  return (
    <div className="portal-loading" aria-busy="true">
      <div className="portal-loading-head" aria-hidden="true">
        <i className="ui-skeleton" />
        <i className="ui-skeleton" />
      </div>
      <div className="portal-loading-grid" aria-hidden="true">
        {[0, 1, 2].map((n) => (
          <div className="portal-loading-card" key={n}>
            <i className="ui-skeleton" />
            <i className="ui-skeleton" />
            <i className="ui-skeleton" />
            <i className="ui-skeleton" />
          </div>
        ))}
      </div>
      <p role="status" className="sr-only">
        {ur ? "آپ کی معلومات لوڈ ہو رہی ہیں…" : "Loading your information…"}
      </p>
    </div>
  );
}
