// ============================================================
// orOS Writer — odtout.js: the OpenDocument text (.odt) writer
// (ODT-OUT, Chris 2026-12-21, image tools study proposal 8)
// Turns the exported clone of a document (a detached element, see
// writer.js ioExportClone) into the parts of an .odt package, so a
// Writer document opens in LibreOffice and every ODF program as it was
// written. Loaded on first use (writer.js ioExportOdt); the tests call
// it in Node with a small element tree.
//   · build(root, o) → Promise<[{ name, data: Uint8Array }]>
//       o = { title, author, lang, page {w, h} mm, margins {top, right,
//             bottom, left} mm, footnotes [{ id, text }],
//             imageOf(src) → Promise<{ bytes, ext, w, h } | null> }
//     The first part is "mimetype", to be stored first and
//     uncompressed (ioZipStore stores every part).
// Kept: headings 1-6, paragraphs with their alignment, bold / italic /
// underline / strike / superscript / subscript, links (http, https,
// mailto only), line breaks, quotes, code, rules, page breaks,
// numbered and bulleted lists (nested), tables, footnotes as real
// ODF notes, pictures (Pictures/*, sized as shown). Nothing from the
// document is ever written as markup: every text goes through esc().
// No scripts, no macros, no external links to files.
// ============================================================
(function (root) {
  "use strict";

  var MIME = "application/vnd.oasis.opendocument.text";
  var NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
    'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" ' +
    'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" ' +
    'xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" ' +
    'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';
  var PX_CM = 2.54 / 96;
  var MAX_IMG_PX = 1600;

  // XML text: the five escapes, and no control characters XML 1.0 refuses
  function esc(s) {
    return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  }
  // runs of spaces and tabs as ODF wants them (text:s, text:tab)
  function textXml(s) {
    return esc(s).replace(/\t/g, "<text:tab/>").replace(/ {2,}/g, function (m) { return " <text:s text:c=\"" + (m.length - 1) + "\"/>"; });
  }
  function mm(v, d) { v = +v; return (isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : d) + "mm"; }
  function kids(n) { return Array.prototype.slice.call(n && n.childNodes || []); }
  function attr(el, k) { return el && el.getAttribute ? el.getAttribute(k) : null; }
  function styleOf(el, k) { var st = el && el.style; return st && st[k] ? String(st[k]) : ""; }
  function linkOk(h) { return typeof h === "string" && /^(https?:\/\/|mailto:)[^\s"<>]+$/i.test(h.trim()) && h.length <= 2000; }

  // ---------- automatic styles, made as they are needed ----------
  function Styles() {
    this.text = {};   // key "b,i,u,s,sup,sub" → name
    this.para = {};   // align → name
    this.n = 0;
  }
  Styles.prototype.textStyle = function (f) {
    var key = [f.b ? "b" : "", f.i ? "i" : "", f.u ? "u" : "", f.s ? "s" : "", f.sup ? "sup" : "", f.sub ? "sub" : "", f.code ? "code" : ""].join(",");
    if (key === ",,,,,,") return "";
    if (!this.text[key]) this.text[key] = "T" + (++this.n);
    return this.text[key];
  };
  Styles.prototype.paraStyle = function (base, align, pageBreak) {
    var a = /^(center|right|justify)$/.test(align) ? align : "";
    if (!a && !pageBreak) return base;
    var key = base + "|" + a + "|" + (pageBreak ? 1 : 0);
    if (!this.para[key]) this.para[key] = { name: "P" + (++this.n), base: base, align: a, br: pageBreak };
    return this.para[key].name;
  };
  Styles.prototype.xml = function () {
    var out = [], self = this;
    Object.keys(this.text).forEach(function (key) {
      var f = key.split(","), p = [];
      if (f[0]) p.push('fo:font-weight="bold" style:font-weight-asian="bold" style:font-weight-complex="bold"');
      if (f[1]) p.push('fo:font-style="italic" style:font-style-asian="italic" style:font-style-complex="italic"');
      if (f[2]) p.push('style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"');
      if (f[3]) p.push('style:text-line-through-style="solid"');
      if (f[4]) p.push('style:text-position="super 58%"');
      if (f[5]) p.push('style:text-position="sub 58%"');
      if (f[6]) p.push('style:font-name="Liberation Mono" fo:font-family="&apos;Liberation Mono&apos;, monospace"');
      out.push('<style:style style:name="' + self.text[key] + '" style:family="text"><style:text-properties ' + p.join(" ") + '/></style:style>');
    });
    Object.keys(this.para).forEach(function (key) {
      var s = self.para[key], p = [];
      if (s.align) p.push('fo:text-align="' + (s.align === "center" ? "center" : s.align === "right" ? "end" : "justify") + '"');
      if (s.br) p.push('fo:break-before="page"');
      out.push('<style:style style:name="' + s.name + '" style:family="paragraph" style:parent-style-name="' + s.base + '"><style:paragraph-properties ' + p.join(" ") + '/></style:style>');
    });
    out.push('<text:list-style style:name="LB">' + [1, 2, 3, 4, 5, 6].map(function (l) {
      return '<text:list-level-style-bullet text:level="' + l + '" text:bullet-char="' + (l % 2 ? "\u2022" : "\u25e6") + '"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment">' +
        '<style:list-level-label-alignment text:label-followed-by="listtab" fo:text-indent="-6mm" fo:margin-left="' + (l * 6 + 2) + 'mm"/></style:list-level-properties></text:list-level-style-bullet>';
    }).join("") + '</text:list-style>');
    out.push('<text:list-style style:name="LN">' + [1, 2, 3, 4, 5, 6].map(function (l) {
      return '<text:list-level-style-number text:level="' + l + '" style:num-suffix="." style:num-format="' + (l % 3 === 2 ? "a" : l % 3 === 0 ? "i" : "1") + '"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment">' +
        '<style:list-level-label-alignment text:label-followed-by="listtab" fo:text-indent="-6mm" fo:margin-left="' + (l * 6 + 2) + 'mm"/></style:list-level-properties></text:list-level-style-number>';
    }).join("") + '</text:list-style>');
    out.push('<style:style style:name="Tbl" style:family="table"><style:table-properties style:width="100%" table:align="margins"/></style:style>');
    out.push('<style:style style:name="TC" style:family="table-cell"><style:table-cell-properties fo:padding="1.2mm" fo:border="0.5pt solid #808080"/></style:style>');
    out.push('<style:style style:name="Fr" style:family="graphic"><style:graphic-properties style:wrap="none" style:vertical-pos="top" style:horizontal-pos="center" style:horizontal-rel="paragraph"/></style:style>');
    return out.join("");
  };

  // ---------- the document ----------
  function build(rootEl, o) {
    o = o || {};
    var S = new Styles(), pics = [], waits = [], notes = 0;
    var fnText = {};
    (Array.isArray(o.footnotes) ? o.footnotes : []).forEach(function (f) { if (f && typeof f.id === "string") fnText[f.id] = String(f.text || ""); });

    function inline(node, f, out) {
      kids(node).forEach(function (ch) {
        if (ch.nodeType === 3) {
          var st = S.textStyle(f), tx = textXml(ch.nodeValue || "");
          if (!tx) return;
          out.push(st ? '<text:span text:style-name="' + st + '">' + tx + "</text:span>" : tx);
          return;
        }
        if (ch.nodeType !== 1) return;
        var n = String(ch.nodeName).toUpperCase(), g = Object.assign({}, f);
        if (n === "BR") { out.push("<text:line-break/>"); return; }
        if (n === "IMG") { out.push(picture(ch)); return; }
        if (n === "SUP" && ch.classList && ch.classList.contains("fn-ref")) {
          var id = attr(ch, "data-fn"), body = id && fnText[id] != null ? fnText[id] : "";
          notes++;
          out.push('<text:note text:id="ftn' + notes + '" text:note-class="footnote"><text:note-citation>' + notes + "</text:note-citation><text:note-body>" +
            '<text:p text:style-name="Footnote">' + textXml(body) + "</text:p></text:note-body></text:note>");
          return;
        }
        if (n === "B" || n === "STRONG") g.b = 1;
        else if (n === "I" || n === "EM") g.i = 1;
        else if (n === "U" || n === "INS") g.u = 1;
        else if (n === "S" || n === "STRIKE" || n === "DEL") g.s = 1;
        else if (n === "SUP") g.sup = 1;
        else if (n === "SUB") g.sub = 1;
        else if (n === "CODE" || n === "KBD") g.code = 1;
        if (/bold|[6-9]00/.test(styleOf(ch, "fontWeight"))) g.b = 1;
        if (styleOf(ch, "fontStyle") === "italic") g.i = 1;
        if (/underline/.test(styleOf(ch, "textDecoration"))) g.u = 1;
        if (/line-through/.test(styleOf(ch, "textDecoration"))) g.s = 1;
        if (n === "A" && linkOk(attr(ch, "href"))) {
          var sub = [];
          inline(ch, g, sub);
          out.push('<text:a xlink:type="simple" xlink:href="' + esc(attr(ch, "href").trim()) + '">' + sub.join("") + "</text:a>");
          return;
        }
        inline(ch, g, out);
      });
      return out;
    }
    function picture(img) {
      if (typeof o.imageOf !== "function") return "";
      var k = pics.length + 1, slot = { k: k, xml: "" };
      pics.push(slot);
      waits.push(Promise.resolve(o.imageOf(attr(img, "src"))).then(function (r) {
        if (!r || !r.bytes || !/^(png|jpe?g|gif|webp)$/i.test(r.ext || "")) { slot.xml = "[image]"; return; }
        var w = +attr(img, "width") || r.w || 400, h = +attr(img, "height") || r.h || 300;
        if (w > MAX_IMG_PX) { h = h * MAX_IMG_PX / w; w = MAX_IMG_PX; }
        var maxW = ((o.page && o.page.w || 210) - (o.margins && (o.margins.left || 0) + (o.margins.right || 0) || 50)) / 10 / PX_CM;
        if (w > maxW) { h = h * maxW / w; w = maxW; }
        slot.name = "Pictures/p" + k + "." + r.ext.toLowerCase().replace("jpeg", "jpg");
        slot.bytes = r.bytes;
        slot.mime = "image/" + (r.ext.toLowerCase() === "jpg" ? "jpeg" : r.ext.toLowerCase());
        slot.xml = '<draw:frame draw:style-name="Fr" draw:name="Picture ' + k + '" text:anchor-type="as-char" svg:width="' + (w * PX_CM).toFixed(3) + 'cm" svg:height="' + (h * PX_CM).toFixed(3) + 'cm">' +
          '<draw:image xlink:href="' + slot.name + '" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>' +
          (attr(img, "alt") ? "<svg:desc>" + esc(attr(img, "alt")) + "</svg:desc>" : "") + "</draw:frame>";
      }, function () { slot.xml = "[image]"; }));
      return "\u0000PIC" + k + "\u0000";
    }
    function para(el, base, out, brk) {
      var st = S.paraStyle(base, styleOf(el, "textAlign") || attr(el, "align") || "", brk);
      out.push('<text:p text:style-name="' + st + '">' + inline(el, {}, []).join("") + "</text:p>");
    }
    function list(el, out, level) {
      var num = String(el.nodeName).toUpperCase() === "OL";
      var start = parseInt(attr(el, "start"), 10);
      out.push('<text:list text:style-name="' + (num ? "LN" : "LB") + '">');
      var first = true;
      kids(el).forEach(function (li) {
        if (li.nodeType !== 1 || String(li.nodeName).toUpperCase() !== "LI") return;
        out.push(num && first && isFinite(start) && start > 1 ? '<text:list-item text:start-value="' + start + '">' : "<text:list-item>");
        first = false;
        // the item's own text, then any list nested in it
        var own = { nodeType: 1, nodeName: "P", childNodes: kids(li).filter(function (c) { return !(c.nodeType === 1 && /^(UL|OL)$/i.test(c.nodeName)); }), getAttribute: function () { return null; } };
        para(own, "List_20_Paragraph", out);
        kids(li).forEach(function (c) { if (c.nodeType === 1 && /^(UL|OL)$/i.test(c.nodeName) && level < 6) list(c, out, level + 1); });
        out.push("</text:list-item>");
      });
      out.push("</text:list>");
    }
    function table(el, out) {
      var rows = [];
      (function find(n) { kids(n).forEach(function (c) { if (c.nodeType !== 1) return; var nn = String(c.nodeName).toUpperCase(); if (nn === "TR") rows.push(c); else if (/^(THEAD|TBODY|TFOOT)$/.test(nn)) find(c); }); })(el);
      var cols = 1;
      rows.forEach(function (r) { var c = kids(r).filter(function (x) { return x.nodeType === 1 && /^(TD|TH)$/i.test(x.nodeName); }).length; if (c > cols) cols = c; });
      cols = Math.min(cols, 64);
      out.push('<table:table table:style-name="Tbl"><table:table-column table:number-columns-repeated="' + cols + '"/>');
      rows.slice(0, 2000).forEach(function (r) {
        out.push("<table:table-row>");
        var cells = kids(r).filter(function (x) { return x.nodeType === 1 && /^(TD|TH)$/i.test(x.nodeName); }).slice(0, cols);
        cells.forEach(function (c) {
          out.push('<table:table-cell table:style-name="TC" office:value-type="string">');
          var head = /^TH$/i.test(c.nodeName);
          out.push('<text:p text:style-name="' + (head ? "Table_20_Heading" : "Table_20_Contents") + '">' + inline(c, head ? { b: 1 } : {}, []).join("") + "</text:p>");
          out.push("</table:table-cell>");
        });
        for (var i = cells.length; i < cols; i++) out.push('<table:table-cell table:style-name="TC"><text:p/></table:table-cell>');
        out.push("</table:table-row>");
      });
      out.push("</table:table>");
    }
    function blocks(node, out) {
      var brk = false;
      kids(node).forEach(function (ch) {
        if (ch.nodeType === 3) { if (/\S/.test(ch.nodeValue || "")) out.push('<text:p text:style-name="Standard">' + textXml(ch.nodeValue) + "</text:p>"); return; }
        if (ch.nodeType !== 1) return;
        var n = String(ch.nodeName).toUpperCase();
        if (ch.classList && ch.classList.contains("page-break-marker")) { brk = true; return; }
        var m = /^H([1-6])$/.exec(n);
        // a page break before a list, table, quote, code or rule: an empty paragraph carries it
        if (brk && !m && n !== "P" && n !== "DIV") { out.push('<text:p text:style-name="' + S.paraStyle("Standard", "", true) + '"/>'); brk = false; }
        if (m) {
          var st = S.paraStyle("Heading_20_" + m[1], styleOf(ch, "textAlign"), brk);
          out.push('<text:h text:style-name="' + st + '" text:outline-level="' + m[1] + '">' + inline(ch, {}, []).join("") + "</text:h>");
        } else if (n === "P" || n === "DIV" && !kids(ch).some(function (c) { return c.nodeType === 1 && /^(P|DIV|H[1-6]|UL|OL|TABLE|BLOCKQUOTE|PRE)$/i.test(c.nodeName); })) para(ch, "Standard", out, brk);
        else if (n === "BLOCKQUOTE") {
          var inner = [];
          blocks(ch, inner);
          out.push(inner.join("").replace(/text:style-name="Standard"/g, 'text:style-name="Quotations"') || '<text:p text:style-name="Quotations"/>');
        } else if (n === "PRE") {
          String(ch.textContent || "").split("\n").forEach(function (line) { out.push('<text:p text:style-name="Preformatted_20_Text">' + textXml(line) + "</text:p>"); });
        } else if (n === "UL" || n === "OL") list(ch, out, 1);
        else if (n === "TABLE") table(ch, out);
        else if (n === "HR") out.push('<text:p text:style-name="Horizontal_20_Line"/>');
        else if (n === "IMG") out.push('<text:p text:style-name="' + S.paraStyle("Standard", "center", brk) + '">' + picture(ch) + "</text:p>");
        else if (n === "DIV" || n === "SECTION" || n === "ARTICLE") { blocks(ch, out); return; }
        else para(ch, "Standard", out, brk);
        brk = false;
      });
      if (brk) out.push('<text:p text:style-name="' + S.paraStyle("Standard", "", true) + '"/>');
      return out;
    }

    var body = blocks(rootEl, []).join("");
    return Promise.all(waits).then(function () {
      body = body.replace(/\u0000PIC(\d+)\u0000/g, function (m, k) { var p = pics[+k - 1]; return p ? p.xml : ""; });
      var page = o.page || { w: 210, h: 297 }, mg = o.margins || {};
      var lang = /^[a-z]{2}$/.test(String(o.lang || "")) ? o.lang : "";
      var content = '<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ' + NS + ' office:version="1.3"><office:font-face-decls/>' +
        "<office:automatic-styles>" + S.xml() + "</office:automatic-styles><office:body><office:text>" + (body || '<text:p text:style-name="Standard"/>') +
        "</office:text></office:body></office:document-content>";
      function pstyle(name, disp, parent, props, tprops) {
        return '<style:style style:name="' + name + '" style:display-name="' + disp + '" style:family="paragraph"' + (parent ? ' style:parent-style-name="' + parent + '"' : "") + ">" +
          (props ? "<style:paragraph-properties " + props + "/>" : "") + (tprops ? "<style:text-properties " + tprops + "/>" : "") + "</style:style>";
      }
      var heads = [1, 2, 3, 4, 5, 6].map(function (l) {
        return pstyle("Heading_20_" + l, "Heading " + l, "Heading", 'fo:margin-top="' + (l < 3 ? 6 : 4) + 'mm" fo:margin-bottom="2mm" fo:keep-with-next="always"',
          'fo:font-size="' + [20, 16, 14, 12, 11, 10][l - 1] + 'pt" fo:font-weight="bold" style:font-weight-asian="bold" style:font-weight-complex="bold"') ;
      }).join("");
      var styles = '<?xml version="1.0" encoding="UTF-8"?>\n<office:document-styles ' + NS + ' office:version="1.3"><office:styles>' +
        '<style:default-style style:family="paragraph"><style:paragraph-properties fo:line-height="115%"/><style:text-properties fo:font-size="11pt"' + (lang ? ' fo:language="' + lang + '"' : "") + "/></style:default-style>" +
        pstyle("Standard", "Standard", "", 'fo:margin-bottom="2mm"', "") +
        pstyle("Heading", "Heading", "Standard", "", "") + heads +
        pstyle("Quotations", "Quotations", "Standard", 'fo:margin-left="10mm" fo:margin-right="10mm"', 'fo:font-style="italic"') +
        pstyle("Preformatted_20_Text", "Preformatted Text", "Standard", 'fo:margin-bottom="0mm"', 'style:font-name="Liberation Mono" fo:font-family="&apos;Liberation Mono&apos;, monospace" fo:font-size="10pt"') +
        pstyle("List_20_Paragraph", "List Paragraph", "Standard", 'fo:margin-bottom="1mm"', "") +
        pstyle("Table_20_Contents", "Table Contents", "Standard", 'fo:margin-bottom="0mm"', "") +
        pstyle("Table_20_Heading", "Table Heading", "Table_20_Contents", "", 'fo:font-weight="bold"') +
        pstyle("Footnote", "Footnote", "Standard", "", 'fo:font-size="9pt"') +
        pstyle("Horizontal_20_Line", "Horizontal Line", "Standard", 'fo:border-bottom="0.5pt solid #808080" fo:padding="0mm" fo:margin-bottom="3mm"', 'fo:font-size="4pt"') +
        "</office:styles><office:automatic-styles>" +
        '<style:page-layout style:name="PL"><style:page-layout-properties fo:page-width="' + mm(page.w, 210) + '" fo:page-height="' + mm(page.h, 297) +
        '" fo:margin-top="' + mm(mg.top, 25) + '" fo:margin-right="' + mm(mg.right, 25) + '" fo:margin-bottom="' + mm(mg.bottom, 25) + '" fo:margin-left="' + mm(mg.left, 25) + '"/></style:page-layout>' +
        '</office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="PL"/></office:master-styles></office:document-styles>';
      var meta = '<?xml version="1.0" encoding="UTF-8"?>\n<office:document-meta ' + NS + ' office:version="1.3"><office:meta><meta:generator>orOS Writer</meta:generator>' +
        (o.title ? "<dc:title>" + esc(o.title) + "</dc:title>" : "") + (o.author ? "<meta:initial-creator>" + esc(o.author) + "</meta:initial-creator><dc:creator>" + esc(o.author) + "</dc:creator>" : "") +
        (lang ? "<dc:language>" + lang + "</dc:language>" : "") + "</office:meta></office:document-meta>";
      var used = pics.filter(function (p) { return p.bytes; });
      var manifest = '<?xml version="1.0" encoding="UTF-8"?>\n<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">' +
        '<manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="' + MIME + '"/>' +
        '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>' +
        '<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>' +
        '<manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>' +
        used.map(function (p) { return '<manifest:file-entry manifest:full-path="' + p.name + '" manifest:media-type="' + p.mime + '"/>'; }).join("") +
        "</manifest:manifest>";
      var enc = new TextEncoder();
      return [{ name: "mimetype", data: enc.encode(MIME) }, { name: "META-INF/manifest.xml", data: enc.encode(manifest) },
        { name: "content.xml", data: enc.encode(content) }, { name: "styles.xml", data: enc.encode(styles) }, { name: "meta.xml", data: enc.encode(meta) }]
        .concat(used.map(function (p) { return { name: p.name, data: p.bytes }; }));
    });
  }

  var api = { build: build, esc: esc, MIME: MIME };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WriterOdtOut = api;
})(typeof window !== "undefined" ? window : this);
