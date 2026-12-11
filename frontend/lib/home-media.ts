// Homepage image helpers. Cloudinary delivery URLs accept a transformation segment after
// `/image/upload/`; f_auto/q_auto pick the best format and quality for the browser.
// Non-Cloudinary URLs are returned unchanged.
const UPLOAD = "/image/upload/";

export function cloudinaryUrl(url: string, width: number): string {
  if (!url.startsWith("https://res.cloudinary.com/") || !url.includes(UPLOAD)) return url;
  return url.replace(UPLOAD, `${UPLOAD}f_auto,q_auto,c_limit,w_${width}/`);
}

export function cloudinarySrcSet(url: string, widths: readonly number[]): string | undefined {
  if (!url.startsWith("https://res.cloudinary.com/")) return undefined;
  return widths.map(width => `${cloudinaryUrl(url, width)} ${width}w`).join(", ");
}
