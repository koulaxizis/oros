// PDF-LEAK (USB laptop, 2026-12-22): Gate's PDF reads (files_read,
// mail_attachment, read_item) all failed, because pdfBytesText used pdf.js's
// lib outside the step that had it, and none freed its document, so each
// read left a pdf.js worker with the file's bytes in Gate's hidden frame
// (about 96, until the tab crashed). The function runs here with a stand-in
// pdf.js: text comes back, and the document is destroyed after a success
// and after a failure.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const src = fs.readFileSync(path.join(__dirname, "..", "assistant/assistant.js"), "utf8");
const start = src.indexOf("  function pdfBytesText(");
const end = src.indexOf("\n  // A document (doctext.js)", start);
const fnSrc = src.slice(start, end);

function load(lib) {
  const ctx = {
    Promise,
    READ_PAGES: 50, OCR_PAGES: 5, OCR_PAGES_MORE: 20,
    C: { OCR_PAGE_MIN: 20, ocrPlan: () => ({ pages: [], left: 0 }) },
    pdfjs: () => Promise.resolve(lib),
    document: {}, ocrImage: () => Promise.resolve(""),
  };
  vm.createContext(ctx);
  vm.runInContext(fnSrc + "\nthis.pdfBytesText = pdfBytesText;", ctx);
  return ctx.pdfBytesText;
}

function fakeLib(pages, opts) {
  const st = { destroyed: 0 };
  st.lib = {
    OPS: { paintImageXObject: 85 },
    getDocument() {
      const pdf = {
        numPages: pages.length,
        getPage(k) {
          if (opts && opts.failAt === k) return Promise.reject(new Error("broken page"));
          return Promise.resolve({
            getTextContent: () => Promise.resolve({ items: [{ str: pages[k - 1], hasEOL: true }] }),
            getOperatorList: () => Promise.resolve({ fnArray: [] }),
          });
        },
      };
      return { promise: Promise.resolve(pdf), destroy() { st.destroyed++; } };
    },
  };
  return st;
}

test("pdf-leak: a PDF's text is read and its document destroyed", async () => {
  const st = fakeLib(["Rent is 500 EUR for the whole month.", "Signed by both parties on 1 May."]);
  const text = await load(st.lib)(new Uint8Array([1, 2, 3]));
  assert.match(text, /Rent is 500 EUR/);
  assert.match(text, /Signed by both parties/);
  assert.equal(st.destroyed, 1);
});

test("pdf-leak: a PDF that fails to read is destroyed too", async () => {
  const st = fakeLib(["one", "two"], { failAt: 2 });
  await assert.rejects(load(st.lib)(new Uint8Array([1])), /broken page/);
  assert.equal(st.destroyed, 1);
});

test("pdf-leak: Mail's preview and Sign free their documents", () => {
  const mail = fs.readFileSync(path.join(__dirname, "..", "mail/mail.js"), "utf8");
  const sign = fs.readFileSync(path.join(__dirname, "..", "scanpdf/sign.js"), "utf8");
  assert.match(mail.slice(mail.indexOf("function renderPdf(")), /^[^]*?pdf\.destroy\(\)[^]*?function attDialog/);
  assert.match(sign, /doc\.destroy\(\)/);
});
