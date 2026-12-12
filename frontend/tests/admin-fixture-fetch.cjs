// Preloaded only by the admin production-route browser fixture.
const upstream = new URL(process.env.SAFERETURN_API_ORIGIN);
if (upstream.protocol !== "http:" || upstream.hostname !== "127.0.0.1" || !upstream.port) {
  throw Error("Admin fixtures require a loopback upstream");
}
const fetchReal = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (url.origin === "https://fixture.test") return fetchReal(new URL(url.pathname + url.search, upstream), init);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) throw Error("External fixture requests are disabled");
  return fetchReal(input, init);
};
