// Files: "Save the AI chats as text files" (files/aiarchive.js, AI-DATA,
// plan «orOS offline and without AI» Χ2). The data export of Claude
// (conversations, projects with instructions and documents, memory),
// ChatGPT (conversations) and Gemini (Google Takeout My Activity)
// becomes plain Markdown files: safe names, nothing run, HTML as text,
// the same path never twice. Also the Files wiring (menu, strings EN +
// EL, lazy scripts, shown with «No AI»).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const A = require(path.join(ROOT, "files/aiarchive.js"));
const I = require(path.join(ROOT, "assistant/import.js"));
const Z = require(path.join(ROOT, "atelier/zip.js"));

function srcOf(map) {
  return { names: Object.keys(map), text: (n) => Promise.resolve(map[n]) };
}
function zipSrc(entries) {
  const z = Z.open(Z.write(entries));
  return { names: z.names.slice(), text: (n, max) => z.text(n, max) };
}
const byRel = (res) => Object.fromEntries(res.files.map((f) => [f.rel, f.text]));

const claudeConvs = [
  { uuid: "c1", name: "Συνταγή", created_at: "2025-03-01T10:00:00Z", updated_at: "2025-03-02T09:30:00Z",
    chat_messages: [
      { sender: "human", text: "Πώς φτιάχνω φακές;", created_at: "2025-03-01T10:00:00Z" },
      { sender: "assistant", text: "Με **υπομονή**. <script>alert(1)</script>", created_at: "2025-03-01T10:00:05Z" }
    ] },
  { uuid: "c2", name: "../../etc/passwd", created_at: "2024-01-05T08:00:00Z",
    chat_messages: [{ sender: "human", text: "hi", created_at: "2024-01-05T08:00:00Z" }] },
  { uuid: "c3", name: "Συνταγή", created_at: "2025-03-01T11:00:00Z",
    chat_messages: [{ sender: "human", text: "again", created_at: "2025-03-01T11:00:00Z" }] }
];
const projects = [
  { uuid: "p1", name: "Βιβλίο: Βυθός", description: "Το νέο βιβλίο", prompt_template: "Γράφε στα ελληνικά.",
    created_at: "2025-02-01T00:00:00Z",
    docs: [{ filename: "outline.md", content: "# Outline" }, { filename: "notes", content: "plain notes" },
      { filename: "outline.md", content: "second" }] },
  { uuid: "p2", name: "", docs: [] }
];
const memories = [{ conversations_memory: "Ο Chris γράφει βιβλία.", project_memories: { p1: "Ο Βυθός έχει 12 κεφάλαια.", zz: "" } }];

