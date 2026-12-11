import type { CatalogProduct } from "./catalog";

function plain(html: string) {
  return html.replace(/<\/?(?:strong|b|em|i|a|span|u|small|mark)\b[^>]*>/gi, "").replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, " ").trim();
}
/** First plain paragraph of the API description, in whole sentences, for meta descriptions. */
export function metaDescription(html: string | null, max = 220): string | undefined {
  if (!html) return undefined;
  const paragraphs = Array.from(html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi), match => ({
    text: plain(match[1]), strong: /^\s*<(strong|b)\b[^>]*>[\s\S]*<\/\1>\s*$/i.test(match[1]),
  })).filter(paragraph => paragraph.text);
  const source = paragraphs.find(paragraph => !paragraph.strong)?.text ?? paragraphs[0]?.text;
  if (!source) return undefined;
  const sentences = source.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g)?.map(sentence => sentence.trim()) ?? [source];
  let result = "";
  for (const sentence of sentences) {
    const next = result ? `${result} ${sentence}` : sentence;
    if (result && next.length > max) break;
    result = next;
  }
  return result;
}
export function shortProductName(name: string) {
  return name.split(/\s[–—-]\s/)[0].replace(/^SafeReturn\s+/i, "").trim() || name;
}
/** schema.org Product built only from live catalog data (no ratings or reviews). */
export function productJsonLd(product: CatalogProduct, url: string, image?: string) {
  const cents = (value: string) => BigInt(value.replace(".", ""));
  const cheapest = product.variants.reduce((low, variant) => cents(variant.unit_price_pkr) < cents(low.unit_price_pkr) ? variant : low);
  const price = product.commerce_model === "single_qr" ? product.price_per_copy : cheapest.unit_price_pkr;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: metaDescription(product.description, 300),
    image,
    sku: product.variants[0]?.sku,
    brand: { "@type": "Brand", name: "SafeReturn" },
    offers: {
      "@type": "Offer",
      url,
      price,
      priceCurrency: "PKR",
      availability: product.checkout_available === false ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
    },
  };
}
export function jsonLdScript(data: unknown) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
