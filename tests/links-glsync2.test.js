// GL-SYNC2 W4–W6: the three read-only routes, the same in links/core.js and relay/ext.js.
// /rs/copies is a wc/v3 route of Revenue Splitter 1.25 read with the shop's
// ck/cs Read key (like /rs/balances), not an rs/v1 route: RS_ROUTE is unchanged.
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../links/core.js");
const RS = require("../crm/rs.js");

let X;
test.before(async () => { X = await import("../relay/ext.js"); });

const CASES = [
  [{ m: "GET", path: "/rs/copies?date_start=2026-01-01&date_end=2026-12-14" }, ""],
  [{ m: "GET", path: "/rs/copies" }, ""],
  [{ m: "GET", path: "/rs/copies?name=Anna" }, "query"],
  [{ m: "GET", path: "/rs/copies?product_id=5" }, "query"],
  [{ m: "GET", path: "/rs/copies?date_start=2026-1-1" }, "query"],
  [{ m: "POST", path: "/rs/copies", body: {} }, "path"],
  [{ m: "GET", path: "/tra/consignments?state=all" }, ""],
  [{ m: "GET", path: "/tra/consignments?state=open" }, ""],
  [{ m: "GET", path: "/tra/consignments?state=everything" }, "query"],
  [{ m: "GET", path: "/tra/consignments?state=all&name=Grafo" }, "query"],
  [{ m: "GET", path: "/tra/consignments?account=61" }, "query"],
  [{ m: "GET", path: "/tra/consignments/123" }, "path"],
  [{ m: "GET", path: "/oros/digest?areas=dates" }, ""],
  [{ m: "GET", path: "/oros/digest?areas=sales,titles,stock,splits,costs,bookstores,dates" }, ""],
  [{ m: "GET", path: "/oros/digest?areas=dates,events" }, "query"]
];

test("allowlist: app and relay agree on copies, consignments and the dates area", () => {
  for (const [r, want] of CASES) {
    assert.equal(L.checkReq("woo", r), want, "app " + r.m + " " + r.path);
    assert.equal(X.checkExtReq("woo", r), want, "relay " + r.m + " " + r.path);
  }
  assert.equal(L.checkReq("woo", RS.reqCopies("2026-12-14")), "");
  assert.equal(L.checkReq("woo", RS.reqMonth("2026-12-14")), "");
});

test("none of the three is an rs/v1 route (they go with ck/cs)", () => {
  assert.equal(L.rsRoute("woo", "/rs/copies?date_start=2026-01-01&date_end=2026-12-14"), false);
});
