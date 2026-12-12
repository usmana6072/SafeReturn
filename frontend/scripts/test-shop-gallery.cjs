// Exercise the production product details gallery against isolated catalog fixtures.
const assert = require("node:assert/strict");
const http = require("node:http");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { chromium } = require("@playwright/test");

const base = "http://127.0.0.1:3491";
const api = "http://127.0.0.1:8118";
// 80x60 solid PNG (not 1x1: with srcset width descriptors the browser divides an image's size by its pixel density, so a 1px fixture reports naturalWidth 0).
const png = (() => { const zlib = require("node:zlib"), w = 80, h = 60, raw = Buffer.alloc((w * 3 + 1) * h, 0x9b);
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]); })();
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const product = (sku, count) => ({
  product_id: id(sku.length + count), slug: sku.toLowerCase(), name: `Gallery test ${sku}`, description: null,
  commerce_model: "single_qr", qr_type: "lost", checkout_available: true, checkout_unavailable_reasons: [],
  featured: false, catalog_version: 1, price_per_copy: "100.00", max_order_copies: 10,
  category: { id: id(90), slug: "qr-stickers", name: "QR Stickers" },
  images: Array.from({ length: count }, (_, index) => ({
    url: `https://res.cloudinary.com/synthetic/image/upload/v1/${sku.toLowerCase()}-${index + 1}.png`,
    alt_text: `${sku} image ${index + 1}`, is_primary: index === 0,
  })),
  variants: [{ variant_id: id(sku.length + 50), sku, name: "35 mm", currency_code: "PKR", unit_price_pkr: "100.00" }],
});
const products = new Map([
  ["GALLERY-2", product("GALLERY-2", 2)],
  ["GALLERY-3", product("GALLERY-3", 3)],
  ["GALLERY-6", product("GALLERY-6", 6)],
  ["GALLERY-1", product("GALLERY-1", 1)],
  ["GALLERY-0", product("GALLERY-0", 0)],
  ["GALLERY-BROKEN", { ...product("GALLERY-BROKEN", 1), images: [{ ...product("GALLERY-BROKEN", 1).images[0], url: "https://res.cloudinary.com/synthetic/image/upload/v1/broken-image.png" }] }],
]);
const server = http.createServer((req, res) => {
  const sku = decodeURIComponent(new URL(req.url, api).pathname.split("/").at(-1) || "");
  const value = products.get(sku);
  res.writeHead(value ? 200 : 404, { "content-type": "application/json" });
  res.end(JSON.stringify(value ?? { detail: "not found" }));
});
const assertNoOverflow = async (page, width) => {
  await page.setViewportSize({ width, height: 850 });
  await page.locator(".shop-gallery-main-image.is-loaded").waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `page overflow at ${width}px`);
  assert.equal(await page.locator(".shop-gallery-main-image").evaluate(el => getComputedStyle(el).objectFit), "contain");
  assert.equal(await page.locator(".shop-gallery-main-image").evaluate(el => el.naturalWidth > 0), true, "selected product image failed to load");
  assert.equal(await page.locator(".shop-gallery-loading").count(), 0, "loading status should clear after image loads");
};

