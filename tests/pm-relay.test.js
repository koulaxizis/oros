// Maps' offline packs through the relay (relay/pm.js via relay/core.js,
// /pm/<YYYYMMDD>.pmtiles, MAPS-CORS): orOS origins only, the fixed host
// and date, one closed range, the preflight, gone builds, a 200 cut at
// the asked length, no cookies or redirects. The upstream is a fake
// fetch; nothing leaves Node.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
let handle, P;
test.before(async () => {
  ({ handle } = await import("../relay/core.js"));
  P = await import("../relay/pm.js");
});

const ORIGIN = "https://useoros.online";
const ENV = { ALLOWED_ORIGINS: ORIGIN };
let ipN = 0;
async function ask(path, opt, fetchFn) {
  opt = opt || {};
  const h = Object.assign({ Origin: ORIGIN, "CF-Connecting-IP": "10.8.0." + (ipN++ % 250) }, opt.headers || {});
  for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
  const r = new Request("https://relay.example" + path, { method: opt.method || "GET", headers: h });
  return handle(r, ENV, null, Date.now(), fetchFn);
}
function upstream(calls, status, body, headers) {
  return async (u, o) => {
    calls.push({ u, o });
    return new Response(o.method === "HEAD" ? null : body, { status, headers: headers || {} });
  };
}

test("a range of the build comes back readable for orOS", async () => {
  const calls = [];
  const f = upstream(calls, 206, "PMTiles", { "Content-Range": "bytes 0-6/1000", "Content-Length": "7",
                                              "Content-Type": "text/html", "Set-Cookie": "x=1" });
  const res = await ask("/pm/20261221.pmtiles", { headers: { Range: "bytes=0-6" } }, f);
  assert.equal(res.status, 206);
  assert.equal(await res.text(), "PMTiles");
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.match(res.headers.get("Access-Control-Expose-Headers"), /Content-Range/);
  assert.equal(res.headers.get("Content-Type"), "application/octet-stream");
  assert.equal(res.headers.get("Content-Range"), "bytes 0-6/1000");
  assert.equal(res.headers.get("Set-Cookie"), null);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].u, "https://build.protomaps.com/20261221.pmtiles", "fixed host, URL built by the relay");
  assert.equal(calls[0].o.headers.Range, "bytes=0-6");
  assert.equal(calls[0].o.redirect, "manual");
  assert.equal(calls[0].o.credentials, "omit");
  // the orOS on the person's computer may use it too
  const loc = await ask("/pm/20261221.pmtiles", { headers: { Range: "bytes=0-6", Origin: "http://localhost:47800" } }, f);
  assert.equal(loc.status, 206);
  assert.equal(loc.headers.get("Access-Control-Allow-Origin"), "http://localhost:47800");
});

test("the preflight allows Range for orOS only", async () => {
  const ok = await ask("/pm/20261221.pmtiles", { method: "OPTIONS" }, null);
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.match(ok.headers.get("Access-Control-Allow-Headers"), /Range/);
  const bad = await ask("/pm/20261221.pmtiles", { method: "OPTIONS", headers: { Origin: "https://evil.example" } }, null);
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get("Access-Control-Allow-Origin"), null);
});

test("other sites, other files and bad ranges never reach the upstream", async () => {
  const calls = [];
  const f = upstream(calls, 206, "x");
  const cases = [
    ["/pm/20261221.pmtiles", { headers: { Range: "bytes=0-6", Origin: "https://evil.example" } }, 403],
    ["/pm/20261221.pmtiles", { headers: { Range: "bytes=0-6", Origin: null } }, 403],
    ["/pm/x.pmtiles", { headers: { Range: "bytes=0-6" } }, 404],
    ["/pm/20261221.pmtiles/../../evil", { headers: { Range: "bytes=0-6" } }, 404],
    ["/pm/1999123.pmtiles", { headers: { Range: "bytes=0-6" } }, 404],
    ["/pm/20261221.pmtiles", {}, 400],
    ["/pm/20261221.pmtiles", { headers: { Range: "bytes=0-" } }, 400],
    ["/pm/20261221.pmtiles", { headers: { Range: "bytes=9-1" } }, 400],
    ["/pm/20261221.pmtiles", { headers: { Range: "bytes=0-1,4-9" } }, 400],
    ["/pm/20261221.pmtiles", { headers: { Range: "bytes=0-" + (16 * 1024 * 1024) } }, 400],
    ["/pm/20261221.pmtiles", { method: "POST", headers: { Range: "bytes=0-6" } }, 405]
  ];
  for (const [p, o, code] of cases) {
    const res = await ask(p, o, f);
    assert.equal(res.status, code, p + " " + JSON.stringify(o));
  }
  assert.equal(calls.length, 0);
  assert.equal(P.pmRange("bytes=0-0"), 1);
  assert.equal(P.pmRange("bytes=10-19"), 10);
  assert.equal(P.pmRange("bytes=0-" + (16 * 1024 * 1024 - 1)), 16 * 1024 * 1024);
  assert.equal(P.pmRange("bytes=-5"), 0);
});

test("gone builds, upstream trouble and a 200 that ignored the range", async () => {
  let res = await ask("/pm/20260101.pmtiles", { headers: { Range: "bytes=0-6" } }, upstream([], 404, "no"));
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), ORIGIN, "orOS can read that it is gone");
  res = await ask("/pm/20261221.pmtiles", { headers: { Range: "bytes=0-6" } }, upstream([], 302, "", { Location: "https://evil.example/" }));
  assert.equal(res.status, 502);
  res = await ask("/pm/20261221.pmtiles", { headers: { Range: "bytes=0-6" } }, async () => { throw new Error("down"); });
  assert.equal(res.status, 502);
  res = await ask("/pm/20261221.pmtiles", { headers: { Range: "bytes=0-6" } }, upstream([], 200, "PMTiles and much more"));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "PMTiles", "cut at the asked length");
  // a 200 starts at byte 0: wrong bytes for any other range
  res = await ask("/pm/20261221.pmtiles", { headers: { Range: "bytes=100-199" } }, upstream([], 200, "x".repeat(300)));
  assert.equal(res.status, 502, "a 200 for a range not from 0");
  // a 206 must start where it was asked
  res = await ask("/pm/20261221.pmtiles", { headers: { Range: "bytes=100-199" } }, upstream([], 206, "y".repeat(100), { "Content-Range": "bytes 0-99/1000" }));
  assert.equal(res.status, 502, "a 206 from the wrong byte");
  res = await ask("/pm/20261221.pmtiles", { headers: { Range: "bytes=100-199" } }, upstream([], 206, "z".repeat(100)));
  assert.equal(res.status, 502, "a 206 without Content-Range");
  res = await ask("/pm/20261221.pmtiles", { headers: { Range: "bytes=100-199" } }, upstream([], 206, "w".repeat(100), { "Content-Range": "bytes 100-199/1000" }));
  assert.equal(res.status, 206);
  assert.equal((await res.text()).length, 100);
  res = await ask("/pm/20261221.pmtiles", { method: "HEAD", headers: { Range: "bytes=0-6" } },
    upstream([], 206, null, { "Content-Range": "bytes 0-6/1000", "Content-Length": "7" }));
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("Content-Range"), "bytes 0-6/1000");
});
