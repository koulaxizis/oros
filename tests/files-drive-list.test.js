// DRV-LIST (2026-12-12) + F1 DRIVE-ONE: Files › Drive › <computer>
// showed only the folders that were on this device's disk; the
// cloud-only files of orOS Drive (vault.js VD-OD) were missing. Since
// F1 the plain Files list merges them in (files.js listView, drive.js
// rows), marks them with a cloud, downloads them before a command
// reads them (ensureLocal) and deletes their cloud part with the disk
// part (dropBoth → removeCloud).
// Run: node --test tests/
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const FILES = fs.readFileSync(path.join(ROOT, "files/files.js"), "utf8");
const DRIVE = fs.readFileSync(path.join(ROOT, "files/drive.js"), "utf8");

function fnSource(src, name) {
  const i = src.indexOf("function " + name + "(");
  assert.ok(i >= 0, name + " exists");
  let depth = 0, j = src.indexOf("{", i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === "{") depth++;
    else if (src[k] === "}" && --depth === 0) return src.slice(i, k + 1);
  }
  throw new Error("unterminated " + name);
}

const OD = [
  { path: "/internal/Drive/ckDesktop/Music/Projects/a.rpp", s: 1200, m: "2026-12-01T10:00:00Z" },
  { path: "/internal/Drive/ckDesktop/Music/b.wav", s: 99, m: "2026-12-02T10:00:00Z" },
  { path: "/internal/Drive/ckDesktop/Videos/v.mp4", s: 5, m: "2026-12-03T10:00:00Z" },
  { path: "/internal/Drive/ckDesktop/Desktop/note.txt", s: 3, m: "2026-12-04T10:00:00Z" }
];

// drive.js in a sandbox with a fake vault; returns its API and logs.
function loadDrive(od, opts) {
  opts = opts || {};
  const log = { fetched: [], removed: [], toasts: [], synced: [] };
  let list = od.slice();
  const vault = opts.noVault ? null : {
    driveRoot: "/internal/Drive",
    odReady: () => new Promise((ok) => setTimeout(ok, 2)),
    remoteOnly: (pre) => list.filter((r) => !pre || r.path === pre || r.path.indexOf(pre + "/") === 0),
    fetch: (p) => {
      if (opts.failOn === p) return Promise.reject(new Error("net"));
      log.fetched.push(p);
      list = list.filter((r) => r.path !== p);
      return Promise.resolve(p);
    },
    removeRemote: (p) => {
      const n = list.filter((r) => r.path === p || r.path.indexOf(p + "/") === 0).length;
      list = list.filter((r) => !(r.path === p || r.path.indexOf(p + "/") === 0));
      log.removed.push(p);
      return Promise.resolve(n);
    },
    sync: (why) => { log.synced.push(why); return Promise.resolve(); }
  };
  if (vault && opts.extra) Object.assign(vault, opts.extra);
  const win = {
    localStorage: { getItem: () => "en", removeItem: () => {} },
    addEventListener: () => {}
  };
  win.window = win; win.parent = win;
  const sb = { window: win, localStorage: win.localStorage, document: {}, Promise, setTimeout, clearTimeout, AbortController };
  vm.createContext(sb);
  vm.runInContext(DRIVE, sb);
  const d = win.OrosFilesDrive;
  d.init({ vault: () => vault, toast: (s) => log.toasts.push(s) });
  return { d, log };
}

test("rows lists the cloud-only files and folders right under a Drive folder", async () => {
  const { d } = loadDrive(OD);
  const top = await d.rows("/internal/Drive/ckDesktop");
  assert.deepEqual([...top.map((r) => r.name)].sort(), ["Desktop", "Music", "Videos"]);
  assert.ok(top.every((r) => r.dir && r.cloud));
  const music = await d.rows("/internal/Drive/ckDesktop/Music");
  const byName = Object.fromEntries(music.map((r) => [r.name, r]));
  assert.equal(byName.Projects.dir, true);
  assert.equal(byName["b.wav"].dir, false);
  assert.equal(byName["b.wav"].size, 99);
  assert.equal(byName["b.wav"].path, "/internal/Drive/ckDesktop/Music/b.wav");
  assert.equal((await d.rows("/internal/Documents")).length, 0, "outside Drive");
  assert.equal((await d.rows("/internal/Drivex")).length, 0, "a look-alike name is not Drive");
  assert.equal((await loadDrive(OD, { noVault: true }).d.rows("/internal/Drive/ckDesktop")).length, 0);
});

