import { OrdersSkeleton } from "../../../components/customer-orders";
import { getLanguage } from "../../../lib/i18n";

export default async function Loading() {
  return <OrdersSkeleton ur={await getLanguage() === "ur"}/>;
}
