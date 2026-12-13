// Requires a production build. Uses the real Next server and loopback-only synthetic services.
const { chromium, expect } = require("@playwright/test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const http = require("node:http");
const { readFile } = require("node:fs/promises");
const { setTimeout: delay } = require("node:timers/promises");

const web = "http://127.0.0.1:3492";
let fixtureOrigin;
const stamp = "2026-01-01T00:00:00Z";
const recordId = "00000000-0000-4000-8000-000000000098";
const factorId = "00000000-0000-4000-8000-000000000099";
const attemptId = "00000000-0000-4000-8000-000000000101";
const evidenceId = "00000000-0000-4000-8000-000000000102";
const otherAttemptId = "00000000-0000-4000-8000-000000000104";
const transferId = "00000000-0000-4000-8000-000000000103";
const printId = "00000000-0000-4000-8000-000000000111";
const retryId = "00000000-0000-4000-8000-000000000112";
const artifactId = "00000000-0000-4000-8000-000000000113";
const shipmentId = "00000000-0000-4000-8000-000000000114";
const logicalId = "00000000-0000-4000-8000-000000000115";
const catalogId = "00000000-0000-4000-8000-000000000121";
const categoryId = "00000000-0000-4000-8000-000000000122";
const variantId = "00000000-0000-4000-8000-000000000123";
const catalogImageId = "00000000-0000-4000-8000-000000000124";
const { content: fixtureDesign, tid: designId, rid: revisionId } = require("../tests/templates-fixture.cjs");
const catalogProduct = {
  id: catalogId, name: "Fixture Lost sticker", slug: "fixture-lost-sticker", description: null,
  category_id: categoryId, commerce_model: "single_qr", qr_type: "lost", price_per_copy: "125.50",
  max_order_copies: 100, lifecycle_status: "draft", is_featured: true, featured_sort_order: 0, catalog_version: 2,
  variants: [{ id: variantId, catalog_version: 1, name: "35 mm vinyl", sku: "FIXTURE-35", size_mm: "35.00", material: "vinyl",
    color: null, fulfillment_method: "pdf_label", template_key: null, template_version: 1, is_active: true, sort_order: 0,
    currency_code: "PKR", unit_price: "125.50" }],
  images: [{ id: catalogImageId, alt_text: "Synthetic product artwork", sort_order: 0, is_primary: true,
    verified_public_url: "https://res.cloudinary.com/fixture/image/upload/v1/catalog/sticker.png" }],
};
const templateRecord = { template_id: designId, key: "fixture-lost-artwork", name: "Fixture print design", purpose: "lost",
  lifecycle_status: "draft", row_version: 2, created_at: stamp };
const templateRevision = { template_id: designId, revision_id: revisionId, version: 1, status: "pending_qa", row_version: 2,
  content: fixtureDesign(), fingerprint_sha256: "a".repeat(64), created_at: stamp, published_at: null };
const pdf = Buffer.from("%PDF-1.4\nSynthetic print fixture\n%%EOF");
const { pdf: pdfReceipt } = require("../tests/payments-read-fixture.cjs");
let printState = "ready";
let printReads = 0;
let printRetry = false;
let printRetryTimeout = false;
let productionEnabled = true;
let shipmentState = null;
let tracking = null;
const retryKeys = [];
const shipmentKeys = [];
const proof = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jcdkAAAAASUVORK5CYII=", "base64");
let paymentProof = proof;
let evidenceMode = "ready";
let phase3Available = true;
let useCommercialFixtures = false;
let attemptState = "under_review";
let instructions = { version: "synthetic-v1", bank_name: "Fixture bank", account_title: "SafeReturn fixture",
  account_number: "12340000", raast_id: "fixture@raast", instructions_en: "Synthetic checkout instructions",
  instructions_ur: "آزمائشی ادائیگی کی ہدایات", approved_at: stamp };
const reviewKeys = [];
const allCapabilities = ["orders.read", "inventory.manage", "users.manage", "catalog.manage", "payments.review",
  "payments.instructions.manage", "fulfillment.manage", "printing.manage", "notifications.manage", "support.manage",
  "privacy.exports", "finance.mirror", "storage.metadata", "storage.holds", "audit.search", "template_qa.review"];
const accounts = [
  { kind: "owner", roles: ["owner"], capabilities: allCapabilities, mfa: true },
  { kind: "enrolled", roles: ["owner"], capabilities: allCapabilities, mfa: false },
  { kind: "finance", roles: ["finance"], capabilities: ["orders.read", "payments.review", "finance.mirror"], mfa: true },
  { kind: "customer", roles: [], capabilities: [], mfa: false },
  { kind: "operations", roles: ["operations"], capabilities: ["orders.read", "printing.manage", "fulfillment.manage"], mfa: true },
  { kind: "catalog-operator", roles: ["operations"], capabilities: ["catalog.manage", "printing.manage", "template_qa.review"], mfa: true },
];
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const tokens = new Map();
let logouts = 0;
let verifications = 0;
const serviceCalls = [];
const reportingCalls = [];
let dashboardMode = "ready";
let reportsMode = "ready";
const reportCalls = [];
let directoryMode = "ready";
const directoryCalls = [];
const directoryCursor = "fixture_users_page_2";

function session(account, verified) {
  const token = [
    encode({ alg: "HS256", typ: "JWT" }),
    encode({ sub: account.user.id, role: "authenticated", aal: verified ? "aal2" : "aal1",
      exp: Math.floor(Date.now() / 1000) + 3600 }),
    "synthetic",
  ].join(".");
  tokens.set(token, { account, verified });
  return { user: account.user, access_token: token, refresh_token: "fixture-" + account.kind, expires_in: 3600, token_type: "bearer" };
}

for (const [index, account] of accounts.entries()) {
  account.user = {
    id: "00000000-0000-4000-8000-00000000000" + (index + 1), email: account.kind + "@example.invalid",
    aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {},
    created_at: stamp, email_confirmed_at: stamp,
    factors: account.roles.length ? [{ id: factorId, status: "verified", factor_type: "totp", created_at: stamp, updated_at: stamp }] : [],
  };
}

function dashboardPayload(period, account) {
  const asOf = new Date();
  const karachi = new Date(asOf.getTime() + 5 * 3600000);
  karachi.setUTCHours(0, 0, 0, 0);
  const localMidnight = karachi.getTime() - 5 * 3600000;
  const day = 86400000;
  const today = period === "today";
  const days = today ? 1 : Number(period.slice(0, -1));
  const start = localMidnight - (days - 1) * day;
  const stride = today ? 3600000 : day;
  const count = Math.ceil((asOf.getTime() - start) / stride);
  const active = dashboardMode !== "empty";
  const buckets = Array.from({ length: count }, (_, index) => new Date(start + index * stride).toISOString());
  const metric = value => ({ value, is_exact: value < 1000 });
  const response = {
    period, timezone: "Asia/Karachi", bucket_unit: today ? "hour" : "day",
    range_start: new Date(start).toISOString(), range_end: asOf.toISOString(), as_of: asOf.toISOString(),
    unavailable: [],
    sales: {
      orders: active ? 3 : 0,
      activity: buckets.map((bucket, index) => ({ bucket, count: active && index === count - 1 ? 3 : 0 })),
      breakdown: active ? [
        { purpose: "lost", identities: 3, copies: 11 }, { purpose: "ice", identities: 2, copies: 5 },
      ] : [],
    },
    recent: { items: active ? [{
      order_id: recordId, order_number: "SR-FIXTURE-01", placed_at: asOf.toISOString(), total_amount: "625.50",
      payment_status: "verified", order_status: "placed", fulfillment_status: "allocated",
    }] : [] },
  };
  if (dashboardMode === "partial") response.unavailable.push("finance");
  else response.finance = {
    verified_amount: active ? "1875.50" : "0.00",
    awaiting_review: metric(active ? useCommercialFixtures ? Number(attemptState === "under_review") : 2 : 0),
    collections: buckets.map((bucket, index) => ({ bucket, amount: active && index === count - 1 ? "1875.50" : "0.00" })),
  };
  if (account.roles.includes("owner")) response.production = {
    active_prints: metric(active ? 2 : 0), failed_prints: metric(active ? 1 : 0), awaiting_qa: metric(active ? 4 : 0),
    eligible_for_dispatch: metric(active ? 3 : 0), dispatched: metric(active ? 9 : 0), delivered: metric(active ? 12 : 0),
  };
  return response;
}

function reportsPayload(period, rank, account, exportType) {
  const end = new Date();
  const day = 86400000;
  const offset = 5 * 3600000;
  const days = period === "today" ? 1 : Number(period.slice(0, -1));
  const start = Math.floor((end.getTime() + offset) / day) * day - offset - (days - 1) * day;
  const stride = period === "today" ? 3600000 : day;
  const count = Math.ceil((end.getTime() - start) / stride);
  const active = reportsMode !== "empty";
  const finance = account.roles.some(role => ["owner", "finance"].includes(role));
  const operations = account.roles.some(role => ["owner", "operations"].includes(role));
  const series = Array.from({ length: count }, (_, index) => new Date(start + index * stride).toISOString());
  const response = { period, rank, timezone: "Asia/Karachi", bucket_unit: period === "today" ? "hour" : "day",
    as_of: end.toISOString(), range_start: new Date(start).toISOString(),
    previous_start: new Date(start - days * day).toISOString(), previous_end: new Date(end.getTime() - days * day).toISOString(), unavailable: [] };
  if (!exportType || exportType === "sales") response.sales = {
    orders: active ? 3 : 0, previous_orders: active ? 2 : 0,
    activity: series.map((bucket, index) => ({ bucket, count: active && index === count - 1 ? 3 : 0 })),
    purposes: active ? [{ purpose: "lost", orders: 1, identities: 2, copies: 4 }, { purpose: "ice", orders: 1, identities: 1, copies: 2 }] : [],
  };
  if (finance && (!exportType || exportType === "finance")) {
    if (reportsMode === "partial") response.unavailable.push("finance");
    else response.finance = { amount: active ? "625.50" : "0.00", previous_amount: active ? "500.00" : "0.00",
      paid_orders: active ? 1 : 0, previous_paid_orders: active ? 1 : 0, average: active ? "625.50" : null,
      subtotal: active ? "600.00" : "0.00", shipping: active ? "25.50" : "0.00", tax: "0.00", discount: "0.00",
      collections: series.map((bucket, index) => ({ bucket, orders: active && index === count - 1 ? 1 : 0,
        amount: active && index === count - 1 ? "625.50" : "0.00" })) };
  }
  if (!exportType) response.products = {
    products: active ? [{ id: catalogId, label: "Fixture historic sticker", purpose: "lost", orders: 1, identities: 2,
      copies: 4, ...(finance ? { merchandise: "625.50" } : {}) }] : [],
    variants: active ? [{ id: variantId, label: "Fixture vinyl", purpose: "lost", mm: "35.00", copies: 4 }] : [],
  };
  if (!exportType && operations) response.fulfillment = { dispatched: active ? 2 : 0, delivered: active ? 1 : 0 };
  return response;
}

const fixture = http.createServer(async (request, response) => {
  const { pathname: path, searchParams: query } = new URL(request.url, fixtureOrigin);
  const reply = (value, status = 200) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(status === 204 ? undefined : JSON.stringify(value));
  };
  if (path === "/api/v1/health/live") {
    serviceCalls.push(path);
    return reply({ status: "ok" });
  }
  if (path.startsWith("/api/v1/public/")) return reply(path.endsWith("/featured") ? { items: [] } : []);
  if (path === "/auth/v1/token" || path.endsWith("/verify")) {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    if (path === "/auth/v1/token") {
      const account = accounts.find(candidate => candidate.user.email === body.email);
      return account ? reply(session(account, account.mfa)) : reply({ error: "invalid_grant" }, 400);
    }
    const current = tokens.get(request.headers.authorization?.slice(7));
    if (!current || body.code !== "123456" || body.challenge_id !== factorId) return reply({ message: "Invalid code" }, 422);
    verifications++;
    return reply(session(current.account, true));
  }
  const token = request.headers.authorization?.slice(7);
  const current = tokens.get(token);
  if (!current) return reply({}, 401);
  const { account, verified } = current;
  if (path === "/auth/v1/user") return reply(account.user);
  if (path === "/auth/v1/logout") {
    logouts++;
    tokens.delete(token);
    return reply(null, 204);
  }
  if (path.endsWith("/challenge")) return reply({ id: factorId, expires_at: Math.floor(Date.now() / 1000) + 60 });
  if (path === "/api/v1/me/staff-security") {
    return account.roles.length
      ? reply({ roles: account.roles, mfa_verified: verified, capabilities: verified ? account.capabilities : [] })
      : reply({}, 403);
  }
  if (path === "/api/v1/me") {
    return reply({ user_id: account.user.id, display_name: null, preferred_locale: "en",
      email_verified: true, masked_contact: { phone: null }, version: "1" });
  }
  if (path.startsWith("/api/v1/me/")) return reply({ items: [], next_cursor: null });
  if (path === "/api/v1/admin/dashboard/single-qr") {
    if (!verified || !account.roles.some(role => ["owner", "finance"].includes(role))) return reply({}, 403);
    const period = new URL(request.url, fixtureOrigin).searchParams.get("period");
    reportingCalls.push(period);
    if (period === "90d") await delay(500);
    if (dashboardMode === "disabled") return reply({}, 503);
    return reply(dashboardPayload(period, account));
  }
  if (path === "/api/v1/admin/reports/single-qr") {
    const finance = account.roles.some(role => ["owner", "finance"].includes(role));
    if (!verified || !account.roles.some(role => ["owner", "finance", "operations"].includes(role))) return reply({}, 403);
    const exportType = query.get("export");
    if (exportType === "finance" && !finance) return reply({}, 403);
    reportCalls.push(query.toString());
    if (reportsMode === "older") return reply({}, 404);
    if (query.get("period") === "90d") await delay(600);
    return reply(reportsPayload(query.get("period"), query.get("rank"), account, exportType));
  }
  if (path === "/api/v1/admin/users" || path.startsWith("/api/v1/admin/users/")) {
    if (!verified || !account.roles.includes("owner")) return reply({}, 403);
    directoryCalls.push(path);
    if (directoryMode === "unavailable") return reply({}, 503);
    if (path.endsWith("/count")) {
      const empty = directoryMode === "empty";
      return reply({ as_of: stamp, definition: "retained_nonanonymous_auth_registrations_v1",
        filters: { user_id: null, email_verified: null, provider_access: null },
        count: { value: empty ? 0 : 1000, is_exact: empty } });
    }
    const user = { user_id: recordId, registered_at: stamp, email_verified: true, provider_access: "not_banned" };
    if (path.endsWith(recordId) && query.get("include") === "account_security") {
      return reply({ as_of: stamp, user, application_suspension: { status: "ready", state: "active", revision: 2, as_of: stamp, commands_available: false } });
    }
    const firstPage = directoryMode === "ready" && !query.has("cursor");
    return reply({ as_of: stamp, items: firstPage ? [user] : [], next_cursor: firstPage ? directoryCursor : null });
  }
  if (verified && account.roles.includes("owner") && path === "/api/v1/admin/finance/sheet-sync") {
    return reply({ items: [{ id: recordId, order_id: attemptId, status: "failed", attempt_count: 2, last_export_version: 1,
      last_error_code: "provider_unavailable", last_synced_at: null, updated_at: stamp,
      sheet_row_key: "PRIVATE_FIXTURE_ROW", payment_status: "verified", fulfillment_status: "allocated",
      currency_code: "PKR", total_pkr: "625.50" }], next_cursor: null });
  }
  if (verified && account.roles.includes("owner") && path === "/api/v1/admin/storage/artifacts") {
    return reply({ items: [{ id: artifactId, resource_type: "print_artifact", owner_id: printId, format: "pdf", size_bytes: 7653,
      retention_until: stamp, deleted_at: null, on_hold: true, bucket: "PRIVATE_FIXTURE_BUCKET", object_key: "PRIVATE_FIXTURE_KEY",
      sha256_hex: "f".repeat(64), deletion_hold_reason: "PRIVATE_FIXTURE_REASON", cleanup_job: null }] });
  }
  serviceCalls.push(path);
  if (path === "/api/v1/admin/order-metadata") {
    return reply({ as_of: stamp, items: [], next_cursor: null });
  }
  const finance = verified && account.roles.some(role => ["owner", "finance"].includes(role));
  const operations = verified && account.roles.some(role => ["owner", "operations"].includes(role));
  async function requestJson() {
    let body = "";
    for await (const chunk of request) body += chunk;
    return JSON.parse(body);
  }
  if (account.kind === "catalog-operator" && verified) {
    if (path === "/api/v1/admin/products" && query.get("commerce_model") === "single_qr") {
      return reply({ items: [catalogProduct], next_cursor: null });
    }
    if (path === "/api/v1/admin/products/" + catalogId) return reply(catalogProduct);
    if (path === "/api/v1/admin/catalog/categories") return reply({ items: [
      { id: categoryId, name: "QR Stickers", slug: "qr-stickers", is_active: true, sort_order: 0, catalog_version: 1 },
    ] });
    if (path === "/api/v1/admin/print-templates") return reply({
      items: query.get("status") === "active" ? [] : [templateRecord], next_cursor: null, as_of: stamp,
    });
    if (path === "/api/v1/admin/print-templates/" + designId) {
      return reply({ template: templateRecord, revisions: [templateRevision], next_cursor: null });
    }
    if (path === "/api/v1/admin/print-templates/" + designId + "/revisions/" + revisionId + "/qa") {
      return reply({ revision_id: revisionId, revision_row_version: 2, review_version: 0, status: "pending",
        can_review: true, publication_status: "pending_qa", published_at: null, history: [] });
    }
  }
  const isCurrent = id => id === (printRetry ? retryId : printId);
  const orderNumber = "SR-FIXTURE-01";
  const printRow = (id, state, revision) => ({ job_id: id, order_id: recordId, order_number: orderNumber,
    job_revision: revision, job_status: state, created_at: stamp, order_status: "placed", payment_status: "verified",
    fulfillment_status: "allocated", attempt_count: 1, failure_category: state === "failed" ? "PHYSICAL_QA_FAILED" : null });
  if (path === "/api/v1/admin/print-jobs" || path === "/api/v1/admin/print-jobs/counts") {
    if (!operations) return reply({}, 403);
    if (query.get("commerce_model") !== "single_qr") return reply({}, 422);
    if (!productionEnabled) return reply({}, 503);
    const rows = (printRetry ? [printRow(retryId, printState, 2), printRow(printId, "superseded", 1)]
      : [printRow(printId, printState, 1)]).filter(row => (!query.has("order_number") || query.get("order_number") === row.order_number)
      && (!query.has("job_status") || query.get("job_status") === row.job_status));
    if (path.endsWith("/counts")) {
      const metric = value => ({ value, is_exact: true });
      const statuses = ["queued", "rendering", "ready", "downloaded", "qa_passed", "failed", "superseded", "deleted"];
      return reply({ as_of: stamp, matching_jobs: metric(rows.length), affected_orders: metric(rows.length ? 1 : 0),
        by_job_status: Object.fromEntries(statuses.map(state => [state, metric(rows.filter(row => row.job_status === state).length)])) });
    }
    return reply({ as_of: stamp, next_cursor: null, items: rows });
  }
  let jobRoute = path.match(new RegExp("^/api/v1/admin/print-jobs/(" + printId + "|" + retryId + ")(.*)$"));
  if (jobRoute) {
    if (!operations) return reply({}, 403);
    const [, id, action] = jobRoute;
    if (action === "") {
      printReads++;
      const current = isCurrent(id);
      const status = current ? printState : "superseded";
      return reply({ id, order_id: recordId, order_number: orderNumber, is_latest: current, created_at: stamp,
        job_revision: id === retryId ? 2 : 1, status, template_fingerprint: "b".repeat(64), attempt_count: 1,
        failure_code: status === "failed" ? "physical_qa_failed" : null,
        artifacts: ["queued","rendering"].includes(status) ? [] : [{ id: artifactId, format: "pdf", size_bytes: pdf.length,
          sha256_hex: "c".repeat(64), deleted_at: status === "deleted" ? stamp : null, retention_until: null }],
        inspection_items: [{ id: logicalId, product_name_snapshot: "Fixture Lost & Found", qr_type_snapshot: "lost" }] });
    }
    if (action === "/artifacts/" + artifactId + "/download" && request.method === "POST") {
      if (printState !== "ready" && printState !== "downloaded") return reply({}, 410);
      printState = "downloaded";
      response.writeHead(200, { "content-type": "application/pdf" });
      return response.end(pdf);
    }
    if (action === "/physical-qa") {
      if (!isCurrent(id) || !["ready","downloaded","qa_passed"].includes(printState)) return reply({ error: { code: "PRINT_REVISION_CHANGED" } }, 409);
      if (request.method === "POST") {
        const body = await requestJson();
        assert.equal(body.artifact_sha256, "c".repeat(64));
        assert.deepEqual(body.observed, [{ tag_type: "lost", symbol_mm: "35", copies: 3 }]);
        if (body.approved) assert.deepEqual(body.inspected_item_ids, [logicalId]);
        printState = body.approved ? "qa_passed" : "failed";
        return reply({ qa_id: logicalId, approved: body.approved, status: printState });
      }
      return reply({ job_id: id, order_id: recordId, status: printState, artifact_sha256: "c".repeat(64),
        inspection_items: [{ id: logicalId, product_name_snapshot: "Fixture Lost & Found", qr_type_snapshot: "lost" }],
        expected: [{ tag_type: "lost", symbol_mm: "35", copies: 3 }] });
    }
  }
  if (path === "/api/v1/admin/orders/" + recordId + "/print-jobs" && request.method === "POST") {
    if (!operations) return reply({}, 403);
    const body = await requestJson();
    assert.equal(body.failed_job_id, printId);
    assert.equal(body.expected_revision, 1);
    assert.equal(body.reason, "Synthetic retry after inspection failure");
    retryKeys.push(request.headers["idempotency-key"]);
    printRetry = true;
    printState = "queued";
    if (printRetryTimeout) { printRetryTimeout = false; return reply({}, 503); }
    return reply({ job_id: retryId, status: "queued", revision: 2 }, 202);
  }
  const canDispatch = printState === "qa_passed" && !shipmentState;
  const shipment = shipmentState ? { id: shipmentId, carrier: "Fixture Courier", tracking_reference: tracking,
    status: shipmentState, packed_at: stamp, dispatched_at: stamp, delivered_at: shipmentState === "delivered" ? stamp : null } : null;
  if (path === "/api/v1/admin/orders/" + recordId + "/shipment") {
    if (!operations) return reply({}, 403);
    if (request.method === "GET") return reply({ id: recordId, order_number: orderNumber, payment_status: "verified",
      eligible: printState === "downloaded" || canDispatch, print_status: printState, print_job_id: printRetry ? retryId : printId,
      shipment, next_statuses: shipmentState === "dispatched" ? ["delivered"] : [] });
    const body = await requestJson();
    shipmentKeys.push(request.headers["idempotency-key"]);
    if (request.method === "POST") {
      if (!canDispatch) return reply({ error: { code: "ORDER_NOT_READY_TO_SHIP" } }, 409);
      assert.equal(body.carrier, "Fixture Courier");
      assert.equal(body.require_physical_qa, true);
      printState = "qa_passed";
      shipmentState = "dispatched";
      tracking = body.tracking_reference;
    } else {
      if (body.expected_status !== shipmentState) return reply({ error: { code: "VERSION_MISMATCH" } }, 412);
      shipmentState = body.status;
      tracking = body.tracking_reference ?? tracking;
    }
    return reply({ shipment_id: shipmentId, order_id: recordId, status: shipmentState }, request.method === "POST" ? 201 : 200);
  }
  if (path === "/api/v1/admin/fulfillment/single-qr/shipments") {
    if (!operations) return reply({}, 403);
    if (!productionEnabled) return reply({}, 404);
    const orderRecord = { order_id: recordId, order_number: orderNumber, created_at: stamp };
    if (query.get("view") === "ready") return reply({ view: "ready", counts: null, next_cursor: null,
      items: canDispatch ? [orderRecord] : [] });
    const matches = shipment && (!query.has("status") || shipment.status === query.get("status")) &&
      (!query.has("shipment_id") || shipment.id === query.get("shipment_id"));
    const items = matches ? [{ ...orderRecord, shipment_id: shipmentId, status: shipment.status, carrier: shipment.carrier,
      tracking_reference: shipment.tracking_reference, packed_at: stamp, dispatched_at: stamp, delivered_at: shipment.delivered_at }] : [];
    return reply({ view: "shipments", counts: query.has("shipment_id") ? null : {
      dispatched: Number(shipmentState === "dispatched"), delivered: Number(shipmentState === "delivered"), exception: 0 },
      items, next_cursor: null });
  }
  if (path === "/api/v1/admin/shipments/" + shipmentId + "/items") {
    if (!operations) return reply({}, 403);
    return reply({ commerce_model: "single_qr", items: [{ logical_item_id: logicalId, print_job_id: retryId,
      packed_qa_confirmed: true, packed_at: stamp }] });
  }
  const reviewOrder = { order_id: recordId, order_number: "SR-FIXTURE-01", order_status: "placed",
    payment_status: attemptState, fulfillment_status: attemptState === "verified" ? "allocated" : "unallocated",
    currency_code: "PKR", total_amount: "625.50", created_at: stamp, placed_at: stamp };
  const transfer = { ...reviewOrder, order_id: transferId, order_number: "SR-FIXTURE-02",
    payment_status: "awaiting_transfer", fulfillment_status: "unallocated" };
  if (path === "/api/v1/admin/order-metadata/single-qr") {
    if (query.has("review") ? !finance : !operations && !finance) return reply({}, 403);
    if (!phase3Available) return reply({}, 404);
    const requested = query.get("order_number");
    if (requested === "SR-SLOW") await delay(700);
    const records = [reviewOrder, transfer].filter(order =>
      (!requested || order.order_number === requested) &&
      (!query.has("review") || order.payment_status === "under_review") &&
      ["order_status", "payment_status", "fulfillment_status"].every(field => !query.has(field) || order[field] === query.get(field)));
    const rows = query.get("sort") === "oldest" ? records.reverse() : records;
    const limit = Number(query.get("limit") ?? 20);
    const start = query.has("cursor") ? limit : 0;
    return reply({ as_of: stamp, items: rows.slice(start, start + limit),
      next_cursor: rows.length > start + limit ? "abcdef" : null,
      counts: query.has("counts") ? { orders: 2, awaiting_transfer: 1, verified: attemptState === "verified" ? 1 : 0, delivered: 0 } : null });
  }
  if (path === "/api/v1/admin/orders/" + recordId + "/summary") {
    if (!finance && !operations) return reply({}, 403);
    return reply({ id: recordId, ...reviewOrder, total_pkr: "625.50",
      amounts: { subtotal: "600.50", shipping: "25.00", tax: "0.00", discount: "0.00", total: "625.50" },
      order_items: [{ product_name_snapshot: "Fixture Lost & Found", quantity: 3 }],
      single_qr_items: [{ product_name_snapshot: "Fixture Lost & Found", qr_type_snapshot: "lost",
        quantity: 3, unit_price: "200.17", line_total: "600.50", sizes: [{ variant: "Round", size_mm: "35.00", copies: 3 }] }],
      ...(operations ? { print_status: "queued" } : {}) });
  }
  if (path === "/api/v1/admin/orders/" + recordId + "/payment-attempts") {
    if (!finance) return reply({}, 403);
    if (query.get("attempt_id") === otherAttemptId) return reply({ items: [{ attempt_id: otherAttemptId,
      state: "submitted", amount: "625.50", currency_code: "PKR", provider_key: "manual_bank",
      sender_account: null, sender_holder: {}, evidence: [] }] });
    if (query.has("attempt_id") && query.get("attempt_id") !== attemptId) return reply({ items: [] });
    return reply({ items: [{ attempt_id: attemptId, state: attemptState, amount: "625.50", currency_code: "PKR",
      ...(query.get("view") === "evidence"
        ? { provider_key: "manual_bank", verified_at: attemptState === "verified" ? stamp : null }
        : { sender_account: "SYNTHETIC_PRIVATE_ACCOUNT", sender_holder: { holder: "SYNTHETIC_PRIVATE_HOLDER" } }),
      evidence: [{ id: evidenceId, bytes_size: evidenceMode === "pdf" ? pdfReceipt.length : paymentProof.length,
        content_type: evidenceMode === "pdf" ? "application/pdf" : "image/png", created_at: stamp }] }] });
  }
  if (path === "/api/v1/admin/payment-evidence/" + evidenceId) {
    if (!finance) return reply({}, 403);
    if (query.get("order_id") !== recordId || query.get("attempt_id") !== attemptId) return reply({}, 404);
    if (evidenceMode === "unavailable") return reply({}, 503);
    response.writeHead(200, { "content-type": evidenceMode === "pdf" ? "application/pdf" : "image/png",
      "x-payment-order-id": recordId, "x-payment-attempt-id": attemptId });
    return response.end(evidenceMode === "pdf" ? pdfReceipt : paymentProof);
  }
  const allocation = () => ({ state: attemptState === "verified" ? "allocated" : "awaiting_verified_payment",
    reason_code: null, allocated_count: attemptState === "verified" ? 1 : 0, requested_count: 1 });
  if (path === "/api/v1/admin/orders/" + recordId + "/qr-allocation") {
    return finance || operations ? reply(allocation()) : reply({}, 403);
  }
  if (path === "/api/v1/admin/payment-attempts/" + attemptId + "/reviews") {
    if (!finance) return reply({}, 403);
    let raw = "";
    for await (const piece of request) raw += piece;
    const body = JSON.parse(raw);
    if (body.decision === "verify" && body.settled_amount !== "625.50")
      return reply({ error: { code: "SETTLEMENT_MISMATCH" } }, 409);
    reviewKeys.push(request.headers["idempotency-key"]);
    attemptState = body.decision === "verify" ? "verified" : "rejected";
    await delay(150);
    if (reviewKeys.length === 1 && attemptState === "verified") return reply({}, 503);
    return reply({ attempt_id: attemptId, order_id: recordId, review_id: transferId, state: attemptState,
      fulfillment_eligible: false, ...(attemptState === "verified" ? { allocation: allocation() } : {}) });
  }
  if (path === "/api/v1/admin/payment-instructions") {
    if (!verified || !account.roles.includes("owner")) return reply({}, 403);
    if (request.method === "POST") {
      let raw = "";
      for await (const piece of request) raw += piece;
      const { confirm_publish: confirmed, ...values } = JSON.parse(raw);
      if (!confirmed) return reply({}, 422);
      instructions = { ...values, version: "synthetic-v2", approved_at: stamp };
    }
    return reply(instructions);
  }
  return reply({}, 404);
});

