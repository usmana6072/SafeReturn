import { getLanguage } from "../../lib/i18n";
import { CatalogCart } from "../../components/catalog-cart";

export default async function Cart() {
    const language = await getLanguage(), ur = language === "ur";
    return <section id="main" className="container section" tabIndex={-1}>
        <a href="/shop">{ur ? "مصنوعات" : "Products"}</a><h1>{ur ? "کارٹ" : "Your cart"}</h1>
        <CatalogCart language={language}/>
    </section>;
}