test("Claude export: conversations, projects, memory, kept Markdown", async () => {
  const res = await A.build(zipSrc([
    { name: "conversations.json", data: JSON.stringify(claudeConvs) },
    { name: "projects.json", data: JSON.stringify(projects) },
    { name: "memories.json", data: JSON.stringify(memories) },
    { name: "users.json", data: "[]" },
    { name: "memory/work.md", data: "# Work\n- orOS" }
  ]), I, { you: "Εσύ" });
  assert.equal(res.source, "claude");
  const f = byRel(res);
  const rels = Object.keys(f);
  assert.ok(rels.includes("Conversations/2025-03-01 Συνταγή.md"), rels.join("\n"));
  assert.ok(rels.includes("Conversations/2025-03-01 Συνταγή (2).md"), "same name twice gets (2)");
  const c = f["Conversations/2025-03-01 Συνταγή.md"];
  assert.match(c, /^# Συνταγή\n\nClaude · 2025-03-01 – 2025-03-02\n/);
  assert.match(c, /## Εσύ\n\nΠώς φτιάχνω φακές;/);
  assert.match(c, /## Claude\n\nΜε \*\*υπομονή\*\*/);
  // no path parts out of the folder
  rels.forEach((r) => assert.ok(!r.split("/").some((p) => p === ".." || p === "." || p === ""), r));
  assert.ok(rels.some((r) => /^Conversations\/2024-01-05 etc-passwd\.md$/.test(r)), rels.join("\n"));
  // projects
  const readme = f["Projects/Βιβλίο- Βυθός/README.md"];
  assert.ok(readme, rels.join("\n"));
  assert.match(readme, /^# Βιβλίο: Βυθός\n\nClaude · 2025-02-01\n\nΤο νέο βιβλίο\n\n## Instructions\n\nΓράφε στα ελληνικά\./);
  assert.equal(f["Projects/Βιβλίο- Βυθός/outline.md"], "# Outline");
  assert.equal(f["Projects/Βιβλίο- Βυθός/outline (2).md"], "second");
  assert.equal(f["Projects/Βιβλίο- Βυθός/notes.txt"], "plain notes");
  assert.ok(f["Projects/Project/README.md"], "a project without a name");
  // memory: the general one and the project's own, by the project's name
  assert.match(f["Memory/Memory.md"], /Ο Chris γράφει βιβλία\./);
  assert.match(f["Projects/Βιβλίο- Βυθός/Memory.md"], /12 κεφάλαια/);
  assert.equal(f["Files/memory/work.md"], "# Work\n- orOS");
  assert.equal(res.stats.convs, 3);
  assert.equal(res.stats.projects, 2);
  assert.equal(res.stats.docs, 3);
  assert.equal(res.stats.memory, 2);
  assert.equal(res.stats.kept, 1);
});

test("ChatGPT conversations.json on its own", async () => {
  const conv = [{ id: "g1", title: "Hello", create_time: 1700000000, update_time: 1700000100, current_node: "b",
    mapping: {
      a: { id: "a", message: { author: { role: "user" }, content: { content_type: "text", parts: ["question"] }, create_time: 1700000000 }, parent: null, children: ["b"] },
      b: { id: "b", message: { author: { role: "assistant" }, content: { content_type: "text", parts: ["answer"] }, create_time: 1700000100 }, parent: "a", children: [] }
    } }];
  const res = await A.build(srcOf({ "conversations.json": JSON.stringify(conv) }), I);
  assert.equal(res.source, "chatgpt");
  assert.equal(res.files.length, 1);
  assert.equal(res.files[0].rel, "Conversations/2023-11-14 Hello.md");
  assert.match(res.files[0].text, /ChatGPT · 2023-11-14\n\n## You\n\nquestion\n\n## ChatGPT\n\nanswer\n/);
});

test("Gemini Takeout: grouped by month, HTML only as text, other products left out", async () => {
  const act = [
    { header: "Gemini Apps", title: "Prompted Τι είναι το orOS;", time: "2025-05-02T09:00:00.000Z", products: ["Gemini Apps"],
      safeHtmlItem: [{ html: "<p>Ένα <b>λειτουργικό</b> &amp; σύστημα</p><ul><li>τοπικό</li></ul><img src=x onerror=alert(1)><script>evil()</script>" }] },
    { header: "Gemini Apps", title: "Prompted second", time: "2025-05-01T08:00:00.000Z", products: ["Gemini Apps"] },
    { header: "Gemini Apps", title: "Prompted June", time: "2025-06-10T08:00:00.000Z", products: ["Gemini Apps"],
      safeHtmlItem: [{ html: "&#x3b1;&#946; &lt;tag&gt;" }] },
    { header: "Search", title: "Searched for cats", time: "2025-05-03T08:00:00.000Z", products: ["Search"] },
    "junk", null
  ];
  const res = await A.build(zipSrc([
    { name: "Takeout/My Activity/Gemini Apps/MyActivity.json", data: JSON.stringify(act) }
  ]), I);
  assert.equal(res.source, "gemini");
  const f = byRel(res);
  assert.deepEqual(Object.keys(f).sort(), ["Gemini/2025-05.md", "Gemini/2025-06.md"]);
  const may = f["Gemini/2025-05.md"];
  assert.ok(may.indexOf("second") < may.indexOf("orOS"), "in time order");
  assert.match(may, /Ένα λειτουργικό & σύστημα/);
  assert.match(may, /- τοπικό/);
  assert.ok(!/[<>]/.test(may.replace(/\*\*/g, "")), "no markup left: " + may);
  assert.ok(!/evil|onerror/.test(may));
  assert.match(f["Gemini/2025-06.md"], /αβ <tag>/);
  assert.equal(res.stats.gemini, 3);
});

test("odd input: nothing found, bad JSON, caps, safe names", async () => {
  let res = await A.build(srcOf({ "conversations.json": "{not json", "projects.json": "7", "memories.json": "null" }), I);
  assert.equal(res.files.length, 0);
  assert.equal(res.source, "");
  res = await A.build({ names: [] }, I);
  assert.equal(res.files.length, 0);
  res = await A.build(srcOf({ "a.md": "x", "b/": "" }), I);
  assert.deepEqual(res.files.map((f) => f.rel), ["Files/a.md"]);
  // a reader that fails counts for nothing
  res = await A.build({ names: ["conversations.json", "x.txt"], text: () => Promise.reject(new Error("io")) }, I);
  assert.equal(res.files.length, 0);
  // cap
  const many = {};
  for (let i = 0; i < A.MAX_FILES + 5; i++) many["n" + i + ".txt"] = "t";
  res = await A.build(srcOf(many), I);
  assert.equal(res.files.length, A.MAX_FILES);
  assert.equal(res.over, true);
  // names
  assert.equal(A.safeName("  .hidden  "), "hidden");
  assert.equal(A.safeName("a/b\\c:d*e?f\"g<h>i|j"), "a-b-c-d-e-f-g-h-i-j");
  assert.equal(A.safeName("CON"), "untitled");
  assert.equal(A.safeName(""), "untitled");
  assert.equal(A.safeName("x".repeat(200)).length, 80);
  assert.equal(A.htmlText("<style>a{}</style>1<br>2"), "1\n2");
});

test("Files wiring: menu item, EN + EL strings, lazy scripts, not hidden by No AI", () => {
  const src = fs.readFileSync(path.join(ROOT, "files/files.js"), "utf8");
  assert.match(src, /mkItem\(DOCS_SVG, "menu\.aiArchive", function \(\) \{ aiArchive\(p\.path\); \}\)/);
  const item = src.slice(src.indexOf('"menu.aiArchive", function'), src.indexOf('"menu.aiArchive", function') + 10);
  assert.ok(item);
  ["../importkit.js", "../assistant/import.js", "aiarchive.js"].forEach((s) =>
    assert.ok(src.includes('cleanScript("' + s + '"'), s));
  const keys = ["menu.aiArchive", "aia.working", "aia.writing", "aia.done", "aia.none", "aia.over", "aia.folder",
    "aia.untitled", "aia.you", "aia.memory", "aia.instructions"];
  keys.forEach((k) => {
    const n = src.split('"' + k + '":').length - 1;
    assert.equal(n, 2, k + " in EN and EL");
  });
  // the person's own data: the item carries no oros-ai mark and no No AI check
  const at = src.indexOf("// AI-DATA: an AI service's export");
  const block = src.slice(at, at + 300);
  assert.ok(!/oros-ai|data-oros-noai/.test(block), block);
  // nothing is written over: a new folder by uniqueName
  const fn = src.slice(src.indexOf("function aiArchive("), src.indexOf("// ---------- OPEN-ALL V4"));
  assert.match(fn, /uniqueName\(tfmt\("aia\.folder"/);
  assert.ok(!/innerHTML/.test(fn));
  // help
  ["en", "el"].forEach((l) => {
    const h = fs.readFileSync(path.join(ROOT, "files/help." + l + ".txt"), "utf8");
    assert.match(h, l === "en" ? /Save the AI chats as text files/ : /Αποθήκευση των συνομιλιών AI ως αρχεία κειμένου/);
  });
});

// FILES-CTX (found 2026-12-31 while checking the above): Files' menu
// and selection bar call window.OrosConvert.anyformat.extOf, which the
// browser object did not carry, so every right-click on a file threw
// "A.extOf is not a function" and no menu opened. Every name Files
// takes from it must be there.
test("Files' menu: the Converter's browser object has every name Files uses", () => {
  const vm = require("vm");
  const win = { navigator: {}, matchMedia: () => ({ matches: false }), URL, Blob, Promise, console, location: { href: "http://127.0.0.1/files/" } };
  win.window = win;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "converter/anyformat.js"), "utf8"), win);
  const A = win.OrosConvert.anyformat;
  const src = fs.readFileSync(path.join(ROOT, "files/files.js"), "utf8");
  const fn = src.slice(src.indexOf("function anyConvertPaths()"), src.indexOf("function convertAnySelection()"));
  const used = [...new Set([...fn.matchAll(/\bA\.([a-zA-Z]+)/g)].map((m) => m[1]))];
  assert.ok(used.includes("extOf") && used.includes("from"), used.join());
  used.forEach((k) => assert.ok(A[k] !== undefined, "anyformat." + k));
  assert.equal(A.extOf("Report.DOCX"), ".docx");
  assert.ok(A.from.indexOf(A.extOf("a.md")) !== -1);
});
