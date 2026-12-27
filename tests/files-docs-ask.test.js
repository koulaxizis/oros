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
