import { getLanguage } from "../../lib/i18n";
import { SafeReturnLoader } from "../../components/safereturn-loader";

export default async function Loading() {
  const ur = await getLanguage() === "ur";
  return <SafeReturnLoader variant="page" ur={ur}
    message={ur ? "آپ کی معلومات لوڈ ہو رہی ہیں" : "Loading your information…"}/>;
}
