const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function compile(file, dependency) {
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(file, "utf8"), { fileName: file, compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  vm.runInNewContext(source, { exports: module.exports, require: dependency });
  return module.exports;
}
const inventory = compile("lib/inventory-contract.ts", () => { throw Error(); });
const independent = compile("lib/independent-qr.ts", () => inventory);
const id = "00000000-0000-4000-8000-000000000001";
let authorized = true, failQR = false;
const requests = [];
const api = token => async path => {
  assert.equal(token, "fixture");
  requests.push(path);
  if (path === "/me/independent-qr?limit=100") {
    if (failQR) throw Error("PRIVATE_CANARY");
    return { items: [{ logical_item_id: id, qr_id: id, order_id: id, product_name_snapshot: "Purchased QR", tag_type: "lost",
      ownership_status: "unclaimed", public_status: "unactivated", revision: 1, activated_at: null, can_activate: false }], next_cursor: null, activation_released: false };
  }
  if (path === "/me/orders?limit=20") return { items: [4,3,2,1].map(n => ({
    id: String(n), order_number: "SR-" + n, payment_status: "under_review", fulfillment_status: "unallocated", total_pkr: "120.00",
    currency_code: "PKR", created_at: "2026-08-0" + n + "T09:00:00Z",
  })), next_cursor: null };
  assert.equal(path, "/me/finder-messages?status=new&limit=5");
  return { items: [], next_cursor: null };
};
const { readCustomerDashboard } = compile("lib/customer-dashboard.ts", name => {
  if (name === "server-only") return {};
  if (name === "react") return React;
  if (name === "next/navigation") return { redirect: path => { throw Error(path); } };
  if (name === "./auth/server") return {
    verifiedSession: async () => authorized ? { token: "fixture", user: { user_metadata: {} } } : null,
    accountRequest: async token => { assert.equal(token, "fixture"); return { display_name: " Amina Khan " }; },
  };
  if (name === "./qr-server") return { ownerApi: api };
  if (name === "./independent-qr") return independent;
  throw Error(name);
});
const icon = compile("components/customer-icon.tsx", require);
const statuses = compile("lib/order-status.ts", require);
const commerce = compile("lib/commerce-context.ts", () => { throw Error(); });
const seo = compile("lib/seo.ts", () => { throw Error(); });
const presentation = compile("lib/qr-presentation.ts", name => { if (name === "./seo") return seo; throw Error(name); });
const sticker = compile("components/qr-sticker.tsx", name => {
  if (name === "react/jsx-runtime") return require(name);
  if (name === "../lib/qr-presentation") return presentation;
  if (name === "./customer-icon") return icon;
  if (name === "./qr-sticker.css") return {};
  throw Error(name);
});
const { DashboardOverview } = compile("components/dashboard-overview.tsx", name => {
  if (name === "react/jsx-runtime") return require(name);
  if (name === "next/link") return { default: ({ href, children, className }) => React.createElement("a", { href, className }, children) };
  if (name === "./dashboard-retry") return { DashboardRetry: () => React.createElement("button", null, "Try again") };
  if (name === "./customer-icon") return icon;
  if (name === "../lib/order-status") return statuses;
  if (name === "../lib/commerce-context") return commerce;
  if (name === "../lib/qr-presentation") return presentation;
  if (name === "./qr-sticker") return sticker;
  if (name === "./dashboard.css") return {};
  throw Error(name);
});

(async () => {
  const render = async () => renderToStaticMarkup(React.createElement(DashboardOverview, { ur: false, data: await readCustomerDashboard() }));
  let html = await render();
  // Fixture: one unclaimed QR (activation not released), four orders (three shown), no unread messages.
  for (const label of ["Amina", "Purchased QR", "Pending Activation", "SR-4", "SR-2", "Payment Under Review", "Activation is currently unavailable."]) assert(html.includes(label), label);
  assert(!html.includes("SR-1") && !html.includes("Paid"));
  // Nothing actionable: no attention block, no invented alerts or statistics.
  assert(!html.includes("Needs your attention") && !html.includes("ready to activate") && !html.includes("new finder message"));
  assert.equal(requests.length, 3);
  assert.equal(new Set(requests).size, 3);
  failQR = true;
  html = await render();
  assert(html.includes("Try again") && html.includes("SR-4") && !html.includes("PRIVATE_CANARY"));
  authorized = false;
  await assert.rejects(readCustomerDashboard, /login/);
  assert.equal(requests.length, 6);
  // Decision logic with direct fixtures (the component is pure over its data).
  const qr = (n, type, own, pub, can = false) => ({ logical_item_id: id, qr_id: "00000000-0000-4000-8000-00000000000" + n, order_id: id, product_name_snapshot: "SafeReturn Lost & Found QR Sticker – Smart Item Recovery Tag",
    tag_type: type, ownership_status: own, public_status: pub, revision: 1, activated_at: null, can_activate: can });
  const order = (n, pay) => ({ id: "0000000" + n, order_number: "SR-" + n, payment_status: pay, fulfillment_status: "unallocated", total_pkr: "50.00", currency_code: "PKR", created_at: "2026-08-0" + n + "T09:00:00Z" });
  const view = (data, ur = false) => renderToStaticMarkup(React.createElement(DashboardOverview, { ur, data: { firstName: "Amina", identities: null, orders: null, inbox: null, ...data } }));
  const ids = items => ({ items, next_cursor: null, activation_released: true });
  const page = items => ({ items, more: false });
  let out = view({ identities: ids([qr(1, "lost", "unclaimed", "unactivated", true), qr(2, "ice", "active", "owner_disabled"), qr(3, "ice", "active", "active")]),
    orders: page([order(1, "awaiting_transfer")]), inbox: { items: [{ id: "m1", qr_id: "q", qr_label: null, status: "new", submitted_at: "2026-08-01T00:00:00Z" }, { id: "m2", qr_id: "q", qr_label: null, status: "new", submitted_at: "2026-08-02T00:00:00Z" }], more: false } });
  for (const text of ["Needs your attention", "2 new finder messages", "1 QR code is ready to activate", "href=\"/my-qr?show=ready\"", "is waiting for payment", "href=\"/portal/checkout?orderId=0000000" + 1 + "\"",
    "1 QR code isn’t available to finders right now", "Public Access Off", "Lost &amp; Found QR Sticker", "Emergency / ICE", "Active"]) assert(out.includes(text), text);
  assert(!out.includes("Nothing needs your attention"), "no calm line while alerts exist");
  // Activation first among the rows; the ICE QR with public access off is ahead of the healthy one.
  assert(out.indexOf("Ready to Activate") < out.indexOf("Public Access Off") && out.indexOf("Public Access Off") < out.lastIndexOf("Active"));
  // A failed read is never shown as an empty account.
  out = view({});
  assert(out.includes("Try again") && !out.includes("No QR Codes Yet") && !out.includes("Protect what matters") && !out.includes("Needs your attention"));
  // Genuinely new customer: one calm first-visit card, no empty widgets.
  out = view({ identities: ids([]), orders: page([]), inbox: page([]) });
  assert(out.includes("Protect what matters") && out.includes("/portal/shop") && !out.includes("Recent Orders") && !out.includes("No QR Codes Yet"));
  // Ordered but nothing allocated yet: empty QR list pointing at orders, not at the shop.
  out = view({ identities: ids([]), orders: page([order(2, "under_review")]), inbox: page([]) });
  assert(out.includes("No QR Codes Yet") && out.includes('href="/orders"') && !out.includes("Protect what matters"));
  // Healthy account: the calm line, and a healthy QR code is not flagged.
  out = view({ identities: ids([qr(4, "lost", "active", "active")]), orders: page([]), inbox: page([]) });
  assert(out.includes("Nothing needs your attention right now.") && !out.includes("Needs your attention"));
  // Localized.
  out = view({ identities: ids([qr(5, "ice", "unclaimed", "unactivated", true)]), orders: page([]), inbox: page([]) }, true);
  assert(out.includes("خوش آمدید") && out.includes("فعال کریں") && out.includes("ہنگامی معلومات") && !out.includes("Welcome back"));
  console.log("PASS authenticated dashboard reads, latest orders, account name, partial failure, login redirect, alert priority, empty-vs-failed states and Urdu rendering.");
})().catch(error => { console.error(error); process.exitCode = 1; });
