import { getLanguage } from "../../../../lib/i18n";
import { HelpContent } from "../../../../components/help-content";

// Portal twin of /help (CP.03.05): same content inside the customer shell. Private (noindex via the (customer) layout); /help stays the public, indexable page.
export const metadata = { title: "Support | SafeReturn", alternates: { canonical: "/help" } };
export default async function PortalHelp() {
  return <HelpContent ur={await getLanguage() === "ur"} context="portal" />;
}
