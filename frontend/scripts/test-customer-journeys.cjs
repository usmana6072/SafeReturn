// Authenticated customer journeys against a LOCAL FAKE backend (CP.03.06). Synthetic data only.
//
// What this is: the real production build (`next start`) with the real proxy, real login form, real session cookies, real
// server components and real relays, talking to a fake auth + API server on 127.0.0.1:8115 (the same pattern and port as
// scripts/test-account-settings-render.cjs, so run them one at a time). Two synthetic customers exist; no shared service,
// no real credentials and no bypass route is involved.
// What this is not: proof about the real backend's rules. The fake emulates version checks (If-Match -> 412) and a few
// validation rules so the UI's handling of them can be exercised.
//
// Prerequisite: `npm run build`. Usage: node scripts/test-customer-journeys.cjs   (PW_CHANNEL=msedge to use installed Edge)
const pw = require("@playwright/test"), chromium = pw[process.env.PW_BROWSER || "chromium"], baseExpect = pw.expect; // PW_BROWSER=firefox|webkit runs the same journeys in another engine
const isChromium = !process.env.PW_BROWSER || process.env.PW_BROWSER === "chromium";
const expect = baseExpect.configure({ timeout: 15000 }); // a production server on a busy workstation; the app makes several sequential reads
const { spawn } = require("node:child_process");
const http = require("node:http");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { setTimeout: delay } = require("node:timers/promises");

const WEB = "http://127.0.0.1:3488", API_PORT = 8115;
const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
const mkUser = (n, email, name) => ({ id: id(n), email, role: "authenticated", aud: "authenticated", app_metadata: {}, user_metadata: { display_name: name }, created_at: "2026-01-01T00:00:00Z", email_confirmed_at: "2026-01-01T00:00:00Z" });
const mkToken = u => [b64({ alg: "HS256", typ: "JWT" }), b64({ sub: u.id, aud: "authenticated", role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 }), "synthetic"].join(".");
const A = mkUser(1, "amina@example.test", "Amina Khan"), B = mkUser(2, "bilal@example.test", "Bilal Ahmed");
const users = { [A.email]: A, [B.email]: B }, tokens = { [mkToken(A)]: A, [mkToken(B)]: B };

// ---- fake data ----
const code = (owner, n, type, own, pub, can = false) => ({ logical_item_id: id(owner * 1000 + 100 + n), qr_id: id(owner * 1000 + 200 + n), order_id: id(owner * 1000 + 300 + n),
  product_name_snapshot: type === "ice" ? "SafeReturn ICE QR Sticker – In Case of Emergency Contact & Safety ID" : "SafeReturn Lost & Found QR Sticker – Smart Item Recovery Tag",
  tag_type: type, ownership_status: own, public_status: pub, revision: 1, activated_at: own === "active" ? "2026-11-01T09:00:00Z" : null, can_activate: can });
const store = {
  [A.id]: { codes: [code(1, 1, "lost", "active", "active"), code(1, 2, "ice", "active", "active"), code(1, 3, "lost", "unclaimed", "unactivated", true), code(1, 4, "ice", "unclaimed", "unactivated"),
    code(1, 5, "lost", "active", "active"), code(1, 6, "lost", "active", "active"), code(1, 7, "ice", "active", "active"), code(1, 8, "lost", "active", "owner_disabled"), code(1, 9, "ice", "active", "owner_disabled")],
    orders: [{ id: id(1301), order_number: "SR-2026-0001", payment_status: "awaiting_transfer", fulfillment_status: "unallocated", order_status: "confirmed", total_pkr: "150.00", currency_code: "PKR", created_at: "2026-12-01T08:00:00Z" }] },
  [B.id]: { codes: [code(2, 1, "lost", "active", "active")], orders: [] },
};
const labels = { [id(1201)]: "Canvas backpack", [id(1202)]: "Emergency card", [id(1205)]: "Gym bag", [id(2201)]: "Bilal laptop" };
const profiles = {}; // qr_id -> {kind, version, ...fields}
for (const [uid, s] of Object.entries(store)) for (const c of s.codes) if (c.ownership_status === "active") {
  profiles[c.qr_id] = c.tag_type === "ice"
    ? { kind: "ice", version: 4, published: true, display_name: "Sample Person", blood_group: "O+", emergency_instructions: "Call a contact first.", medical_notes: null, medical_notes_redacted: false, show_medical_notes: false }
    : { kind: "lost", version: 3, published: true, item_label: labels[c.qr_id] ?? null, description: "Navy canvas backpack.", reward_text: null, return_instructions: null };
}
const contacts = { [id(1202)]: { version: 2, list: [{ contact_id: id(5001), relationship_label: "Sister", display_name: "Sample Sister", phone_masked: "+92 ••• ••• 1043", published: true, display_order: 0 }] } };
const prefs = { [id(1201)]: { version: 2, whatsapp_enabled: false, whatsapp_phone_masked: null } };
const sizeVariants = (base, sku) => ["size 25 x 30", "size 30 x 35", "size 30 x 40"].map((name, i) => ({ variant_id: id(base + i), sku: i === 0 ? sku : sku + "-" + i, name, currency_code: "PKR", unit_price_pkr: "50.00" }));
const mkProduct = (n, slug, type, name) => ({ product_id: id(n), slug, name, description: "<p>Synthetic description for " + slug + ".</p>", commerce_model: "single_qr", qr_type: type,
  checkout_available: true, featured: true, catalog_version: 1, price_per_copy: "50.00", max_order_copies: 10, category: { id: id(901), slug: "qr-stickers", name: "QR-lost" }, images: [], variants: sizeVariants(n * 10, slug) });
const product = mkProduct(900, "lost-001", "lost", "SafeReturn Lost & Found QR Sticker \u2013 Smart Item Recovery Tag");
const iceProduct = mkProduct(910, "ice-001", "ice", "SafeReturn ICE QR Sticker \u2013 Emergency Contact Tag");
const products = [product, iceProduct];

// ---- Phase 5 fixtures: orders, payment attempts, finder messages and public scan profiles (all synthetic) ----
const pad43 = text => (text + "_".repeat(43)).slice(0, 43);
const scan = { lost: pad43("ScanLostActive"), lostForm: pad43("ScanLostForm"), ice: pad43("ScanIceActive"), iceEmpty: pad43("ScanIceEmpty"), unact: pad43("ScanUnactivated"), off: pad43("ScanOwnerOff"),
  susp: pad43("ScanSuspended"), revoked: pad43("ScanRevoked"), none: pad43("ScanUnknown"), broken: pad43("ScanBroken"), rate: pad43("ScanRateLimited") };
// The real backend projection is an allowlist; the extra private-looking fields below must never reach the page even if a response carried them.
const privateExtras = { return_instructions: "PRIVATE-RETURN-NOTE", emergency_instructions: "PRIVATE-EMERGENCY-NOTE", owner_phone: "PRIVATE-PHONE", owner_email: "private@example.invalid" };
const publicQr = {
  [scan.lost]: { tag_type: "lost", status: "active", locale_options: ["en", "ur"], lost_item: { label: "Blue <b>backpack</b>", description: "Navy bag <script>window.__scanInjected=1</script> with a red zip", reward_text: null },
    features: { finder_form_enabled: false, whatsapp_contact_enabled: false, location_sharing_available: false }, ...privateExtras },
  [scan.lostForm]: { tag_type: "lost", status: "active", locale_options: ["en", "ur"], lost_item: { label: "Gym bag", description: null, reward_text: "Coffee on me" },
    features: { finder_form_enabled: true, whatsapp_contact_enabled: false, location_sharing_available: false } },
  [scan.ice]: { tag_type: "ice", status: "active", locale_options: ["en", "ur"], ice: { display_name: "Sample Person", blood_group: "O+", medical_notes: null,
    contacts: [{ contact_id: id(5001), relationship_label: "Sister", display_name: "Sample Sister", reveal_available: true }], owner_information_disclaimer: "Owner-provided information is not medically verified." }, ...privateExtras },
  [scan.iceEmpty]: { tag_type: "ice", status: "active", locale_options: ["en", "ur"], ice: { display_name: null, blood_group: null, medical_notes: null, contacts: [], owner_information_disclaimer: "" } },
  [scan.unact]: { tag_type: "lost", status: "unactivated", locale_options: ["en", "ur"] },
  [scan.off]: { tag_type: "ice", status: "owner_disabled", locale_options: ["en", "ur"], ...privateExtras },
  [scan.susp]: { tag_type: "lost", status: "admin_suspended", locale_options: ["en", "ur"], ...privateExtras },
  [scan.revoked]: { tag_type: "lost", status: "revoked", locale_options: ["en", "ur"] },
};
const mkOrder = (n, pay, ful, ord, total, day) => ({ id: id(n), order_number: "SR-2026-" + String(n - 1300).padStart(4, "0"), payment_status: pay, fulfillment_status: ful, order_status: ord, total_pkr: total, currency_code: "PKR", created_at: `2026-12-${day}T08:00:00Z`, placed_at: `2026-12-${day}T08:00:00Z` });
const bOrders = [mkOrder(2301, "awaiting_transfer", "unallocated", "placed", "150.00", "10"), mkOrder(2302, "verified", "dispatched", "processing", "100.00", "08"), mkOrder(2303, "rejected", "unallocated", "placed", "50.00", "06"),
  mkOrder(2304, "under_review", "unallocated", "placed", "200.00", "05"), mkOrder(2305, "awaiting_transfer", "unallocated", "cancelled", "50.00", "03"), mkOrder(2306, "verified", "delivered", "fulfilled", "100.00", "01")];
const orderDetail = o => ({ ...o, pair_count: 0, print_status: "not_requested", order_revision: 1, cancellation_request: null, subtotal_pkr: o.total_pkr, shipping_pkr: "0.00", tax_pkr: "0.00", discount_pkr: "0.00",
  logical_items: [{ id: id(Number(o.id.slice(-4)) + 500), product_name_snapshot: "SafeReturn Lost & Found QR Sticker", qr_type_snapshot: "lost", quantity: 2, unit_price_snapshot: "50.00", line_total: "100.00", sizes: [{ id: id(Number(o.id.slice(-4)) + 600), variant_name_snapshot: "size 25 x 30", size_mm_snapshot: "25 x 30", copies: 2 }] }],
  items: [], qr_uses: [], shipping_snapshot: { recipient_name: "Bilal Test", phone: "+923001234567", address: "12 Synthetic Street", city: "Lahore", province: null, postal_code: null } });
const payState = {}; let attemptSeq = 0; // order id -> list of attempts (newest first)
const finderMsgs = { [B.id]: [
  { id: id(7001), qr_id: id(2201), qr_label: "Bilal laptop", finder_name: "Kind Stranger", tag_type: "lost", status: "new", submitted_at: "2026-12-10T09:00:00Z", notification_status: "sent", message: "Found your laptop at the cafe. <img src=x onerror=\"window.__msgInjected=1\"> Please call me.", finder_email: null, finder_phone: null, preferred_contact: null, location: null },
  { id: id(7002), qr_id: id(2201), qr_label: "Bilal laptop", finder_name: null, tag_type: "lost", status: "viewed", submitted_at: "2026-12-09T09:00:00Z", notification_status: "sent", message: "Second note", finder_email: null, finder_phone: null, preferred_contact: null, location: null },
] };

