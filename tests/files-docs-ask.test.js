// DOCS-ASK E2: ask the Archive's documents (files/docs-ask.js) and how
// Files wires it (only documents that may reach an AI go to Claude).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const A = require("../files/docs-ask.js");
const D = require("../files/docs-core.js");
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

test("passages stay inside their page and keep its number", () => {
  const p = A.passages("Πρώτη σελίδα.\fΔεύτερη σελίδα, άρθρο 4.\n\nΆρθρο 5 εδώ.\f\fΤέταρτη.");
  assert.deepEqual(p.map((x) => x.pg), [1, 2, 4]);
  assert.equal(p[1].s, "Δεύτερη σελίδα, άρθρο 4. Άρθρο 5 εδώ.");
  const long = ("Μια πρόταση με λέξεις. ").repeat(200);
  const q = A.passages(long, 300);
  assert.ok(q.length > 10);
  assert.ok(q.every((x) => x.s.length <= 300 && x.pg === 1));
  assert.deepEqual(A.passages(""), []);
  assert.deepEqual(A.passages(null), []);
});

test("terms drop common words and fold accents", () => {
  assert.deepEqual(A.terms("Πότε μπορώ να καταγγείλω το συμβόλαιο του ρεύματος;"), ["καταγγειλω", "συμβολαιο", "ρευματοσ"]);
  assert.deepEqual(A.terms("What is the excess of my car insurance in 2027?"), ["excess", "car", "insurance", "2027"]);
  assert.deepEqual(A.terms("   "), []);
});

test("rank finds the passage and its page, Greek endings included", () => {
  const docs = [
    { id: "d-a", title: "Ασφάλεια αυτοκινήτου", text: "Ασφαλιστήριο 123.\fΗ απαλλαγή είναι 300 ευρώ για κάθε ζημιά.\fΥπογραφές.", ai: true },
    { id: "d-b", title: "Ρεύμα", text: "Σύμβαση προμήθειας.\fΗ καταγγελία της σύμβασης γίνεται δύο μήνες πριν τη λήξη.", ai: true },
    { id: "d-c", title: "Γνωμάτευση", text: "Καμία απαλλαγή εδώ, ιατρικό.", ai: false }
  ];
  const r = A.rank("Ποια είναι η απαλλαγή της ασφάλειας;", docs);
  assert.equal(r[0].id, "d-a");
  assert.equal(r[0].pg, 2);
  assert.ok(r.some((h) => h.id === "d-c" && h.ai === false), "private passages are found on the device too");
  const k = A.rank("Πότε καταγγέλλω τη σύμβαση;", docs);
  assert.equal(k[0].id, "d-b");
  assert.equal(k[0].pg, 2);
  assert.deepEqual(A.rank("", docs), []);
  assert.deepEqual(A.rank("ανύπαρκτη λέξη", docs), []);
  // at most perDoc passages of one document
  const many = [{ id: "d-m", title: "x", text: Array.from({ length: 20 }, (_, i) => "απαλλαγή " + i).join("\f"), ai: true }];
  assert.equal(A.rank("απαλλαγή", many).length, 3);
  assert.equal(A.rank("απαλλαγή", many, { perDoc: 5, n: 4 }).length, 4);
});

test("the request for Claude holds only passages that may leave, numbered with document and page", () => {
  const hits = [
    { id: "d-a", title: "Ασφάλεια [αυτοκινήτου]", pg: 2, s: "Η απαλλαγή είναι 300 ευρώ.", ai: true, score: 9 },
    { id: "d-c", title: "Γνωμάτευση", pg: 1, s: "Μυστικό ιατρικό.", ai: false, score: 8 }
  ];
  const p = A.request("Ποια είναι η απαλλαγή;", hits, "el");
  assert.match(p, /^Απάντησε στην ερώτησή μου μόνο/);
  assert.match(p, /Ερώτηση: Ποια είναι η απαλλαγή;/);
  assert.match(p, /\[1\] Ασφάλεια αυτοκινήτου, σελίδα 2:\nΗ απαλλαγή είναι 300 ευρώ\./);
  assert.doesNotMatch(p, /Μυστικό|Γνωμάτευση/);
  assert.equal(A.request("q", [hits[1]], "el"), null);
  assert.equal(A.request("", hits, "el"), null);
  assert.match(A.request("excess?", hits, "en"), /^Answer my question using only/);
  const ten = Array.from({ length: 14 }, (_, i) => ({ id: "d-" + i, title: "t", pg: 1, s: "s" + i, ai: true }));
  assert.equal((A.request("q", ten, "en").match(/^\[\d+\]/gm) || []).length, A.MAX_PROMPT_HITS);
  assert.deepEqual(A.cites("Είναι 300 ευρώ [1], βλ. και [3] και [1]."), [1, 3]);
});

test("a sensitive document never reaches an AI, like a private one", () => {
  let s = D.norm(null);
  s = D.putDoc(s, { id: "d-plain", p: "/internal/Documents/a.pdf", t: "a", tg: [], ln: [] }, 10);
  s = D.putDoc(s, { id: "d-sens", p: "/internal/Documents/b.pdf", t: "b", tg: [], ln: [], x: { sn: 1 } }, 10);
  s = D.putDoc(s, { id: "d-med", p: "/internal/Documents/c.pdf", t: "c", ty: "ty-medical", tg: [], ln: [] }, 10);
  assert.equal(D.noAi(s, D.getDoc(s, "d-plain")), false);
  assert.equal(D.noAi(s, D.getDoc(s, "d-sens")), true);
  assert.equal(D.noAi(s, D.getDoc(s, "d-med")), true);
  assert.equal(D.isPrivate(s, D.getDoc(s, "d-sens")), false, "sensitive is about AI only; notices still show its title");
});

