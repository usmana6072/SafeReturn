"""Small allowlist sanitizer for customer-facing product descriptions."""

import re
from html import escape, unescape
from html.parser import HTMLParser
from urllib.parse import urlsplit


class _DescriptionSanitizer(HTMLParser):
    allowed = {"p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li", "h1", "h2", "h3", "h4", "blockquote", "a"}
    void = {"br"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.stack: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag not in self.allowed:
            return
        if tag == "a":
            href = dict(attrs).get("href", "")
            parsed = urlsplit(href)
            if parsed.scheme not in {"https", "http", "mailto"} or (parsed.scheme in {"http", "https"} and not parsed.netloc):
                self.parts.append("<a>")
            else:
                self.parts.append(f'<a href="{escape(href, quote=True)}" rel="nofollow noopener noreferrer">')
        else:
            self.parts.append(f"<{tag}>")
        if tag not in self.void:
            self.stack.append(tag)

    def handle_endtag(self, tag):
        if tag in self.stack:
            while self.stack:
                current = self.stack.pop()
                self.parts.append(f"</{current}>")
                if current == tag:
                    break

    def handle_data(self, data):
        self.parts.append(escape(data))

    def finish(self):
        self.close()
        while self.stack:
            self.parts.append(f"</{self.stack.pop()}>")
        return "".join(self.parts)


def sanitize_product_description(value: str | None) -> str | None:
    if value is None:
        return None
    # The previous editor stored pasted source as escaped text. Recover only
    # recognizable escaped HTML, then pass it through the same strict allowlist.
    if re.search(r"&lt;/?(?:p|div|h[1-4]|strong|b|em|i|u|ul|ol|li|br|a|blockquote)\b", value, re.IGNORECASE) and "&gt;" in value.lower():
        value = unescape(value)
    parser = _DescriptionSanitizer()
    parser.feed(value[:4000])
    return parser.finish()
