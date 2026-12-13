import { FinderSkeleton } from "../../../components/finder-inbox";
import { getLanguage } from "../../../lib/i18n";

export default async function Loading() {
  return <FinderSkeleton ur={await getLanguage() === "ur"}/>;
}
