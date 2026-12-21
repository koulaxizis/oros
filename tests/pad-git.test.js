// GIT-1 (ΑΥΤ-6 wave 3): Git in Pad on folders of the orOS disk, with the
// history kept on this device (pad/gitfs.js, pad/git.js, isomorphic-git).
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
global.self = global.self || global;
const git = require("../vendor/isomorphic-git/index.umd.min.js");
const G = require("../pad/gitfs.js");
const P = require("../pad/git.js");

// A disk like the shell's orosFS: read → Blob, write, ls, mkdir, rm, stat.
function fakeDisk() {
  const m = new Map([["/internal", { dir: true }]]);
  const par = (p) => p.slice(0, p.lastIndexOf("/")) || "/";
  const e = (c) => Object.assign(new Error(c), { code: c });
  let tick = 1000;
  return {
    m,
    read: async (p) => { const r = m.get(p); if (!r || r.dir) throw e("ENOENT"); return new Blob([r.d]); },
    write: async (p, d) => {
      let q = par(p); while (!m.has(q)) { m.set(q, { dir: true }); q = par(q); }
      m.set(p, { d: typeof d === "string" ? new TextEncoder().encode(d) : new Uint8Array(d), t: tick += 1000 });
    },
    ls: async (p) => { const r = m.get(p); if (!r || !r.dir) throw e("ENOENT"); return [...m.keys()].filter((k) => k !== p && par(k) === p).map((k) => ({ name: k.slice(p.length + 1), dir: !!m.get(k).dir })); },
    mkdir: async (p) => { m.set(p, { dir: true }); },
    rm: async (p) => { [...m.keys()].forEach((k) => { if (k === p || k.startsWith(p + "/")) m.delete(k); }); },
    stat: async (p) => { const r = m.get(p); if (!r) throw e("ENOENT"); return { dir: !!r.dir, size: r.d ? r.d.length : 0, mtime: r.t || null }; }
  };
}

test("paths: no dots, no doubles, the repository never on the disk", () => {
  assert.strictEqual(G.norm("/internal//a/./b/../c/"), "/internal/a/c");
  assert.strictEqual(G.norm("/internal/../../x"), "/x");
  assert.match(G.gitdirOf("/internal/Projects/site"), /^\/gitdb\/r[0-9a-z]+$/);
  assert.strictEqual(G.gitdirOf("/internal/a/"), G.gitdirOf("/internal/a"));
  assert.notStrictEqual(G.gitdirOf("/internal/a"), G.gitdirOf("/internal/b"));
});

test("init, commit, change, branch: history in the store, files on the disk", async () => {
  const OF = fakeDisk(), store = new G.Store(), gfs = G.makeFs(OF, store);
  const dir = "/internal/Projects/site", gitdir = G.gitdirOf(dir);
  await OF.write(dir + "/index.html", "<h1>hi</h1>\n");
  await OF.write(dir + "/css/a.css", "body{}\n");
  await git.init({ fs: gfs, dir, gitdir, defaultBranch: "main" });
  let st = await git.statusMatrix({ fs: gfs, dir, gitdir });
  assert.deepStrictEqual(st.map((r) => r[0] + ":" + G.statusWord(r)), ["css/a.css:new", "index.html:new"]);
  for (const r of st) await git.add({ fs: gfs, dir, gitdir, filepath: r[0] });
  await git.commit({ fs: gfs, dir, gitdir, message: "First", author: { name: "A", email: "a@example.org" } });
  await OF.write(dir + "/index.html", "<h1>hello</h1>\n");
  await OF.rm(dir + "/css/a.css");
  st = await git.statusMatrix({ fs: gfs, dir, gitdir });
  assert.deepStrictEqual(st.map((r) => r[0] + ":" + G.statusWord(r)), ["css/a.css:deleted", "index.html:changed"]);
  const head = await git.resolveRef({ fs: gfs, dir, gitdir, ref: "HEAD" });
  const blob = await git.readBlob({ fs: gfs, dir, gitdir, oid: head, filepath: "index.html" });
  assert.strictEqual(new TextDecoder().decode(blob.blob), "<h1>hi</h1>\n");
  await git.branch({ fs: gfs, dir, gitdir, ref: "dev" });
  assert.deepStrictEqual(await git.listBranches({ fs: gfs, dir, gitdir }), ["dev", "main"]);
  assert.ok(![...OF.m.keys()].some((k) => /\.git(\/|$)/.test(k)), "nothing of the repository on the synced disk");
  assert.ok([...store.map.keys()].some((k) => k === gitdir + "/HEAD"));
  await store.dropTree(gitdir);
  assert.ok(![...store.map.keys()].some((k) => k.startsWith(gitdir)), "forgetting drops only the history");
  assert.ok(OF.m.has(dir + "/index.html"), "the files stay");
});

