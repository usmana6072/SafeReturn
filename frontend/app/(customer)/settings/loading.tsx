import "../../../components/account-settings.css";
import { AccountSkeleton } from "../../../components/account-settings";
import { getLanguage } from "../../../lib/i18n";

export default async function Loading() {
  return <AccountSkeleton ur={await getLanguage() === "ur"}/>;
}
