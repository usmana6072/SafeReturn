import { getLanguage } from "../../../lib/i18n";
import "../../../components/dashboard.css";

// Mirrors the loaded dashboard: greeting + the one-line status (the usual steady state), summary cells, the QR code panel (4 rows) and the orders panel.
// The portal shell stays in place; only this area shimmers (static under reduced motion).
export default async function Loading() {
  const ur = await getLanguage() === "ur";
  const row = (n: number) => <div className="dash-loading-row" key={n}><i className="ui-skeleton"/><div><i className="ui-skeleton"/><i className="ui-skeleton"/></div></div>;
  return <div className="dashboard dash-loading" role="status" aria-busy="true">
    <span className="sr-only">{ur ? "ڈیش بورڈ لوڈ ہو رہا ہے" : "Loading dashboard"}</span>
    <div aria-hidden="true" className="dash-loading-head"><i className="ui-skeleton"/><i className="ui-skeleton"/></div>
    <div aria-hidden="true" className="dash-loading-stats"><i className="ui-skeleton"/><i className="ui-skeleton"/><i className="ui-skeleton"/></div>
    <div aria-hidden="true" className="dash-grid">
      <div className="dash-loading-panel"><i className="ui-skeleton"/>{[0, 1, 2, 3].map(row)}</div>
      <div className="dash-loading-panel"><i className="ui-skeleton"/>{[0, 1, 2].map(row)}</div>
    </div>
  </div>;
}