(async () => {
  let next, browser;
  try {
    await new Promise((resolve, reject) => server.once("error", reject).listen(8118, "127.0.0.1", resolve));
    next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "3491"], {
      windowsHide: true, stdio: ["ignore", "inherit", "inherit"],
      env: { ...process.env, SAFERETURN_API_ORIGIN: api, SAFERETURN_WEB_ORIGIN: base, NEXT_TELEMETRY_DISABLED: "1" },
    });
    let ready = false;
    for (let attempt = 0; attempt < 80; attempt++) {
      try { if ((await fetch(base)).ok) { ready = true; break; } } catch { /* Wait for next start. */ }
      await delay(250);
    }
    assert(ready, "Next production server did not start");
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
    const pageErrors = [];
    const consoleErrors = [];
    const imageResponses = [];
    page.on("pageerror", error => pageErrors.push(String(error)));
    page.on("console", message => {
      if (message.type() !== "error") return;
      const text = message.text();
      if (!/404|failed to load resource/i.test(text)) consoleErrors.push(text);
    });
    page.on("response", response => { if (response.url().includes("res.cloudinary.com")) imageResponses.push([response.url(), response.status()]); });
    await page.route("https://res.cloudinary.com/**", route => {
      if (route.request().url().includes("broken-image")) return route.fulfill({ status: 404, contentType: "text/plain", body: "not found" });
      return route.fulfill({ status: 200, contentType: "image/png", body: png });
    });

    await page.goto(`${base}/shop/GALLERY-2`);
    const gallery = page.locator(".shop-image-gallery");
    await gallery.waitFor();
    await assertNoOverflow(page, 390);
    await assertNoOverflow(page, 1440);
    const counter = gallery.locator(".shop-gallery-counter");
    assert.equal(await counter.textContent(), "1 / 2");
    assert.equal(await gallery.locator(".shop-gallery-thumbnail").count(), 2);
    await gallery.getByRole("button", { name: "Next image" }).click();
    assert.equal(await counter.textContent(), "2 / 2");
    assert.equal(await gallery.locator(".shop-gallery-main-image").getAttribute("alt"), "GALLERY-2 image 2");
    await gallery.getByRole("button", { name: "Next image" }).click();
    assert.equal(await counter.textContent(), "1 / 2", "next wraps from last to first");
    await gallery.getByRole("button", { name: "Previous image" }).click();
    assert.equal(await counter.textContent(), "2 / 2", "previous wraps from first to last");
    await gallery.getByRole("button", { name: "Image 1: GALLERY-2 image 1" }).click();
    assert.equal(await counter.textContent(), "1 / 2", "thumbnail selects its image");
    assert.equal(await gallery.locator('[aria-pressed="true"]').count(), 1);

    await page.goto(`${base}/shop/GALLERY-3`);
    const gallery3 = page.locator(".shop-image-gallery");
    assert.equal(await gallery3.locator(".shop-gallery-thumbnail").count(), 3);
    await gallery3.getByRole("button", { name: "Image 3: GALLERY-3 image 3" }).click();
    assert.equal(await gallery3.locator(".shop-gallery-counter").textContent(), "3 / 3");

    await page.goto(`${base}/shop/GALLERY-6`);
    await page.setViewportSize({ width: 320, height: 850 });
    const strip = page.locator(".shop-gallery-thumbnails");
    assert.equal(await strip.locator(".shop-gallery-thumbnail").count(), 6);
    await page.waitForFunction(() => {
      const element = document.querySelector(".shop-gallery-thumbnails");
      return element instanceof HTMLElement && element.clientWidth > 0;
    });
    const stripMetrics = await strip.evaluate(el => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
    assert.equal(stripMetrics.scrollWidth > stripMetrics.clientWidth, true, `mobile thumbnail strip should scroll horizontally when needed: ${JSON.stringify(stripMetrics)}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "thumbnail scrolling should not overflow the page");

    await page.goto(`${base}/shop/GALLERY-1`);
    const gallery1 = page.locator(".shop-image-gallery");
    assert.equal(await gallery1.locator(".shop-gallery-thumbnail, .shop-gallery-control, .shop-gallery-counter").count(), 0);
    assert.equal(await gallery1.locator(".shop-gallery-main-image").getAttribute("alt"), "GALLERY-1 image 1");

    await page.goto(`${base}/shop/GALLERY-0`);
    assert.equal(await page.locator(".shop-gallery-fallback").textContent().then(text => text.includes("Gallery test GALLERY-0")), true);
    assert.equal(await page.locator(".shop-gallery-control").count(), 0);

    await page.goto(`${base}/shop/GALLERY-BROKEN`);
    await page.waitForTimeout(500);
    const brokenState = await page.locator(".shop-gallery-main-image").evaluate(el => ({ complete: el.complete, naturalWidth: el.naturalWidth, src: el.currentSrc })).catch(() => null);
    assert.equal(await page.locator(".shop-gallery-fallback").count(), 1, `broken image did not show fallback; state=${JSON.stringify(brokenState)} responses=${JSON.stringify(imageResponses)} html=${await page.locator(".shop-gallery-stage").innerHTML()}`);
    await page.getByText("Image unavailable", { exact: true }).waitFor();
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
    console.log("PASS product gallery: 2/3/6 images, thumbnail selection and mobile strip scrolling, counter, looping controls, one/no image fallbacks, broken-image fallback, 320/390/1440px overflow and contain sizing, no runtime or unexpected console errors.");
  } finally {
    await browser?.close();
    next?.kill();
    server.close();
    server.closeAllConnections();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
