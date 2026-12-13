import {CustomerShell} from "../../components/customer";
import {AccountSkeleton} from "../../components/account-settings";
import {getLanguage} from "../../lib/i18n";
export default async function AccountLoading(){const ur = await getLanguage() === "ur"; return <CustomerShell ur={ur}><AccountSkeleton ur={ur}/></CustomerShell>;}

