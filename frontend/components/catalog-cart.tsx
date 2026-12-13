import { getCatalog } from "../lib/catalog";
import { CheckoutCart } from "./checkout";
import { RouteContentLoading } from "./route-content-loading";

type CartProps = { language: "en" | "ur"; checkout?: boolean };

export function CatalogCart(props: CartProps) {
  const ur = props.language === "ur";
  return <RouteContentLoading ur={ur} message={ur ? "کارٹ لوڈ ہو رہا ہے" : "Loading cart…"}>
    <CartWithProducts {...props}/>
  </RouteContentLoading>;
}

async function CartWithProducts({ language, checkout }: CartProps) {
  const catalog = await getCatalog();
  return <CheckoutCart products={catalog.products} language={language} checkout={checkout}/>;
}
