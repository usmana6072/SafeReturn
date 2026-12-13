import { SafeReturnLoader } from "../../../../components/safereturn-loader";
import { getLanguage } from "../../../../lib/i18n";
import "../../../../components/qr-library.css";
import "../../../../components/qr-profile.css";

// Mirrors the loaded page: header (art + name + meta), then two section cards. The portal shell stays in place.
export default async function Loading() {
  const ur = await getLanguage() === "ur";
  return <section className="qr-profile qp-loading">
    <SafeReturnLoader variant="section" ur={ur} message={ur ? "QR پروفائل لوڈ ہو رہا ہے" : "Loading QR profile"}/>
    <div aria-hidden="true" className="qp-loading-head"><i className="ui-skeleton"/><div><i className="ui-skeleton"/><i className="ui-skeleton"/><i className="ui-skeleton"/></div></div>
    <div aria-hidden="true" className="qp-loading-card"><i className="ui-skeleton"/><i className="ui-skeleton"/><i className="ui-skeleton"/><i className="ui-skeleton"/></div>
    <div aria-hidden="true" className="qp-loading-card"><i className="ui-skeleton"/><i className="ui-skeleton"/></div>
  </section>;
}
