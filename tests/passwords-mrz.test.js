// Passwords PW-K3: the machine-readable zone of passports (TD3), ID
// cards (TD1) and TD2 documents, read from OCR text (passwords/
// pmkinds.js parseMrz). The ICAO 9303 specimens (Part 4 and Part 5,
// "UTOPIA", Anna Maria Eriksson) and lines made here with the check
// digits mrzCheck gives, with the OCR faults Tesseract makes on a
// phone photo: Greek capitals for Latin ones, « or K for the < filler,
// O for 0 in numbers and 0 for O in names, spaces inside a line.
// Only fields whose check digit fits are taken. Also: the Passwords
// editor offers the reading only for passports and ID cards, and the
// strings exist in EN, EL and DE.
// Run: node --test tests/

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const K = require(path.join(ROOT, "passwords", "pmkinds.js"));
const NOW = Date.UTC(2026, 11, 12, 12);

function c(s) { return String(K.mrzCheck(s)); }
function td3(names, num, nat, birth, sex, exp, iss) {
  const l1 = ("P<" + (iss || nat) + names + "<".repeat(44)).slice(0, 44);
  let l2 = num + c(num) + nat + birth + c(birth) + sex + exp + c(exp) + "<".repeat(14);
  l2 += c(l2.slice(28, 42));
  l2 += c(l2.slice(0, 10) + l2.slice(13, 20) + l2.slice(21, 43));
  return [l1, l2];
}

test("check digits: the ICAO 9303 weights 7, 3, 1", () => {
  assert.equal(K.mrzCheck("L898902C3"), 6);
  assert.equal(K.mrzCheck("740812"), 2);
  assert.equal(K.mrzCheck("120415"), 9);
  assert.equal(K.mrzCheck("D23145890"), 7);
  assert.equal(K.mrzCheck("ab"), -1);
});

test("TD3 passport specimen", () => {
  const r = K.parseMrz("P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10", NOW);
  assert.equal(r.kind, "passport");
  assert.deepEqual(r.checked, { num: true, birth: true, exp: true });
  assert.equal(r.data.last, "ERIKSSON");
  assert.equal(r.data.first, "ANNA MARIA");
  assert.equal(r.data.num, "L898902C3");
  assert.equal(r.data.birth, "1974-08-12");
  assert.equal(r.data.exp, "2012-04-15");
  assert.equal(r.data.sex, "F");
  // UTO is ICAO's made-up state: no country
  assert.equal(r.data.country, undefined);
});

test("TD1 ID card specimen: card number, no nationality or sex", () => {
  const r = K.parseMrz("I<UTOD231458907<<<<<<<<<<<<<<<\n7408122F1204159UTO<<<<<<<<<<<6\nERIKSSON<<ANNA<MARIA<<<<<<<<<<", NOW);
  assert.equal(r.kind, "idcard");
  assert.equal(r.data.num, "D23145890");
  assert.equal(r.data.last, "ERIKSSON");
  assert.equal(r.data.first, "ANNA MARIA");
  assert.equal(r.data.birth, "1974-08-12");
  assert.equal(r.data.exp, "2012-04-15");
  assert.equal(r.data.nat, undefined);
  assert.equal(r.data.sex, undefined);
});

test("a Greek passport photographed: OCR faults are fixed", () => {
  const [l1, l2] = td3("PAPADOPOULOU<<MARIA", "AB1234567", "GRC", "900203", "F", "310504");
  // Greek look-alikes, « fillers, a space, 0 for O in the name, K for <
  const noisy = "ΕΛΛΗΝΙΚΗ ΔΗΜΟΚΡΑΤΙΑ\n" +
    l1.replace("PAPADOPOULOU", "ΡΑΡΑD0Ρ0ULOU").replace("<<MARIA", "««ΜΑRIA").replace(/<<<<<<<<$/, "KKKKKKKK") + "\n" +
    l2.slice(0, 20) + " " + l2.slice(20);
  const r = K.parseMrz(noisy, NOW);
  assert.ok(r, "read");
  assert.equal(r.kind, "passport");
  assert.deepEqual(r.data, { last: "PAPADOPOULOU", first: "MARIA", num: "AB1234567", nat: "GR",
    birth: "1990-02-03", sex: "F", exp: "2031-05-04", country: "GR" });
});

test("O for 0 in the dates and a wrong check digit", () => {
  const [l1, l2] = td3("SMITH<<JOHN", "123456789", "D<<", "850101", "M", "300101");
  const r = K.parseMrz(l1 + "\n" + l2.slice(0, 13) + "85O1O1" + l2.slice(19), NOW);
  assert.equal(r.data.birth, "1985-01-01");
  assert.equal(r.data.nat, "DE");
  // a number whose check digit does not fit is left out
  const bad = l2.slice(0, 9) + String((+l2.charAt(9) + 1) % 10) + l2.slice(10);
  const r2 = K.parseMrz(l1 + "\n" + bad, NOW);
  assert.equal(r2.data.num, undefined);
  assert.equal(r2.checked.num, false);
  assert.equal(r2.data.exp, "2030-01-01");
});

test("birth century from today; expiry always 20xx", () => {
  const [m1, m2] = td3("A<<B", "X1<<<<<<<", "GRC", "300607", "<", "350607");
  const r2 = K.parseMrz(m1 + "\n" + m2, NOW);
  assert.equal(r2.data.num, "X1");
  assert.equal(r2.data.birth, "1930-06-07");
  assert.equal(r2.data.exp, "2035-06-07");
  assert.equal(r2.data.sex, "X");
});

test("text without code lines gives null", () => {
  assert.equal(K.parseMrz("", NOW), null);
  assert.equal(K.parseMrz("PASSPORT\nHELLENIC REPUBLIC\n12 FEB 1990", NOW), null);
  assert.equal(K.parseMrz("<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<\n<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<", NOW), null);
});

test("the editor offers the reading for passports and ID cards, strings in EN/EL/DE", () => {
  const src = fs.readFileSync(path.join(ROOT, "passwords", "pmapp.js"), "utf8");
  assert.match(src, /if \(kind === "passport" \|\| kind === "idcard"\) \{\s*\/\/ PW-K3/);
  assert.match(src, /sc\.src = "\.\.\/ocrkit\.js";/);
  // the picture is read with raw text and the engine let go on close
  assert.match(src, /K\.read\(cv, \{ raw: true/);
  assert.match(src, /K\.release\(\)/);
  const de = fs.readFileSync(path.join(ROOT, "i18n", "de", "passwords.js"), "utf8");
  const keys = ["mrz.scan", "mrz.title", "mrz.hint", "mrz.ask", "mrz.yes", "mrz.aim", "mrz.snap", "mrz.reading",
    "mrz.none", "mrz.fail", "mrz.offline", "mrz.found", "mrz.partial"];
  keys.forEach((k) => {
    assert.equal(src.split('"' + k + '":').length - 1, 2, k + " in EN and EL");
    assert.ok(de.includes('"' + k + '":'), k + " in DE");
  });
  const ocr = fs.readFileSync(path.join(ROOT, "ocrkit.js"), "utf8");
  assert.match(ocr, /if \(o\.raw\) out\.raw = String\(d\.text \|\| ""\);/);
});
