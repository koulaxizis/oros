// LY-FOLDER (Chris 2026-12-12): Layout files saved in the user's own
// folders (Layout's home «In your folders», e.g. a book's
// Drive/…/Layout/«Ο ψίθυρος - Print σώμα.oroslayout») reach orOS Gate:
// app_summary layout lists them, read_in_app / edit_in_app take one by
// name or path, Layout opens it as its home does and saves the change
// back to the same file.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const M = require(path.join(ROOT, "designkit/model.js"));
const CMD = require(path.join(ROOT, "layout/commands.js"));
const OUT = require(path.join(ROOT, "layout/outprof.js"));
const S = require(path.join(ROOT, "assistant/summary.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const FILE = "/internal/Drive/ckDesktop/Documents/Εκδόσεις/Ολοκληρωμένα/Σακελλάρης Καμπούρης - Ο ψίθυρος/Layout/Ο ψίθυρος - Print σώμα.oroslayout";

function book(id) {
  const d = M.newDoc({ name: "Ο ψίθυρος - Print σώμα", pages: 2, facing: 1 }, 1000);
  d.id = id;
  const pg = M.pagesInOrder(d);
  d.stories.push({ id: "st-a", m: 1000, paras: [{ ps: "ps-body", runs: [{ t: "Αντεξάρτητες Εκδόσεις Γλαρόλυκοι" }] }] });
  d.items.push({ id: "it-a", m: 1000, t: "text", pg: pg[0].id, x: 40, y: 40, w: 300, h: 400, story: "st-a", seq: 1, z: 1 });
  d.setup.ext = { src: FILE, srcm: 500 };
  return M.normDoc(d);
}

// layout/assist.js in a small Layout: libFor opens the folder file as a
// document, libSave writes it back
function layout(docs) {
  const saved = [], opened = [], reports = {};
  const LY = {
    M: M, t: (k) => k, doc: null,
    data: () => ({ docs: docs }),
    findDoc: (id) => docs.filter((d) => d.id === id)[0] || null,
    putDoc: (nd) => { const i = docs.findIndex((d) => d.id === nd.id); if (i < 0) return false; docs[i] = M.normDoc(nd); return true; },
    restoreDoc: () => true, flushStory: () => {}, now: () => 9000,
    recipeGrey: () => Promise.resolve({ grey: {} }),
    toast: () => {}, goHome: () => {}, openDoc: () => {}, renderHome: () => {},
    io: {
      libFor: (p) => { opened.push(p); return Promise.resolve(p === FILE ? "doc-psithyros" : null); },
      libSave: (id) => { saved.push(id); return Promise.resolve(true); }
    }
  };
  const win = { LY: LY, LayoutCommands: CMD, parent: { orosAssistAtt: { rb: reports, onRb: () => {} } } };
  win.window = win;
  const ctx = vm.createContext({ window: win, console: console, document: { querySelector: () => null }, setInterval: setInterval, clearInterval: clearInterval, setTimeout: setTimeout, Promise: Promise, JSON: JSON, Math: Math, Date: Date, crypto: globalThis.crypto, Uint8Array: Uint8Array });
  vm.runInContext(read("layout/assist.js"), ctx);
  return { LY, saved, opened, reports };
}
function wait(L, key) {
  return new Promise((resolve, reject) => {
    const until = Date.now() + 5000;
    (function poll() {
      if (L.reports[key]) return resolve(L.reports[key]);
      if (Date.now() > until) return reject(new Error("no report"));
      setTimeout(poll, 10);
    })();
  });
}
const steps = (l) => { const c = CMD.check(l); assert.ok(c.ok, c.err); return c.steps; };

test("an edit for a folder file opens it, changes its document and saves it back to the file", async () => {
  const L = layout([book("doc-psithyros")]);
  L.LY.assist.edit({ key: "k1", files: [FILE], docs: [], steps: steps([{ op: "text", find: "Αντεξάρτητες", repl: "Ανεξάρτητες" }]) });
  const rep = await wait(L, "k1");
  assert.equal(rep.ok, 1, JSON.stringify(rep));
  assert.equal(rep.n, 1);
  assert.deepEqual(L.opened, [FILE]);
  assert.deepEqual(L.saved, ["doc-psithyros"], "written back to its file");
  assert.equal(L.LY.findDoc("doc-psithyros").stories[0].paras[0].runs.map((r) => r.t).join(""), "Ανεξάρτητες Εκδόσεις Γλαρόλυκοι");
  assert.ok(rep.notes.some((n) => n.indexOf("saved back to its file: Drive/ckDesktop/") === 0), JSON.stringify(rep.notes));
});

test("a folder file that cannot be opened fails with its path and changes nothing", async () => {
  const L = layout([book("doc-psithyros")]);
  L.LY.assist.edit({ key: "k2", files: ["/internal/Drive/x/Άλλο.oroslayout"], docs: [], steps: steps([{ op: "text", find: "Αντεξάρτητες", repl: "Ανεξάρτητες" }]) });
  const rep = await wait(L, "k2");
  assert.equal(rep.failed, 1);
  assert.ok(rep.notes[0].indexOf("Drive/x/Άλλο.oroslayout") > 0);
  assert.deepEqual(L.saved, []);
});

test("an edit of an ordinary document is not written to any file", async () => {
  const d = book("doc-plain");
  delete d.setup.ext.src;
  const L = layout([d]);
  L.LY.assist.edit({ key: "k3", docs: ["doc-plain"], steps: steps([{ op: "text", find: "Αντεξάρτητες", repl: "Ανεξάρτητες" }]) });
  const rep = await wait(L, "k3");
  assert.equal(rep.ok, 1);
  assert.deepEqual(L.saved, []);
});

test("the documents' index keeps the folder file a document came from; app_summary names it", () => {
  const info = OUT.info(book("doc-psithyros"));
  assert.equal(info.src, FILE);
  assert.equal(info.srcm, 500);
  const sum = S.layoutDocs({ docs: [{ id: "doc-psithyros", name: "Ο ψίθυρος - Print σώμα", m: 1000, pages: 2, ly: info }] }, {});
  assert.equal(sum.documents[0].from_file, FILE.replace("/internal/", ""));
});

test("the Assistant finds folder files by name or path and hands them to Layout", () => {
  const a = read("assistant/assistant.js");
  assert.match(a, /function lyfScan\(\)/);
  assert.match(a, /sum\.in_folders = files\.slice\(0, 200\)/, "app_summary layout lists them");
  assert.match(a, /var fr = tg\.ok \? lyfLinked\(n, tg\) : lyfTarget\(n\);/, "edit_in_app: a name Layout's documents do not have is looked for in the folders");
  assert.match(a, /if \(p\.files && p\.files\.length\) rq\.files = p\.files\.slice\(0, 20\);/, "the files go to Layout");
  assert.match(a, /\/internal\/Layout\//, "Layout's own files are not folder files");
  assert.match(a, /coreOf\("OrosBundle", "\.\.\/bundle\.js"\)/, "the Assistant reads .oroslayout bundles, loading bundle.js when it needs it");
  assert.doesNotMatch(read("assistant/index.html"), /bundle\.js/, "not on the Assistant's first open");
  const io = read("layout/io.js");
  assert.match(io, /libFor: libFor, libSave: libSave/);
  assert.match(io, /function srcmOf\(doc\)/, "a file Layout wrote back is not newer than its document");
});