test("ensureLocal downloads every cloud-only file a command touches, once", async () => {
  const { d, log } = loadDrive(OD);
  const steps = [];
  assert.equal(await d.ensureLocal(["/internal/Drive/ckDesktop/Music", "/internal/Drive/ckDesktop/Music/b.wav"], (s) => steps.push(s)), true);
  assert.deepEqual(log.fetched.sort(), ["/internal/Drive/ckDesktop/Music/Projects/a.rpp", "/internal/Drive/ckDesktop/Music/b.wav"]);
  assert.match(steps[0], /Downloading 1 of 2/);
  assert.equal(steps[steps.length - 1], "", "the status line is cleared");
  assert.equal(await d.ensureLocal(["/internal/Documents/x.txt"]), true, "nothing to do outside Drive");
});

test("a download that fails stops the command and says which file", async () => {
  const { d, log } = loadDrive(OD, { failOn: "/internal/Drive/ckDesktop/Videos/v.mp4" });
  assert.equal(await d.ensureLocal(["/internal/Drive/ckDesktop/Videos"]), false);
  assert.match(log.toasts[0], /v\.mp4/);
});

test("a folder with too many cloud-only files is not downloaded by a command", async () => {
  const many = [];
  for (let i = 0; i < 301; i++) many.push({ path: "/internal/Drive/pc/Big/f" + i, s: 1 });
  const { d, log } = loadDrive(many);
  assert.equal(await d.ensureLocal(["/internal/Drive/pc/Big"]), false);
  assert.equal(log.fetched.length, 0);
  assert.match(log.toasts[0], /301 files/);
});

test("delete names the cloud-only files that leave orOS and removes them", async () => {
  const { d, log } = loadDrive(OD);
  assert.match(d.deleteNote(["/internal/Drive/ckDesktop/Music"]), /^2 files are only in the cloud/);
  assert.match(d.deleteNote(["/internal/Drive/ckDesktop/Videos"]), /^1 file is only in the cloud/);
  assert.equal(d.deleteNote(["/internal/Documents"]), "");
  assert.equal(await d.removeCloud("/internal/Drive/ckDesktop/Music"), 2);
  assert.equal(await d.removeCloud("/internal/Drive"), 0, "never the Drive root");
  assert.equal(await d.removeCloud("/internal/Documents"), 0);
  assert.deepEqual(log.removed, ["/internal/Drive/ckDesktop/Music"]);
});

// files.js listView with its closure stubbed.
function listViewWith(disk, cloudRows) {
  const sb = {
    drv: () => ({ inDrive: (p) => p === "/internal/Drive" || p.indexOf("/internal/Drive/") === 0, rows: () => Promise.resolve(cloudRows) }),
    fsList: (p) => disk[p] ? Promise.resolve(disk[p].slice()) : Promise.reject(Object.assign(new Error("ENOENT"), { code: "ENOENT" })),
    Promise
  };
  vm.createContext(sb);
  vm.runInContext(fnSource(FILES, "listView") + "; this.f = listView;", sb);
  return sb.f;
}

test("the Files list merges disk and cloud rows; the disk copy wins a name", async () => {
  const f = listViewWith({ "/internal/Drive/ckDesktop": [{ name: "Desktop", dir: true }, { name: "Documents", dir: true }] },
    [{ name: "Desktop", dir: true, cloud: true }, { name: "Music", dir: true, cloud: true }, { name: "Videos", dir: true, cloud: true }]);
  const rows = await f("/internal/Drive/ckDesktop");
  assert.deepEqual([...rows.map((r) => r.name)], ["Desktop", "Documents", "Music", "Videos"]);
  assert.equal(rows[0].cloud, undefined, "Desktop is on the disk");
  assert.equal(rows[2].cloud, true);
});

test("a Drive folder only in the cloud lists; a missing one stays missing", async () => {
  const f = listViewWith({}, [{ name: "a.rpp", dir: false, cloud: true }]);
  assert.deepEqual([...(await f("/internal/Drive/ckDesktop/Music/Projects")).map((r) => r.name)], ["a.rpp"]);
  const g = listViewWith({}, []);
  await assert.rejects(g("/internal/Drive/ckDesktop/Nope"), (e) => e.code === "ENOENT");
  await assert.rejects(g("/internal/Documents/Nope"), (e) => e.code === "ENOENT");
});