test("the fs refuses what is outside the disk and the store", async () => {
  const gfs = G.makeFs(fakeDisk(), new G.Store()).promises;
  await assert.rejects(gfs.writeFile("/etc/passwd", "x"), { code: "EACCES" });
  await assert.rejects(gfs.readFile("/other/x"), { code: "ENOENT" });
  await assert.rejects(gfs.mkdir("/gitdb/a/b"), { code: "ENOENT" });
  await gfs.mkdir("/gitdb/a");
  await assert.rejects(gfs.mkdir("/gitdb/a"), { code: "EEXIST" });
  await gfs.writeFile("/gitdb/a/f", "x");
  await assert.rejects(gfs.rmdir("/gitdb/a"), { code: "ENOTEMPTY" });
  assert.strictEqual(await gfs.readFile("/gitdb/a/f", "utf8"), "x");
});

test("settings: only https addresses without passwords, safe names", () => {
  const p = P.loadPrefs(JSON.stringify({ name: "A\u0000B", proxy: "http://x", repos: [{ dir: "/internal/a" }, { dir: "/etc" }, { dir: "/internal/../x" }, { dir: "/internal/b", url: "https://u:p@host/x.git" }] }));
  assert.strictEqual(p.name, "AB");
  assert.strictEqual(p.proxy, "");
  assert.deepStrictEqual(p.repos, [{ dir: "/internal/a", url: "" }, { dir: "/internal/b", url: "" }]);
  assert.ok(P.okHttps("https://codeberg.org/a/b.git"));
  assert.ok(!P.okHttps("javascript:alert(1)"));
  assert.ok(P.okBranch("feature/x-1"));
  for (const b of ["", "/x", "x/", "a..b", ".x", "x.lock", "a b", "a/.b"]) assert.ok(!P.okBranch(b), b);
  assert.strictEqual(P.nameFromUrl("https://github.com/a/My-Repo.git"), "My-Repo");
  assert.strictEqual(P.safeFolder("../a:b"), "a-b");
  assert.deepStrictEqual(P.loadPrefs("not json").repos, []);
});

test("Git page rules: textContent only, no relay, token in memory only", () => {
  const src = read("pad/git.js") + read("pad/gitfs.js");
  assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML|outerHTML|\beval\s*\(|new Function/);
  assert.doesNotMatch(src, /RELAY|orosRelay|workers\.dev|relayUrl/, "Git never goes through the orOS relay");
  const git = read("pad/git.js");
  assert.match(git, /credentials: "omit"/);
  assert.doesNotMatch(git, /localStorage\.setItem\([^)]*creds/, "the token is never stored");
  assert.match(git, /function savePrefs\(\) \{ try \{ localStorage\.setItem\(KEY, JSON\.stringify\(prefs\)\)/);
  assert.doesNotMatch(git.slice(git.indexOf("var prefs"), git.indexOf("function savePrefs")), /password|token/);
});

test("isomorphic-git and its Buffer are vendored with their licences", () => {
  for (const f of ["index.umd.min.js", "buffer.min.js", "LICENSE", "NOTICE"]) assert.ok(fs.existsSync(path.join(ROOT, "vendor/isomorphic-git", f)), f);
  assert.match(read("vendor/isomorphic-git/NOTICE"), /ieee754[\s\S]*BSD-3-Clause/);
  assert.match(read("CREDITS.md"), /isomorphic-git/);
  assert.match(read("shell.js"), /k: "cr\.isogit"/);
});

test("every Git string in English, Greek and German", () => {
  const src = read("pad/git.js");
  const m = /var STR = (\{[\s\S]*?\n  \});/.exec(src);
  const STR = require("vm").runInNewContext("(" + m[1] + ")");
  const de = {};
  global.orosPack = (lang, app, t) => { if (app === "pad") Object.assign(de, t); };
  delete require.cache[require.resolve("../i18n/de/pad.js")];
  require("../i18n/de/pad.js");
  for (const k of Object.keys(STR.en)) { assert.ok(STR.el[k], "el " + k); assert.ok(de[k], "de " + k); }
  assert.ok(de["m.git"]);
});
