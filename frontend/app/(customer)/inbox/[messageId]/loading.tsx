import { getLanguage } from "../../../../lib/i18n";
import { SafeReturnLoader } from "../../../../components/safereturn-loader";

export default async function MessageLoading(){
 const ur = await getLanguage() === "ur";
 return <div className="finder-screen finder-loading finder-detail-loading"><SafeReturnLoader variant="section" ur={ur} message={ur ? "پیغام لوڈ ہو رہا ہے" : "Loading message"}/><i className="finder-skeleton-title" aria-hidden="true"/><div className="finder-detail-grid" aria-hidden="true"><div className="finder-panel"><i/><i/><i/></div><div className="finder-panel"><i/><i/><i/></div></div></div>;
}