test("Files wires the ask: Claude gets only documents that may reach an AI, never sent by itself", () => {
  const src = read("files/docs.js");
  assert.match(src, /ai: !CORE\.noAi\(state, d\)/);
  assert.match(src, /A\.request\(/);
  assert.match(src, /orosAiHelper/);
});

// ---------- E3: the Assistant (only with Claude) and the provider ----------
const Dd = require("../files/docs-due.js");
const C = require("../assistant/core.js");

test("E3 provider passages: whole texts, pages, never private or sensitive", async () => {
  delete require.cache[require.resolve("../files/search.js")];
  global.OrosDocsDue = Dd;
  const reads = [];
  global.orosFS = {
    ls: async () => [],
    readText: async (p) => {
      reads.push(p);
      if (p.endsWith("d-a.txt")) return "Intro page one.\fFiller text.\fArticle 9: cancellation notice two months before the end date.";
      return "cancellation notice for the private one";
    }
  };
  const P = require("../files/search.js");
  const raw = { v: 1, types: [], tags: [], corr: [], tombs: {}, docs: [
    { id: "d-a", m: 3, p: "/internal/Documents/a.pdf", t: "Policy", tg: [], ln: [], x: { tx: { at: 1, pg: 3 } } },
    { id: "d-m", m: 2, p: "/internal/Documents/m.pdf", t: "Lab", ty: "ty-medical", tg: [], ln: [], x: { tx: { at: 1 } } },
    { id: "d-s", m: 1, p: "/internal/Documents/s.pdf", t: "Mine", tg: [], ln: [], x: { tx: { at: 1 }, sn: 1 } }
  ] };
  const ctx = { lang: "en", code: "en", readJSON: (k) => (k === Dd.KEY ? raw : null) };
  const hits = await P.passages(ctx, "cancellation notice", {});
  assert.deepStrictEqual(reads, ["/internal/.docs/text/d-a.txt"], "private and sensitive texts are never read");
  assert.strictEqual(hits.length, 1);
  assert.deepStrictEqual([hits[0].id, hits[0].title, hits[0].pg, hits[0].n, hits[0].path], ["d-a", "Policy", 3, 1, "/internal/Documents/a.pdf"]);
  assert.match(hits[0].s, /two months/);
  await P.passages(ctx, "cancellation", {});
  assert.strictEqual(reads.length, 1, "kept until the text changes");
  assert.deepStrictEqual(await P.passages(ctx, "", {}), []);
});

test("E3 doc_passages is offered only with Claude, and answers from it go only to Claude", () => {
  assert.strictEqual(C.claudeProv("anthropic"), true);
  assert.strictEqual(C.claudeProv("groq"), false);
  assert.strictEqual(C.claudeProv("nope"), false);
  const names = (o) => C.toolsFor(o).map((x) => x.name);
  assert.ok(names({ data: true, passages: true }).includes("doc_passages"));
  assert.ok(!names({ data: true }).includes("doc_passages"));
  assert.ok(!names({ passages: true }).includes("doc_passages"));
  const msgs = [
    { r: "user", text: "When is the notice?" },
    { r: "asst", text: "", prov: "anthropic", tools: [{ id: "t1", name: "doc_passages", args: { query: "notice" } }], raw: null },
    { r: "tool", results: [{ id: "t1", name: "doc_passages", content: "{\"passages\":[{\"text\":\"SECRET two months\"}]}" }] },
    { r: "asst", text: "Two months before the end [1, p. 3].", prov: "anthropic" },
    { r: "user", text: "Thanks, and the weather?" }
  ];
  const other = JSON.stringify(C.prepHistory(msgs, "groq"));
  assert.ok(!/two months|SECRET/i.test(other), "another service never sees the passages or the answer from them");
  assert.ok(other.includes(C.DOCS_HELD));
  assert.strictEqual(other.split(C.DOCS_HELD).length - 1, 1, "one note for the turn");
  assert.ok(other.includes("the weather"), "the next turn goes as usual");
  const claude = JSON.stringify(C.prepHistory(msgs, "anthropic"));
  assert.ok(claude.includes("Two months before the end"));
  const res = JSON.parse(C.passagesResult("notice", [{ n: 1, ref: "r1", title: "Policy", pg: 3, s: "Article 9" }], {}));
  assert.deepStrictEqual(res.passages[0], { n: 1, ref: "r1", document: "Policy", page: 3, text: "Article 9" });
  assert.match(JSON.parse(C.passagesResult("x", [], {})).note, /do not guess/);
});

test("E3 wiring: the Assistant checks Claude again, the shell never reads a locked Files, Files opens a page", () => {
  const as = read("assistant/assistant.js"), sh = read("shell.js"), fl = read("files/files.js");
  assert.match(as, /c !== gateConv && !C\.claudeProv\(curProv\(\)\)/);
  assert.match(as, /var dpOn = !builtin && !ro && !lean && C\.claudeProv\(curProv\(\)\)/);
  assert.match(as, /passages: dpOn/);
  assert.match(sh, /window\.orosDocsPassages = function[\s\S]{0,120}appLockSet\("files"\)/);
  assert.match(fl, /openPreview\(p, null, isFinite\(pg\) && pg > 1 \? \{ page: Math\.floor\(pg\) \} : undefined\)/);
});
