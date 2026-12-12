import { getLanguage } from "../../lib/i18n";
import { HelpContent } from "../../components/help-content";

// Public support page: same URL and same content as before, now inside the public storefront layout.
export const metadata = { title: "Help | SafeReturn", alternates: { canonical: "/help" } };
export default async function HelpPage() {
  return <HelpContent ur={await getLanguage() === "ur"} context="public" />;
}
