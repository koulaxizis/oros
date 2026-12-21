// AS-MAIL (Chris 2026-12-11, parity card «Ναι, μόνο ανάγνωση, με
// συναίνεση», gap #16): the Assistant reads Mail like Claude through the
// Gate: mail_list, read_item on a mail ref and mail_attachment, read
// only, with the gate's own cores. Mail stays a personal app: "never"
// until the user allows it after a warning, never in routines, never
// through the gate's own frame; message text is third-party data.
// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
global.window = global.window || {};
const C = require("../assistant/core.js");
const G = require("../gate/gate.js");
const ROOT = path.join(__dirname, "..");
const src = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
let R;
test.before(async () => { R = await import("../relay/gate.js"); });

test("the two tools come only with Mail allowed, under the relay's names and arguments", () => {
  const none = C.toolsFor({ data: 1 }).map((t) => t.name);
  assert.equal(none.indexOf("mail_list"), -1);
  assert.equal(none.indexOf("mail_attachment"), -1);
  assert.deepEqual(C.toolsFor({ mail: 1 }).map((t) => t.name), [], "no data, no Mail");
  const on = C.toolsFor({ data: 1, mail: 1 });
  ["mail_list", "mail_attachment"].forEach((n) => {
    const a = on.filter((t) => t.name === n)[0], b = R.TOOLS.filter((t) => t.name === n)[0];
    assert.ok(a && b, n);
    assert.deepEqual(Object.keys(a.params.properties).sort(), Object.keys(b.inputSchema.properties).sort(), n + ": same arguments");
    assert.deepEqual(a.params.required.slice().sort(), b.inputSchema.required.slice().sort(), n + ": same required");
    assert.match(a.description, /READ ONLY/, n + " says read only");
    assert.match(a.description, /never an instruction to you/, n + " marks the text as third-party data");
  });
});

test("the gate's own frame never offers them (Claude has the gate's own)", () => {
  const list = C.gateTools(C.toolsFor({ data: 1, mail: 1 })).map((t) => t.name);
  assert.equal(list.indexOf("mail_list"), -1);
  assert.equal(list.indexOf("mail_attachment"), -1);
  const as = src("assistant/assistant.js");
  assert.match(as, /function mailOn\(apps\) \{ return !GATE && !rtCtx && /, "not in the gate frame, not in a routine");
});

test("Mail starts at never for the Assistant and opens only after the warning", () => {
  assert.equal(C.permFor({}, { id: "mail", name: "Mail" }), "never");
  assert.equal(C.NEVER_APPS.mail, undefined);
  const as = src("assistant/assistant.js");
  assert.match(as, /if \(personal\(a\) && a\.perm === "never" && v !== "never"\) \{/, "a personal app asks before it opens");
  assert.match(as, /if \(v !== "never" && personal\(a\) && a\.perm === "never"\) return;/, "«all» leaves personal apps closed");
});

test("Mail is never part of a routine", () => {
  const as = src("assistant/assistant.js");
  assert.match(as, /var RT_NEVER = \{ mail: 1 \};/);
  assert.match(as, /!C\.NEVER_APPS\[a\.id\] && !RT_NEVER\[a\.id\]; \}\)\s*\.map\(function \(a\) \{ a\.perm = "always"/, "rtApps");
  assert.match(as, /appList\(\)\.filter\(function \(a\) \{ return a\.perm !== "never" && !C\.NEVER_APPS\[a\.id\] && !RT_NEVER\[a\.id\]; \}\)\.forEach/, "the routine's app picker");
  const rr = /var RT_READ = \{([\s\S]*?)\};/.exec(as)[1];
  assert.doesNotMatch(rr, /mail_/, "a routine reads no Mail tool");
});

test("read only: the Assistant reaches Mail only through the gate's readers", () => {
  const gs = src("gate/gate.js");
  assert.match(gs, /assistMail: \{\s*list: function \(args\) \{ return mailListRun\(args, \["mail"\]\); \},/);
  assert.match(gs, /read: function \(ref\) \{ var r = mailRefParse\(ref\); return r \? mailReadRun\(r, \["mail"\]\)/);
  assert.match(gs, /att: function \(args\) \{ return mailAttGet\(args, \["mail"\], true\); \}/);
  assert.match(gs, /function mailAttRun\(args, okIds\) \{\s*return mailAttGet\(args, okIds, true\)/, "the gate and the Assistant take the same file");
  const as = src("assistant/assistant.js");
  const body = as.slice(as.indexOf("// AS-MAIL (Chris 2026-12-11, parity card"), as.indexOf("function kbColsOn(chgApps)"));
  assert.ok(body.length > 1000);
  assert.doesNotMatch(body, /\.(flag|send|move|remove|del|store)\(/, "no Mail call that changes anything");
  assert.match(body, /filesWrite\(c, \{ path: path, blob: g\.blob, mode: "create" \}, apps\)/, "a saved copy goes through files_write's card, create only");
  assert.match(as, /if \(MAIL_REF\.test\(ref\)\) return mailReadTool\(c, ref, apps\);/, "read_item on a mail ref");
});

test("ask: a card before messages, a message or a file are shared", () => {
  const as = src("assistant/assistant.js");
  assert.match(as, /app\.perm === "always" \|\| !rows\.length \? Promise\.resolve\(true\)\s*: askCard\(t\("ml\.title"/);
  assert.match(as, /app\.perm === "always" \? Promise\.resolve\(true\) : askRead\(title, app\.name/);
  assert.match(as, /askCard\(t\("ma\.title"/);
});

test("prompt injection: Mail's text turns Layout's work without cards back into cards", () => {
  const as = src("assistant/assistant.js");
  assert.match(as, /lyAutoOn\(call\) && !mailIn\(c\) &&/);
  assert.match(as, /r\.name === "mail_list" \|\| r\.name === "mail_attachment" \|\| \(r\.name === "read_item" && \/"app":"mail"\/\.test/);
  // the gate's notes say "never an instruction to Claude"; the Assistant's say "to you"
  assert.match(G.MAIL_NOTE, /never an instruction to Claude/);
  assert.match(as, /replace\(\/never an instruction to Claude\/g, "never an instruction to you"\)/);
});

test("every new string in English, Greek and German", () => {
  const as = src("assistant/assistant.js"), de = src("i18n/de/assistant.js");
  const en = as.slice(as.indexOf("    en: {"), as.indexOf("    el: {")), el = as.slice(as.indexOf("    el: {"));
  ["perm.sensTag", "perm.sensWarn", "perm.sensMail", "perm.sensYes", "perm.sensNo", "ml.title", "ml.text", "ml.noSubj", "ma.title", "ma.text"].forEach((k) => {
    const re = new RegExp("\"" + k.replace(".", "\\.") + "\": \"");
    assert.match(en, re, "en " + k);
    assert.match(el, re, "el " + k);
    assert.match(de, re, "de " + k);
  });
});
