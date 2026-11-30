from app.core.product_description import sanitize_product_description


def test_description_keeps_supported_formatting_and_safe_links():
    result = sanitize_product_description(
        '<h2>Sticker</h2><p>A <strong>bold</strong> item.</p>'
        '<ol><li>One</li></ol><a href="https://example.com">Details</a>'
    )
    assert result == (
        '<h2>Sticker</h2><p>A <strong>bold</strong> item.</p>'
        '<ol><li>One</li></ol>'
        '<a href="https://example.com" rel="nofollow noopener noreferrer">Details</a>'
    )


def test_description_removes_executable_markup_and_attributes():
    result = sanitize_product_description(
        '<p onclick="alert(1)">Safe</p><script>alert(1)</script>'
        '<a href="javascript:alert(1)" target="_blank">Click</a>'
        '<iframe src="https://example.com"></iframe>'
    )
    assert result == '<p>Safe</p>alert(1)<a>Click</a>'
    assert "onclick" not in result and "javascript:" not in result and "iframe" not in result


def test_description_keeps_legacy_plain_text_readable():
    assert sanitize_product_description("Legacy product description") == "Legacy product description"
    assert sanitize_product_description("A < B & C") == "A &lt; B &amp; C"


def test_description_recovers_escaped_html_source_and_still_sanitizes_it():
    result = sanitize_product_description(
        "&lt;div style=&quot;color:red&quot;&gt;"
        "&lt;h2 onclick=&quot;bad()&quot;&gt;SafeReturn&lt;/h2&gt;"
        "&lt;p&gt;A &lt;strong&gt;formatted&lt;/strong&gt; description&lt;/p&gt;"
        "&lt;script&gt;bad()&lt;/script&gt;&lt;/div&gt;"
    )
    assert result == "<h2>SafeReturn</h2><p>A <strong>formatted</strong> description</p>bad()"
    assert "onclick" not in result and "<script" not in result and "style=" not in result
