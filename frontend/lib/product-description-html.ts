const allowed = new Set(["P", "BR", "STRONG", "B", "EM", "I", "U", "UL", "OL", "LI", "H1", "H2", "H3", "H4", "BLOCKQUOTE", "A"]);

/** Sanitize editor and catalog HTML in the browser. The API also enforces its own allowlist. */
export function sanitizeProductDescriptionHtml(value: string | null | undefined): string {
  if (!value || typeof DOMParser === "undefined") return value ?? "";
  const document = new DOMParser().parseFromString(`<body>${value}</body>`, "text/html");
  const clean = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    if (!(node instanceof Element)) return "";
    const tag = node.tagName;
    if (["SCRIPT", "STYLE", "IFRAME", "OBJECT", "SVG", "MATH", "TEMPLATE"].includes(tag)) return "";
    const children = Array.from(node.childNodes, clean).join("");
    if (!allowed.has(tag)) return children;
    if (tag === "BR") return "<br>";
    if (tag !== "A") return `<${tag.toLowerCase()}>${children}</${tag.toLowerCase()}>`;
    const href = node.getAttribute("href") ?? "";
    try {
      const url = new URL(href, window.location.origin);
      if (!["http:", "https:", "mailto:"].includes(url.protocol)) return `<a>${children}</a>`;
      const target = node.getAttribute("target") === "_blank" ? ' target="_blank" rel="nofollow noopener noreferrer"' : ' rel="nofollow noopener noreferrer"';
      return `<a href="${url.href.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"${target}>${children}</a>`;
    } catch { return `<a>${children}</a>`; }
  };
  return Array.from(document.body.childNodes, clean).join("");
}

export function descriptionEditorValue(value: string | null | undefined): string {
  const safe = sanitizeProductDescriptionHtml(value);
  if (!safe || /<\/?(?:p|br|strong|b|em|i|u|ul|ol|li|h[1-4]|blockquote|a)(?:\s|>)/i.test(safe)) return safe;
  // Legacy plain text becomes editable paragraphs while preserving line breaks.
  return `<p>${safe.replaceAll("\n", "<br>")}</p>`;
}
