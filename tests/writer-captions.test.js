// Writer WR-CAP: numbered captions, cross-references and lists of
// figures / tables (writer/writer.js), Word's SEQ / REF fields out
// (writer/docxout.js) and back in (writer/io.js).
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const http = require("http");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const src = read("writer/writer.js");
function block(from, to) {
  const i = src.indexOf(from), j = src.indexOf(to, i);
  if (i < 0 || j < 0) throw new Error("missing block " + from);
  return src.slice(i, j);
}

test("numbers count each kind apart, in document order, with the document's own word", () => {
  const L = new Function(block("const CAP_KINDS", "// A caption's own words") + "return capLabels;")();
  assert.deepEqual(L([
    { id: "a", kind: "fig", word: "Figure" }, { id: "b", kind: "tbl", word: "Πίνακας" },
    { id: "c", kind: "fig", word: "Εικόνα" }, { id: "d", kind: "x", word: "" }, { id: "e", kind: "tbl" }
  ]), { a: "Figure 1", b: "Πίνακας 1", c: "Εικόνα 2", d: "Figure 3", e: "Table 2" });
});

test("wiring: toolbar button, EN and EL strings, renumbered with the footnotes", () => {
  assert.match(read("writer/index.html"), /id="btn-xref"/);
  ["tt.xref", "xr.numFig", "xr.ref", "xr.lof", "xr.lot", "xr.gone", "cap.fig", "img.number"].forEach((k) =>
    assert.equal(src.split("'" + k + "':").length - 1, 2, k));
  assert.match(block("fnCleanupTimer = setTimeout", "}, 300);"), /renumberCaptions\(\)/);
  assert.match(block("function footnotesAfterRender", "}"), /renumberCaptions\(\)/);
  assert.match(read("writer/help.en.txt"), /Captions and cross-references/);
  assert.match(read("writer/help.el.txt"), /Λεζάντες και παραπομπές/);
});

function chromium() {
  try {
    const exe = "/opt/pw-browsers/chromium-1194/chrome-linux/chrome";
    const pw = require("/opt/node22/lib/node_modules/playwright");
    if (fs.existsSync(exe)) return { pw, exe };
    const own = pw.chromium.executablePath();
    return own && fs.existsSync(own) ? { pw, exe: own } : null;
  } catch (e) { return null; }
}
const CH = chromium();

const DOC = '<figure><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAwMDAwMDAAAD//wMAD/sB/1Y3o3EAAAAASUVORK5CYII=" alt="">' +
  '<figcaption><span class="cap-num" data-cap="fig" data-word="Εικόνα" id="cap-abc123" contenteditable="false">Εικόνα 1</span>. Ο χάρτης</figcaption></figure>' +
  '<p>Δες την <a class="xref" href="#cap-abc123" contenteditable="false">Εικόνα 1</a> και τον <a class="xref" href="#cap-t1" contenteditable="false">Πίνακας 1</a>.</p>' +
  '<table><caption><span class="cap-num" data-cap="tbl" data-word="Πίνακας" id="cap-t1" contenteditable="false">Πίνακας 1</span>. Τιμές</caption><tr><td>a</td></tr></table>';

test("Chromium: .docx out has SEQ fields in bookmarks and REF fields, and comes back as captions and references", { skip: CH ? false : "Playwright / Chromium not installed", timeout: 90000 }, async () => {
  const srv = http.createServer((req, rsp) => {
    const p = decodeURIComponent(req.url.split("?")[0]);
    if (p === "/blank.html") { rsp.writeHead(200, { "Content-Type": "text/html" }); return rsp.end("<!doctype html><meta charset=utf-8><title>t</title>"); }
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
    rsp.writeHead(200, { "Content-Type": "application/javascript" });
    fs.createReadStream(f).pipe(rsp);
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + srv.address().port + "/";
  const browser = await CH.pw.chromium.launch({ executablePath: CH.exe, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + "blank.html");
    for (const d of ["bundle.js", "atelier/zip.js", "writer/track.js", "writer/io.js", "writer/docxout.js"]) await page.addScriptTag({ url: base + d });
    const r = await page.evaluate(async (html) => {
      const box = document.createElement("div");
      box.innerHTML = html;
      const files = await WriterDocxOut.build(box, { title: "T", page: { w: 210, h: 297 }, margins: { top: 20, right: 20, bottom: 20, left: 20 } });
      const docXml = new TextDecoder().decode(files.find((f) => f.name === "word/document.xml").data);
      const res = await WriterIO.parseZipBuf(AtelierZip.write(files).buffer, "docx");
      // the complex form Word itself writes
      const cx = '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        '<w:p><w:bookmarkStart w:id="0" w:name="_Ref9988"/><w:r><w:t xml:space="preserve">Figure </w:t></w:r>' +
        '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> SEQ Figure \\* ARABIC </w:instrText></w:r>' +
        '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>4</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>' +
        '<w:bookmarkEnd w:id="0"/><w:r><w:t xml:space="preserve">: a bridge</w:t></w:r></w:p>' +
        '<w:p><w:r><w:t xml:space="preserve">See </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
        '<w:r><w:instrText xml:space="preserve"> REF _Ref9988 \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
        '<w:r><w:t>Figure 4</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t xml:space="preserve"> and page </w:t></w:r>' +
        '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>7</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>' +
        '</w:body></w:document>';
      const back2 = await WriterIO.parseZipBuf(AtelierZip.write([{ name: "word/document.xml", data: new TextEncoder().encode(cx) },
        { name: "[Content_Types].xml", data: new TextEncoder().encode('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>') }]).buffer, "docx");
      return { docXml, html: WriterIO.prepareImport(res).html, html2: WriterIO.prepareImport(back2).html };
    }, DOC);
    assert.deepEqual(errors, []);
    assert.match(r.docXml, /<w:bookmarkStart w:id="1" w:name="_Ref_abc123"\/><w:r><w:t xml:space="preserve">Εικόνα <\/w:t><\/w:r><w:fldSimple w:instr=" SEQ Figure \\\* ARABIC "><w:r><w:t xml:space="preserve">1<\/w:t><\/w:r><\/w:fldSimple><w:bookmarkEnd w:id="1"\/>/);
    assert.match(r.docXml, /<w:fldSimple w:instr=" REF _Ref_abc123 \\h "><w:r><w:t xml:space="preserve">Εικόνα 1<\/w:t><\/w:r><\/w:fldSimple>/);
    assert.match(r.docXml, /w:instr=" SEQ Table /);
    assert.ok(r.docXml.indexOf("Τιμές") < r.docXml.indexOf("<w:tbl>"), "a table's caption goes above it");
    assert.match(r.html, /<span class="cap-num" data-cap="fig" data-word="Εικόνα" id="cap-abc123" contenteditable="false">Εικόνα 1<\/span>\. Ο χάρτης/);
    assert.match(r.html, /<a class="xref" href="#cap-abc123" contenteditable="false">Εικόνα 1<\/a>/);
    assert.match(r.html, /<span class="cap-num" data-cap="tbl" data-word="Πίνακας" id="cap-t1"/);
    assert.match(r.html2, /<span class="cap-num" data-cap="fig" data-word="Figure" id="cap-ref9988" contenteditable="false">Figure 4<\/span>: a bridge/);
    assert.match(r.html2, /See <a class="xref" href="#cap-ref9988" contenteditable="false">Figure 4<\/a> and page 7/);
  } finally {
    await browser.close();
    srv.close();
  }
});
