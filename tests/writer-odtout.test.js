// ODT-OUT (image tools study proposal 8, Chris 2026-12-21): Writer saves
// OpenDocument text (writer/odtout.js), and the OCR text view opens a
// new Writer document. The real export was opened in LibreOffice by hand.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const O = require(path.join(ROOT, "writer/odtout.js"));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

// a small element tree, as the export clone gives it
function E(name, attrs, kids, style) {
  const n = { nodeType: 1, nodeName: name.toUpperCase(), childNodes: kids || [], style: style || {}, classList: { contains: (c) => ((attrs || {}).class || "").split(" ").includes(c) },
    getAttribute: (k) => (attrs && k in attrs ? attrs[k] : null) };
  n.textContent = (kids || []).map((k) => k.textContent).join("");
  return n;
}
function T(s) { return { nodeType: 3, nodeValue: s, textContent: s }; }
const dec = new TextDecoder();

test("ODT-OUT: the parts of an .odt, mimetype first, every text escaped", async () => {
  const root = E("div", {}, [
    E("h2", {}, [T("Τίτλος & <b>")]),
    E("p", {}, [T("a  b\t"), E("strong", {}, [T("bold")]), E("a", { href: "https://example.org/?a=1&b=2" }, [T("link")]), E("a", { href: "javascript:alert(1)" }, [T("no")]),
      E("sup", { class: "fn-ref", "data-fn": "f1" }, [T("1")])], { textAlign: "center" }),
    E("div", { class: "page-break-marker" }, []),
    E("ol", { start: "3" }, [E("li", {}, [T("three"), E("ul", {}, [E("li", {}, [T("inner")])])])]),
    E("table", {}, [E("tr", {}, [E("th", {}, [T("A")]), E("th", {}, [T("B")])]), E("tr", {}, [E("td", {}, [T("1")])])]),
    E("pre", {}, [T("x\ny")]),
    E("hr", {}, [])
  ]);
  const files = await O.build(root, { title: "Δ <x>", author: "Me", lang: "el", page: { w: 148, h: 210 }, margins: { top: 20, right: 15, bottom: 20, left: 15 }, footnotes: [{ id: "f1", text: "Note & more" }] });
  assert.deepEqual(files.map((f) => f.name), ["mimetype", "META-INF/manifest.xml", "content.xml", "styles.xml", "meta.xml"]);
  assert.equal(dec.decode(files[0].data), "application/vnd.oasis.opendocument.text");
  const c = dec.decode(files[2].data), st = dec.decode(files[3].data), meta = dec.decode(files[4].data);
  assert.ok(c.includes('<text:h text:style-name="Heading_20_2" text:outline-level="2">Τίτλος &amp; &lt;b&gt;</text:h>'));
  assert.ok(c.includes("a <text:s text:c=\"1\"/>b<text:tab/>"));
  assert.ok(c.includes('xlink:href="https://example.org/?a=1&amp;b=2"'));
  assert.ok(!c.includes("javascript:"), "only http(s) and mailto links");
  assert.ok(c.includes('<text:note text:id="ftn1" text:note-class="footnote"><text:note-citation>1</text:note-citation>') && c.includes("Note &amp; more"));
  assert.ok(/<style:style style:name="P\d+" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:text-align="center"\/>/.test(c));
  assert.ok(/fo:break-before="page"/.test(c), "the page break");
  assert.ok(c.includes('<text:list text:style-name="LN"><text:list-item text:start-value="3">') && c.includes('<text:list text:style-name="LB">'));
  assert.ok(c.includes('<table:table-column table:number-columns-repeated="2"/>') && (c.match(/<table:table-cell /g) || []).length === 4);
  assert.ok(c.includes('<text:p text:style-name="Preformatted_20_Text">x</text:p><text:p text:style-name="Preformatted_20_Text">y</text:p>'));
  assert.ok(st.includes('fo:page-width="148mm"') && st.includes('fo:margin-left="15mm"') && st.includes('fo:language="el"'));
  assert.ok(meta.includes("<dc:title>Δ &lt;x&gt;</dc:title>"));
  // every tag opened is closed (a quick well-formedness check)
  [c, st, meta].forEach((x) => {
    const stack = [];
    x.replace(/<\?[^>]*\?>/g, "").replace(/<(\/?)([a-zA-Z:]+)[^>]*?(\/?)>/g, (m, close, name, self) => {
      if (self) return m;
      if (close) assert.equal(stack.pop(), name); else stack.push(name);
      return m;
    });
    assert.equal(stack.length, 0);
  });
});

test("ODT-OUT: pictures come in sized, a picture that cannot be read says so", async () => {
  const root = E("div", {}, [E("p", {}, [E("img", { src: "data:x", alt: "a <cat>", width: "192", height: "96" }, [])]), E("img", { src: "bad" }, [])]);
  const files = await O.build(root, { imageOf: (src) => Promise.resolve(src === "bad" ? null : { bytes: new Uint8Array([1, 2]), ext: "png", w: 10, h: 10 }) });
  assert.ok(files.some((f) => f.name === "Pictures/p1.png"));
  const c = dec.decode(files.find((f) => f.name === "content.xml").data), man = dec.decode(files[1].data);
  assert.ok(c.includes('svg:width="5.080cm" svg:height="2.540cm"') && c.includes("<svg:desc>a &lt;cat&gt;</svg:desc>") && c.includes("[image]"));
  assert.ok(man.includes('manifest:full-path="Pictures/p1.png" manifest:media-type="image/png"'));
});

test("ODT-OUT + OCR-WRITER: wired in Writer (dialog, Assistant export) and the OCR text view", () => {
  const w = read("writer/writer.js");
  assert.ok(w.includes("{ ext: 'odt',     name: 'io.odt.name'") && w.includes("fmt === 'odt' ? ioExportOdt(d)"));
  assert.ok(w.includes("s.src = 'odtout.js'"));
  assert.equal(w.split("'io.odt.name'").length, 4, "EN, EL and the row");
  assert.ok(read("i18n/de/writer.js").includes('"io.odt.name"'));
  assert.ok(read("writer/commands.js").includes('v: ["pdf", "docx", "odt", "md", "html", "txt"]'));
  const ui = read("ocrkit-ui.js");
  assert.ok(ui.includes('P.__orosOpenAt("writer", { newDoc: {'));
  assert.equal((ui.match(/ writer: "/g) || []).length, 3, "EN, EL, DE");
});
