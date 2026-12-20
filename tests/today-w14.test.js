// Πίνακας W14 (Chris 2026-12-20): the feed folder follows the person to
// every device through the synced "today" slice (`feed`, BR-TODAY-35).
// Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const A = require(path.join(__dirname, "..", "today", "agg.js"));
const ATTN = fs.readFileSync(path.join(__dirname, "..", "today", "attn.js"), "utf8");

const P = "Claude/Κοινό/shared/pinakas/feeds";

test("feed: absent until set, so older slices keep their bytes", () => {
  const d = A.normData(null);
  assert.equal("feed" in d, false);
  assert.equal(A.feedOf(d), null);
  assert.deepEqual(A.setField(d, "feed", "", 5), d, "the default changes nothing");
});

test("feed: set once, stamped, and the newer one wins the merge both ways", () => {
  const a = A.setField(null, "feed", P, 1000);
  assert.deepEqual(a.feed, { v: P, m: 1000 });
  assert.equal(A.feedOf(a), P);
  const b = A.setField(null, "feed", "Other/feeds", 2000);
  assert.equal(A.feedOf(A.merge(a, b)), "Other/feeds");
  assert.deepEqual(A.merge(a, b), A.merge(b, a));
  const cleared = A.setField(a, "feed", "", 3000);
  assert.equal(A.feedOf(cleared), "", "cleared on purpose is kept as empty, not as unset");
  assert.equal(A.feedOf(A.merge(a, cleared)), "");
});

test("feed: unsafe paths are refused like OrosSignal.normFolder", () => {
  for (const bad of ["../x", "/abs", "a//b", "a/./b", "a\\b", "x\u0000y", "a/ b", "x".repeat(301), 5, null]) {
    assert.equal(A.feedOf(A.setField(null, "feed", bad, 10)), null, String(bad));
  }
});

test("the Dashboard follows the synced folder and hands its own over once", () => {
  assert.match(ATTN, /function followFolder\(\)/);
  assert.match(ATTN, /setSetting\("feed", v\)/);
  assert.match(ATTN, /function refreshFeeds\(force, onDone\) \{\s+followFolder\(\);/);
  assert.match(ATTN, /save\(state\);\s+setSyncedFolder\(state\.folder\);/);
});
