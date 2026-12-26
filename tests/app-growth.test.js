// Σ10 (Wave C): .github/qa/app-growth.js warns when an app's own JS
// grows by more than 10 % and 20 KB in a PR; never fails the build.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const G = require(path.join(__dirname, "..", ".github", "qa", "app-growth.js"));

test("app-growth: app folders, .js sizes, deeper folder wins", () => {
  const dirs = G.appDirs(JSON.stringify({ apps: [
    { id: "a", url: "a/", type: "internal" }, { id: "ab", url: "a/b/index.html", type: "internal" },
    { id: "x", url: "https://example.org/", type: "external" }] }));
  assert.deepEqual(dirs, [{ id: "a", dir: "a/" }, { id: "ab", dir: "a/b/" }]);
  const sizes = G.jsSizes("100644 blob 0123abcd    1000\ta/a.js\n100644 blob 0123abcd     500\ta/b/b.js\n100644 blob 0123abcd 9999\ta/a.css\n100644 blob 0123abcd 7\tshell.js");
  assert.deepEqual(sizes, { "a/a.js": 1000, "a/b/b.js": 500, "shell.js": 7 });
  assert.deepEqual(G.perApp(dirs, sizes), { a: 1000, ab: 500 });
});

test("app-growth: only more than 10 % AND more than 20 KB is news", () => {
  const K = 1024;
  const r = G.compare({ big: 1000 * K, small: 50 * K, same: 300 * K }, { big: 1150 * K, small: 60 * K, same: 300 * K, fresh: 40 * K });
  assert.deepEqual(r.grew.map((g) => g.id), ["big"]);            // small: +20 % but only 10 KB
  assert.deepEqual(r.added, [{ id: "fresh", head: 40 * K }]);
  assert.equal(G.compare({ a: 1000 * K }, { a: 1090 * K }).grew.length, 0);   // +9 %
});

test("app-growth: wired into the PR job as a warning only", () => {
  const wf = fs.readFileSync(path.join(__dirname, "..", ".github", "workflows", "quality.yml"), "utf8");
  assert.match(wf, /node \.github\/qa\/app-growth\.js --base origin\/\$\{\{ github\.base_ref \}\}/);
  const src = fs.readFileSync(path.join(__dirname, "..", ".github", "qa", "app-growth.js"), "utf8");
  assert.doesNotMatch(src, /process\.exit\(1\)|::error/);
});
