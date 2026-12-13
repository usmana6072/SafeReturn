import { ShipmentSkeleton } from "../../../components/customer-shipments";
import { getLanguage } from "../../../lib/i18n";

export default async function Loading() {
  return <ShipmentSkeleton ur={await getLanguage() === "ur"}/>;
}