async function run() {
  let child, browser;
  try {
    await new Promise((resolve, reject) => fixture.once("error", reject).listen(0, "127.0.0.1", resolve));
    fixtureOrigin = "http://127.0.0.1:" + fixture.address().port;
    child = spawn(process.execPath, ["--require", "./tests/admin-fixture-fetch.cjs", "node_modules/next/dist/bin/next",
      "start", "--hostname", "127.0.0.1", "--port", "3492"], {
      windowsHide: true, stdio: "inherit",
      env: { ...process.env, SAFERETURN_API_ORIGIN: fixtureOrigin, SAFERETURN_WEB_ORIGIN: web,
        SAFERETURN_SUPABASE_URL: "https://fixture.test", SAFERETURN_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
        NEXT_TELEMETRY_DISABLED: "1" },
    });
    for (let attempt = 0; ; attempt++) {
      try {
        if ((await fetch(web + "/login")).ok) break;
      } catch { /* Server is still starting. */ }
      if (attempt === 80 || child.exitCode !== null) throw Error("Production server did not start");
      await delay(250);
    }

    browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await context.route("**/*", route => route.request().url().startsWith(web + "/") ? route.continue() : route.abort());
    const page = await context.newPage();
    const browserErrors = [];
    page.on("pageerror", error => browserErrors.push(error.message));
    const go = path => page.goto(web + path);
    const heading = () => page.locator("#staff-content h1").first();
    const desktopNav = () => page.locator("#admin-desktop-navigation nav");
    const crumb = () => page.locator("header nav li[aria-current=page]");
    const screenshot = (name, fullPage = false) => page.screenshot({
      path: /^phase[345678]-/.test(name) ? "../test-results/admin-" + name.slice(0, 6) + "/" + name.slice(7) + ".png"
        : "test-results/admin-foundation-" + name + ".png",
      fullPage,
    });

    async function login(kind, expected) {
      await context.clearCookies();
      await go("/login");
      await page.locator('input[name="email"]').fill(kind + "@example.invalid");
      await page.locator('input[name="password"]').fill("fixture-password");
      await page.getByRole("button", { name: "Log in", exact: true }).click();
      await expect(page).toHaveURL(expected);
    }

    if (process.argv.includes("--payment-evidence")) {
      useCommercialFixtures = true;
      await login("finance", /\/admin$/);
      paymentProof = Buffer.from(await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 1100;
        canvas.height = 1450;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fffdf7";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#163d3a";
        ctx.fillRect(0, 0, canvas.width, 205);
        ctx.fillStyle = "white";
        ctx.font = "bold 56px sans-serif";
        ctx.fillText("Synthetic test receipt", 70, 120);
        ctx.fillStyle = "#163d3a";
        ctx.font = "42px sans-serif";
        const fields = ["SafeReturn payment review", "Order SR-FIXTURE-01", "PKR 625.50", "Bank transfer",
          "Reference TEST-9421", "01 January 2026", "Sample data for UI verification"];
        fields.forEach((line, index) => ctx.fillText(line, 70, 310 + index * 139));
        return canvas.toDataURL("image/png").split(",")[1];
      }), "base64");
      const evidencePath = "/admin/payments/read-api?" + new URLSearchParams({
        kind: "evidence", id: evidenceId, order_id: recordId, attempt_id: attemptId,
      });
      const reviewPath = "/admin/payments/review?orderId=" + recordId + "&attemptId=";
      const saveEvidence = (name, locator = page) => locator.screenshot({ path: "../test-results/admin-payment-evidence/" + name + ".png" });
      const viewer = page.getByRole("dialog", { name: "Private payment evidence" });
      const image = viewer.getByRole("img");
      const button = page.getByRole("button", { name: "View evidence", exact: true });
      await page.setViewportSize({ width: 1440, height: 1120 });
      await go("/admin/orders/" + recordId);
      await page.getByRole("link", { name: "Payment records", exact: true }).click();
      await expect(page).toHaveURL(web + "/admin/payments/review?orderId=" + recordId);
      await expect(button).toBeVisible();
      await page.getByRole("link", { name: "Back to payment queue" }).click();
      await page.getByRole("link", { name: "Review payment for SR-FIXTURE-01" }).click();
      await page.getByRole("link", { name: "Open payment attempt " + attemptId }).click();
      await expect(page).toHaveURL(web + reviewPath + attemptId);
      await expect(button).toBeVisible();
      await expect(page.getByText("Expected payment")).toContainText("PKR 625.50");
      await expect(page.getByText(/SYNTHETIC_PRIVATE/)).toHaveCount(0);
      await saveEvidence("payment-review");
      await saveEvidence("evidence-section-and-view-button", page.getByRole("heading", { name: "Payment Evidence" }).locator(".."));
      await button.click();
      await expect(image).toHaveJSProperty("naturalWidth", 1100);
      assert.equal(reviewKeys.length, 0);
      await viewer.getByRole("button", { name: "View full size" }).click();
      await expect(image).toHaveCSS("width", "1100px");
      await saveEvidence("full-size-viewer");
      await viewer.getByRole("button", { name: "Zoom in" }).click();
      await expect(image).toHaveCSS("width", "1375px");
      await saveEvidence("zoom-controls");
      await viewer.getByRole("button", { name: "Reset zoom" }).click();
      const downloaded = page.waitForEvent("download");
      await viewer.getByRole("link", { name: "Download evidence" }).click();
      const file = await downloaded;
      assert.equal(file.suggestedFilename(), "payment-evidence.png");
      assert.deepEqual(await readFile(await file.path()), paymentProof);
      await viewer.getByRole("button", { name: "Close evidence" }).click();
      await expect(button).toBeFocused();
      const direct = await context.request.get(web + evidencePath);
      assert.equal(direct.status(), 200);
      assert.equal(direct.headers()["cache-control"], "private, no-store");
      assert.match(direct.headers()["content-disposition"], /^attachment/);
      assert.deepEqual(await direct.body(), paymentProof);
      assert.equal((await context.request.get(web + evidencePath.replace(attemptId, otherAttemptId))).status(), 404);

      evidenceMode = "pdf";
      await page.setViewportSize({ width: 360, height: 800 });
      await go(reviewPath + attemptId);
      const previewPath = page.url();
      const unexpectedDownloads = [];
      const trackDownload = download => unexpectedDownloads.push(download);
      page.on("download", trackDownload);
      await button.click();
      const pdfPage = viewer.locator("canvas");
      await expect(pdfPage).toHaveAccessibleName("Page 1 of 2");
      await expect(pdfPage).toBeVisible();
      const pixel = canvas => Array.from(canvas.getContext("2d").getImageData(20, 20, 1, 1).data);
      assert.deepEqual(await pdfPage.evaluate(pixel), [0, 0, 255, 255]);
      await viewer.getByRole("button", { name: "Next page" }).click();
      await expect(pdfPage).toHaveAccessibleName("Page 2 of 2");
      await expect(pdfPage).toBeVisible();
      assert.deepEqual(await pdfPage.evaluate(pixel), [0, 255, 0, 255]);
      await viewer.getByRole("button", { name: "Zoom in" }).click();
      await expect(pdfPage).toHaveAttribute("style", /inline-size: 125%/);
      await expect(viewer.locator("iframe, object, embed")).toHaveCount(0);
      assert.deepEqual(unexpectedDownloads, []);
      page.off("download", trackDownload);
      assert.equal(page.url(), previewPath);
      const downloadPdf = page.waitForEvent("download");
      await viewer.getByRole("link", { name: "Download evidence" }).click();
      const downloadedPdf = await downloadPdf;
      assert.equal(downloadedPdf.suggestedFilename(), "payment-evidence.pdf");
      assert.deepEqual(await readFile(await downloadedPdf.path()), pdfReceipt);
      await page.keyboard.press("Escape");
      await expect(button).toBeFocused();
      evidenceMode = "ready";
      await go(reviewPath + attemptId);

      await page.setViewportSize({ width: 390, height: 844 });
      await button.click();
      await expect(image).toBeVisible();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await saveEvidence("mobile-viewer");
      await viewer.getByRole("button", { name: "Close evidence" }).click();
      await page.getByRole("button", { name: "اردو", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await page.getByRole("button", { name: "ثبوت دیکھیں", exact: true }).click();
      await expect(page.getByRole("dialog").getByRole("img")).toBeVisible();
      await saveEvidence("mobile-urdu");
      await page.getByRole("button", { name: "ثبوت بند کریں", exact: true }).click();
      await page.getByRole("button", { name: "English", exact: true }).click();
      await page.setViewportSize({ width: 1440, height: 1120 });
      await go(reviewPath + otherAttemptId);
      await expect(page.getByText("No evidence submitted for this payment attempt.")).toBeVisible();
      await expect(button).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await saveEvidence("missing-evidence");
      evidenceMode = "unavailable";
      await go(reviewPath + attemptId);
      await button.click();
      await expect(viewer.getByRole("alert")).toContainText("Payment evidence could not be retrieved");
      await saveEvidence("retrieval-error");
      evidenceMode = "ready";
      await viewer.getByRole("button", { name: "Retry evidence" }).click();
      await expect(image).toBeVisible();
      await viewer.getByRole("button", { name: "Close evidence" }).click();

      await page.getByRole("button", { name: "Verify", exact: true }).click();
      await saveEvidence("review-with-bank-checks");
      await page.getByLabel("Bank match reference").fill("SYNTHETIC-REFERENCE");
      await page.getByLabel("Settled amount").fill("625.50");
      await page.getByLabel("Review reason").fill("Synthetic bank verification");
      await page.getByRole("button", { name: "Review decision", exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.getByRole("checkbox").check();
      await page.getByRole("button", { name: "Review decision", exact: true }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Verify payment" }).click();
      await page.getByRole("button", { name: "Retry same submission" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Verify payment" }).click();
      await expect(page.getByText("Bank payment verified.", { exact: true })).toBeVisible();
      assert.equal(reviewKeys.length, 2);
      assert.equal(reviewKeys[0], reviewKeys[1]);
      attemptState = "under_review";
      await go(reviewPath + attemptId);
      await page.getByRole("button", { name: "Reject", exact: true }).click();
      await page.getByLabel("Review reason").fill("Synthetic payment rejection");
      await page.getByRole("button", { name: "Review decision", exact: true }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Reject payment" }).click();
      await expect(page.getByText("Payment rejected.", { exact: true })).toBeVisible();
      await login("operations", /\/admin$/);
      assert.equal((await context.request.get(web + evidencePath)).status(), 403);
      await go(reviewPath + attemptId);
      await expect(heading()).toHaveText("Access denied");
      assert.deepEqual(browserErrors, []);
      console.log("PASS production Next payment evidence workspace, private receipt, zoom, download, English/Urdu, missing/error states, Finance guard and independent decisions against loopback fixtures");
      return;
    }

    async function verifyPhase7() {
      await login("owner", /\/admin$/);
      await page.setViewportSize({ width: 1440, height: 1050 });
      reportCalls.length = 0;
      await go("/admin/reports?period=7d");
      await expect(heading()).toHaveText("Reports & Analytics");
      await expect(page.getByText("+50.0%", { exact: true })).toBeVisible();
      assert.equal(reportCalls.length, 1);
      await screenshot("phase7-reports-desktop");
      await page.getByRole("button", { name: "Finance", exact: true }).click();
      await expect(page.getByText("+25.1%", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Verified collections over time" })).toBeVisible();
      assert.equal(reportCalls.length, 1);
      await screenshot("phase7-finance");
      const download = await context.request.get(web + "/admin/reports/api?period=7d&export=finance");
      assert.equal(download.status(), 200);
      assert.equal(download.headers()["cache-control"], "private, no-store");
      assert.match(download.headers()["content-disposition"], /safereturn-single-qr-finance-7d\.csv/);
      assert.match(await download.text(), /"gross_verified_collections_PKR"/);
      assert.equal((await download.text()).split("\r\n").filter(Boolean).length, 8);
      const beforeInvalidRequests = reportCalls.length;
      assert.equal((await context.request.get(web + "/admin/reports/api?period=7d&period=today")).status(), 422);
      assert.equal((await context.request.get(web + "/admin/reports/api?start=2026-01-01")).status(), 422);
      assert.equal((await context.request.get(web + "/admin/reports/api", { headers: { origin: "https://other.invalid" } })).status(), 403);
      assert.equal((await context.request.post(web + "/admin/reports/api")).status(), 405);
      assert.equal(reportCalls.length, beforeInvalidRequests);
      await screenshot("phase7-export");
      await page.getByRole("button", { name: "Products", exact: true }).click();
      await expect(page.getByRole("link", { name: "Fixture historic sticker" })).toBeVisible();
      await expect(page.getByRole("cell", { name: "35.00" })).toBeVisible();
      await page.getByLabel("Rank products by", { exact: true }).selectOption("identities");
      await expect(page.getByRole("heading", { name: "Top products" })).toBeVisible();
      assert.match(reportCalls.at(-1), /rank=identities/);
      await screenshot("phase7-products-variants");
      await page.getByRole("button", { name: "Sales", exact: true }).click();
      await expect(page.getByRole("heading", { name: "QR purpose in verified orders" })).toBeVisible();
      await screenshot("phase7-purpose-comparison");
      await page.getByRole("region", { name: "QR purpose in verified orders" }).scrollIntoViewIfNeeded();
      await screenshot("phase7-qr-purpose");
      await page.keyboard.press("Control+k");
      const search = page.getByRole("dialog", { name: "Search administration" });
      await expect(search).toBeVisible();
      await expect(search.getByRole("searchbox")).toBeFocused();
      await search.getByRole("searchbox").fill("audit");
      await expect(search.getByText("No matching modules")).toBeVisible();
      await search.getByRole("searchbox").fill("reports");
      await screenshot("phase7-navigation-search");
      await page.keyboard.press("Escape");
      await expect(search).not.toBeVisible();
      await expect(page.getByRole("button", { name: "Sales", exact: true })).toBeFocused();
      const periods = page.getByLabel("Reporting period", { exact: true });
      await periods.selectOption("90d");
      await expect.poll(() => reportCalls.at(-1)).toMatch(/period=90d/);
      await periods.selectOption("today");
      await expect(page.getByRole("heading", { name: "Order placement over time" })).toBeVisible();
      await delay(650);
      await expect(periods).toHaveValue("today");
      assert.match(reportCalls.at(-1), /period=today/);
      await page.keyboard.press("Control+k");
      await search.getByRole("searchbox").fill("shipments");
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/admin\/shipments$/);
      await expect(page.locator("#staff-content")).toBeFocused();

      reportsMode = "partial";
      await go("/admin/reports?period=today&view=finance");
      await expect(page.getByText("This report section is temporarily unavailable.")).toBeVisible();
      assert.equal(await page.getByRole("link", { name: "Export finance CSV" }).count(), 0);
      reportsMode = "empty";
      await go("/admin/reports?period=7d&view=sales");
      await expect(page.getByText("Previous value is zero")).toBeVisible();
      await screenshot("phase7-empty");
      reportsMode = "older";
      await page.getByRole("button", { name: "Refresh report" }).click();
      await expect(page.getByRole("heading", { name: "Report unavailable" })).toBeVisible();
      await screenshot("phase7-unavailable");
      reportsMode = "ready";

      await go("/admin/reports?period=7d&view=products");
      await page.getByRole("button", { name: "اردو", exact: true }).click();
      await expect(page).toHaveURL(/period=7d&view=products$/);
      for (const width of [360, 768, 1920]) {
        await page.setViewportSize({ width, height: 960 });
        await expect(heading()).toHaveText("رپورٹس اور تجزیات");
        await expect(page.getByRole("heading", { name: "نمایاں مصنوعات" })).toBeVisible();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector("#staff-content").scrollWidth <= document.querySelector("#staff-content").clientWidth));
        if (width === 360) await screenshot("phase7-urdu-mobile");
      }
      await page.getByRole("button", { name: "English", exact: true }).click();
      await page.setViewportSize({ width: 360, height: 960 });
      await expect(heading()).toHaveText("Reports & Analytics");
      await page.getByRole("button", { name: "Sales", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Order placement over time" })).toBeVisible();
      await screenshot("phase7-reports-mobile");
      await login("operations", /\/admin$/);
      await go("/admin/reports?period=today");
      await expect(page.getByRole("heading", { name: "Order placement over time" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Finance", exact: true })).toHaveCount(0);
      assert.equal((await context.request.get(web + "/admin/reports/api?export=finance")).status(), 403);
      await login("owner", /\/admin$/);
      console.log("PASS Phase 7 reports, exact scoped export, partial and older backend, navigation search and localized layouts");
    }

    async function verifyPhase8() {
      await login("owner", /\/admin$/);
      await expect(page.getByRole("link", { name: "SR-FIXTURE-01", exact: true }).first()).toBeVisible();
      const upstreamBefore = serviceCalls.length;
      for (const resource of ["inventory", "orders", "shipments"]) {
        for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
          const response = await context.request.fetch(web + `/admin/${resource}/api`, { method, maxRedirects: 0 });
          assert.equal(response.status(), method === "OPTIONS" ? 405 : 503);
          if (method === "HEAD" || method === "OPTIONS") assert.equal(await response.text(), "");
          else assert.deepEqual(await response.json(), { error: { code: "NOT_IMPLEMENTED" } });
        }
      }
      assert.equal(serviceCalls.length, upstreamBefore);
      for (const endpoint of ["/admin/users/api", "/admin/users/directory-api"]) {
        const response = await context.request.get(web + endpoint + "?kind=list&limit=1");
        assert.equal(response.status(), 200);
        assert.equal(response.headers()["cache-control"], "private, no-store");
      }
      for (const language of ["en", "ur"]) {
        const rtl = language === "ur";
        await context.addCookies([{ name: "safereturn-language", value: language, url: web }]);
        await page.setViewportSize({ width: 1440, height: 1000 });
        await go("/admin/reports?period=7d");
        await expect(page.locator("html")).toHaveAttribute("dir", rtl ? "rtl" : "ltr");
        await expect(heading()).toBeVisible();
        await page.waitForLoadState("load");
        const timing = await page.evaluate(() => {
          const navigation = performance.getEntriesByType("navigation")[0];
          const resources = performance.getEntriesByType("resource");
          const encodedBytes = suffix => resources.filter(entry => new URL(entry.name).pathname.endsWith(suffix))
            .reduce((total, entry) => total + entry.encodedBodySize, 0);
          return { responseStartMs: Math.round(navigation.responseStart), documentBytes: navigation.encodedBodySize,
            scriptBytes: encodedBytes(".js"), stylesheetBytes: encodedBytes(".css") };
        });
        console.log(`Phase 8 reports ${language} loopback ${JSON.stringify(timing)}`);
        await screenshot(`phase8-reports-${language}-desktop`);
        await page.setViewportSize({ width: 320, height: 920 });
        const content = page.locator("#staff-content");
        const fits = () => content.evaluate(element =>
          document.documentElement.scrollWidth <= innerWidth && element.scrollWidth <= element.clientWidth);
        assert(await fits(), `${language} reports at 320px`);
        await screenshot(`phase8-reports-${language}-mobile`);
        const mobileMenu = page.locator('button[aria-controls="admin-mobile-navigation"]');
        await mobileMenu.click();
        const drawer = page.locator("#admin-mobile-navigation");
        await expect(drawer).toBeVisible();
        await screenshot(`phase8-menu-${language}-mobile`);
        await page.keyboard.press("Escape");
        await expect(mobileMenu).toBeFocused();
        await mobileMenu.click();
        await drawer.locator('nav a[href="/admin/users"]').focus();
        await page.keyboard.press("Enter");
        await expect(page).toHaveURL(/\/admin\/users$/);
        await expect(content).toBeFocused();
        await expect(drawer).not.toBeVisible();
        await expect(page.getByRole("cell").filter({ hasText: recordId }).first()).toBeVisible();
        assert(await fits(), `${language} directory at 320px`);
        await screenshot(`phase8-directory-${language}-mobile`);
      }
      await page.getByRole("button", { name: "English", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
      console.log("PASS Phase 8 quarantine methods, directory aliases, keyboard focus, and 320px English and Urdu layouts");
    }

    async function verifyPhase6() {
      await login("owner", /\/admin$/);
      await page.setViewportSize({ width: 1440, height: 900 });
      directoryCalls.length = 0;
      await go("/admin/users");
      await expect(page.getByText("1000+ (lower bound)", { exact: true })).toBeVisible();
      await expect(page.getByRole("cell").filter({ has: page.getByText(recordId, { exact: true }) })).toBeVisible();
      assert.equal(directoryCalls.length, 2);
      await screenshot("phase6-users-desktop");
      await page.setViewportSize({ width: 360, height: 900 });
      await expect(page.getByRole("cell").filter({ has: page.getByText(recordId, { exact: true }) })).toBeVisible();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await screenshot("phase6-users-mobile");
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(page.getByRole("heading", { name: "No matching users" })).toBeVisible();
      assert.equal(directoryCalls.length, 3);
      await page.getByRole("button", { name: "Previous", exact: true }).click();
      await page.getByRole("link", { name: "View Details for " + recordId }).click();
      await expect(page.getByRole("heading", { name: "Application account state" })).toBeVisible();
      assert.equal(directoryCalls.at(-1), "/api/v1/admin/users/" + recordId);
      await screenshot("phase6-user-detail");
      directoryMode = "empty";
      await go("/admin/users");
      await expect(page.getByRole("heading", { name: "No matching users" })).toBeVisible();
      await screenshot("phase6-users-empty");
      directoryMode = "unavailable";
      await page.getByRole("button", { name: "Refresh Users" }).click();
      await expect(page.getByText("Count unavailable")).toBeVisible();
      await expect(page.getByRole("heading", { name: "No matching users" })).toHaveCount(0);
      await screenshot("phase6-users-unavailable");
      directoryMode = "ready";

      await page.getByRole("link", { name: /My account · Owner/ }).click();
      await expect(page.getByRole("heading", { name: "Effective capabilities" })).toBeVisible();
      await screenshot("phase6-my-account");
      await page.getByRole("link", { name: "Authenticator settings" }).click();
      await expect(page.getByText("MFA verified for this session")).toBeVisible();
      await screenshot("phase6-account-security");
      const phase6 = [
        ["/admin/finance/sheet-sync", "Finance Synchronization", "مالی ہم آہنگی", "finance"],
        ["/admin/finance/sheet-sync/" + recordId, "Finance Sync Details", "مالی ہم آہنگی کی تفصیل", "finance-detail"],
        ["/admin/storage", "Storage & Retention", "ذخیرہ اور برقرار رکھنا", "storage"],
        ["/admin/storage/" + artifactId, "Storage Artifact Details", "نجی فائل کی تفصیل", "storage-detail"],
        ["/admin/system", "System Health", "نظام کی حالت", "system"],
        ["/admin/settings", "Administration Settings", "انتظامی ترتیبات", "settings"],
      ];
      for (const [path, title, , name] of phase6) {
        await go(path);
        await expect(heading()).toHaveText(title);
        if (name === "system") {
          await expect(page.getByText(/^\d+ ms$/)).toBeVisible();
          const before = serviceCalls.filter(value => value.endsWith("/health/live")).length;
          await page.getByRole("button", { name: "Refresh Backend Liveness" }).click();
          await expect(page.getByRole("button", { name: "Refresh Backend Liveness" })).toBeEnabled();
          assert.equal(serviceCalls.filter(value => value.endsWith("/health/live")).length, before + 1);
          console.log("Phase 6 synthetic browser liveness observation:", await page.getByText(/^\d+ ms$/).textContent());
        }
        if (name === "finance-detail") await expect(page.getByText("provider_unavailable", { exact: true })).toBeVisible();
        if (name === "finance") await expect(page.getByRole("cell", { name: recordId, exact: true })).toBeVisible();
        if (name === "storage-detail") await expect(page.getByRole("heading", { name: "Cleanup job metadata" })).toBeVisible();
        if (name === "storage") await expect(page.getByRole("cell", { name: artifactId, exact: true })).toBeVisible();
        await expect(page.getByText(/PRIVATE_FIXTURE_/)).toHaveCount(0);
        await screenshot("phase6-" + name);
      }
      for (const [path, status] of [["/admin/notifications/api", 503], ["/admin/audit/api", 503], ["/admin/staff-permissions/api", 503]]) {
        assert.equal((await context.request.get(web + path)).status(), status);
      }
      assert.equal((await context.request.post(web + "/admin/finance/sheet-sync/api")).status(), 503);
      assert.equal((await context.request.post(web + "/admin/storage/api")).status(), 405);

      await page.getByRole("button", { name: "اردو", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      const mobileRoutes = [...phase6, ["/admin/users", "", "صارفین کی فہرست", "users"],
        ["/admin/users/" + recordId, "", "صارف کی تفصیل", "user-detail"],
        ["/admin/security", "", "میرا اکاؤنٹ", "account"],
        ["/admin/security/mfa", "", "اکاؤنٹ کی سکیورٹی", "mfa"]];
      for (const width of [360, 768, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        for (const [path, , title, name] of mobileRoutes) {
          await go(path);
          await expect(heading()).toHaveText(title);
          if (path === "/admin/users") await expect(page.getByRole("cell").filter({ has: page.getByText(recordId, { exact: true }) })).toBeVisible();
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
            document.querySelector("#staff-content").scrollWidth <= document.querySelector("#staff-content").clientWidth),
          "Phase 6 Urdu overflow at " + path + " " + width);
          if (width === 360) await screenshot("phase6-" + name + "-urdu-mobile");
        }
      }
      await page.getByRole("button", { name: "English", exact: true }).click();
      console.log("PASS Phase 6 production routes with synthetic data, bounded counts, private projection, controlled refresh, gates and RTL");
    }

    await go("/admin/orders");
    await expect(page).toHaveURL(/\/login$/);
    assert.equal((await context.request.get(web + "/admin/reports/api")).status(), 401);
    assert.equal((await context.request.get(web + "/admin/shipments/directory-api")).status(), 401);
    assert.equal((await context.request.get(web + "/admin/orders/metadata-api?model=single_qr")).status(), 401);
    await login("customer", /\/account$/);
    assert.equal((await context.request.get(web + "/admin/reports/api")).status(), 403);
    assert.equal((await context.request.get(web + "/admin/orders/metadata-api?model=single_qr")).status(), 403);
    await go("/admin/products");
    await expect(page.getByRole("main").getByRole("heading", { name: "Access denied" })).toBeVisible();
    await expect(page.locator("#admin-desktop-navigation")).toHaveCount(0);

    await login("enrolled", /\/admin\/security\/mfa\?returnTo=%2Fadmin/);
    assert.equal((await context.request.get(web + "/admin/reports/api")).status(), 403);
    assert.equal((await context.request.get(web + "/admin/orders/metadata-api?model=single_qr")).status(), 403);
    await expect(page.locator("#admin-desktop-navigation")).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("heading", { name: "Account Security", exact: true })).toBeVisible();
    await screenshot("phase6-mfa-standalone");
    await page.locator('input[name="code"]').fill("123456");
    await page.getByRole("button", { name: "Verify authenticator" }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(heading()).toHaveText("Overview");
    assert.equal(verifications, 1);
    console.log("PASS guest, non-staff and real app MFA flow against loopback auth");
    if (process.argv.includes("--phase6")) {
      await verifyPhase6();
      assert.deepEqual(browserErrors, []);
      return;
    }
    if (process.argv.includes("--phase7")) {
      await verifyPhase7();
      assert.deepEqual(browserErrors, []);
      return;
    }
    if (process.argv.includes("--phase8")) {
      await verifyPhase8();
      assert.deepEqual(browserErrors, []);
      return;
    }
    await expect(page.getByRole("heading", { name: "Business performance" })).toBeVisible();
    assert.equal(reportingCalls.length, 1);
    await expect(page.getByRole("link", { name: "SR-FIXTURE-01" })).toHaveAttribute("href", "/admin/orders/" + recordId);
    await page.getByRole("button", { name: "Verified payments", exact: true }).click();
    await page.getByText("View chart data", { exact: true }).click();
    await expect(page.getByRole("columnheader", { name: "Verified payments" })).toBeVisible();
    await page.getByText("View chart data", { exact: true }).click();
    await page.getByRole("button", { name: "Sticker copies", exact: true }).click();
    const breakdown = page.locator('[class*="analyticsCard"]').filter({ has: page.getByRole("heading", { name: "QR sales breakdown" }) });
    await expect(breakdown.getByText("16", { exact: true })).toBeVisible();
    const periodSelect = page.getByLabel("Reporting period");
    await periodSelect.selectOption("90d");
    await periodSelect.selectOption("7d");
    await expect(page).toHaveURL(/\?period=7d$/);
    await expect(page.getByRole("heading", { name: "Recent orders" })).toBeVisible();
    await delay(550);
    await expect(periodSelect).toHaveValue("7d");
    await page.getByText("View chart data", { exact: true }).click();
    await expect(page.getByRole("region", { name: "View chart data" }).locator("tbody tr")).toHaveCount(7);
    await page.getByText("View chart data", { exact: true }).click();
    dashboardMode = "partial";
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(page.getByText("Data unavailable", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "SR-FIXTURE-01" })).toBeVisible();
    await screenshot("en-partial");
    dashboardMode = "empty";
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(page.getByText("No single QR orders have been placed.")).toBeVisible();
    await expect(page.getByText("No items in the available queues.")).toBeVisible();
    await screenshot("en-empty");
    dashboardMode = "disabled";
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(page.locator("#staff-content").getByRole("alert")).toContainText("Showing the last successful update.");
    dashboardMode = "ready";
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(page.getByRole("link", { name: "SR-FIXTURE-01" })).toBeVisible();
    console.log("PASS dashboard periods, chart controls, recent orders, refresh, partial data and empty/stale states");

    await go("/admin/orders/" + recordId);
    await expect(crumb()).toHaveText("Order details");
    await expect(desktopNav().locator('a[href="/admin/orders"]')).toHaveAttribute("aria-current", "location");
    await expect(desktopNav().locator('a[href="/admin"]')).not.toHaveAttribute("aria-current");
    await go("/admin/products/" + recordId + "?edit=true");
    await expect(crumb()).toHaveText("Edit product");
    await page.getByRole("button", { name: "اردو", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/products\/[^?]+\?edit=true$/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(crumb()).toHaveText("مصنوعات میں ترمیم");
    await page.getByRole("button", { name: "English", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await go("/admin/print-jobs/" + recordId);
    await expect(crumb()).toHaveText("Job details");

    await go("/admin");
    await desktopNav().locator('a[href="/admin"]').evaluate(element => { element.dataset.testMounted = "yes"; });
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(page.locator("#admin-desktop-navigation")).toHaveCSS("width", "70px");
    await desktopNav().getByRole("link", { name: "Orders", exact: true }).focus();
    await expect(page.locator('[class*="tooltip"]').filter({ hasText: "Orders" })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/orders$/);
    await expect(desktopNav().locator('a[href="/admin"]')).toHaveAttribute("data-test-mounted", "yes");
    await page.reload();
    await expect(page.locator("#admin-desktop-navigation")).toHaveCSS("width", "70px");
    await screenshot("en-compact");
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await expect(page.locator("#admin-desktop-navigation")).toHaveCSS("width", "240px");
    console.log("PASS breadcrumbs, locale return, keyboard tooltip, persistent shell and sidebar preference");

    const routes = ["/admin/orders", "/admin/payments", "/admin/products", "/admin/print-jobs", "/admin/templates",
      "/admin/template-qa", "/admin/users", "/admin/shipments", "/admin/finance/sheet-sync", "/admin/storage",
      "/admin/system", "/admin/payment-instructions"];
    for (const language of ["en", "ur"]) {
      await context.addCookies([{ name: "safereturn-language", value: language, url: web }]);
      await go("/admin");
      const rtl = language === "ur";
      await expect(page.locator("html")).toHaveAttribute("dir", rtl ? "rtl" : "ltr");
      await screenshot(language + "-desktop");
      for (const width of [1920, 1440, 1366, 1280, 1024, 768, 430, 390, 360]) {
        await page.setViewportSize({ width, height: 900 });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector("#staff-content").scrollWidth <= document.querySelector("#staff-content").clientWidth),
        language + " shell overflow at " + width);
        if (width >= 900) {
          const box = await page.locator("#admin-desktop-navigation").boundingBox();
          assert.equal(box.x, rtl ? width - box.width : 0);
        } else {
          const menu = page.getByRole("button", { name: rtl ? "مینو" : "Menu", exact: true });
          await menu.click();
          const drawer = page.getByRole("dialog");
          await expect(drawer).toBeVisible();
          const box = await drawer.boundingBox();
          assert.equal(box.x, rtl ? width - box.width : 0);
          await expect(drawer.getByRole("button", { name: rtl ? "مینو بند کریں" : "Close menu" })).toBeFocused();
          await page.keyboard.press("Tab");
          assert(await drawer.evaluate(element => element.contains(document.activeElement)));
          if (width === 390) {
            await screenshot(language + "-drawer");
            const links = drawer.getByRole("link");
            await links.last().focus();
            await page.keyboard.press("Tab");
            await expect(links.first()).toBeFocused();
            await page.keyboard.press("Shift+Tab");
            await expect(links.last()).toBeFocused();
          }
          if (width === 430) await page.mouse.click(rtl ? 4 : width - 4, 100);
          else await page.keyboard.press("Escape");
          await expect(drawer).not.toBeVisible();
          await expect(menu).toBeFocused();
        }
      }
      await screenshot(language + "-mobile");
      for (const path of routes) {
        await go(path);
        await expect(heading()).toBeVisible();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), language + " document overflow at " + path);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    assert(serviceCalls.includes("/api/v1/health/live"));
    console.log("PASS all nine widths, LTR/RTL drawer dismissal/focus and 12 module routes in both languages");

    await context.addCookies([{ name: "safereturn-language", value: "en", url: web }]);
    await go("/admin/inventory?view=live");
    await expect(heading()).toHaveText("Operation unavailable");
    const upstreamBefore = serviceCalls.length;
    const unavailable = await context.request.get(web + "/admin/inventory/api?view=live");
    assert.equal(unavailable.status(), 503);
    assert.deepEqual(await unavailable.json(), { error: { code: "NOT_IMPLEMENTED" } });
    const summary = await context.request.get(web + "/admin/dashboard/api?kind=summary");
    assert.equal(summary.status(), 503);
    assert.deepEqual(await summary.json(), { error: { code: "SUMMARY_QUARANTINED" } });
    const trends = await context.request.get(web + "/admin/dashboard/api?kind=trends");
    assert.equal(trends.status(), 503);
    assert.deepEqual(await trends.json(), { error: { code: "LIVE_INTEGRATION_NOT_ADMITTED" } });
    assert.equal(serviceCalls.length, upstreamBefore);
    useCommercialFixtures = true;
    await page.setViewportSize({ width: 1920, height: 1080 });
    await go("/admin/orders");
    const ordersTable = () => page.getByRole("region", { name: "Orders table" });
    await expect(ordersTable().getByRole("link", { name: "SR-FIXTURE-01" })).toBeVisible();
    await screenshot("phase3-orders-desktop");
    await page.setViewportSize({ width: 360, height: 800 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await expect(page.getByRole("button", { name: "More filters" })).toBeVisible();
    await page.getByRole("button", { name: "More filters" }).click();
    await expect(page.getByLabel("Fulfillment status")).toBeVisible();
    await page.getByRole("button", { name: "More filters" }).click();
    await screenshot("phase3-orders-mobile", true);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByLabel("Exact order number").fill("SR-SLOW");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await page.getByLabel("Exact order number").fill("SR-FIXTURE-01");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(ordersTable().getByRole("link", { name: "SR-FIXTURE-01" })).toBeVisible();
    await delay(750);
    await expect(ordersTable().getByRole("link", { name: "SR-FIXTURE-02" })).toHaveCount(0);
    await ordersTable().getByRole("link", { name: "SR-FIXTURE-01" }).click();
    await expect(page.getByText("Fixture Lost & Found", { exact: true })).toBeVisible();
    await expect(page.getByText("PKR 600.50", { exact: true }).first()).toBeVisible();
    await screenshot("phase3-order-detail");
    await page.getByRole("link", { name: "Back to orders", exact: true }).click();
    await expect(page.getByLabel("Exact order number")).toHaveValue("SR-FIXTURE-01");
    await page.getByLabel("Exact order number").fill("NO-FIXTURE");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page.getByText("No matching orders", { exact: true })).toBeVisible();
    await screenshot("phase3-empty");
    phase3Available = false;
    await go("/admin/orders");
    await expect(page.locator("#staff-content").getByRole("alert")).toHaveText(/single QR order directory is unavailable/i);
    await screenshot("phase3-unavailable");
    phase3Available = true;
    await go("/admin/payment-instructions");
    await expect(page.getByText("synthetic-v1", { exact: true })).toBeVisible();
    await screenshot("phase3-payment-instructions");
    await page.getByLabel("Bank name").fill("Updated fixture bank");
    await page.getByRole("button", { name: "Review and publish" }).click();
    await expect(page.getByRole("dialog")).toContainText("Future checkouts");
    await page.getByRole("dialog").getByRole("button", { name: "Publish instructions" }).click();
    await expect(page.getByText("synthetic-v2", { exact: true })).toBeVisible();
    await login("operations", /\/admin$/);
    assert.equal((await context.request.get(web + "/admin/orders/metadata-api?model=single_qr&review=required")).status(), 403);
    assert.equal((await context.request.get(web + "/admin/payments/read-api?kind=evidence&id=" + evidenceId)).status(), 403);
    await go("/admin/payments");
    await expect(heading()).toHaveText("Access denied");
    console.log("PASS Phase 3 order directory, exact search, stale response, historical detail, older backend, publishing and Operations permissions");

    await login("finance", /\/admin$/);
    await expect(desktopNav().locator('a[href="/admin/payments"]')).toBeVisible();
    await expect(desktopNav().locator('a[href="/admin/products"]')).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Verified payments", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Active print jobs", exact: true })).toHaveCount(0);
    const crossOrigin = await context.request.get(web + "/admin/dashboard/single-qr", { headers: { Origin: "https://other.invalid" } });
    assert.equal(crossOrigin.status(), 403);
    await go("/admin/payments");
    const queue = page.getByRole("region", { name: "Payment queue" });
    await expect(queue.getByText("SR-FIXTURE-01")).toBeVisible();
    await expect(queue.getByText("SR-FIXTURE-02")).toHaveCount(0);
    assert(!serviceCalls.slice(-3).some(path => path.endsWith("/payment-attempts")));
    await expect(page.getByText("PKR 1875.50", { exact: true })).toBeVisible();
    await screenshot("phase3-payments-desktop");
    await page.getByRole("button", { name: "Awaiting transfer", exact: true }).click();
    await expect(queue.getByText("SR-FIXTURE-02")).toBeVisible();
    await expect(queue.getByText("SR-FIXTURE-01")).toHaveCount(0);
    await page.getByRole("button", { name: "Requires review", exact: true }).click();
    await queue.getByRole("link", { name: "Review payment for SR-FIXTURE-01" }).click();
    await expect(page.getByRole("heading", { name: "Payment attempts" })).toBeVisible();
    const attempts = await context.request.get(web + "/admin/payments/read-api?kind=attempts&id=" + recordId);
    assert.equal(attempts.headers()["cache-control"], "private, no-store");
    assert(!((await attempts.text()).includes("SYNTHETIC_PRIVATE")));
    await page.getByRole("button", { name: "View evidence" }).click();
    await expect(page.getByRole("dialog").getByRole("img")).toHaveJSProperty("naturalWidth", 1);
    await page.getByRole("button", { name: "Close evidence" }).click();
    await page.getByRole("button", { name: "Verify", exact: true }).click();
    await page.getByLabel("Bank match reference").fill("SYNTHETIC-REFERENCE");
    await page.getByLabel("Settled amount").fill("620.00");
    await page.getByLabel("Review reason").fill("Synthetic bank check for browser verification");
    await page.getByRole("button", { name: "Review decision", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 1500 });
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Review decision", exact: true }).click();
    const confirmation = page.getByRole("dialog");
    await expect(confirmation).toContainText("SR-FIXTURE-01");
    await screenshot("phase3-payment-review");
    await confirmation.getByRole("button", { name: "Verify payment" }).click();
    await expect(page.locator("#staff-content").getByRole("alert")).toContainText(/does not match/);
    await page.getByLabel("Settled amount").fill("625.50");
    await page.getByRole("button", { name: "Review decision", exact: true }).click();
    await confirmation.getByRole("button", { name: "Verify payment" }).click();
    await expect(page.locator("#staff-content").getByRole("alert")).toContainText("could not be confirmed");
    await expect(page.getByText("Bank payment verified.", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Retry same submission" }).click();
    await confirmation.getByRole("button", { name: "Verify payment" }).click();
    await expect(page.getByText("Bank payment verified.", { exact: true })).toBeVisible();
    await expect(page.getByText("Allocated", { exact: true })).toBeVisible();
    assert.equal(reviewKeys.length, 2);
    assert.equal(reviewKeys[0], reviewKeys[1]);
    await expect(page.getByRole("link", { name: "View print jobs for this order" })).toHaveCount(0);
    await page.getByRole("link", { name: "Back to payment queue" }).click();
    await expect(page.getByText("No matching payments", { exact: true })).toBeVisible();
    attemptState = "under_review";
    await page.getByRole("button", { name: "اردو", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: "ادائیگی کے جائزے کی قطار" })).toBeVisible();
    await expect(page.locator("#staff-content").getByText("SR-FIXTURE-01")).toBeVisible();
    await screenshot("phase3-payments-urdu");
    await page.getByRole("button", { name: "English", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await go("/admin/payments?orderId=" + recordId);
    await page.getByRole("button", { name: "Reject", exact: true }).click();
    await page.getByLabel("Review reason").fill("Synthetic payment proof could not be matched");
    await page.getByRole("button", { name: "Review decision" }).click();
    await expect(confirmation).toContainText("Rejection closes this attempt");
    await confirmation.getByRole("button", { name: "Reject payment" }).click();
    await expect(page.getByText("Payment rejected.", { exact: true })).toBeVisible();
    console.log("PASS Phase 3 review queue, protected evidence, settlement mismatch, same-key replay, allocation refresh and Urdu");
    await go("/admin/products");
    await expect(heading()).toHaveText("Access denied");
    const direct = await context.request.get(web + "/admin/products", { headers: { RSC: "1" } });
    assert((await direct.text()).includes("Access denied"));
    assert.equal((await context.request.get(web + "/admin/shipments/directory-api")).status(), 403);
    await go("/admin/print-jobs");
    await expect(heading()).toHaveText("Access denied");
    await login("operations", /\/admin$/);
    const crossSite = await context.request.get(web + "/admin/shipments/directory-api", { headers: { Origin: "https://other.invalid" } });
    assert.equal(crossSite.status(), 403);
    const privateDirectory = await context.request.get(web + "/admin/shipments/directory-api");
    assert.equal(privateDirectory.status(), 200);
    assert.equal(privateDirectory.headers()["cache-control"], "private, no-store");
    assert.equal((await context.request.get(web + "/admin/shipments/directory-api?view=ready&status=dispatched")).status(), 422);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await go("/admin/print-jobs");
    const jobTable = page.getByRole("region", { name: "Print jobs table" });
    await expect(jobTable.getByText("SR-FIXTURE-01")).toBeVisible();
    await screenshot("phase4-print-desktop");
    await page.setViewportSize({ width: 360, height: 950 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await screenshot("phase4-print-mobile");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByLabel("Job status", { exact: true }).selectOption("deleted");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page.getByText("No matching print jobs", { exact: true })).toBeVisible();
    await screenshot("phase4-empty");
    await page.getByRole("button", { name: "Reset filters" }).click();
    await jobTable.getByRole("link", { name: /Open job for SR-FIXTURE-01/ }).click();
    await expect(page.getByRole("heading", { name: "Print Job Details" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Revision history" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Download PDF" })).toBeVisible();
    await screenshot("phase4-print-detail");
    const file = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download PDF" }).click();
    assert.equal((await file).suggestedFilename(), "SR-print.pdf");
    await expect(page.getByRole("link", { name: "Save PDF" })).toBeVisible();
    await screenshot("phase4-pdf");
    await go("/admin/orders/" + recordId + "/shipment");
    await expect(page.getByText(/Record physical QA on the current print revision/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Review dispatch" })).toHaveCount(0);
    await go("/admin/print-jobs/" + printId);
    const qa = page.locator("#physical-qa");
    async function reviewInspection(choice) {
      await qa.getByLabel("Measured mm").fill("35");
      await qa.getByLabel("Observed copies").fill("3");
      await qa.getByLabel("Inspection decision").selectOption(choice);
      await qa.getByLabel("Inspection reason").fill("Synthetic physical observation");
      await qa.getByRole("button", { name: "Review inspection decision" }).click();
    }
    await qa.getByRole("heading", { name: "Record physical observations" }).scrollIntoViewIfNeeded();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await screenshot("phase4-physical-qa");
    await page.setViewportSize({ width: 360, height: 900 });
    await qa.getByLabel("Measured mm").scrollIntoViewIfNeeded();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await screenshot("phase4-mobile-qa");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await reviewInspection("approve");
    await expect(qa.getByRole("alert")).toContainText("every inspection check");
    await reviewInspection("fail");
    await expect(confirmation).toContainText("Confirm failed inspection");
    await confirmation.getByRole("button", { name: "Confirm", exact: true }).click();
    await page.getByLabel("Reason for retry").fill("Synthetic retry after inspection failure");
    await page.getByRole("button", { name: "Review retry" }).click();
    await expect(confirmation).toContainText("Failed revision 1");
    await screenshot("phase4-retry");
    printRetryTimeout = true;
    await confirmation.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByText("The result could not be confirmed. Retry the same request.")).toBeVisible();
    await page.getByRole("button", { name: "Retry same request" }).click();
    await confirmation.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByRole("link", { name: /Monitor new job/ })).toBeVisible();
    assert.equal(retryKeys[0], retryKeys[1]);
    await page.getByRole("link", { name: /Monitor new job/ }).click();
    await expect(page.getByText("Monitoring current status", { exact: true })).toBeVisible();
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const hiddenReads = printReads;
    await delay(5200);
    assert.equal(printReads, hiddenReads);
    printState = "ready";
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(page.getByRole("button", { name: "Download PDF" })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Monitoring current status", { exact: true })).toHaveCount(0);
    const terminalReads = printReads;
    await delay(5200);
    assert.equal(printReads, terminalReads);
    for (const checkbox of await qa.getByRole("checkbox").all()) await checkbox.check();
    await reviewInspection("approve");
    await expect(confirmation).toContainText("Confirm passed inspection");
    await confirmation.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByRole("link", { name: "Shipment and readiness" })).toBeVisible();
    await go("/admin/shipments?view=ready");
    await expect(page.getByRole("region", { name: "Dispatch-ready orders" }).getByText("SR-FIXTURE-01")).toBeVisible();
    await page.getByRole("link", { name: "Open dispatch" }).click();
    await page.getByLabel("Shipping Service / Courier Name").fill("Fixture Courier");
    await page.getByLabel("Tracking Number (optional)").fill("FIXTURE-123");
    await page.getByRole("checkbox").check();
    await screenshot("phase4-dispatch");
    await page.setViewportSize({ width: 360, height: 900 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole("button", { name: "Review dispatch" }).scrollIntoViewIfNeeded();
    await screenshot("phase4-mobile-dispatch");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole("button", { name: "Review dispatch" }).click();
    await expect(confirmation).toContainText("Fixture Courier");
    await confirmation.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByText("Shipment dispatched.", { exact: true })).toBeVisible();
    await page.getByLabel("Tracking number", { exact: true }).fill("FIXTURE-456");
    await page.getByRole("button", { name: "Review tracking update" }).click();
    await confirmation.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByText("Tracking reference saved.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Review delivery" }).click();
    await expect(confirmation).toContainText("queue the customer delivery notification");
    await screenshot("phase4-delivery");
    await confirmation.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByText("Delivery recorded. The customer notification was queued.")).toBeVisible();
    assert.equal(new Set(shipmentKeys).size, 3);
    await page.getByRole("link", { name: "Shipment record and packed items" }).click();
    await expect(page.getByRole("region", { name: "Shipment items" })).toBeVisible();
    await expect(page.getByText("FIXTURE-456", { exact: true })).toBeVisible();
    await go("/admin/shipments");
    await expect(page.getByRole("region", { name: "Shipment directory" }).getByText("SR-FIXTURE-01")).toBeVisible();
    await screenshot("phase4-shipments");
    await page.getByRole("button", { name: "اردو", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("region", { name: "ترسیلات کی فہرست" }).getByText("SR-FIXTURE-01")).toBeVisible();
    await screenshot("phase4-urdu");
    await page.getByRole("button", { name: "English", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    productionEnabled = false;
    await go("/admin/shipments");
    await expect(page.locator("#staff-content").getByRole("alert")).toContainText("Records are unavailable");
    await expect(page.locator("#staff-content").getByRole("textbox", { name: "Known shipment UUID", exact: true })).toBeVisible();
    await screenshot("phase4-unavailable");
    productionEnabled = true;
    console.log("PASS Phase 4 single QR production, terminal polling, download, failed QA and retry replay, QA approval, dispatch, tracking, delivery and Urdu");
    await login("catalog-operator", /\/admin$/);
    await page.route("https://res.cloudinary.com/fixture/image/upload/v1/catalog/sticker.png", route =>
      route.fulfill({ contentType: "image/png", body: proof }));
    await page.setViewportSize({ width: 1920, height: 1080 });
    await go("/admin/products");
    await expect(page.getByRole("heading", { name: "Fixture Lost sticker" })).toBeVisible();
    await expect(page.getByText("PKR 125.50", { exact: true })).toBeVisible();
    await screenshot("phase5-products-grid-desktop");
    const table = page.getByRole("button", { name: "Table", exact: true });
    await table.focus();
    await page.keyboard.press("Enter");
    await expect(table).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("table")).toBeVisible();
    await screenshot("phase5-products-table-desktop");
    await page.getByRole("link", { name: "View details", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Publication requirements" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Product images" })).toBeVisible();
    await screenshot("phase5-product-editor");
    await go("/admin/templates");
    await expect(page.getByText("Fixture print design", { exact: true })).toBeVisible();
    await screenshot("phase5-template-registry");
    await page.getByRole("link", { name: "View revisions" }).click();
    await expect(page.getByRole("heading", { name: "Revision history" })).toBeVisible();
    await screenshot("phase5-template-revision");
    await go("/admin/template-qa");
    await page.getByRole("button", { name: "Fixture print design · Revision 1 · Lost" }).click();
    await expect(page.getByRole("heading", { name: "Revision 1 · pending", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve QA", exact: true })).toBeDisabled();
    await screenshot("phase5-template-qa");
    await page.getByRole("button", { name: "اردو", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await page.setViewportSize({ width: 360, height: 900 });
    await go("/admin/products");
    await expect(page.getByRole("heading", { name: "مصنوعات", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Fixture Lost sticker" })).toBeVisible();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await screenshot("phase5-products-mobile-urdu", true);
    await page.getByRole("button", { name: "English", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    console.log("PASS Phase 5 real routes for products, editor, template registry, revisions and QA with 360 px RTL and 1920 px desktop");
    await verifyPhase6();
    await verifyPhase7();
    await verifyPhase8();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    assert.equal(logouts, 1);
    await go("/admin");
    await expect(page).toHaveURL(/\/login$/);
    assert.deepEqual(browserErrors, []);
    console.log("PASS direct route/RSC denial, quarantine, mobile logout and no uncaught browser errors");
  } finally {
    await browser?.close();
    child?.kill();
    fixture.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