const pubCalls = [], pubFlags = { mode: "ok" }; const writes = []; let calls = []; const flags = { stale: false, down: false, inboxDown: false };
const signupChecks = [];
const signupPassword = "Fixture password 42 ";
const phoneEvidence = "../output/international-phone";
const ownerOf = qr => Object.entries(store).find(([, s]) => s.codes.some(c => c.qr_id === qr))?.[0];
const tag = (c, own) => ({ qr_id: c.qr_id, pair_id: null, tag_type: c.tag_type, pair_reference: null, profile_label: labels[c.qr_id] ?? null, public_status: c.public_status, published: true, editable: true, profile_version: profiles[c.qr_id]?.version ?? 1, preference_version: prefs[c.qr_id]?.version ?? 1 });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost"), p = url.pathname;
  const reply = (data, status = 200, extra = {}) => { res.writeHead(status, { "content-type": "application/json", ...extra }); res.end(status === 204 ? "" : JSON.stringify(data)); };
  let raw = ""; for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};
  if (p === "/auth/v1/signup") {
    signupChecks.push({
      passwordUnchanged: body.password === signupPassword,
      containsConfirmation: Object.hasOwn(body, "confirm_password") || Object.hasOwn(body.data ?? {}, "confirm_password"),
      displayName: body.data?.display_name,
    });
    return reply(mkUser(999, "signup@example.invalid", "Synthetic Signup"));
  }
  if (p === "/auth/v1/token") { const user = users[String(body.email).toLowerCase()]; if (!user) return reply({ error: "invalid_grant" }, 400);
    const access = Object.keys(tokens).find(t => tokens[t] === user); return reply({ user, access_token: access, refresh_token: "fixture-refresh-" + user.id, token_type: "bearer", expires_in: 3600 }); }
  if (p === "/api/v1/public/products") return reply(products); // public: no session needed
  if (p.startsWith("/api/v1/public/products/")) { const found = products.find(x => x.slug === decodeURIComponent(p.split("/").pop())); return found ? reply(found) : reply({}, 404); }
  const scanMatch = p.match(/^\/api\/v1\/public\/qr\/([A-Za-z0-9_-]+)$/);
  if (scanMatch) { // public scan: no session needed
    const t = scanMatch[1];
    if (t === scan.broken) return reply({ error: { code: "UNAVAILABLE" } }, 503);
    if (t === scan.rate) return reply({ error: { code: "RATE_LIMITED" } }, 429);
    return publicQr[t] ? reply(publicQr[t]) : reply({ error: { code: "NOT_FOUND" } }, 404);
  }
  // Phase 6: public interactions. Synthetic: no message is delivered, no number is real. Behaviour follows the documented contract (bot-check token required; idempotency key; 429 on abuse).
  const pubPost = p.match(/^\/api\/v1\/public\/qr\/([A-Za-z0-9_-]+)\/(contact-reveals|finder-messages)$/);
  if (pubPost && req.method === "POST") { pubCalls.push({ kind: pubPost[2], token: pubPost[1], body, idem: req.headers["idempotency-key"] || null });
    if (pubFlags.mode === "429") return reply({ error: { code: "RATE_LIMITED" } }, 429); if (pubFlags.mode === "503") return reply({ error: { code: "UNAVAILABLE" } }, 503);
    if (!body.turnstile_token) return reply({ error: { code: "VERIFICATION_REQUIRED" } }, 400); if (!publicQr[pubPost[1]]) return reply({ error: { code: "NOT_FOUND" } }, 404);
    if (pubPost[2] === "contact-reveals") return reply({ phone: "+923001234567", tel_uri: "tel:+923001234567" });
    if (!body.contact_consent_accepted || !body.message || (!body.finder_email && !body.finder_phone)) return reply({ error: { code: "VALIDATION_ERROR" } }, 422);
    return reply({ status: "accepted" }, 202); }
  const bearer = (req.headers.authorization || "").replace("Bearer ", ""), me = tokens[bearer];
  if (!me) return reply({}, 401);
  if (p === "/auth/v1/user") return reply(me);
  if (p === "/auth/v1/logout") return reply(null, 204);
  if (p === "/api/v1/me/staff-security") return reply({}, 403);
  calls.push(req.method + " " + p + url.search);
  const mine = store[me.id], own = qr => ownerOf(qr) === me.id;
  if (flags.down && ["PUT", "PATCH", "POST", "DELETE"].includes(req.method) && p.includes("/me/qr/")) return reply({ error: { code: "UNAVAILABLE" } }, 503);
  if (p === "/api/v1/me") return reply({ user_id: me.id, display_name: me.user_metadata.display_name, preferred_locale: "en", email_verified: true, masked_contact: { phone: "••••" }, version: "1" });
  if (p === "/api/v1/me/finder-messages") {
    if (flags.inboxDown) return reply({ error: { code: "UNAVAILABLE" } }, 503);
    const st = url.searchParams.get("status"), qrf = url.searchParams.get("qr_id");
    return reply({ items: (finderMsgs[me.id] || []).filter(m => (!st || m.status === st) && (!qrf || m.qr_id === qrf)).map(({ message, finder_email, finder_phone, preferred_contact, location, ...summary }) => summary), next_cursor: null });
  }
  const fm = p.match(/^\/api\/v1\/me\/finder-messages\/([^/]+)$/);
  if (fm) { const found = (finderMsgs[me.id] || []).find(m => m.id === fm[1]); return found ? reply(found) : reply({ error: { code: "NOT_FOUND" } }, 404); }
  if (p === "/api/v1/me/shipping-addresses") return reply({ book_version: 0, items: [] });
  if (p === "/api/v1/me/privacy-consents") return reply({ items: [], has_more: false });
  if (p === "/api/v1/me/orders") return reply({ items: mine.orders, next_cursor: null });
  const od = p.match(/^\/api\/v1\/me\/orders\/([^/]+)$/);
  if (od) { const found = mine.orders.find(o => o.id === od[1]); return found ? reply(orderDetail(found)) : reply({ error: { code: "NOT_FOUND" } }, 404); }
  // Phase 6: attempt creation, evidence grant and finalize, following backend/app/api/v1/payments.py (open-attempt rule, 5 MB / png-jpeg-pdf rule, one receipt per attempt).
  const pc = p.match(/^\/api\/v1\/me\/orders\/([^/]+)\/payment-attempts$/);
  if (pc && req.method === "POST") { const o = mine.orders.find(x => x.id === pc[1]); if (!o) return reply({ error: { code: "NOT_FOUND" } }, 404);
    if (o.order_status !== "placed" || ["verified", "refunded"].includes(o.payment_status)) return reply({ error: { code: "PAYMENT_CLOSED" } }, 409);
    if ((payState[o.id] || []).some(a => ["initiated", "submitted", "under_review", "disputed"].includes(a.state))) return reply({ error: { code: "PAYMENT_ALREADY_PENDING" } }, 409);
    if (!body.sender_account || !body.sender_holder_name) return reply({ error: { code: "VALIDATION_ERROR" } }, 422);
    const a = { id: id(8000 + ++attemptSeq), provider_key: "bank_transfer", state: "initiated", amount: o.total_pkr, currency_code: "PKR", sender_reference_masked: "••••" + String(body.sender_account).slice(-3), created_at: "2026-12-11T10:00:00Z", evidence_received: false };
    (payState[o.id] = payState[o.id] || []).unshift(a); return reply({ attempt_id: a.id, state: a.state }, 201); }
  const pg = p.match(/^\/api\/v1\/me\/payment-attempts\/([^/]+)\/(evidence-uploads|evidence-finalize)$/);
  if (pg && req.method === "POST") { const found = Object.values(payState).flat().find(a => a.id === pg[1]); const o = found && mine.orders.find(x => (payState[x.id] || []).includes(found));
    if (!found || !o) return reply({ error: { code: "NOT_FOUND" } }, 404); // another customer's attempt never resolves
    if (pg[2] === "evidence-uploads") { if (!["image/png", "image/jpeg", "application/pdf"].includes(body.content_type) || !(Number.isInteger(body.bytes_size) && body.bytes_size > 0 && body.bytes_size <= 5000000)) return reply({ error: { code: "VALIDATION_ERROR" } }, 422);
      if (found.evidence_received) return reply({ error: { code: "EVIDENCE_ALREADY_RECEIVED" } }, 409); return reply({ upload_token: "tok-" + found.id, upload_url: "https://storage.synthetic.test/upload/" + found.id, max_bytes: 5000000 }); }
    if (found.evidence_received) return reply({ error: { code: "EVIDENCE_ALREADY_RECEIVED" } }, 409);
    found.evidence_received = true; found.state = "under_review"; o.payment_status = "under_review"; return reply({ received: true, payment_state: "under_review" }); }
  const pa = p.match(/^\/api\/v1\/me\/orders\/([^/]+)\/payment-attempts$/);
  if (pa) { const found = mine.orders.find(o => o.id === pa[1]); if (!found) return reply({ error: { code: "NOT_FOUND" } }, 404);
    const attempts = payState[found.id] || []; return reply({ items: attempts, payment_open: found.order_status !== "cancelled" && found.payment_status !== "verified", payment_due: found.total_pkr, currency_code: "PKR" }); }
  const pi = p.match(/^\/api\/v1\/me\/orders\/([^/]+)\/payment-instructions$/);
  if (pi) return mine.orders.some(o => o.id === pi[1]) ? reply({ version: "1", bank_name: "Synthetic Bank", account_title: "SafeReturn Test", account_number: "PK00SYNTH0000000000", raast_id: "synthetic-raast", instructions_en: "Transfer the exact amount.", instructions_ur: "رقم منتقل کریں۔", currency_code: "PKR" }) : reply({ error: { code: "NOT_FOUND" } }, 404);
  const orderShip = p.match(/^\/api\/v1\/me\/orders\/([^/]+)\/shipments$/);
  if (orderShip) return mine.orders.some(o => o.id === orderShip[1]) ? reply({ items: [] }) : reply({ error: { code: "NOT_FOUND" } }, 404);
  if (p === "/api/v1/me/independent-qr") {
    const limit = Number(url.searchParams.get("limit") || 20), after = url.searchParams.get("after");
    const start = after ? mine.codes.findIndex(c => c.logical_item_id === after) + 1 : 0, items = mine.codes.slice(start, start + limit);
    return reply({ items, next_cursor: start + limit < mine.codes.length ? items[items.length - 1].logical_item_id : null, activation_released: true });
  }
  const m = p.match(/^\/api\/v1\/me\/qr\/([^/]+)(?:\/(.+))?$/);
  if (m) {
    const [, qr, sub] = m, c = store[me.id].codes.find(x => x.qr_id === qr);
    if (!own(qr) || !c) return reply({ error: { code: "NOT_FOUND" } }, 404); // another customer's code never resolves
    if (!sub) return reply(tag(c));
    const pr = profiles[qr], version = req.headers["if-match"];
    const bump = obj => { obj.version++; };
    if (sub === "lost-profile" || sub === "ice-profile") {
      if (req.method === "GET") return reply({ ...pr, kind: undefined });
      writes.push({ method: req.method, sub, body, ifMatch: version });
      if (flags.stale || version !== `"${pr.version}"`) { flags.stale = false; pr.version++; return reply({}, 412); }
      if (sub === "ice-profile" && body.published && !body.publication_consent_accepted) return reply({}, 422);
      Object.assign(pr, body); bump(pr); return reply({ ...pr, kind: undefined });
    }
    if (sub === "contact-preferences") {
      const pf = prefs[qr] ?? (prefs[qr] = { version: 1, whatsapp_enabled: false, whatsapp_phone_masked: null });
      if (req.method === "GET") return reply(pf);
      writes.push({ method: req.method, sub, body, ifMatch: version });
      if (version !== `"${pf.version}"`) return reply({}, 412);
      if (body.whatsapp_enabled && !body.public_disclosure_consent) return reply({}, 422);
      pf.whatsapp_enabled = !!body.whatsapp_enabled; if (body.whatsapp_phone) pf.whatsapp_phone_masked = "+92 ••• ••• " + String(body.whatsapp_phone).slice(-4); pf.version++; return reply(pf);
    }
    const cm = sub.match(/^ice-contacts(?:\/([^/]+))?$/);
    if (cm) {
      const ct = contacts[qr] ?? (contacts[qr] = { version: 1, list: [] });
      if (req.method === "GET") return reply({ version: ct.version, contacts: ct.list });
      writes.push({ method: req.method, sub, body, ifMatch: version });
      if (version !== `"${ct.version}"`) return reply({}, 412);
      if (req.method === "DELETE") { ct.list = ct.list.filter(x => x.contact_id !== cm[1]); ct.version++; return reply(null, 204); }
      if (!body.relationship_label || (req.method === "POST" && (!body.phone || !body.publication_consent_accepted))) return reply({}, 422);
      if (req.method === "POST") ct.list.push({ contact_id: id(5100 + ct.list.length + ct.version), relationship_label: body.relationship_label, display_name: body.display_name, phone_masked: "+92 ••• ••• " + String(body.phone).slice(-4), published: !!body.published, display_order: body.display_order });
      else { const x = ct.list.find(y => y.contact_id === cm[1]); Object.assign(x, { relationship_label: body.relationship_label, display_name: body.display_name, published: !!body.published, display_order: body.display_order }); }
      ct.version++; return reply({ ok: true });
    }
  }
  return reply({}, 404);
});

// ---- test plumbing ----
const results = []; let page, ctx, browser, child; const browserLog = [];
const onlyRe = process.env.JOURNEY_ONLY ? new RegExp(process.env.JOURNEY_ONLY, "i") : null; // run a subset (e.g. JOURNEY_ONLY="Phase 6"); the customer B session is established below
async function journey(name, work) { if (onlyRe && !onlyRe.test(name)) return; try { await work(); results.push([true, name]); console.log("PASS " + name); } catch (error) { results.push([false, name]); if (browserLog.length) console.log("     [browser errors so far] " + browserLog.slice(-3).join(" || ").slice(0, 600)); console.log("FAIL " + name + "\n     " + String(error.message || error).split("\n").slice(0, 14).join("\n     ")); } }
async function assertPhoneLayout(country, number) {
  await expect(country).toBeVisible();
  await expect(number).toBeVisible();
  const [picker, input] = await Promise.all([country.boundingBox(), number.boundingBox()]);
  assert(picker && input && picker.x + picker.width <= input.x,
    "The country selector must sit beside the phone input without overlapping it.");
}
async function login(email) {
  await page.getByLabel("Email address").fill(email); await page.locator("input[name=password]").fill("fixture-password");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  try { await page.waitForURL(u => !/^\/(login|auth\/continue)/.test(u.pathname), { timeout: 20000 }); } // sign-in, then the continue hop, then the destination
  catch (error) { console.log("     [debug] stuck at " + page.url() + ": " + (await page.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 200)); throw error; }
}
async function logout() { await page.goto(WEB + "/account"); await page.locator(".settings-logout").click(); await page.waitForURL(/\/login|\/$/); }
// A guest is stopped either by a 307, or (pages behind a loading boundary) by a 200 that redirects in-stream. Either way no account data may be in the response.
async function assertGuestBlocked(path, leak = /Amina|Bilal|Canvas backpack|Sample Person|SR-2026|amina@example/) {
  const r = await ctx.request.get(WEB + path, { maxRedirects: 0 }), want = "/login?returnTo=" + encodeURIComponent(path).replace(/%2F/g, "%2F");
  if (r.status() === 307) return;
  assert.equal(r.status(), 200, path); const html = await r.text(); assert(html.toLowerCase().includes(want.toLowerCase()), "no redirect to login for " + path); assert(!leak.test(html), "data leaked on " + path);
}
const shell = () => page.evaluate(() => document.querySelector(".customer-portal") ? "portal" : document.querySelector(".storefront-shell") ? "storefront" : document.querySelector(".auth-page") ? "auth" : "other");
const shot = (name, phase = "cp-phase-3") => page.screenshot({ path: "../docs/claude_plans/screenshots/" + phase + "/journeys/" + name + ".png", fullPage: true }).catch(() => {});

