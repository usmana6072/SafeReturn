import { getCatalog } from "../../../../lib/catalog";
import { getLanguage } from "../../../../lib/i18n";
import { ShoppingCart } from "../../../../components/shopping-cart";

export const metadata = { title: "Shopping Cart | SafeReturn" };

// Portal twin of /cart: same component and the same localStorage cart, inside the customer shell.
export default async function Cart() {
  const [catalog, language] = await Promise.all([getCatalog(), getLanguage()]);
  return <ShoppingCart catalog={catalog} ur={language === "ur"} context="portal" />;
}
