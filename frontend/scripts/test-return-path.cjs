// Return-address validation (CP.01.03 / CP.03.04). No network, no server: compiles lib/safe-return.ts and attacks it.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const module_ = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/safe-return.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: module_.exports, URL });
const { safeReturnPath, loginRedirect } = module_.exports;

const accepted = ["/orders", "/orders/0f0a74e0-1111-4222-8333-444455556666", "/orders?cursor=abc123", "/my-qr?show=ready", "/portal/checkout?orderId=0f0a74e0-1111-4222-8333-444455556666",
  "/account/privacy/exports", "/inbox?status=new&qr_id=x", "/shop/lost-001#order"];
for (const path of accepted) assert.equal(safeReturnPath(path), path, "should accept " + path);

const rejected = ["https://evil.example", "http://evil.example/x", "//evil.example", "///evil.example", "/\\evil.example", "\\\\evil.example", "/\\/evil.example", "javascript:alert(1)",
  "data:text/html,x", "evil.example", "orders", "", "   ", "/\t/evil.example", "/\n/evil.example", "/\r/evil.example", "/orders\u0000", "/orders\u007f", "/" + "a".repeat(600),
  null, undefined, 42, {}, [], ["/orders"], true];
for (const value of rejected) assert.equal(safeReturnPath(value), null, "should reject " + JSON.stringify(value));

// Percent-encoded slashes/backslashes stay literal path characters on our own origin (never a different host).
for (const path of ["/%2f%2fevil.example", "/%5Cevil.example", "/%252f%252fevil.example"]) {
  const safe = safeReturnPath(path); assert(safe === null || safe.startsWith("/") && !safe.startsWith("//"), path);
}
// A query-decoded protocol-relative address (what a browser hands the page for ?returnTo=%2F%2Fevil.example) is rejected.
assert.equal(safeReturnPath(decodeURIComponent("%2F%2Fevil.example")), null);
assert.equal(safeReturnPath(decodeURIComponent("%2F%5Cevil.example")), null);

// loginRedirect: safe destinations round-trip, everything else degrades to a plain /login.
assert.equal(loginRedirect("/orders/abc"), "/login?returnTo=%2Forders%2Fabc");
assert.equal(loginRedirect("/my-qr?show=ready"), "/login?returnTo=%2Fmy-qr%3Fshow%3Dready");
assert.equal(loginRedirect("/dashboard"), "/login?returnTo=%2Fdashboard"); // the default landing after a bare login is /account, so /dashboard must be remembered
for (const value of ["//evil.example", "https://evil.example", "/\\evil", null, undefined, 7]) assert.equal(loginRedirect(value), "/login", "loginRedirect " + JSON.stringify(value));
// The produced URL itself never carries an unencoded destination.
assert(!loginRedirect("/orders?x=1&y=2").includes("&y=2"));
console.log("PASS return-path validation: " + accepted.length + " safe destinations accepted, " + rejected.length + " hostile or malformed values rejected, encoded forms stay on-origin, loginRedirect degrades safely.");