test("Files wires the cloud rows: badge, open downloads first, delete both parts", () => {
  assert.match(fnSource(FILES, "refresh"), /listView\(cwd\)/);
  assert.match(fnSource(FILES, "makeTreeNode"), /listView\(/);
  const act = fnSource(FILES, "activateEntry");
  assert.match(act, /e\.cloud[\s\S]*needLocal\(\[path\]\)/);
  const render = fnSource(FILES, "renderEntries");
  assert.match(render, /cdv\.badge\(\)/);
  assert.match(render, /draggable = view !== "trash" && !e\.cloud/);
  assert.match(fnSource(FILES, "performDelete"), /dropBoth\(p, function \(x\) \{\s*return moveToTrash\(x\)/);
  assert.match(fnSource(FILES, "dropBoth"), /removeCloud\(p\)/);
  assert.match(fnSource(FILES, "openDeleteDialog"), /deleteNote\(/);
  assert.match(FILES, /NEED_LOCAL\[labelKey\]\) action = withLocal\(action\)/);
  assert.match(FILES, /NEED_LOCAL\[labelKey\]\) fn = withLocal\(fn\)/);
  assert.doesNotMatch(FILES, /driveHandoff|drv\(\)\.enter/, "no separate Drive place any more");
});

test("German has every new Drive string", () => {
  const de = fs.readFileSync(path.join(ROOT, "i18n/de/files.js"), "utf8");
  for (const k of ["fetchingN", "tooMany", "cloudNote", "cloudOne", "state.cloud", "keep", "free"]) {
    assert.match(de, new RegExp('"' + k.replace(".", "\\.") + '":'), k);
  }
});

// F4 SYNC-MARKS: per-row states from the vault, conflict copies, no
// marks with sync off.
test("marks come from the vault, conflict copies get their own, none without sync", () => {
  const P = "/internal/Drive/ckDesktop/Desktop";
  const rows = [
    { name: "a.txt" }, { name: "b.txt" }, { name: "c (conflict 20261212-101500).txt" },
    { name: "cloud.txt", cloud: true }, { name: "Sub", dir: true }
  ];
  const asked = [];
  const extra = {
    status: () => ({ usable: true }),
    marks: (paths) => { asked.push(...paths); return { [P + "/a.txt"]: "synced", [P + "/b.txt"]: "up", [P + "/Sub"]: "held" }; }
  };
  const { d } = loadDrive(OD, { extra });
  const m = d.marks(rows, (e) => P + "/" + e.name);
  assert.equal(m[P + "/a.txt"], "synced");
  assert.equal(m[P + "/b.txt"], "up");
  assert.equal(m[P + "/Sub"], "held");
  assert.equal(m[P + "/c (conflict 20261212-101500).txt"], "conflict");
  assert.ok(!asked.includes(P + "/cloud.txt"), "cloud rows are not asked about");
  const off = loadDrive(OD, { extra: Object.assign({}, extra, { status: () => ({ usable: false }) }) }).d;
  assert.equal(Object.keys(off.marks(rows, (e) => P + "/" + e.name)).length, 0);
});

test("a failed download names its reason", () => {
  const sb = { navigator: { onLine: true } };
  vm.createContext(sb);
  vm.runInContext(fnSource(DRIVE, "reasonOf") + "; this.f = reasonOf;", sb);
  assert.equal(sb.f(new Error("missing vault object")), "dl.e.missing");
  assert.equal(sb.f(new Error("not in the vault")), "dl.e.missing");
  assert.equal(sb.f(Object.assign(new Error("x"), { name: "QuotaExceededError" })), "dl.e.space");
  assert.equal(sb.f(new Error("hash mismatch")), "dl.e.check");
  assert.equal(sb.f(new TypeError("Failed to fetch")), "dl.e.offline");
  assert.equal(sb.f(new Error("weird")), "dl.e.other");
  sb.navigator.onLine = false;
  assert.equal(sb.f(new Error("weird")), "dl.e.offline");
});

test("a download passes progress and a Cancel signal to the vault", async () => {
  let opts = null;
  const extra = { fetch: (p, o) => { opts = o; return Promise.resolve(p); } };
  const { d } = loadDrive(OD, { extra });
  assert.equal(await d.ensureLocal(["/internal/Drive/ckDesktop/Videos/v.mp4"]), true);
  assert.equal(typeof opts.onProgress, "function");
  assert.ok(opts.signal && typeof opts.signal.aborted === "boolean");
});

test("the row menu offers Keep and Leave only in the cloud inside a device folder", async () => {
  const kept = new Set();
  const evicted = [];
  const extra = {
    isKeptOffline: (p) => kept.has(p),
    isKeptOfflineAll: () => false,
    setKeptOffline: (p, on) => { if (on) kept.add(p); else kept.delete(p); return true; },
    isRemoteOnly: () => false,
    evict: (p) => { evicted.push(p); return Promise.resolve(1); }
  };
  const { d } = loadDrive(OD, { extra });
  const P = "/internal/Drive/ckDesktop/Desktop/x.txt";
  let items = d.menuItems(P);
  assert.deepEqual([...items.map((i) => i.label)], ["Keep on this device", "Leave only in the cloud"]);
  await items[0].run();
  assert.ok(kept.has(P));
  items = d.menuItems(P);
  assert.deepEqual([...items.map((i) => i.label)], ["Stop keeping on this device"], "a kept file is not freed");
  assert.equal(d.menuItems("/internal/Drive/ckDesktop").length, 0, "not on the device folder itself");
  assert.equal(d.menuItems("/internal/Documents/x").length, 0, "not outside Drive");
});