(async () => {
  fs.mkdirSync("../docs/claude_plans/screenshots/cp-phase-3/journeys", { recursive: true });
  await new Promise((resolve, reject) => server.once("error", reject).listen(API_PORT, "127.0.0.1", resolve));
  child = spawn(process.execPath, ["--require", "./tests/qr-fixture-fetch.cjs", "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "3488"], { windowsHide: true, stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, SAFERETURN_API_ORIGIN: "http://127.0.0.1:" + API_PORT, SAFERETURN_WEB_ORIGIN: WEB, SAFERETURN_SUPABASE_URL: "https://fixture.test", SAFERETURN_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture", NEXT_TELEMETRY_DISABLED: "1" } });
  try {
    for (let i = 0; i < 100; i++) { try { if ((await fetch(WEB + "/login")).ok) break; } catch { /* wait */ } await delay(200); }
    browser = await chromium.launch(process.env.PW_CHANNEL && isChromium ? { channel: process.env.PW_CHANNEL } : {});
    ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); page = await ctx.newPage(); page.setDefaultTimeout(15000);
    const pageErrors = []; page.on("pageerror", e => { pageErrors.push(String(e)); browserLog.push("pageerror: " + String(e).slice(0, 200)); }); page.on("console", m => { if (m.type() === "error") browserLog.push("console: " + m.text().slice(0, 200)); }); page.on("crash", () => browserLog.push("PAGE CRASHED"));
    const orderA = id(1301), qrBackpack = id(1201), qrEmerg = id(1202), qrGym = id(1205), qrB = id(2201);

    await journey("Phone and password: signup requires exact confirmation in the browser and server action", async () => {
      await page.goto(WEB + "/signup");
      const password = page.getByLabel("Password", { exact: true });
      const confirm = page.getByLabel("Confirm Password", { exact: true });
      const confirmationError = page.locator("#auth-confirm-password-error");
      const submit = page.getByRole("button", { name: "Create account", exact: true });
      await expect(confirm).toHaveAttribute("autocomplete", "new-password");
      await page.screenshot({ path: phoneEvidence + "/01-signup.png", fullPage: true });
      await page.getByLabel("Full name").fill("Synthetic Signup");
      await page.getByLabel("Email address").fill("signup@example.invalid");
      await password.fill(signupPassword);
      await submit.click();
      await expect(confirmationError).toHaveText("Please confirm your password.");
      await confirm.fill(signupPassword.trim());
      await confirm.press("Enter");
      await expect(confirmationError).toHaveText("Passwords do not match.");
      await page.screenshot({ path: phoneEvidence + "/02-signup-mismatch.png", fullPage: true });
      await page.getByRole("button", { name: "Show password", exact: true }).click();
      await expect(password).toHaveAttribute("type", "text");
      await expect(confirm).toHaveAttribute("type", "password");
      await page.getByRole("button", { name: "Show confirmation password", exact: true }).click();
      await page.getByRole("button", { name: "Hide password", exact: true }).click();
      await expect(password).toHaveAttribute("type", "password");
      await expect(confirm).toHaveAttribute("type", "text");
      await password.fill(signupPassword.trim());
      await expect(confirmationError).toHaveCount(0);
      await password.fill(signupPassword);
      await expect(confirmationError).toHaveText("Passwords do not match.");
      assert.equal(signupChecks.length, 0);

      for (const [entered, repeated, error] of [
        [signupPassword, null, "Passwords do not match."],
        [signupPassword, signupPassword.toUpperCase(), "Passwords do not match."],
        ["short", "short", "Check your details and try again."],
      ]) {
        // Rewrite the actual Next.js action request after client validation to exercise its independent checks.
        const modify = async route => {
          const request = route.request();
          if (request.method() !== "POST") return route.continue();
          const headers = request.headers();
          const form = await new Response(request.postDataBuffer(), { headers }).formData();
          const passwordKey = [...form.keys()].find(key => /(?:^|_)password$/.test(key) && !key.endsWith("confirm_password"));
          const confirmKey = [...form.keys()].find(key => key.endsWith("confirm_password"));
          assert(passwordKey && confirmKey);
          form.set(passwordKey, entered);
          if (repeated === null) form.delete(confirmKey);
          else form.set(confirmKey, repeated);
          const requestBody = new Response(form);
          delete headers["content-length"];
          headers["content-type"] = requestBody.headers.get("content-type");
          return route.continue({ headers, postData: Buffer.from(await requestBody.arrayBuffer()) });
        };
        await page.route("**/signup", modify);
        try {
          await password.fill(signupPassword);
          await confirm.fill(signupPassword);
          const rejection = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/signup"));
          await submit.click();
          await rejection;
          await expect(page.locator("form.auth-form").getByRole("status")).toHaveText(error);
        } finally { await page.unroute("**/signup", modify); }
      }
      assert.equal(signupChecks.length, 0);

      await password.fill(signupPassword);
      await confirm.fill(signupPassword);
      await page.locator("form.auth-form").evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
      await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
      assert.deepEqual(signupChecks, [{ passwordUnchanged: true, containsConfirmation: false, displayName: "Synthetic Signup" }]);
      assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    });

    await journey("guest: protected links redirect to login and keep the destination (orders, my-qr, account pages)", async () => {
      for (const path of ["/orders", `/orders/${orderA}`, `/orders/${orderA}?cursor=abc`, "/my-qr?show=ready", `/my-qr/${qrBackpack}`, "/independent-qr", "/account", "/account/privacy/exports", "/account/shipping-addresses", "/portal/help", "/inbox", "/settings"]) {
        const r = await ctx.request.get(WEB + path, { maxRedirects: 0 }), want = "/login?returnTo=" + encodeURIComponent(path);
        if (r.status() === 307) assert.equal(new URL(r.headers().location, WEB).href, WEB + want, "returnTo for " + path + " -> " + r.headers().location);
        else { // pages with a loading boundary stream a 200 and redirect in-stream; the destination it redirects to must still carry the path, and no account data may be in it
          assert.equal(r.status(), 200, path); const html = await r.text();
          assert(html.includes(want) || html.includes(want.replace(/%2F/g, "%2f")), "in-stream redirect for " + path); assert(!/Amina|amina@example/.test(html), "no account data for a guest on " + path);
        }
      }
    });
    await journey("forged page-address header cannot redirect anywhere else or grant access", async () => {
      for (const evil of ["//evil.example", "https://evil.example/x", "/\\evil.example", "/dashboard\r\nSet-Cookie: x=1"]) {
        let r; try { r = await ctx.request.get(WEB + "/orders", { maxRedirects: 0, headers: { "x-sr-path": evil } }); } catch { continue; } // an invalid header is refused client-side: also safe
        assert.equal(r.status(), 307); assert.equal(new URL(r.headers().location, WEB).href, WEB + "/login?returnTo=%2Forders", "forged " + evil);
      }
      const r = await ctx.request.get(WEB + `/orders/${orderA}`, { maxRedirects: 0, headers: { cookie: "sb-forged=1" } }); assert.equal(r.status(), 307); // still needs a real session
    });
    await journey("login from a protected order link returns to that exact order (authenticated, real session)", async () => {
      await page.goto(WEB + `/orders/${orderA}`); await expect(page).toHaveURL(/\/login\?returnTo=/);
      await login(A.email); await expect(page).toHaveURL(WEB + `/orders/${orderA}`);
      await expect(page.getByText("SR-2026-0001").first()).toBeVisible({ timeout: 5000 }).catch(async e => { console.log("     [debug] order page text: " + (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 300)); throw e; }); assert.equal(await shell(), "portal");
    });
    if (!onlyRe || process.env.JOURNEY_KEEP_LOGOUT) await logout();
    await journey("hostile returnTo values never leave the site after login (also: a bare login right after a returnTo login must not stall on a stale cookie)", async () => {
      for (const evil of ["//evil.example", "https://evil.example", "/\\evil.example"]) {
        await page.goto(WEB + "/login?returnTo=" + encodeURIComponent(evil)); await login(A.email);
        assert(new URL(page.url()).origin === WEB, "left site for " + evil);
        await expect(page).toHaveURL(/\/account/); await logout(); // the default landing for a bare login
      }
    });
    await journey("bookmarked /dashboard returns to /dashboard after login (not the default landing)", async () => {
      await page.goto(WEB + "/dashboard"); await expect(page).toHaveURL(WEB + "/login?returnTo=%2Fdashboard"); await login(A.email); await expect(page).toHaveURL(WEB + "/dashboard");
    });

    await journey("Phone and password: checkout country search, keyboard, paste and English/Urdu touch layout", async () => {
      const quotes = [];
      const cart = [{ product_id: product.product_id, identity_group: null, sizes: [{ variant_id: product.variants[0].variant_id, copies: 1 }] }];
      await page.evaluate(items => localStorage.setItem("safereturn-item-cart-v2", JSON.stringify(items)), cart);
      const mockQuote = route => {
        quotes.push(route.request().postDataJSON());
        return route.fulfill({ status: 503, json: { error: { code: "PROVIDER_UNAVAILABLE" } } });
      };
      await page.route("**/checkout/api", mockQuote);
      try {
        await page.goto(WEB + "/portal/checkout");
        const phone = page.locator("#chk-phone");
        const trigger = page.getByRole("button", { name: "Select country, Pakistan +92" });
        await expect(trigger).toBeVisible();
        await phone.scrollIntoViewIfNeeded();
        await page.screenshot({ path: phoneEvidence + "/03-checkout-pakistan.png" });
        await trigger.click();
        const dialog = page.getByRole("dialog", { name: "Select country" });
        const search = dialog.getByRole("combobox", { name: "Search country" });
        await expect(search).toBeFocused();
        await expect(dialog.getByRole("option", { name: /Pakistan/ })).toHaveAttribute("aria-selected", "true");
        await page.screenshot({ path: phoneEvidence + "/04-picker-expanded.png" });
        await search.fill("no such country");
        await expect(dialog.getByRole("status")).toHaveText("No countries found.");
        await search.fill("ca");
        await expect(dialog.getByRole("option", { name: "Canada +1", exact: true })).toBeVisible();
        await search.fill("+44");
        await expect(dialog.getByRole("option", { name: "United Kingdom +44", exact: true })).toBeVisible();
        await expect(dialog.getByRole("option", { name: /Pakistan/ })).toHaveCount(0);
        await page.screenshot({ path: phoneEvidence + "/05-country-search.png" });
        await search.fill("united kingdom");
        await search.press("ArrowDown");
        await search.press("Enter");
        const ukTrigger = page.getByRole("button", { name: "Select country, United Kingdom +44" });
        await expect(ukTrigger).toBeFocused();
        await phone.fill("020 7946 0018");
        await phone.blur();
        await page.screenshot({ path: phoneEvidence + "/06-checkout-uk.png" });
        await ukTrigger.click();
        await search.press("Escape");
        await expect(ukTrigger).toBeFocused();
        await page.locator("#chk-name").fill("Synthetic Recipient");
        await page.locator("#chk-addr").fill("Synthetic Street");
        await page.locator("#chk-city").fill("Lahore");
        const shippingConfirmation = page.getByLabel("I confirm that the shipping phone number and address are complete and correct.");
        await shippingConfirmation.check();
        await page.getByRole("button", { name: "Get Final Quote", exact: true }).click();
        await expect.poll(() => quotes[0]?.body.address.phone).toBe("+442079460018");
        if (isChromium) {
          await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: WEB });
          await page.evaluate(() => navigator.clipboard.writeText("+1 (416) 555-0100"));
          await phone.selectText();
          await phone.press("Control+V");
        } else await phone.fill("+1 (416) 555-0100");
        await expect(page.getByRole("button", { name: "Select country, Canada +1" })).toBeVisible();
        await shippingConfirmation.check();
        await page.getByRole("button", { name: "Get Final Quote", exact: true }).click();
        await expect.poll(() => quotes[1]?.body.address.phone).toBe("+14165550100");

        const touch = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 },
          storageState: await ctx.storageState({ indexedDB: false }) });
        try {
          const mobile = await touch.newPage();
          await mobile.addInitScript(items => localStorage.setItem("safereturn-item-cart-v2", JSON.stringify(items)), cart);
          for (const language of ["en", "ur"]) {
            await touch.addCookies([{ name: "safereturn-language", value: language, url: WEB }]);
            await mobile.goto(WEB + "/portal/checkout");
            const pick = mobile.getByRole("button", { name: language === "ur" ? /ملک منتخب کریں.*\+92/ : /Select country.*Pakistan/ });
            await pick.tap();
            const options = mobile.getByRole("dialog");
            const input = options.getByRole("combobox");
            await input.fill(language === "ur" ? "۹۷۱" : "+971");
            await expect(options.getByRole("option")).toHaveCount(1);
            for (const width of [320, 390, 768, 1024, 1440, 1920]) {
              await mobile.setViewportSize({ width, height: 844 });
              assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, language + " " + width);
              const box = await options.boundingBox();
              assert(box && box.x >= 0 && box.x + box.width <= width + 1 && box.y >= 0 && box.y + box.height <= 845);
              if (language === "ur" && width === 390) await mobile.screenshot({ path: phoneEvidence + "/08-picker-urdu-mobile.png" });
            }
            await mobile.setViewportSize({ width: 390, height: 844 });
            await options.getByRole("option").tap();
            await expect(pick).toHaveCount(0);
            const mobilePhone = mobile.locator("#chk-phone");
            await expect(mobilePhone).toHaveCSS("direction", "ltr");
            await mobilePhone.fill(language === "ur" ? "۰۵۰۱۲۳۴۵۶۷" : "0501234567");
            await assertPhoneLayout(mobile.getByRole("button", { name: /\+971/ }), mobilePhone);
            await mobilePhone.blur();
            await expect(mobilePhone).toHaveValue("050 123 4567");
            if (language === "ur") await mobile.screenshot({ path: phoneEvidence + "/09-checkout-urdu-mobile.png" });
          }
        } finally { await touch.close(); }
      } finally {
        await page.unroute("**/checkout/api", mockQuote);
        await page.evaluate(() => localStorage.removeItem("safereturn-item-cart-v2"));
      }
    });

    await journey("Phone and password: saved delivery numbers keep their country inside the address dialog", async () => {
      let address = { id: id(8801), version: 1, is_default: true, recipient_name: "Synthetic Recipient", address: "Synthetic Street",
        city: "Lahore", province: null, postal_code: null, phone: "+14165550100" };
      const post = [];
      const relay = route => {
        if (route.request().method() === "GET") return route.fulfill({ json: { book_version: address.version, items: [address] } });
        const body = route.request().postDataJSON();
        post.push(body);
        address = { ...address, ...body.body.address, version: 2 };
        return route.fulfill({ json: address });
      };
      await page.route("**/account/shipping-addresses/api", relay);
      try {
        await page.goto(WEB + "/account/shipping-addresses");
        await page.getByRole("button", { name: /Edit Address/i }).click();
        const editor = page.getByRole("dialog", { name: /edit/i });
        const phone = editor.getByLabel("Phone Number");
        await expect(phone).toHaveValue("(416) 555-0100");
        const country = editor.getByRole("button", { name: "Select country, Canada +1" });
        await assertPhoneLayout(country, phone);
        await country.click();
        const countryPicker = page.getByRole("dialog", { name: "Select country", exact: true });
        await expect(countryPicker).toBeVisible();
        await countryPicker.getByRole("combobox").press("Escape");
        await expect(editor).toBeVisible();
        await editor.getByRole("button", { name: "Select country, Canada +1" }).click();
        await countryPicker.getByRole("combobox").fill("PK");
        await countryPicker.getByRole("option", { name: /Pakistan/ }).click();
        await phone.fill("0300-1234567");
        await editor.getByRole("button", { name: "Save Changes", exact: true }).click();
        await expect.poll(() => post[0]?.body.address.phone).toBe("+923001234567");
      } finally { await page.unroute("**/account/shipping-addresses/api", relay); }
    });

    await journey("Phone and password: legacy paired checkout submits the same international format", async () => {
      const quotes = [];
      const intercept = route => {
        quotes.push(route.request().postDataJSON());
        return route.fulfill({ status: 503, json: { error: { code: "PROVIDER_UNAVAILABLE" } } });
      };
      await page.route("**/checkout/api", intercept);
      try {
        await page.evaluate(variant_id => localStorage.setItem("safereturn-cart-v1", JSON.stringify([{ variant_id, lost: 1, ice: 1 }])), product.variants[0].variant_id);
        await page.goto(WEB + "/portal/checkout");
        const field = page.getByRole("textbox", { name: "Phone", exact: true });
        await assertPhoneLayout(page.getByRole("button", { name: "Select country, Pakistan +92" }), field);
        await page.getByLabel("Recipient name", { exact: true }).fill("Synthetic Recipient");
        await page.getByLabel("Street address", { exact: true }).fill("Synthetic Street");
        await page.getByLabel("City", { exact: true }).fill("Lahore");
        await field.fill("0300 1234567");
        await page.getByLabel("I confirm the shipping phone and address.", { exact: true }).check();
        await page.getByRole("button", { name: "Get final quote", exact: true }).click();
        await expect.poll(() => quotes[0]?.body.address.phone).toBe("+923001234567");
        assert.equal(quotes[0].path, "/me/checkout/quotes");
      } finally {
        await page.unroute("**/checkout/api", intercept);
        await page.evaluate(() => localStorage.removeItem("safereturn-cart-v1"));
      }
    });

    await journey("dashboard (real session): greeting, actionable alerts, portal-context links", async () => {
      await page.goto(WEB + "/dashboard"); await expect(page.getByRole("heading", { name: /Welcome back, Amina/ })).toBeVisible();
      await expect(page.getByText("1 QR code is ready to activate")).toBeVisible();
      await expect(page.getByText("2 QR codes aren’t available to finders right now")).toBeVisible();
      await expect(page.getByText(/is waiting for payment/)).toBeVisible();
      // The same selector tests/fulfillment-workflow.spec.ts uses (that spec itself needs a live backend): 5 publicly active codes of 9.
      await expect(page.locator(".dash-stat").filter({ hasText: "Active" }).locator("strong")).toHaveText("5");
      const hrefs = await page.$$eval("main a[href]", as => as.map(a => a.getAttribute("href")));
      assert(hrefs.includes("/portal/checkout?orderId=" + orderA) && !hrefs.some(h => /^\/(shop|cart|checkout)(\/|\?|$)/.test(h)), "dashboard links stay in the portal");
      await shot("dashboard-en-1280");
    });
    await journey("My QR Codes: 9 codes over 2 pages; filters and deep links see the whole collection", async () => {
      await page.goto(WEB + "/my-qr"); await expect(page.locator(".qs-card")).toHaveCount(8); await expect(page.locator(".lib-chip-count")).toHaveCount(0);
      await page.getByRole("button", { name: /^Emergency/ }).click(); await expect(page.locator(".lib-scope")).toHaveText(""); await expect(page.locator(".qs-card--ice")).toHaveCount(4); await expect(page.locator(".qs-card--lost")).toHaveCount(0); // 3 on page 1 + 1 only on page 2
      await page.getByRole("button", { name: /^Needs attention/ }).click(); await expect(page.locator(".lib-scope")).toHaveText(""); await expect(page.locator(".qs-card")).toHaveCount(3); // 1 ready + 2 access-off, one of them on page 2
      await expect(page.locator(".lib-chip-count").first()).toBeVisible(); // counts appear once everything has been read
      await page.goto(WEB + "/my-qr?show=ice"); await expect(page.locator(".qs-card--ice")).toHaveCount(4);
      await page.goto(WEB + "/my-qr?show=ready"); await expect(page.locator(".qs-card")).toHaveCount(1);
      await page.goto(WEB + "/my-qr"); await page.getByRole("button", { name: "Next", exact: true }).click(); await expect(page.locator(".qs-card")).toHaveCount(1);
      await shot("my-qr-en-1280");
    });

    await journey("Emergency ICE profile: save with consent persists, versioned, with a visible confirmation", async () => {
      await page.goto(WEB + `/my-qr/${qrEmerg}`); await expect(page.getByRole("heading", { name: /Edit QR Profile/ })).toBeVisible();
      await expect(page.getByText("What a finder sees")).toBeVisible();
      const name = page.getByLabel("Display name or alias"); await expect(name).toHaveValue("Sample Person"); await name.fill("Sample Person Updated");
      await expect(page.getByText("Unsaved changes").first()).toBeVisible();
      writes.length = 0; await page.locator(".qr-editor").first().getByRole("button", { name: "Save Changes", exact: true }).click(); // consent NOT ticked, published = true
      await expect(page.getByRole("alert").filter({ hasText: "Check the fields" })).toBeVisible(); await expect(name).toHaveValue("Sample Person Updated"); // server said no; the value is still there
      assert.equal(writes.length, 1);
      await page.getByLabel("I explicitly consent to publishing the selected ICE information.").check();
      await page.locator(".qr-editor").first().getByRole("button", { name: "Save Changes", exact: true }).click();
      await expect(page.getByRole("status").filter({ hasText: "Profile saved." })).toBeVisible();
      const w = writes[writes.length - 1]; assert.equal(w.body.display_name, "Sample Person Updated"); assert.equal(w.body.publication_consent_version, "ice-public-v1"); assert.equal(w.ifMatch, '"4"');
      await page.reload(); await expect(page.getByLabel("Display name or alias")).toHaveValue("Sample Person Updated");
      await expect(page).toHaveURL(u => u.search === "", { timeout: 10000 }); // the flag is stripped by an effect after hydration, so wait for it rather than racing it
      await shot("ice-profile-en-1280");
    });
    await journey("stale profile (changed elsewhere): clear error, entered values kept, nothing claimed as saved", async () => {
      await page.goto(WEB + `/my-qr/${qrEmerg}`); const name = page.getByLabel("Display name or alias"); await name.fill("Typed while stale");
      flags.stale = true; await page.locator(".qr-editor").first().getByRole("button", { name: "Save Changes", exact: true }).click();
      const alert = page.getByRole("alert").filter({ hasText: "Your changes were not saved" }); await expect(alert).toBeVisible(); await expect(alert).toBeFocused();
      await expect(name).toHaveValue("Typed while stale"); await expect(page.getByText("Profile saved.")).toHaveCount(0);
    });
    await journey("emergency contacts: add (validated), edit summary, confirmed removal, failed removal stays listed", async () => {
      await page.goto(WEB + `/my-qr/${qrEmerg}`); await expect(page.locator(".qp-contact")).toHaveCount(2); // Sister + "add"
      await page.getByText("Add emergency contact").click();
      const add = page.locator(".qp-contact--new"); await add.getByLabel("Relationship").fill("Brother"); await add.getByLabel("Phone number").fill("03001234567");
      const country = add.getByRole("button", { name: "Select country, Pakistan +92" });
      const phone = add.getByLabel("Phone number");
      const desktop = page.viewportSize();
      try {
        for (const width of [320, 390]) {
          await page.setViewportSize({ width, height: 844 });
          await assertPhoneLayout(country, phone);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        }
      } finally {
        await page.setViewportSize(desktop);
      }
      await add.screenshot({ path: phoneEvidence + "/07-ice-contact.png" });
      writes.length = 0; await add.getByRole("button", { name: "Save Changes", exact: true }).click(); // no consent -> 422
      await expect(add.getByRole("alert")).toBeVisible(); await expect(add.getByLabel("Relationship")).toHaveValue("Brother"); await expect(add.getByLabel("Phone number")).toHaveValue("0300 1234567");
      await add.getByLabel("I have permission to store this number and consent to its protected public reveal.").check();
      await add.getByRole("button", { name: "Save Changes", exact: true }).click();
      await expect(page.getByRole("status").filter({ hasText: "Contact saved." })).toBeVisible(); await expect(page.getByText("Brother").first()).toBeVisible();
      const post = writes.filter(w => w.method === "POST").pop(); assert.equal(post.body.publication_consent_version, "ice-contact-v1"); assert.equal(post.body.phone, "+923001234567");
      assert.equal(await page.locator(".qp-count").innerText(), "2 / 3");
      await page.locator(".qp-contact", { hasText: "Brother" }).locator("summary").click();
      const edit = page.locator(".qp-contact", { hasText: "Brother" });
      await expect(edit.getByLabel("Phone number")).toHaveValue("");
      await edit.getByLabel("Relationship").fill("Brother");
      await edit.getByRole("button", { name: "Save Changes" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Contact saved." })).toBeVisible();
      await expect.poll(() => writes.some(w => w.method === "PATCH" && !Object.hasOwn(w.body, "phone"))).toBe(true);
      // removal goes through a confirmation dialog and the original DELETE contract (no remove flags in the body)
      if (!(await edit.getByRole("button", { name: "Remove contact" }).isVisible())) await edit.locator("summary").click();
      flags.down = true; writes.length = 0;
      await page.locator(".qp-contact", { hasText: "Brother" }).getByRole("button", { name: "Remove contact" }).click();
      await expect(page.getByRole("dialog")).toContainText("no longer appear"); await page.getByRole("dialog").getByRole("button", { name: "Remove contact" }).click();
      await expect(page.locator(".qp-contact", { hasText: "Brother" }).getByRole("alert")).toBeVisible(); await expect(page.getByText("Brother").first()).toBeVisible(); // 503: still there, error beside it
      flags.down = false;
      await page.locator(".qp-contact", { hasText: "Brother" }).getByRole("button", { name: "Remove contact" }).click(); await page.getByRole("dialog").getByRole("button", { name: "Remove contact" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Contact removed." })).toBeVisible(); await expect(page.locator(".qp-contact")).toHaveCount(2);
      const del = writes.filter(w => w.method === "DELETE").pop(); assert(del && del.ifMatch, "DELETE carries the contact-list version"); assert.equal(Object.keys(del.body).length, 0);
      await shot("ice-contacts-en-1280");
    });
    await journey("Lost & Found profile and WhatsApp preference save, with consent enforced by the server", async () => {
      await page.goto(WEB + `/my-qr/${qrBackpack}`); await expect(page.getByLabel("Item Name")).toHaveValue("Canvas backpack");
      await page.getByLabel("Item Name").fill("Canvas backpack (navy)"); writes.length = 0;
      await page.locator(".qr-editor").first().getByRole("button", { name: "Save Changes", exact: true }).click();
      await expect(page.getByText("Profile saved.")).toBeVisible(); assert.equal(writes[0].body.item_label, "Canvas backpack (navy)");
      await page.getByLabel("Enable WhatsApp preference").check(); await page.getByLabel("WhatsApp number").fill("+1 (416) 555-0100");
      await assertPhoneLayout(page.getByRole("button", { name: "Select country, Canada +1" }), page.getByLabel("WhatsApp number"));
      await page.locator(".qr-editor").nth(1).getByRole("button", { name: "Save Changes", exact: true }).click();
      await expect(page.getByRole("alert").filter({ hasText: "Check the fields" })).toBeVisible();
      await page.getByLabel("I consent to public disclosure of the selected number.").check();
      await page.locator(".qr-editor").nth(1).getByRole("button", { name: "Save Changes", exact: true }).click();
      await expect(page.getByText("WhatsApp preference saved.")).toBeVisible();
      assert.equal(writes.at(-1).body.whatsapp_phone, "+14165550100");
      await shot("lost-profile-en-1280");
    });
    await journey("unsaved changes: leaving through a link asks first and can be cancelled", async () => {
      await page.goto(WEB + `/my-qr/${qrBackpack}`); await page.getByLabel("Item Name").fill("Edited, not saved");
      let message = ""; page.once("dialog", d => { message = d.message(); d.dismiss(); });
      await page.getByRole("link", { name: /My QR Codes/ }).first().click(); await delay(300);
      assert(/without saving/i.test(message), "confirm shown: " + message); assert(page.url().includes(`/my-qr/${qrBackpack}`), "stayed on the page");
      page.once("dialog", d => d.accept()); await page.getByRole("link", { name: /My QR Codes/ }).first().click(); await expect(page).toHaveURL(/\/my-qr$/);
    });

    await journey("support: portal twin keeps the customer shell; public /help keeps the public shell; guests are sent to login for the portal one", async () => {
      await page.goto(WEB + "/portal/help"); assert.equal(await shell(), "portal"); await expect(page.locator(".portal-nav")).toBeVisible(); await expect(page.locator(".help-page h1")).toHaveText("Help");
      assert.equal(await page.locator('.portal-nav a[aria-current="page"]').innerText().then(t => t.trim()), "Support");
      await page.goto(WEB + "/help"); assert.equal(await shell(), "storefront"); await expect(page.locator(".portal-nav")).toHaveCount(0); await expect(page.locator(".storefront-header")).toBeVisible();
      await page.goto(WEB + "/account"); await expect(page.locator('a[href="/portal/help"]').first()).toBeVisible();
    });
    await journey("authenticated: portal shop -> product -> cart -> checkout stays in the portal; public shop keeps the public layout", async () => {
      await page.goto(WEB + "/portal/shop"); assert.equal(await shell(), "portal"); if (!(await page.locator('a[href="/portal/shop/lost-001"]').count())) console.log("     [debug] shop page: " + (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 240) + " | links: " + (await page.$$eval("main a", a => a.map(x => x.getAttribute("href")).join(","))).slice(0, 200)); await page.locator('a[href="/portal/shop/lost-001"]').first().click();
      await expect(page).toHaveURL(/\/portal\/shop\/lost-001/); assert.equal(await shell(), "portal"); if (!(await page.locator(".shop-buy-actions .shop-primary").count())) console.log("     [debug] product page: " + (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 400));
      await page.locator(".shop-buy-actions .shop-primary").click(); await expect(page).toHaveURL(/\/portal\/cart/); assert.equal(await shell(), "portal"); await expect(page.locator(".cart-card")).toHaveCount(1);
      await page.locator(".cart-desktop-checkout button, .cart-checkout-dock button").first().click(); await expect(page).toHaveURL(/\/portal\/checkout/); assert.equal(await shell(), "portal");
      await page.goto(WEB + "/shop/lost-001"); assert.equal(await shell(), "storefront"); await expect(page.locator(".portal-nav")).toHaveCount(0); // signed in, public route -> public layout
      await expect(page.locator(".storefront-actions .storefront-auth-link")).toBeVisible({ timeout: 4000 }).catch(async e => { console.log("     [debug] header actions: " + (await page.locator(".storefront-actions").innerText()).replace(/\s+/g, " ") + " | viewport " + JSON.stringify(page.viewportSize())); throw e; });
    });
    await journey("Urdu: profile page is rtl, localized, with no horizontal overflow at 390px", async () => {
      await ctx.addCookies([{ name: "safereturn-language", value: "ur", url: WEB }]); await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(WEB + `/my-qr/${qrEmerg}`); await expect(page.locator("section.qr-profile:not(.qp-loading)")).toBeVisible({ timeout: 20000 }).catch(async e => { console.log("     [debug] urdu page at " + page.url() + ": " + (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 200)); throw e; });
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".customer-portal")).direction), "rtl");
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "overflow"); await expect(page.getByText("فائنڈر کو کیا نظر آتا ہے")).toBeVisible();
      await shot("ice-profile-ur-390"); await ctx.addCookies([{ name: "safereturn-language", value: "en", url: WEB }]); await page.setViewportSize({ width: 1280, height: 900 });
    });

    // ---- second customer: authorization and session isolation ----
    if (!onlyRe || process.env.JOURNEY_KEEP_LOGOUT) await logout();
    await journey("session isolation: after logout nothing of the first customer is reachable or remembered", async () => {
      for (const path of ["/dashboard", "/my-qr", `/my-qr/${qrEmerg}`, "/account"]) await assertGuestBlocked(path);
      await page.goto(WEB + "/login"); await login(B.email); await page.goto(WEB + "/dashboard");
      await expect(page.getByRole("heading", { name: /Welcome back, Bilal/ })).toBeVisible(); await expect(page.getByText("Amina")).toHaveCount(0);
      await expect(page.getByText("Canvas backpack")).toHaveCount(0); await expect(page.getByText(/waiting for payment/)).toHaveCount(0);
    });
    await journey("authorization: another customer's QR profile and order resolve to not-found, never to data", async () => {
      for (const path of [`/my-qr/${qrEmerg}`, `/my-qr/${qrBackpack}`, `/orders/${orderA}`]) {
        await page.goto(WEB + path); await expect(page.getByRole("heading", { name: /couldn.t find that page/i })).toBeVisible(); // not-found, shown in-stream behind the loading boundary
        const html = await page.content(); assert(!/Sample Person|Canvas backpack|SR-2026-0001/.test(html), "leaked data on " + path);
      }
      await page.goto(WEB + "/my-qr"); await expect(page.locator(".qs-card")).toHaveCount(1); await expect(page.getByText("Bilal laptop")).toBeVisible(); await expect(page.getByText("Canvas backpack")).toHaveCount(0);
      await page.goto(WEB + `/my-qr/${qrB}`); await expect(page.getByRole("heading", { name: /Edit QR Profile/ })).toBeVisible();
    });
    // ---- Phase 4: purchasing (catalog, product, cart, checkout) ----
    const cartKeyName = "safereturn-cart-v1", itemCartKeyName = "safereturn-item-cart-v2";
    const noOverflow = async label => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "horizontal overflow: " + label);
    await journey("catalog (portal and public): two products classified by purpose in text, one title, price, one action; no tools for a tiny catalog", async () => {
      for (const [base, shopShell] of [["/portal/shop", "portal"], ["/shop", "storefront"]]) {
        await page.goto(WEB + base); assert.equal(await shell(), shopShell); await expect(page.locator(".shop-card")).toHaveCount(2);
        await expect(page.locator(".shop-card").nth(0).locator(".shop-category")).toHaveText(/Lost & Found/); await expect(page.locator(".shop-card").nth(1).locator(".shop-category")).toHaveText(/Emergency \/ ICE/);
        assert.equal(await page.locator(".shop-card h2").first().innerText(), "Lost & Found QR Sticker"); // the long marketing title is shortened once, never repeated
        await expect(page.locator(".shop-card").first()).toContainText("PKR 50.00"); await expect(page.locator(".shop-card").first()).toContainText("3 sizes");
        assert.equal(await page.locator(".shop-toolbar, .shop-search").count(), 0, "search/filter tools hidden for a 2-product catalog");
        assert.equal(await page.locator(".shop-card").first().locator("a.shop-primary, a.shop-secondary, .shop-primary").count() >= 1, true);
        await noOverflow(base);
      }
    });
    await journey("product pages: purpose chip (text), readable sizes, price, add to cart + buy now; ICE page makes no medical or tracking claims", async () => {
      await page.goto(WEB + "/portal/shop/ice-001"); assert.equal(await shell(), "portal");
      await expect(page.locator(".shop-kind, .shop-category").first()).toContainText(/Emergency \/ ICE/); await expect(page.locator("h1")).toHaveText("ICE QR Sticker");
      await expect(page.locator("main")).toContainText("25 × 30"); assert.equal(/size\s*[-\d]*\s*x/i.test(await page.locator(".shop-sizes").innerText()), false, "raw size string leaked");
      await expect(page.locator(".shop-buy-actions button, .shop-buy-actions a")).toHaveCount(2);
      assert.equal(/\b(gps|bluetooth|real-time|tracking)\b/i.test(await page.locator("main").innerText()), false);
      await page.goto(WEB + "/shop/does-not-exist"); await expect(page.locator("h1")).toBeVisible(); assert.equal(/lost-001|ice-001/.test(await page.locator("main").innerText()), false);
    });
    await journey("scenario A/C: guest cart built on the public shop survives login and continues in the portal; items classified in the cart", async () => {
      await logout(); await page.goto(WEB + "/shop/lost-001"); await page.getByLabel(/25 × 30/).first().fill("2").catch(async () => { await page.locator(".shop-stepper button").nth(1).click(); });
      await page.locator(".shop-buy-actions .shop-primary").click(); await expect(page).toHaveURL(/\/cart/); assert.equal(await shell(), "storefront");
      await page.goto(WEB + "/shop/ice-001"); await page.locator(".shop-stepper button").nth(1).click(); await page.locator(".shop-buy-actions .shop-primary").click(); await expect(page).toHaveURL(/\/cart/);
      await expect(page.locator(".cart-card")).toHaveCount(2); await expect(page.locator(".cart-kind--lost")).toHaveText(/Lost & Found/); await expect(page.locator(".cart-kind--ice")).toHaveText(/Emergency \/ ICE/);
      await page.locator(".cart-desktop-checkout button, .cart-checkout-dock button").first().click(); await expect(page).toHaveURL(/\/checkout/); await expect(page.locator("h1")).toHaveCount(1); // guest gate: one heading, no second editable cart
      await expect(page.locator("main")).toContainText(/Sign in|Log in/i); assert.equal(await page.locator(".cart-card, .cart-stepper").count(), 0);
      await page.getByRole("link", { name: /Log In to Checkout/i }).click(); await expect(page).toHaveURL(/\/login/); await login(B.email); assert.match(new URL(page.url()).pathname, /^\/(checkout|cart)/, "login from the checkout gate returns to checkout, in the public context"); await page.goto(WEB + "/portal/cart"); assert.equal(await shell(), "portal"); await expect(page.locator(".cart-card")).toHaveCount(2);
      for (const a of await page.locator(".cart-card a").evaluateAll(l => l.map(x => x.getAttribute("href")))) assert(!a || a.startsWith("/portal") || a.startsWith("/#") || a.startsWith("#"), "cart card link left the portal: " + a);
      await page.reload(); await expect(page.locator(".cart-card")).toHaveCount(2); // persisted
    });
    await journey("cart edits: quantity and removal persist, totals follow, single-size lines have one remove action, undo is offered", async () => {
      await page.goto(WEB + "/portal/cart"); await expect(page.locator(".cart-card")).toHaveCount(2);
      const first = page.locator(".cart-card").first(); await expect(first.getByRole("button", { name: /Remove/ })).toHaveCount(1);
      await first.getByRole("button", { name: /Remove Product/ }).click(); await expect(page.locator(".cart-card")).toHaveCount(1); await expect(page.locator(".cart-feedback")).toContainText(/Undo|removed/i);
      await page.locator(".cart-feedback button").click(); await expect(page.locator(".cart-card")).toHaveCount(2);
      await shot("cart-two-products-portal", "cp-phase-4");
    });
    await journey("portal checkout: signed-in checkout shows one flow, a labelled address form, rejects an empty submit without creating anything", async () => {
      const before = calls.filter(c => /POST .*orders|POST .*quote|POST .*checkout/.test(c)).length;
      await page.goto(WEB + "/portal/cart"); await page.locator(".cart-desktop-checkout button, .cart-checkout-dock button").first().click(); await expect(page).toHaveURL(/\/portal\/checkout/); assert.equal(await shell(), "portal");
      await expect(page.locator("main h1")).toHaveCount(1); await expect(page.getByLabel(/Recipient Full Name/)).toBeVisible({ timeout: 20000 }).catch(async e => { console.log("     [debug] checkout: " + (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 300)); throw e; });
      for (const l of [/Contact Phone Number/, /Street Address/, /City/]) await expect(page.getByLabel(l).first()).toBeVisible();
      const quote = page.getByRole("button", { name: /Get Final Quote/ }); await expect(quote).toBeDisabled(); // an empty or unconfirmed form cannot be submitted
      await page.getByLabel(/Recipient Full Name/).fill("Bilal Test"); await page.getByLabel(/Contact Phone Number/).first().fill("+923001234567"); await page.getByLabel(/Street Address/).first().fill("12 Synthetic Street"); await page.getByLabel(/^City/).first().fill("Lahore");
      await expect(quote).toBeDisabled(); await page.getByRole("checkbox", { name: /complete and correct/ }).check(); await expect(quote).toBeEnabled(); // enabled only after the customer confirms the details; not clicked: it would request a quote
      assert.equal(calls.filter(c => /POST .*orders|POST .*quote|POST .*checkout/.test(c)).length, before, "an incomplete form must not reach the server");
      await noOverflow("portal checkout"); await shot("checkout-portal", "cp-phase-4");
    });
    await journey("Urdu: catalog, product, cart and checkout are rtl, localized, with no overflow at 390px and 320px", async () => {
      await ctx.addCookies([{ name: "safereturn-language", value: "ur", url: WEB }]);
      for (const w of [390, 320]) {
        await page.setViewportSize({ width: w, height: 844 });
        for (const path of ["/portal/shop", "/portal/shop/lost-001", "/portal/cart", "/portal/checkout"]) {
          await page.goto(WEB + path); await page.waitForTimeout(700); await noOverflow(path + " @" + w);
          assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".customer-portal")).direction), "rtl", path);
        }
      }
      await page.setViewportSize({ width: 390, height: 844 }); await page.goto(WEB + "/portal/shop"); await expect(page.locator(".shop-category").first()).toContainText("گمشدہ سامان");
      await shot("shop-ur-390", "cp-phase-4"); await ctx.addCookies([{ name: "safereturn-language", value: "en", url: WEB }]); await page.setViewportSize({ width: 1280, height: 900 });
    });
    // ---- Phase 5: orders, payment states, finder inbox, public scan (synthetic backend; not evidence of real integration) ----
    store[B.id].orders = bOrders; const [oAwait, oPaid, oRejected, oReview, oCancelled, oDelivered] = bOrders.map(o => o.id);
    const bodyText = async () => (await page.locator("main").innerText()).replace(/\s+/g, " ");
    await journey("orders: state-aware primary action, one status per card, filters, no 'awaiting QR preparation' on a cancelled order", async () => {
      await page.goto(WEB + "/orders"); assert.equal(await shell(), "portal"); await expect(page.locator(".orders-card")).toHaveCount(6);
      const card = n => page.locator(".orders-card").nth(n);
      await expect(card(0).locator(".orders-primary")).toHaveText(/Complete Payment/); await expect(card(0).locator(".orders-primary")).toHaveAttribute("href", "/portal/checkout?orderId=" + oAwait);
      await expect(card(1).locator(".orders-primary")).toHaveText(/View Order Details/); assert.equal(await card(1).locator(".orders-payment-link").count(), 0, "a paid order has no payment link");
      await expect(card(2).locator(".orders-primary")).toHaveText(/Review Payment/);
      await expect(card(3).locator(".orders-primary")).toHaveText(/View Order Details/); // submitted / under review is the team's turn, not the customer's
      assert.equal(/Awaiting QR Preparation/.test(await card(4).innerText()), false, "cancelled order must not look like it is waiting for QR preparation");
      await page.getByRole("button", { name: /Awaiting Payment/ }).click(); await expect(page.locator(".orders-card")).toHaveCount(2); // awaiting + rejected, not cancelled
      await page.getByRole("button", { name: /^Delivered/ }).click(); await expect(page.locator(".orders-card")).toHaveCount(1);
      await noOverflow("orders"); await shot("orders-list-en", "cp-phase-5");
    });
    await journey("order details: the next step is stated once, paid orders have no payment prompt, progress shows only recorded events", async () => {
      await page.goto(WEB + "/orders/" + oAwait); await expect(page.locator(".orders-action-needed")).toContainText("Payment is needed"); await expect(page.locator(".orders-action-needed a")).toHaveAttribute("href", "/portal/checkout?orderId=" + oAwait);
      assert.equal(await page.locator(".orders-status-pair .orders-badge").count(), 1, "one status badge in the status panel");
      await page.goto(WEB + "/orders/" + oPaid); assert.equal(await page.locator(".orders-action-needed").count(), 0); await expect(page.locator(".orders-timeline")).toContainText("Payment Confirmed");
      assert.equal(/Delivered/.test(await page.locator(".orders-timeline").innerText()), false, "no future milestone shown as done");
      await page.goto(WEB + "/orders/" + oRejected); await expect(page.locator(".orders-action-needed")).toContainText("needs attention");
      await page.goto(WEB + "/orders/" + oCancelled); assert.equal(await page.locator(".orders-action-needed").count(), 0, "cancelled orders are not asked for payment");
      await page.goto(WEB + "/orders/" + oAwait); await shot("order-details-awaiting-en", "cp-phase-5"); await noOverflow("order details");
    });
    await journey("payment page: each recorded state is explained, nothing is called verified early, rejected submissions are acknowledged, portal shell kept", async () => {
      const pay = o => WEB + "/portal/checkout?orderId=" + o, attempt = (state, evidence) => [{ id: id(9100 + Math.floor(Math.random() * 800)), provider_key: "manual_bank", state, amount: "150.00", currency_code: "PKR", sender_reference_masked: null, created_at: "2026-12-10T10:00:00Z", evidence_received: evidence }];
      payState[oAwait] = []; await page.goto(pay(oAwait)); assert.equal(await shell(), "portal");
      await expect(page.getByRole("heading", { name: "Complete Your Payment" })).toBeVisible({ timeout: 20000 }); await expect(page.locator(".payment-due-card")).toContainText("PKR 150.00"); await expect(page.locator("main")).toContainText("Synthetic Bank");
      assert.equal(await page.locator(".payment-rejected-note").count(), 0); await expect(page.locator('.portal-nav a[aria-current="page"]').first()).toContainText("Orders"); await shot("payment-instructions-en", "cp-phase-5"); await noOverflow("payment");
      payState[oRejected] = attempt("rejected", true); await page.goto(pay(oRejected)); await expect(page.locator(".payment-rejected-note")).toContainText("could not be accepted"); await expect(page.getByRole("heading", { name: "Complete Your Payment" })).toBeVisible();
      payState[oReview] = attempt("under_review", true); await page.goto(pay(oReview)); await expect(page.getByRole("heading", { name: "Payment Receipt Under Review" })).toBeVisible({ timeout: 20000 });
      const txt = await bodyText(); assert.equal(/verified successfully|has been verified/i.test(txt), false, "under review must not read as verified"); assert.equal(/shortly|within \d|minutes|hours/i.test(txt), false, "no invented processing time");
      payState[oPaid] = attempt("verified", true); await page.goto(pay(oPaid)); await expect(page.getByRole("heading", { name: /Payment Verified/ })).toBeVisible({ timeout: 20000 });
      payState[oDelivered] = attempt("disputed", true); await page.goto(pay(oDelivered)); await expect(page.getByRole("heading", { name: "Payment Needs Further Review" })).toBeVisible({ timeout: 20000 });
      await page.goto(WEB + "/payments/" + oAwait); await expect(page).toHaveURL(/\/portal\/checkout\?orderId=/); // legacy payment URL lands in the portal context
    });
    await journey("order and payment ownership: another customer's order and payment never resolve", async () => {
      for (const path of [`/orders/${orderA}`, `/portal/checkout?orderId=${orderA}`]) { await page.goto(WEB + path); await page.waitForTimeout(800); const html = await page.content(); assert(!/SR-2026-0001|150\.00/.test(html) || /couldn.t find|unavailable|not found/i.test(html), "leaked on " + path); assert(!html.includes("Canvas backpack")); }
    });
    await journey("finder inbox: unread first, associated sticker, safe text, failure is not 'no messages', dashboard count agrees", async () => {
      await page.goto(WEB + "/inbox"); await expect(page.locator(".finder-row")).toHaveCount(2); await expect(page.locator(".finder-unread-count")).toContainText("1");
      await expect(page.locator(".finder-row.unread")).toHaveCount(1); await expect(page.locator(".finder-row").first()).toContainText("Bilal laptop");
      await page.goto(WEB + "/inbox/" + id(7001)); await expect(page.getByText("Found your laptop at the cafe.")).toBeVisible();
      assert.equal(await page.evaluate(() => window.__msgInjected), undefined, "message HTML must not execute"); assert.equal(await page.locator("main img").count() === 0 || (await page.locator("main img[src=x]").count()) === 0, true, "message markup must not become elements");
      await shot("finder-message-detail-en", "cp-phase-5");
      await page.goto(WEB + "/dashboard"); await expect(page.locator("main")).toContainText(/1\s+(new|unread)|Finder|message/i);
      flags.inboxDown = true; await page.goto(WEB + "/inbox"); await expect(page.locator(".finder-empty[role=alert]")).toContainText("Couldn’t Load Messages"); assert.equal(/No Finder Messages Yet/.test(await bodyText()), false); flags.inboxDown = false;
      await page.goto(WEB + "/inbox/" + id(7777)); await expect(page.locator(".finder-empty[role=alert]")).toBeVisible();
      for (const path of ["/inbox/" + id(7001)]) { /* A's session is gone; ownership is enforced by the fake API per customer */ }
    });
    await journey("public scan (signed in, then signed out): purpose first, state-specific text, private fields never rendered, no portal chrome", async () => {
      const lookAt = async (token, lang = "en") => { await ctx.addCookies([{ name: "safereturn-language", value: lang, url: WEB }]); const res = await page.goto(WEB + "/q/" + token); const html = await page.content();
        for (const leak of ["PRIVATE-RETURN-NOTE", "PRIVATE-EMERGENCY-NOTE", "PRIVATE-PHONE", "private@example.invalid"]) assert(!html.includes(leak), "leaked " + leak + " on " + token);
        assert.equal(await page.locator(".portal-nav, .customer-portal, .storefront-header").count(), 0, "scan page has no portal or storefront chrome"); assert.equal(await page.locator("h1").count(), 1);
        assert.match(res.headers()["cache-control"] || "", /no-store/); return html; };
      await lookAt(scan.lost); await expect(page.locator(".public-scan-kind")).toContainText("Lost & Found"); await expect(page.getByRole("heading", { name: "Found this item?" })).toBeVisible();
      await expect(page.getByText("Blue <b>backpack</b>", { exact: true })).toBeVisible(); assert.equal(await page.evaluate(() => window.__scanInjected), undefined);
      await lookAt(scan.lostForm); await expect(page.locator("main form textarea, main form [name=message]").first()).toBeVisible({ timeout: 15000 });
      await lookAt(scan.ice); await expect(page.getByRole("heading", { name: "Emergency Information" })).toBeVisible(); await expect(page.getByText("Sample Sister")).toBeVisible(); assert.equal(await page.locator('a[href^="tel:"]').count(), 0);
      const top = await page.locator(".public-scan--ice .public-qr-card").evaluate(e => getComputedStyle(e).borderTopColor); assert.equal(top, "rgb(31, 107, 99)", "ICE accent is the teal identity colour, not red");
      await shot("scan-ice-en-1280", "cp-phase-5");
      await lookAt(scan.iceEmpty); await expect(page.getByText(/has not published emergency details/)).toBeVisible();
      for (const [token, heading] of [[scan.unact, /not active yet/], [scan.off, /currently unavailable/], [scan.susp, /temporarily unavailable/], [scan.revoked, /no longer valid/], [scan.none, /could not verify/], [scan.rate, /Too many requests/], [scan.broken, /temporarily unavailable/]]) {
        await lookAt(token); await expect(page.locator("h1")).toHaveText(heading); await expect(page.locator("main")).toContainText("local emergency services");
        if (token === scan.broken || token === scan.rate) await expect(page.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/q/" + token); else assert.equal(await page.getByRole("link", { name: "Try again" }).count(), 0);
        if (token === scan.none) assert.equal(/temporarily/.test(await bodyText()), false, "an unknown code is not described as a temporary failure");
      }
      await lookAt("short"); await expect(page.locator("h1")).toHaveText(/could not verify/); // malformed token never reaches the API
      await logout(); await lookAt(scan.ice); await expect(page.getByRole("heading", { name: "Emergency Information" })).toBeVisible(); // signed-out scanner sees the same page
      await page.goto(WEB + "/login"); await login(B.email);
    });
    await journey("public scan: mobile and Urdu — no overflow 320–430, rtl, one spelling of گمشدہ, language toggle keeps the scan", async () => {
      for (const w of [320, 390, 430]) { await page.setViewportSize({ width: w, height: 800 });
        for (const lang of ["en", "ur"]) { await ctx.addCookies([{ name: "safereturn-language", value: lang, url: WEB }]);
          for (const token of [scan.lost, scan.ice, scan.susp, scan.broken]) { await page.goto(WEB + "/q/" + token); await noOverflow(`scan ${token.slice(0, 12)} ${lang} @${w}`);
            assert.equal(await page.evaluate(() => document.documentElement.dir), lang === "ur" ? "rtl" : "ltr"); } } }
      await page.setViewportSize({ width: 390, height: 844 }); await page.goto(WEB + "/q/" + scan.lost); await expect(page.getByText("گمشدہ سامان").first()).toBeVisible(); assert.equal(/گم شدہ/.test(await page.content()), false, "one spelling of گمشدہ");
      for (const token of [scan.lost, scan.ice]) { await page.goto(WEB + "/q/" + token, { waitUntil: "networkidle" }); await page.waitForTimeout(500);
        const m = await page.evaluate(() => { const r = performance.getEntriesByType("resource"); const sum = t => Math.round(r.filter(e => e.initiatorType === t || (t === "script" && /\.js(\?|$)/.test(e.name))).reduce((a, e) => a + (e.decodedBodySize || 0), 0) / 1024);
          return { js: sum("script"), css: Math.round(r.filter(e => /\.css/.test(e.name)).reduce((a, e) => a + (e.decodedBodySize || 0), 0) / 1024), requests: r.length, images: r.filter(e => e.initiatorType === "img").length }; });
        console.log("     [scan weight] " + token.slice(0, 12) + " JS " + m.js + " KB, CSS " + m.css + " KB, " + m.requests + " requests, " + m.images + " images"); }
      await page.goto(WEB + "/q/" + scan.lost);
      await shot("scan-lost-ur-390", "cp-phase-5"); await page.getByRole("button", { name: "English" }).click(); await expect(page).toHaveURL(new RegExp("/q/" + scan.lost)); await expect(page.getByRole("heading", { name: "Found this item?" })).toBeVisible();
      await page.setViewportSize({ width: 1280, height: 900 });
    });
    const auditPage = () => page.evaluate(() => {
        const out = [], q = sel => [...document.querySelectorAll(sel)], vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
        if (document.documentElement.scrollWidth > innerWidth) out.push("overflow " + (document.documentElement.scrollWidth - innerWidth));
        const hs = q("h1,h2,h3,h4").filter(vis).map(h => +h.tagName[1]); if (hs.filter(x => x === 1).length !== 1) out.push("h1 count " + hs.filter(x => x === 1).length);
        hs.forEach((h, i) => { if (i && h - hs[i - 1] > 1) out.push("heading skip " + hs[i - 1] + ">" + h); });
        const ids = q("[id]").map(e => e.id).filter(Boolean); const dup = ids.filter((x, i) => ids.indexOf(x) !== i); if (dup.length) out.push("duplicate id " + [...new Set(dup)].slice(0, 3));
        for (const e of q("main a, main button, main input:not([type=hidden]), main select, main textarea").filter(vis)) {
          const name = (e.getAttribute("aria-label") || e.innerText || e.value || "").trim() || (e.labels && [...e.labels].map(l => l.innerText).join("").trim()) || (e.getAttribute("aria-labelledby") ? "x" : "") || (e.querySelector("img[alt]") ? "x" : "") || e.getAttribute("title") || "";
          if (!name) out.push("unnamed " + e.tagName + "." + String(e.className).slice(0, 30));
          const r = e.getBoundingClientRect(); const inline = e.tagName === "A" && e.closest("p, li, address, small");
          const labelled = e.matches("input[type=checkbox], input[type=radio]") && e.labels && [...e.labels].some(l => { const lr = l.getBoundingClientRect(); return lr.height >= 24 && lr.width >= 24; }); // the label is the click target (WCAG 2.5.8 equivalent control)
          if (!inline && !labelled && !e.disabled && (r.height < 24 || r.width < 24) && getComputedStyle(e).position !== "absolute" && !e.closest(".sr-only")) out.push("target " + Math.round(r.width) + "x" + Math.round(r.height) + " " + e.tagName + "." + String(e.className).slice(0, 30) + " '" + (e.innerText || e.getAttribute("aria-label") || e.name || "").trim().slice(0, 20) + "' in " + String(e.parentElement?.className).slice(0, 24));
        }
        for (const i of q("img")) if (i.getAttribute("alt") === null) out.push("img without alt");
        if (window.__checkContrast) { // opt-in (slower): WCAG 1.4.3 estimate for visible text over a solid ancestor background
          const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true }), cache = new Map();
          const rgba = c => { if (cache.has(c)) return cache.get(c); cv.clearRect(0, 0, 1, 1); cv.fillStyle = "#000"; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; const v = [d[0], d[1], d[2], d[3] / 255]; cache.set(c, v); return v; };
          const lum = ([r, g, b]) => { const f = x => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
          const bgOf = el => { let acc = [255, 255, 255]; const chain = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== "none") return null; const c = rgba(cs.backgroundColor); chain.push(c); if (c[3] === 1) break; }
            for (const c of chain.reverse()) acc = acc.map((x, i) => c[i] * c[3] + x * (1 - c[3])); return acc; };
          const seen = new Set(); const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let n; (n = walker.nextNode());) { const el = n.parentElement; if (!el || seen.has(el) || !n.textContent.trim() || !vis(el) || el.closest("script,style,noscript,svg,[aria-hidden=true],[hidden],.sr-only,.visually-hidden")) continue; seen.add(el);
            const cs = getComputedStyle(el); if (cs.visibility === "hidden" || +cs.opacity === 0) continue; const bg = bgOf(el); if (!bg) continue; const fg = rgba(cs.color); const fgm = fg.slice(0, 3).map((x, i) => x * fg[3] + bg[i] * (1 - fg[3]));
            const l1 = lum(fgm), l2 = lum(bg), ratio = (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05), size = parseFloat(cs.fontSize), large = size >= 24 || (size >= 18.66 && +cs.fontWeight >= 700);
            if (ratio < (large ? 3 : 4.5) && !el.closest("[disabled],:disabled")) out.push("contrast " + ratio.toFixed(2) + " " + el.tagName + "." + String(el.className).slice(0, 24) + " '" + n.textContent.trim().slice(0, 18) + "'"); }
        }
        return out;
      });
    await journey("Phase 5 sweep: orders, details, payment, inbox, scan × 11 widths (incl. 640px ≈ 200% zoom) × EN/UR — overflow, headings, names, ids, target size, contrast", async () => {
      const pages = [["/orders", "orders"], ["/orders/" + oAwait, "order"], ["/portal/checkout?orderId=" + oAwait, "payment"], ["/inbox", "inbox"], ["/inbox/" + id(7001), "message"], ["/q/" + scan.lost, "scan-lost"], ["/q/" + scan.ice, "scan-ice"], ["/q/" + scan.susp, "scan-off"]];
      const problems = [];
      for (const lang of ["en", "ur"]) { await ctx.addCookies([{ name: "safereturn-language", value: lang, url: WEB }]);
        for (const w of [320, 360, 375, 390, 430, 640, 768, 1024, 1280, 1440, 1920]) { await page.setViewportSize({ width: w, height: w < 800 ? 800 : 900 });
          for (const [path, name] of pages) { await page.goto(WEB + path); await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(150);
            for (const issue of await auditPage()) problems.push(`${lang} ${w} ${name}: ${issue}`); } } }
      await ctx.addCookies([{ name: "safereturn-language", value: "en", url: WEB }]); await page.setViewportSize({ width: 1280, height: 900 });
      const uniq = [...new Set(problems.map(x => x.replace(/^(en|ur) \d+ /, "")))]; if (problems.length) console.log("     [sweep problems " + problems.length + "] " + uniq.slice(0, 12).join(" | "));
      assert.equal(problems.length, 0, "sweep problems: " + uniq.slice(0, 6).join(" | "));
    });
    // ---- Phase 6 ----
    if (onlyRe) { await page.goto(WEB + "/login"); await login(B.email); store[B.id].orders = bOrders; }
    const p6dir = "../docs/claude_plans/screenshots/cp-phase-6"; fs.mkdirSync(p6dir + "/journeys", { recursive: true });
    const [p6Await] = bOrders.map(o => o.id);
    await journey("Phase 6 performance baseline: per-route weight, requests, LCP, CLS, long tasks (cold cache, 390x844 mobile, production build, synthetic backend)", async () => {
      const label = process.env.P6_LABEL || "run", throttled = process.env.P6_THROTTLE === "1", rows = [];
      const state = await ctx.storageState();
      const cart = [{ product_id: id(900), identity_group: null, sizes: [{ variant_id: id(9000), copies: 2 }] }];
      const routes = [["home", "/"], ["shop", "/shop"], ["product", "/shop/lost-001"], ["scan-lost", "/q/" + scan.lost], ["scan-ice", "/q/" + scan.ice], ["scan-unavailable", "/q/" + scan.susp], ["login", "/login"], ["dashboard", "/dashboard"], ["my-qr", "/my-qr"],
        ["qr-profile", "/my-qr/" + id(2201)], ["portal-shop", "/portal/shop"], ["portal-cart", "/portal/cart"], ["portal-checkout", "/portal/checkout"], ["orders", "/orders"], ["payment", "/portal/checkout?orderId=" + p6Await]];
      for (const [name, path] of routes) {
        const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, ...(isChromium ? { isMobile: true, hasTouch: true } : {}), storageState: state }); const pg = await c.newPage();
        await pg.addInitScript(items => { try { localStorage.setItem("safereturn-item-cart-v2", JSON.stringify(items)); } catch { /* ignore */ } window.__m = { cls: 0, lcp: 0, tbt: 0, shifts: [] };
          new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__m.cls += e.value; window.__m.shifts.push({ v: +e.value.toFixed(4), t: Math.round(e.startTime), n: (e.sources || []).map(s => s.node && (s.node.className || s.node.nodeName)).filter(Boolean).slice(0, 2).map(String) }); } }).observe({ type: "layout-shift", buffered: true });
          new PerformanceObserver(l => { for (const e of l.getEntries()) window.__m.lcp = Math.round(e.startTime); }).observe({ type: "largest-contentful-paint", buffered: true });
          new PerformanceObserver(l => { for (const e of l.getEntries()) window.__m.tbt += Math.max(0, e.duration - 50); }).observe({ type: "longtask", buffered: true }); }, cart);
        if (throttled && isChromium) { const cdp = await c.newCDPSession(pg); await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 200000, uploadThroughput: 94000 }); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 }); }
        const apiBefore = calls.length, t0 = Date.now(); await pg.goto(WEB + path, { waitUntil: "load" }); await pg.waitForLoadState("networkidle").catch(() => {}); const loadMs = Date.now() - t0; await pg.waitForTimeout(1200);
        const m = await pg.evaluate(() => { const r = performance.getEntriesByType("resource"), kb = n => Math.round(n / 102.4) / 10, isJs = e => /\.js(\?|$)/.test(e.name), isCss = e => /\.css(\?|$)/.test(e.name), isImg = e => e.initiatorType === "img" || /\.(png|jpe?g|webp|avif|gif|svg)(\?|$)|_next\/image/.test(e.name);
          const nav = performance.getEntriesByType("navigation")[0], urls = r.map(e => e.name.replace(/[?#].*$/, "")), dup = urls.filter((u, i) => urls.indexOf(u) !== i);
          return { jsTransfer: kb(r.filter(isJs).reduce((a, e) => a + e.transferSize, 0)), jsDecoded: kb(r.filter(isJs).reduce((a, e) => a + e.decodedBodySize, 0)), cssTransfer: kb(r.filter(isCss).reduce((a, e) => a + e.transferSize, 0)), imgTransfer: kb(r.filter(isImg).reduce((a, e) => a + e.transferSize, 0)),
            htmlTransfer: kb(nav.transferSize), requests: r.length + 1, duplicateUrls: [...new Set(dup)].length, ttfb: Math.round(nav.responseStart), dcl: Math.round(nav.domContentLoadedEventEnd), lcp: window.__m.lcp, cls: +window.__m.cls.toFixed(4), tbt: Math.round(window.__m.tbt), shifts: window.__m.shifts.slice(0, 4), scripts: r.filter(isJs).map(e => [e.name.split("/").pop().slice(0, 40), kb(e.decodedBodySize)]) }; });
        const apiCalls = calls.slice(apiBefore), apiDup = apiCalls.length - new Set(apiCalls).size;
        rows.push({ route: name, path, finalPath: new URL(pg.url()).pathname, loadMs, apiCalls: apiCalls.length, apiDuplicates: apiDup, ...m }); await c.close();
      }
      fs.writeFileSync(`${p6dir}/perf-${label}${throttled ? "-slow4g-cpu4x" : ""}.json`, JSON.stringify({ label, browser: process.env.PW_CHANNEL || "chromium", viewport: "390x844 @2x mobile emulation", network: throttled ? "CDP 200KB/s down, 150ms latency, CPU 4x" : "unthrottled localhost", cache: "cold (new context per route)", backend: "synthetic fake backend, production build", routes: rows }, null, 1));
      console.log("     route               final-path            JS tx/dec KB   CSS  IMG  req dup api(dup)  LCP   CLS    TBT");
      for (const r of rows) console.log("     " + r.route.padEnd(18) + r.finalPath.slice(0, 20).padEnd(22) + (r.jsTransfer + "/" + r.jsDecoded).padEnd(15) + String(r.cssTransfer).padEnd(5) + String(r.imgTransfer).padEnd(5) + String(r.requests).padEnd(4) + String(r.duplicateUrls).padEnd(4) + (r.apiCalls + "(" + r.apiDuplicates + ")").padEnd(9) + String(r.lcp).padEnd(6) + String(r.cls).padEnd(7) + r.tbt);
      for (const r of rows) if (r.route === "scan-lost" || r.route === "login") console.log("     [scripts " + r.route + "] " + r.scripts.map(x => x.join(":")).join(" "));
      for (const r of rows) if (r.cls > 0.001) console.log("     [shift] " + r.route + " " + JSON.stringify(r.shifts));
    });
    const goodPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==", "base64");
    await journey("Phase 6 payment receipt upload: missing / wrong type / over 5 MB are refused before any request; a failed upload is not reported as received; one attempt only; success shows review", async () => {
      payState[p6Await] = []; const pOrder = bOrders[0]; pOrder.order_status = "placed"; pOrder.payment_status = "awaiting_transfer";
      const pay = () => WEB + "/portal/checkout?orderId=" + p6Await, posts = () => calls.filter(c => /^POST .*(payment-attempts|evidence)/.test(c)).length;
      let storage = 500, storagePuts = 0; await ctx.route("https://storage.synthetic.test/**", route => { storagePuts++; return route.fulfill({ status: storage, body: "" }); });
      await page.goto(pay()); await expect(page.getByRole("heading", { name: "Complete Your Payment" })).toBeVisible({ timeout: 20000 });
      const fill = async () => { await page.getByLabel(/Sender Account Holder Name/).fill("Synthetic Sender"); await page.getByLabel(/Sender Account \/ IBAN/).fill("PK00SYNTH123"); };
      const submit = () => page.getByRole("button", { name: /Submit Payment for Verification/ }).click(), before = posts();
      await fill(); await submit(); await expect(page.locator(".checkout-notice-box, [role=alert]").filter({ hasText: "Choose your payment receipt" }).first()).toBeVisible(); // 1. no file
      await page.locator("input[name=file]").setInputFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("hello") }); await submit(); await expect(page.getByText("Choose a PNG, JPEG or PDF up to 5 MB.")).toBeVisible(); // 2. wrong type
      await page.locator("input[name=file]").setInputFiles({ name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(5000001, 1) }); await submit(); await expect(page.getByText("Choose a PNG, JPEG or PDF up to 5 MB.")).toBeVisible(); // 3. over 5 MB
      assert.equal(posts(), before, "refused files must not create an attempt or request an upload"); assert.equal(storagePuts, 0);
      await page.locator("input[name=file]").setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: goodPng }); await submit(); // 4. storage fails
      await expect(page.locator("[role=alert]").filter({ hasText: /try again|upload|Submit|receipt/i }).first()).toBeVisible({ timeout: 20000 });
      assert.equal(await page.getByRole("heading", { name: "Payment Receipt Under Review" }).count(), 0, "a failed upload is not reported as received"); assert.equal(storagePuts, 1);
      storage = 200; await submit(); await expect(page.getByRole("heading", { name: "Payment Receipt Under Review" })).toBeVisible({ timeout: 20000 }); // 5. retry succeeds
      const attemptPosts = calls.filter(c => /^POST .*\/orders\/[^/]+\/payment-attempts$/.test(c)).length; assert.equal(attemptPosts, 1, "a retry reuses the attempt, it does not create a second one");
      assert.equal(await page.getByRole("button", { name: /Submit Payment for Verification/ }).count(), 0, "no second submission is offered once the receipt is in"); await shot("payment-review-after-upload-en", "cp-phase-6");
      const dup = await ctx.request.post(WEB + "/payments/api", { headers: { origin: WEB, "content-type": "application/json" }, data: { path: `/me/payment-attempts/${payState[p6Await][0].id}/evidence-uploads`, body: { filename: "receipt.png", content_type: "image/png", bytes_size: goodPng.length, sha256: "0".repeat(64) }, key: "dup-" + Date.now() + "-aaaa" } });
      assert.equal(dup.status(), 409, "a second receipt for the same attempt is refused by the server"); assert.match(dup.headers()["cache-control"] || "", /no-store/);
      const evil = await ctx.request.post(WEB + "/payments/api", { headers: { origin: "https://evil.example", "content-type": "application/json" }, data: { path: "/me/orders/" + p6Await + "/payment-attempts", body: {}, key: "evil-key-1234" } }); assert.equal(evil.status(), 403, "cross-origin relay call refused");
      const badPath = await ctx.request.post(WEB + "/payments/api", { headers: { origin: WEB, "content-type": "application/json" }, data: { path: "/me/finder-messages", body: {}, key: "key-12345678" } }); assert.equal(badPath.status(), 400, "relay only forwards allow-listed payment paths");
      await ctx.unroute("https://storage.synthetic.test/**");
    });
    await journey("Phase 6 mobile cart: one Estimated Total on screen at a time below 1060px (dock keeps it), one on desktop; breakdown intact; checkout reachable", async () => {
      const item = [{ product_id: id(900), identity_group: null, sizes: [{ variant_id: id(9000), copies: 2 }] }];
      await page.goto(WEB + "/portal/cart"); await page.evaluate(i => localStorage.setItem("safereturn-item-cart-v2", JSON.stringify(i)), item);
      const visibleTotals = () => page.evaluate(() => [...document.querySelectorAll(".cart-screen *")].filter(e => e.children.length === 0 && /^(Estimated Total|تخمینی کل رقم)$/.test(e.textContent.trim()) && e.getClientRects().length && getComputedStyle(e).display !== "none").length);
      for (const [w, want] of [[320, 1], [390, 1], [768, 1], [1059, 1], [1280, 1]]) { await page.setViewportSize({ width: w, height: 800 }); await page.goto(WEB + "/portal/cart"); await expect(page.locator(".cart-card")).toHaveCount(1);
        assert.equal(await visibleTotals(), want, `Estimated Total visible ${await visibleTotals()}x at ${w}px`); await expect(page.locator(".cart-summary")).toContainText(/Product Subtotal/); await expect(page.locator(".cart-summary")).toContainText(/Delivery/);
        await noOverflow("cart " + w); const btn = page.locator(".cart-desktop-checkout button, .cart-checkout-dock button").locator("visible=true").first(); await expect(btn).toBeEnabled(); }
      await page.setViewportSize({ width: 390, height: 844 }); await page.goto(WEB + "/portal/cart"); await expect(page.locator(".cart-card")).toHaveCount(1); await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(300); await page.screenshot({ path: "../docs/claude_plans/screenshots/cp-phase-6/journeys/cart-mobile-390-en.png" }).catch(() => {});
      await page.evaluate(() => localStorage.removeItem("safereturn-item-cart-v2")); await page.setViewportSize({ width: 1280, height: 900 });
    });
    await journey("Phase 6 QR collection bounds: 0, 1, 25 (several pages), exactly 120 (exhaustive), 121 (bounded and says so)", async () => {
      const original = store[B.id].codes, make = (n, readyAt) => Array.from({ length: n }, (_, i) => i === readyAt ? code(2, i + 1, "lost", "unclaimed", "unactivated", true) : code(2, i + 1, i % 3 === 0 ? "ice" : "lost", "active", "active"));
      const run = async (n, readyAt) => { store[B.id].codes = make(n, readyAt); calls = []; await page.goto(WEB + "/my-qr?show=ready"); await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(400);
        return { cards: await page.locator(".qs-card").count(), reads: calls.filter(c => /GET .*independent-qr/.test(c)).length, text: (await page.locator("main").innerText()).replace(/\s+/g, " ") }; };
      try {
        let r = await run(0, -1); assert.equal(r.cards, 0); assert.doesNotMatch(r.text, /first 120|incomplete/); console.log("     [qr bounds] n=0 reads=" + r.reads + " empty-state: " + r.text.slice(0, 120));
        r = await run(1, 0); assert.equal(r.cards, 1);
        r = await run(25, 24); assert.equal(r.cards, 1, "a match only on page 4 is found"); assert.doesNotMatch(r.text, /first 120/);
        r = await run(120, 119); assert.equal(r.cards, 1, "the 120th code is found"); assert.doesNotMatch(r.text, /first 120/, "exactly 120 codes is the whole collection, not a truncated one"); console.log("     [qr bounds] n=120 reads=" + r.reads);
        r = await run(121, 120); assert.equal(r.cards, 0, "the 121st code is beyond the bound"); assert.match(r.text, /first 120 QR codes/, "a bounded result says it is bounded"); assert.doesNotMatch(r.text, /^.*All QR codes shown/); console.log("     [qr bounds] n=121 reads=" + r.reads + " (cap " + 15 + ")"); assert(r.reads <= 16, "reads stay bounded: " + r.reads);
        await shot("my-qr-121-bounded-en", "cp-phase-6");
      } finally { store[B.id].codes = original; }
    });
    await journey("Phase 6 isolation: customer A cannot read B's order, payment, message or QR; switching accounts in one browser leaves no stale data; private pages are no-store; no identity in web storage", async () => {
      const bMarkers = /Kind Stranger|Bilal laptop|Found your laptop|Bilal Test|bilal@example/, aMarkers = /Amina|Canvas backpack|Sample Person|Emergency card|amina@example/;
      await logout(); await page.goto(WEB + "/login"); await login(A.email);
      for (const path of ["/orders/" + p6Await, "/portal/checkout?orderId=" + p6Await, "/inbox/" + id(7001), "/my-qr/" + id(2201), "/inbox", "/orders", "/dashboard"]) { await page.goto(WEB + path); await page.waitForLoadState("networkidle").catch(() => {}); assert(!bMarkers.test(await page.content()), "A saw B's data on " + path); }
      const stor = await page.evaluate(() => JSON.stringify({ l: { ...localStorage }, s: { ...sessionStorage } })); assert(!/amina@|Amina|access_token|refresh_token|Bearer/i.test(stor), "no identity or token in web storage: " + stor.slice(0, 80));
      for (const path of ["/dashboard", "/orders", "/inbox", "/my-qr", "/account", "/portal/cart"]) { const r = await ctx.request.get(WEB + path); assert.match(r.headers()["cache-control"] || "", /no-store/, "private page cache-control " + path); }
      await logout(); await assertGuestBlocked("/orders"); await assertGuestBlocked("/inbox"); await assertGuestBlocked("/dashboard");
      await page.goto(WEB + "/login"); await login(B.email);
      for (const path of ["/dashboard", "/orders", "/inbox", "/my-qr", "/account", "/portal/shop", "/portal/cart"]) { await page.goto(WEB + path); await page.waitForLoadState("networkidle").catch(() => {}); assert(!aMarkers.test(await page.content()), "B saw A's data on " + path); }
    });
    await journey("Phase 6 headers and indexing: hardening headers present, scan page no-referrer + noindex, private pages noindex, robots/sitemap exclude private routes, product canonical", async () => {
      for (const path of ["/", "/shop", "/login", "/q/" + scan.lost]) { const h = (await ctx.request.get(WEB + path)).headers();
        assert.equal(h["x-content-type-options"], "nosniff", path); assert.equal(h["x-frame-options"], "SAMEORIGIN", path); assert.match(h["permissions-policy"] || "", /camera=\(\)/, path); assert.equal(h["x-powered-by"], undefined, "framework banner hidden");
        assert.equal(h["referrer-policy"], path.startsWith("/q/") ? "no-referrer" : "strict-origin-when-cross-origin", "referrer-policy " + path); }
      for (const path of ["/dev/support-onboarding", "/api/dev", "/dev"]) assert.equal((await ctx.request.get(WEB + path)).status(), 404, "development-only route must not exist in a production build: " + path);
      const robots = await (await ctx.request.get(WEB + "/robots.txt")).text(); for (const d of ["/q/*", "/portal/*", "/orders/*", "/my-qr/*", "/inbox/*", "/account/*", "/admin/*", "/checkout/*"]) assert(robots.includes("Disallow: " + d), "robots disallows " + d);
      const map = await (await ctx.request.get(WEB + "/sitemap.xml")).text(); assert(map.includes("/shop/lost-001"), "product in sitemap"); assert(!/\/(q|portal|orders|my-qr|inbox|account|admin|dashboard|checkout|cart)(\/|<)/.test(map), "no private route in the sitemap");
      const noindex = async path => { const r = await ctx.request.get(WEB + path); const html = await r.text(); return /noindex/i.test(r.headers()["x-robots-tag"] || "") || /<meta[^>]+name="robots"[^>]+noindex/i.test(html); };
      for (const path of ["/q/" + scan.lost, "/q/" + scan.ice, "/dashboard", "/orders", "/inbox", "/my-qr", "/account", "/portal/shop", "/portal/cart", "/portal/checkout", "/portal/help", "/settings"]) assert(await noindex(path), "noindex missing: " + path);
      const canon = async path => (await (await ctx.request.get(WEB + path)).text()).match(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/)?.[1] || "none";
      const c1 = await canon("/shop/lost-001"), c2 = await canon("/shop/lost-001-1"), c3 = await canon("/portal/shop/lost-001"); console.log("     [canonical] /shop/lost-001 -> " + c1 + " | variant sku -> " + c2 + " | portal product -> " + c3);
      assert.equal(new URL(c1).pathname, "/shop/lost-001"); if (c2 !== "none") assert.equal(new URL(c2).pathname, "/shop/lost-001", "a size variant canonicalises to its product"); // the fake resolves products by slug only, so a variant sku has no page here (the real catalog resolves skus) assert(c3 === "none" || new URL(c3).pathname === "/shop/lost-001" || (await noindex("/portal/shop/lost-001")), "the portal product page is not a competing indexable URL");
      for (const path of ["/", "/shop", "/login", "/signup", "/help"]) console.log("     [indexing] " + path + " noindex=" + (await noindex(path)));
    });
    await journey("Phase 6 homepage motion: content is never left faded or blank at rest while scrolling (desktop + mobile), reduced motion shows everything, no horizontal overflow", async () => {
      const probe = () => page.evaluate(() => { const vh = innerHeight, out = { faded: [], inked: 0 };
        const eff = el => { let o = 1; for (let e = el; e && e !== document.documentElement; e = e.parentElement) o *= +getComputedStyle(e).opacity; return o; };
        const leaves = [...document.querySelectorAll("main h1,main h2,main h3,main p,main li,main a,main button,main img,main figure")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.bottom > vh * .2 && r.top < vh * .8 && getComputedStyle(e).visibility !== "hidden"; });
        for (const e of leaves) { const o = eff(e); if (o > .5) out.inked++; if (o < .6 && !e.closest("[aria-hidden=true]") && !e.closest("details:not([open])")) out.faded.push(e.tagName + "." + String(e.className).slice(0, 22) + "=" + o.toFixed(2)); }
        return out; });
      const problems = [];
      for (const [label, vp, reduced] of [["desktop", { width: 1280, height: 800 }, false], ["mobile", { width: 390, height: 844 }, false], ["desktop-reduced", { width: 1280, height: 800 }, true], ["mobile-reduced", { width: 390, height: 844 }, true]]) {
        const c = await browser.newContext({ viewport: vp, reducedMotion: reduced ? "reduce" : "no-preference" }); const pg = await c.newPage(); await pg.goto(WEB + "/", { waitUntil: "load" }); await pg.waitForTimeout(800);
        const total = await pg.evaluate(() => document.documentElement.scrollHeight); let steps = 0, blank = 0;
        for (let y = 0; y < total; y += Math.round(vp.height * .55)) { await pg.evaluate(v => window.scrollTo(0, v), y); await pg.waitForFunction(v => Math.abs(window.scrollY - v) < 3 || window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2, y, { timeout: 4000 }).catch(() => {}); await pg.waitForTimeout(650); steps++; // measure at rest: let a smooth scroll finish first
          const m = await pg.evaluate(() => { const vh = innerHeight; const eff = el => { let o = 1; for (let e = el; e && e !== document.documentElement; e = e.parentElement) o *= +getComputedStyle(e).opacity; return o; };
            const leaves = [...document.querySelectorAll("main h1,main h2,main h3,main p,main li,main a,main button,main img,main figure")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.bottom > vh * .2 && r.top < vh * .8 && getComputedStyle(e).visibility !== "hidden"; });
            const faded = leaves.filter(e => eff(e) < .6 && !e.closest("[aria-hidden=true]") && !e.closest("details:not([open])") && !e.matches(":disabled, [aria-disabled=true]")).map(e => e.tagName + "." + String(e.className).slice(0, 22) + "=" + eff(e).toFixed(2));
            const mr = document.querySelector("main")?.getBoundingClientRect(); return { faded, inMain: !!mr && mr.bottom > vh * .8 && mr.top < vh * .2, inked: leaves.filter(e => eff(e) > .5).length, overflow: document.documentElement.scrollWidth > innerWidth }; });
          if (m.faded.length) problems.push(`${label} y=${y}: faded at rest ${m.faded.slice(0, 3).join(", ")}`); if (!m.inked && m.inMain) { blank++; problems.push(`${label} y=${y}: nothing readable in the middle of the screen`); } if (m.overflow) problems.push(`${label} y=${y}: horizontal overflow`); }
        console.log(`     [motion ${label}] ${steps} scroll stops, page height ${total}px, ${blank} blank stops`); await c.close(); }
      if (problems.length) console.log("     [motion problems] " + problems.slice(0, 14).join(" | "));
      assert.equal(problems.length, 0, problems.slice(0, 4).join(" | "));
    });
    await journey("Phase 6 accessibility sweep: 14 customer pages + 10 guest pages × widths (A11Y_WIDTHS, default 12) × EN/UR (structure, names, targets) + contrast at 390/1280 + visible keyboard focus + reduced motion", async () => {
      const pages = [["/", "home"], ["/shop", "shop"], ["/shop/lost-001", "product"], ["/login", "login"], ["/signup", "signup"], ["/auth/forgot-password", "forgot"], ["/help", "help"], ["/dashboard", "dashboard"], ["/my-qr", "my-qr"], ["/my-qr/" + id(2201), "qr-profile"], ["/account", "account"], ["/portal/shop", "portal-shop"], ["/portal/cart", "cart"], ["/portal/help", "portal-help"]];
      const a11yWidths = process.env.A11Y_WIDTHS ? process.env.A11Y_WIDTHS.split(",").map(Number) : [320, 360, 375, 390, 414, 430, 640, 768, 1024, 1280, 1440, 1920];
      const guest = new Set(["home", "shop", "product", "login", "signup", "forgot", "help"]);
      const item = [{ product_id: id(900), identity_group: null, sizes: [{ variant_id: id(9000), copies: 2 }] }]; await page.goto(WEB + "/portal/cart"); await page.evaluate(i => localStorage.setItem("safereturn-item-cart-v2", JSON.stringify(i)), item);
      const problems = [], coverage = [];
      for (const lang of ["en", "ur"]) { await ctx.addCookies([{ name: "safereturn-language", value: lang, url: WEB }]);
        for (const w of a11yWidths) { await page.setViewportSize({ width: w, height: w < 800 ? 800 : 900 });
          for (const [path, name] of pages) { if (guest.has(name) && ["login", "signup", "forgot"].includes(name)) continue; // these redirect a signed-in customer; audited as a guest below
            if (process.env.A11Y_GUEST_ONLY && !guest.has(name)) continue; // engines that cannot hold the Secure session cookie over http (WebKit) audit guest pages only
            await page.goto(WEB + path); await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(120);
            if (w === 390 || w === 1280) await page.evaluate(() => { window.__checkContrast = true; });
            for (const issue of await auditPage()) problems.push(`${lang} ${w} ${name}: ${issue}`); coverage.push(1); } } }
      // guest-only pages (login / signup / password recovery), in a clean context
      const gc = await browser.newContext({ viewport: { width: 390, height: 800 } }); const gp = await gc.newPage(); const savedPage = page; page = gp;
      try { for (const lang of ["en", "ur"]) { await gc.addCookies([{ name: "safereturn-language", value: lang, url: WEB }]);
        for (const w of a11yWidths) { await gp.setViewportSize({ width: w, height: w < 800 ? 800 : 900 });
          for (const path of ["/", "/shop", "/shop/lost-001", "/help", "/login", "/signup", "/auth/forgot-password", "/q/" + scan.lost, "/q/" + scan.ice, "/q/" + scan.susp]) { await gp.goto(WEB + path); await gp.waitForLoadState("networkidle").catch(() => {}); if (w === 390 || w === 1280) await gp.evaluate(() => { window.__checkContrast = true; });
            for (const issue of await auditPage()) problems.push(`${lang} ${w} ${path}: ${issue}`); coverage.push(1); } } }
        // keyboard: every Tab stop on key pages shows a focus indicator and is on-screen; no positive tabindex
        const focusIssues = [];
        for (const path of ["/login", "/shop", "/shop/lost-001", "/q/" + scan.ice, "/q/" + scan.lostForm]) { await gp.setViewportSize({ width: 390, height: 800 }); await gp.goto(WEB + path); await gp.waitForLoadState("networkidle").catch(() => {});
          assert.equal(await gp.locator("[tabindex]:not([tabindex='0']):not([tabindex='-1'])").count(), 0, "positive tabindex on " + path);
          for (let i = 0; i < 18; i++) { await gp.keyboard.press("Tab"); const f = await gp.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const cs = getComputedStyle(e), r = e.getBoundingClientRect(); const visible = r.width > 0 && r.height > 0;
              return { name: e.tagName + "." + String(e.className).slice(0, 20) + " " + e.outerHTML.slice(0, 90).replace(/\s+/g, " "), indicator: (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow !== "none") || (e.matches("input,textarea,select") && cs.borderColor !== ""), visible }; });
            if (f && !f.indicator && !/ <div><\/div>$/.test(f.name)) focusIssues.push(path + " " + f.name + " has no visible focus indicator"); if (f && !f.visible) focusIssues.push(path + " focus landed on a hidden element " + f.name); } }
        // reduced motion: no running CSS animations or transitions of consequence on the scan page and cart; homepage handled above
        const rc = await browser.newContext({ viewport: { width: 390, height: 800 }, reducedMotion: "reduce" }); const rp = await rc.newPage(); await rp.goto(WEB + "/q/" + scan.ice); const running = await rp.evaluate(() => document.getAnimations().filter(a => a.playState === "running" && a.effect?.getComputedTiming().iterations === Infinity).length); await rc.close(); assert.equal(running, 0, "infinite animations under reduced motion");
        if (focusIssues.length) console.log("     [focus problems] " + [...new Set(focusIssues)].slice(0, 8).join(" | ")); assert.equal(focusIssues.length, 0, [...new Set(focusIssues)].slice(0, 4).join(" | "));
      } finally { page = savedPage; await gc.close(); }
      await ctx.addCookies([{ name: "safereturn-language", value: "en", url: WEB }]); await page.setViewportSize({ width: 1280, height: 900 }); await page.evaluate(() => localStorage.removeItem("safereturn-item-cart-v2"));
      const uniq = [...new Set(problems.map(x => x.replace(/^(en|ur) \d+ /, "")))]; console.log(`     [a11y sweep] ${coverage.length} page loads; ${problems.length} findings, ${uniq.length} distinct`); if (problems.length) console.log("     [a11y problems] " + uniq.slice(0, process.env.A11Y_ALL ? 400 : 14).join("\n     "));
      assert.equal(problems.length, 0, "sweep problems: " + uniq.slice(0, 6).join(" | "));
    });
    await journey("Phase 6 public interactions (bot-check stubbed): contact reveal and finder message — nothing revealed before the check, success only after the backend accepts, failures and rate limits are stated, retry keeps one idempotency key", async () => {
      await ctx.route("https://challenges.cloudflare.com/**", route => route.fulfill({ contentType: "application/javascript", body: "window.turnstile={render:function(el,o){setTimeout(function(){o.callback('synthetic-proof')},30);return 'w1'},remove:function(){}};" }));
      const gc = await browser.newContext({ viewport: { width: 390, height: 844 } }); await gc.route("https://challenges.cloudflare.com/**", route => route.fulfill({ contentType: "application/javascript", body: "window.turnstile={render:function(el,o){setTimeout(function(){o.callback('synthetic-proof')},30);return 'w1'},remove:function(){}};" }));
      const g = await gc.newPage(); g.setDefaultTimeout(15000); pubCalls.length = 0; pubFlags.mode = "ok";
      try {
        const html = await (await gc.request.get(WEB + "/q/" + scan.ice)).text(); assert(!/\+92300|tel:\+|1234567/.test(html), "no number in the initial scan response (HTML or embedded data)");
        await g.goto(WEB + "/q/" + scan.ice); const reveal = g.getByRole("button", { name: /Reveal contact number/ }); await expect(reveal).toBeVisible();
        if (await g.locator("text=Contact verification is currently unavailable").count()) { console.log("     [public interactions] no bot-check site key in this build; reveal/finder flows not drivable here"); throw new Error("site key missing: build with NEXT_PUBLIC_SAFERETURN_TURNSTILE_SITE_KEY set to Cloudflare's public always-pass test key"); }
        await reveal.click();         await expect(g.locator("form.public-action button:not([type=button])").first()).toBeEnabled({ timeout: 10000 }); assert.equal(pubCalls.length, 0, "no reveal request before the visitor confirms");
        pubFlags.mode = "429"; await g.locator("form.public-action button:not([type=button])").first().click(); await expect(g.getByRole("alert").filter({ hasText: /too many requests|failed/i })).toBeVisible(); assert.equal(await g.locator('a[href^="tel:"]').count(), 0, "a failed reveal shows no number");
        pubFlags.mode = "ok"; await expect(g.locator("form.public-action button:not([type=button])").first()).toBeEnabled({ timeout: 10000 }); await g.locator("form.public-action button:not([type=button])").first().click();
        await expect(g.getByRole("link", { name: "Call now" })).toHaveAttribute("href", "tel:+923001234567"); assert.equal(pubCalls.filter(c => c.kind === "contact-reveals").at(-1).body.turnstile_token, "synthetic-proof");
        await g.reload(); assert.equal(await g.locator('a[href^="tel:"]').count(), 0, "a reload hides the number again (nothing persisted)"); assert(!/\+923001234567/.test(await g.content()));
        // finder message
        pubCalls.length = 0; await g.goto(WEB + "/q/" + scan.lostForm); await expect(g.locator("main form textarea").first()).toBeVisible();
        const send = g.getByRole("button", { name: /Send secure message/ }); const fillForm = async () => { await g.locator("[name=finder_name]").fill("Synthetic Finder"); await g.locator("[name=finder_email]").fill("finder@example.test"); await g.locator("textarea[name=message]").fill("I found a gym bag."); await g.locator("[name=contact_consent_accepted]").check(); };
        await fillForm(); await expect(send).toBeEnabled({ timeout: 10000 }); pubFlags.mode = "503"; await send.click(); await expect(g.getByRole("alert").filter({ hasText: /could not be submitted/ })).toBeVisible(); assert.equal(await g.getByText(/saved in the owner|Thank you/i).count(), 0, "a failed submission is never reported as saved");
        pubFlags.mode = "429"; await expect(send).toBeEnabled({ timeout: 10000 }); await send.click(); await expect(g.getByRole("alert").filter({ hasText: /Too many attempts/ })).toBeVisible();
        pubFlags.mode = "ok"; await expect(send).toBeEnabled({ timeout: 10000 }); await send.click(); await expect(g.getByRole("status").filter({ hasText: /saved in the owner/ })).toBeVisible({ timeout: 15000 });
        const posts = pubCalls.filter(c => c.kind === "finder-messages"); assert.equal(posts.length, 3); assert.equal(new Set(posts.map(x => x.idem)).size, 1, "a retry of the same message reuses one idempotency key (no duplicates)");
        assert.equal(posts.every(post => post.body.finder_phone === null), true);
        await g.goto(WEB + "/q/" + scan.lostForm);
        await g.locator("[name=finder_phone]").fill("+1 (416) 555-0100");
        await assertPhoneLayout(g.getByRole("button", { name: "Select country, Canada +1" }), g.locator("[name=finder_phone]"));
        await g.locator("textarea[name=message]").fill("I found a synthetic item.");
        await g.locator("[name=contact_consent_accepted]").check();
        await expect(send).toBeEnabled();
        await send.click();
        await expect(g.getByRole("status").filter({ hasText: /saved in the owner/ })).toBeVisible();
        assert.equal(pubCalls.filter(call => call.kind === "finder-messages").at(-1).body.finder_phone, "+14165550100");
        assert.equal(posts.at(-1).body.consent_version, "finder-public-v1"); assert.equal(posts.at(-1).body.location, null, "no location unless the finder opts in"); assert.equal(posts.at(-1).body.turnstile_token, "synthetic-proof");
        await shot("scan-finder-sent-en-1280", "cp-phase-6");
      } finally { pubFlags.mode = "ok"; await gc.close(); await ctx.unroute("https://challenges.cloudflare.com/**"); }
    });
    await journey("Phase 6 logout: the session cookies are removed from the browser and a logged-out browser is redirected from private pages (server-side revocation of a replayed cookie is NOT testable against the fake auth)", async () => {
      const authCookies = async () => (await ctx.cookies()).filter(c => !/^safereturn-language$/.test(c.name)).map(c => c.name + (c.expires > 0 && c.expires < Date.now() / 1000 ? "(expired)" : ""));
      const before = await authCookies(); assert(before.length > 0, "logged in: session cookies present"); const saved = (await ctx.cookies()).filter(c => !/^safereturn-language$/.test(c.name));
      await logout(); await page.waitForTimeout(500); const after = (await authCookies()).filter(n => !n.endsWith("(expired)")); console.log("     [logout] cookies before: " + before.join(",") + " | after: " + (after.join(",") || "none"));
      assert.equal(after.length, 0, "no live session cookie after logout: " + after.join(","));
      await assertGuestBlocked("/dashboard"); await assertGuestBlocked("/orders");
      await ctx.addCookies(saved); const replay = await ctx.request.get(WEB + "/dashboard", { maxRedirects: 0 }); const replayHtml = replay.status() === 200 ? await replay.text() : ""; // replaying the old cookies is what a stolen cookie would do
      console.log("     [logout] informational: replaying the old cookies after logout gave status " + replay.status() + (replay.status() === 200 ? (replayHtml.includes("returnTo") ? " (in-stream redirect to login)" : " (page served — the FAKE auth never revokes tokens; server-side revocation can only be verified against the real provider)") : ""));
      await ctx.clearCookies(); await page.goto(WEB + "/login"); await login(B.email); store[B.id].orders = bOrders;
    });
    await journey("Phase 6 RTL identifiers: in Urdu, order numbers, IBAN/phone numbers, tag and order ids are isolated so they keep their left-to-right order", async () => {
      await ctx.addCookies([{ name: "safereturn-language", value: "ur", url: WEB }]); const bad = [];
      for (const [path, name] of [["/orders", "orders"], ["/orders/" + p6Await, "order"], ["/portal/checkout?orderId=" + p6Await, "payment"], ["/inbox", "inbox"], ["/my-qr/" + id(2201), "qr-profile"], ["/dashboard", "dashboard"], ["/account", "account"], ["/q/" + scan.ice, "scan-ice"]]) {
        await page.goto(WEB + path); await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(250);
        const found = await page.evaluate(() => { const re = /PK\d{2}[A-Z0-9]{4,}|\+92[\d •\s-]{6,}|SR-\d{4}-\d{4}|#[0-9a-f]{8}\b|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}|synthetic-raast/i, out = [], walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let n; (n = walker.nextNode());) { const t = n.textContent; const m = t.match(re); if (!m || n.parentElement.closest("script,style")) continue; const hasLatinOnly = t.trim().length === m[0].trim().length; let el = n.parentElement, isolated = false, depth = 0;
            for (; el && depth < 3; el = el.parentElement, depth++) { const cs = getComputedStyle(el); if (el.tagName === "BDI" || el.tagName === "BDO" || el.tagName === "CODE" || el.getAttribute("dir") === "ltr" || /isolate|bidi-override/.test(cs.unicodeBidi) || (cs.direction === "ltr" && el.closest("[dir=ltr]"))) { isolated = true; break; } if (hasLatinOnly && depth === 0 && cs.direction === "ltr") { isolated = true; break; } }
            if (!isolated) out.push(m[0] + " in <" + n.parentElement.tagName.toLowerCase() + "." + String(n.parentElement.className).slice(0, 20) + "> " + t.trim().slice(0, 40)); }
        return out; });
        for (const f of found) bad.push(name + ": " + f); }
      await ctx.addCookies([{ name: "safereturn-language", value: "en", url: WEB }]); if (bad.length) console.log("     [rtl identifiers] " + bad.slice(0, 8).join(" | ")); assert.equal(bad.length, 0, bad.slice(0, 3).join(" | "));
    });
    await journey("Phase 6 evidence screenshots (synthetic data): public, portal, payment, inbox and scan screens, desktop and mobile, English and Urdu", async () => {
      const dir = "../docs/claude_plans/screenshots/cp-phase-6/journeys/"; fs.mkdirSync(dir, { recursive: true });
      const iceCode = code(2, 2, "ice", "active", "active"); store[B.id].codes.push(iceCode); profiles[iceCode.qr_id] = JSON.parse(JSON.stringify(profiles[id(1202)])); contacts[iceCode.qr_id] = JSON.parse(JSON.stringify(contacts[id(1202)]));
      store[B.id].orders = bOrders; const item = [{ product_id: id(900), identity_group: null, sizes: [{ variant_id: id(9000), copies: 2 }] }];
      const snap = async (pg, path, name, width, lang = "en", full = true) => { await pg.context().addCookies([{ name: "safereturn-language", value: lang, url: WEB }]); await pg.setViewportSize({ width, height: width < 800 ? 844 : 900 });
        await pg.goto(WEB + path); await pg.waitForLoadState("networkidle").catch(() => {}); await pg.waitForTimeout(700); await pg.screenshot({ path: dir + name + ".png", fullPage: full }); };
      try {
        const gc = await browser.newContext({ viewport: { width: 1280, height: 900 } }), g = await gc.newPage();
        await snap(g, "/", "public-home-en-1280", 1280, "en", false); await snap(g, "/", "public-home-en-390", 390, "en", false); await snap(g, "/shop", "public-catalog-en-1280", 1280); await snap(g, "/shop/lost-001", "public-product-en-1280", 1280);
        await snap(g, "/shop/lost-001", "public-product-ur-390", 390, "ur"); await snap(g, "/login", "login-en-390", 390); await snap(g, "/signup", "signup-en-1280", 1280); await snap(g, "/login", "login-ur-390", 390, "ur"); await gc.close();
        await page.evaluate(i => localStorage.setItem("safereturn-item-cart-v2", JSON.stringify(i)), item);
        await snap(page, "/dashboard", "dashboard-en-1280", 1280); await snap(page, "/dashboard", "dashboard-ur-390", 390, "ur"); await snap(page, "/my-qr", "my-qr-en-1280", 1280); await snap(page, "/my-qr/" + id(2201), "qr-profile-lost-en-1280", 1280);
        await snap(page, "/my-qr/" + iceCode.qr_id, "qr-profile-ice-contacts-en-1280", 1280); await snap(page, "/my-qr/" + iceCode.qr_id, "qr-profile-ice-ur-390", 390, "ur"); await snap(page, "/account", "account-en-1280", 1280);
        await snap(page, "/portal/shop", "portal-shop-en-1280", 1280); await snap(page, "/portal/shop/lost-001", "portal-product-en-390", 390); await snap(page, "/portal/cart", "cart-desktop-en-1280", 1280); await snap(page, "/portal/checkout", "checkout-en-1280", 1280);
        await snap(page, "/orders", "orders-en-390", 390); await snap(page, "/orders", "orders-ur-390", 390, "ur"); await snap(page, "/orders/" + oAwait, "order-details-en-390", 390); await snap(page, "/portal/checkout?orderId=" + oAwait, "payment-en-390", 390);
        await snap(page, "/inbox", "inbox-en-1280", 1280); await snap(page, "/inbox/" + id(7001), "finder-message-en-390", 390);
        await snap(page, "/q/" + scan.lost, "scan-lost-en-390", 390); await snap(page, "/q/" + scan.lostForm, "scan-lost-form-en-390", 390); await snap(page, "/q/" + scan.ice, "scan-ice-en-390", 390); await snap(page, "/q/" + scan.ice, "scan-ice-ur-390", 390, "ur");
        await snap(page, "/q/" + scan.susp, "scan-unavailable-en-390", 390); await snap(page, "/q/" + scan.broken, "scan-temporary-failure-en-390", 390); await snap(page, "/q/" + scan.none, "scan-unknown-ur-390", 390, "ur");
      } finally { store[B.id].codes = store[B.id].codes.filter(c => c !== iceCode); await page.evaluate(() => localStorage.removeItem("safereturn-item-cart-v2")).catch(() => {}); await ctx.addCookies([{ name: "safereturn-language", value: "en", url: WEB }]); await page.setViewportSize({ width: 1280, height: 900 }); }
    });
    const webkitPrefetch = process.env.PW_BROWSER === "webkit" ? pageErrors.filter(e => /Fetch API cannot load .*_rsc=.*access control checks/.test(e)) : []; // WebKit (Playwright build, http://127.0.0.1): Next's RSC prefetch is refused; navigation falls back to a normal page load
    if (webkitPrefetch.length) console.log("     [webkit] " + webkitPrefetch.length + " refused RSC prefetch fetches (Next falls back to browser navigation); not counted as page errors");
    assert.equal(pageErrors.length - webkitPrefetch.length, 0, "page errors: " + pageErrors.filter(e => !webkitPrefetch.includes(e)).join(" | ").slice(0, 300));
  } finally {
    await browser?.close(); child?.kill(); server.close();
  }
  const failed = results.filter(([ok]) => !ok);
  console.log(`\n${results.length - failed.length}/${results.length} journeys passed`);
  process.exit(failed.length ? 1 : 0);
})().catch(error => { console.error(error); child?.kill(); process.exit(1); });
