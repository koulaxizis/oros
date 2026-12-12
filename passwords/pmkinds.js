// ============================================================
// orOS Passwords — entry types (PmKinds, v1.2.0, PW-K1, PW-OTP2, PW-K2)
// Pure logic, no DOM: the app (pmapp.js), the importers and the
// tests (tests/passwords-kinds.test.js) load this same file. Works on
// DECRYPTED entries only, in memory; it stores and logs nothing.
//
// An entry is a login unless it carries a reserved field "oros:k".
// Cards, identities, addresses and secure notes keep their typed
// values as reserved fields "oros:<kind>.<key>" inside the existing
// `fields` list, so an older orOS (Portable, Live USB, a phone not yet
// updated) keeps them untouched in its merges and shows them as
// "More fields". Nothing in the encryption, the slice or the merge
// changes (Bible PASSWORDS v2, decision PW-K1).
// A "2FA only" entry (PW-OTP2) is a login with the marker "otp": the
// issuer is the title, the account the user name, the secret `totp`;
// it has no password. An older orOS shows it as a login.
//   1. Types and their fields
//   2. Read / write an entry's typed values
//   3. Cards: digits, Luhn, network, expiry
//   4. Identities and addresses: dates, countries, address lines
//   5. Labelled fields → types (imports, "Convert")
//   6. Bitwarden items for the export
// PW-K2 adds Wi-Fi, ID card, passport, driving licence, health card,
// bank account, membership card, software licence, crypto wallet, SSH
// key and custom types the same way (reserved fields, no format change).
// ============================================================
(function (root) {
  "use strict";

  var NODE = typeof module === "object" && module.exports;

  // ---------- 1. Types ----------
  // t: text | num (card number) | exp (MM/YYYY) | date (YYYY-MM-DD)
  //    | country (ISO 3166-1 alpha-2 or free text) | email | tel
  //    | multi (several lines kept) | opt (one of o[]) | bool ("1" or unset)
  // h: 1 = hidden until Show, copied with the 30 s clipboard clear.
  var KINDS = ["login", "card", "identity", "address", "otp", "note",
               "wifi", "idcard", "passport", "license", "health", "bank", "member", "software", "crypto", "ssh", "custom"];
  var PRE = { card: "cc", identity: "id", address: "ad",
              wifi: "wf", idcard: "ic", passport: "pp", license: "dl", health: "hc", bank: "bk",
              member: "mb", software: "sw", crypto: "cw", ssh: "sh", custom: "cu" };
  // PW-K2 (1.2.0): the kinds after "note". An orOS from before PW-K2
  // shows them as logins and keeps every reserved field in its merges.
  var K2 = ["wifi", "idcard", "passport", "license", "health", "bank", "member", "software", "crypto", "ssh", "custom"];
  // Kinds whose entries keep websites (`urls`).
  var URL_KINDS = ["login", "card", "otp", "bank", "member", "software"];
  // Options of the "opt" fields (stored values; the app names them).
  var WIFI_SEC = ["WPA", "SAE", "WEP", "nopass"];
  var SEXES = ["F", "M", "X"];
  var CODES = ["qr", "c128", "ean13"];
  var SPEC = {
    card: [
      { k: "holder", t: "text" }, { k: "num", t: "num", h: 1 }, { k: "exp", t: "exp" },
      { k: "cvv", t: "text", h: 1 }, { k: "pin", t: "text", h: 1 }, { k: "bank", t: "text" }
    ],
    identity: [
      { k: "honor", t: "text" }, { k: "first", t: "text" }, { k: "middle", t: "text" }, { k: "last", t: "text" },
      { k: "birth", t: "date" }, { k: "email", t: "email" }, { k: "phone", t: "tel" }, { k: "company", t: "text" },
      { k: "idno", t: "text", h: 1 }, { k: "idexp", t: "date" },
      { k: "pass", t: "text", h: 1 }, { k: "passexp", t: "date" },
      { k: "lic", t: "text", h: 1 }, { k: "licexp", t: "date" },
      { k: "tax", t: "text", h: 1 }, { k: "ssn", t: "text", h: 1 }, { k: "ins", t: "text", h: 1 },
      { k: "iban", t: "text", h: 1 }
    ],
    address: [
      { k: "name", t: "text" }, { k: "street", t: "text" }, { k: "line2", t: "text" }, { k: "floor", t: "text" },
      { k: "city", t: "text" }, { k: "zip", t: "text" }, { k: "region", t: "text" }, { k: "country", t: "country" },
      { k: "phone", t: "tel" }
    ],
    wifi: [
      { k: "ssid", t: "text" }, { k: "pw", t: "text", h: 1 }, { k: "sec", t: "opt", o: WIFI_SEC }, { k: "hidden", t: "bool" }
    ],
    idcard: [
      { k: "last", t: "text" }, { k: "first", t: "text" }, { k: "num", t: "text", h: 1 }, { k: "birth", t: "date" },
      { k: "issued", t: "date" }, { k: "exp", t: "date" }, { k: "auth", t: "text" }, { k: "country", t: "country" }
    ],
    passport: [
      { k: "last", t: "text" }, { k: "first", t: "text" }, { k: "num", t: "text", h: 1 }, { k: "nat", t: "country" },
      { k: "birth", t: "date" }, { k: "place", t: "text" }, { k: "sex", t: "opt", o: SEXES },
      { k: "issued", t: "date" }, { k: "exp", t: "date" }, { k: "auth", t: "text" }, { k: "country", t: "country" }
    ],
    license: [
      { k: "last", t: "text" }, { k: "first", t: "text" }, { k: "num", t: "text", h: 1 }, { k: "birth", t: "date" },
      { k: "cats", t: "text" }, { k: "issued", t: "date" }, { k: "exp", t: "date" }, { k: "auth", t: "text" },
      { k: "country", t: "country" }
    ],
    health: [
      { k: "holder", t: "text" }, { k: "num", t: "text", h: 1 }, { k: "insurer", t: "text" }, { k: "card", t: "text", h: 1 },
      { k: "exp", t: "date" }, { k: "country", t: "country" }
    ],
    bank: [
      { k: "holder", t: "text" }, { k: "bank", t: "text" }, { k: "iban", t: "text", h: 1 }, { k: "bic", t: "text" },
      { k: "acct", t: "text", h: 1 }, { k: "phone", t: "tel" }
    ],
    member: [
      { k: "holder", t: "text" }, { k: "num", t: "text" }, { k: "code", t: "opt", o: CODES }, { k: "pin", t: "text", h: 1 },
      { k: "exp", t: "date" }
    ],
    software: [
      { k: "ver", t: "text" }, { k: "key", t: "multi", h: 1 }, { k: "email", t: "email" }, { k: "order", t: "text" },
      { k: "bought", t: "date" }, { k: "exp", t: "date" }
    ],
    crypto: [
      { k: "net", t: "text" }, { k: "addr", t: "text" }, { k: "seed", t: "multi", h: 1 }, { k: "pass", t: "text", h: 1 }
    ],
    ssh: [
      { k: "priv", t: "multi", h: 1 }, { k: "pub", t: "multi" }, { k: "fp", t: "text" }, { k: "pass", t: "text", h: 1 }
    ],
    custom: [{ k: "type", t: "text" }],
    login: [], otp: [], note: []
  };
  // English names: the labels of Bitwarden / KeePass custom fields in
  // exports, read back by fromLabels() (round trip).
  var EN = {
    "cc.holder": "Cardholder name", "cc.num": "Number", "cc.exp": "Expiry date", "cc.cvv": "Security code",
    "cc.pin": "PIN", "cc.bank": "Bank",
    "id.honor": "Title", "id.first": "First name", "id.middle": "Middle name", "id.last": "Last name",
    "id.birth": "Birth date", "id.email": "Email", "id.phone": "Phone", "id.company": "Company",
    "id.idno": "ID card number", "id.idexp": "ID card expiry", "id.pass": "Passport number",
    "id.passexp": "Passport expiry", "id.lic": "License number", "id.licexp": "License expiry",
    "id.tax": "Tax number", "id.ssn": "Social security number", "id.ins": "Insurance number",
    "id.iban": "IBAN",
    "ad.name": "Recipient", "ad.street": "Address 1", "ad.line2": "Address 2", "ad.floor": "Floor",
    "ad.city": "City", "ad.zip": "Postal code", "ad.region": "State", "ad.country": "Country", "ad.phone": "Phone",
    "wf.ssid": "Network name (SSID)", "wf.pw": "Wi-Fi password", "wf.sec": "Security", "wf.hidden": "Hidden network",
    "ic.last": "Last name", "ic.first": "First name", "ic.num": "ID card number", "ic.birth": "Birth date",
    "ic.issued": "Issue date", "ic.exp": "Expiry date", "ic.auth": "Issued by", "ic.country": "Country",
    "pp.last": "Last name", "pp.first": "First name", "pp.num": "Passport number", "pp.nat": "Nationality",
    "pp.birth": "Birth date", "pp.place": "Place of birth", "pp.sex": "Sex", "pp.issued": "Issue date",
    "pp.exp": "Expiry date", "pp.auth": "Issued by", "pp.country": "Issuing country",
    "dl.last": "Last name", "dl.first": "First name", "dl.num": "License number", "dl.birth": "Birth date",
    "dl.cats": "Categories", "dl.issued": "Issue date", "dl.exp": "Expiry date", "dl.auth": "Issued by", "dl.country": "Country",
    "hc.holder": "Insured person", "hc.num": "Social security number", "hc.insurer": "Insurer", "hc.card": "Card number",
    "hc.exp": "Expiry date", "hc.country": "Country",
    "bk.holder": "Account holder", "bk.bank": "Bank", "bk.iban": "IBAN", "bk.bic": "BIC / SWIFT",
    "bk.acct": "Account number", "bk.phone": "Bank phone",
    "mb.holder": "Member name", "mb.num": "Member number", "mb.code": "Barcode", "mb.pin": "PIN", "mb.exp": "Expiry date",
    "sw.ver": "Version", "sw.key": "License key", "sw.email": "Registered email", "sw.order": "Order number",
    "sw.bought": "Purchase date", "sw.exp": "Expiry date",
    "cw.net": "Network", "cw.addr": "Address", "cw.seed": "Recovery phrase", "cw.pass": "Wallet password",
    "sh.priv": "Private key", "sh.pub": "Public key", "sh.fp": "Fingerprint", "sh.pass": "Passphrase",
    "cu.type": "Type name"
  };
  // The field that names an orOS type in an export to another manager
  // (Bitwarden JSON): read back by fromLabels() for the PW-K2 kinds.
  var TYPE_LABEL = "orOS type";
  var FV = 10000, FIELDS_MAX = 50;
  var KIND_FIELD = "oros:k";

  function str(v) {
    if (typeof v === "number") v = String(v);
    if (typeof v !== "string") return "";
    v = v.replace(/\u0000/g, "");
    return v.length > FV ? v.slice(0, FV) : v;
  }
  function one(v) { return str(v).replace(/[\r\n\t]+/g, " ").trim(); }
  function isReserved(n) { return typeof n === "string" && n.slice(0, 5) === "oros:"; }
  function fieldName(kind, key) { return "oros:" + PRE[kind] + "." + key; }
  function specOf(kind) { return SPEC[kind] || []; }
  function isKind(k) { return KINDS.indexOf(k) >= 0; }

  // ---------- 2. Read / write ----------
  function kindOf(e) {
    var f = (e && Array.isArray(e.fields) ? e.fields : []).filter(function (x) { return x && x.n === KIND_FIELD; })[0];
    var k = f ? String(f.v || "").trim() : "";
    return isKind(k) ? k : "login";
  }
  // Typed values of the entry's own type: { key: value } (only set ones).
  function dataOf(e) {
    var kind = kindOf(e), out = {};
    if (!PRE[kind]) return out;
    var pre = "oros:" + PRE[kind] + ".";
    (e.fields || []).forEach(function (f) {
      if (!f || typeof f.n !== "string" || f.n.slice(0, pre.length) !== pre) return;
      var k = f.n.slice(pre.length);
      if (specOf(kind).some(function (s) { return s.k === k; }) && out[k] === undefined && f.v) out[k] = f.v;
    });
    return out;
  }
  // The person's own fields (reserved ones of ANOTHER type stay too, so
  // nothing a newer orOS wrote is ever lost on a save here).
  function userFields(e) {
    var kind = kindOf(e), pre = PRE[kind] ? "oros:" + PRE[kind] + "." : null;
    return (e && e.fields ? e.fields : []).filter(function (f) {
      if (!f) return false;
      if (f.n === KIND_FIELD) return false;
      if (pre && f.n.slice(0, pre.length) === pre && specOf(kind).some(function (s) { return pre + s.k === f.n; })) return false;
      return true;
    });
  }
  // Fields that are shown to the person (no reserved name at all).
  function visibleFields(e) {
    return userFields(e).filter(function (f) { return !isReserved(f.n); });
  }
  function clean(kind, key, v) {
    var s = specOf(kind).filter(function (x) { return x.k === key; })[0];
    if (!s) return "";
    if (s.t === "multi") return str(v).replace(/\r\n?/g, "\n").trim();
    var x = one(v);
    if (s.t === "opt") return s.o.indexOf(x) >= 0 ? x : "";
    if (s.t === "bool") return x && x !== "0" && x.toLowerCase() !== "false" ? "1" : "";
    if (s.t === "num") return x.replace(/[\s-]+/g, " ").trim();
    if (s.t === "exp") { var p = parseExp(x); return p ? pad2(p.m) + "/" + p.y : x; }
    if (s.t === "date") { var d = normDate(x); return d || x; }
    if (s.t === "country") { var c = countryCode(x); return c || x; }
    return x;
  }
  // entry + kind + data → fields list: kind marker, typed values in
  // the type's order, then the person's own fields; ≤ 50.
  function withData(e, kind, data, own) {
    if (!isKind(kind)) kind = "login";
    var out = [];
    if (kind !== "login") out.push({ h: 0, n: KIND_FIELD, v: kind });
    specOf(kind).forEach(function (s) {
      var v = clean(kind, s.k, data && data[s.k]);
      if (v) out.push({ h: s.h ? 1 : 0, n: fieldName(kind, s.k), v: v });
    });
    (own || userFields(e)).forEach(function (f) {
      if (!f || f.n === KIND_FIELD) return;
      if (out.length < FIELDS_MAX) out.push({ h: f.h ? 1 : 0, n: str(f.n), v: str(f.v) });
    });
    var x = JSON.parse(JSON.stringify(e || {}));
    x.fields = out.slice(0, FIELDS_MAX);
    if (URL_KINDS.indexOf(kind) < 0) x.urls = [];
    if (kind === "otp") { x.pw = ""; x.hist = []; }
    else if (kind !== "login") { x.user = ""; x.pw = ""; x.totp = ""; x.hist = []; }
    return x;
  }
  // Does the entry hold anything worth saving?
  function hasContent(e) {
    var kind = kindOf(e);
    if (kind === "login") return !!(e.title || e.user || e.pw);
    if (kind === "note") return !!(e.title || e.notes);
    if (kind === "otp") return !!e.totp;
    if (kind === "custom") return !!(e.title || visibleFields(e).length);
    return !!(e.title || Object.keys(dataOf(e)).length);
  }

  // ---------- 3. Cards ----------
  function digits(s) { return String(s || "").replace(/\D+/g, ""); }
  function luhn(s) {
    var d = digits(s);
    if (d.length < 12 || d.length > 19) return false;
    var sum = 0, dbl = false;
    for (var i = d.length - 1; i >= 0; i--) {
      var n = d.charCodeAt(i) - 48;
      if (dbl) { n *= 2; if (n > 9) n -= 9; }
      sum += n; dbl = !dbl;
    }
    return sum % 10 === 0;
  }
  // Network from the leading digits (IIN ranges, 2026).
  function brand(s) {
    var d = digits(s);
    if (!d) return "";
    var n2 = +d.slice(0, 2), n4 = +d.slice(0, 4), n6 = +d.slice(0, 6);
    if (/^3[47]/.test(d)) return "amex";
    if (/^3(0[0-5]|095|[689])/.test(d)) return "diners";
    if (d.length >= 4 && n4 >= 3528 && n4 <= 3589) return "jcb";
    if (/^(6011|65|64[4-9])/.test(d) || (d.length >= 6 && n6 >= 622126 && n6 <= 622925)) return "discover";
    if (/^62/.test(d)) return "unionpay";
    if ((n2 >= 51 && n2 <= 55) || (d.length >= 4 && n4 >= 2221 && n4 <= 2720)) return "mastercard";
    if (/^(5018|5020|5038|5893|6304|6759|676[1-3]|50|5[6-9]|6)/.test(d)) return "maestro";
    if (/^4/.test(d)) return "visa";
    return "";
  }
  var BRAND_NAME = { visa: "Visa", mastercard: "Mastercard", amex: "American Express", maestro: "Maestro",
                     diners: "Diners Club", discover: "Discover", jcb: "JCB", unionpay: "UnionPay" };
  function last4(s) { var d = digits(s); return d.length >= 4 ? d.slice(-4) : ""; }
  // "1234 5678 9012 3456" (Amex 4-6-5)
  function groupNum(s) {
    var d = digits(s);
    if (brand(d) === "amex" && d.length === 15) return d.slice(0, 4) + " " + d.slice(4, 10) + " " + d.slice(10);
    return d.replace(/(\d{4})(?=\d)/g, "$1 ");
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  // "08/27", "8/2027", "2027-08", "08-27", "0827" → { m, y } or null
  function parseExp(s) {
    var x = String(s || "").trim(), m, y, r;
    if ((r = x.match(/^(\d{4})[-\/.](\d{1,2})$/))) { y = +r[1]; m = +r[2]; }
    else if ((r = x.match(/^(\d{1,2})\s*[-\/.]\s*(\d{2}|\d{4})$/))) { m = +r[1]; y = +r[2]; }
    else if ((r = x.match(/^(\d{2})(\d{2})$/))) { m = +r[1]; y = +r[2]; }
    else return null;
    if (y < 100) y += 2000;
    if (!(m >= 1 && m <= 12) || y < 1990 || y > 2199) return null;
    return { m: m, y: y };
  }
  function expShort(s) { var p = parseExp(s); return p ? pad2(p.m) + "/" + String(p.y).slice(2) : String(s || ""); }
  // "expired" | "soon" (within 60 days) | "ok" | "" (no date)
  function expStatus(s, nowMs) {
    var p = parseExp(s);
    if (!p) return "";
    var end = Date.UTC(p.m === 12 ? p.y + 1 : p.y, p.m === 12 ? 0 : p.m, 1);   // first day after the month
    return dayStatus(end, nowMs);
  }
  function dayStatus(endMs, nowMs) {
    var now = nowMs == null ? Date.now() : nowMs;
    if (now >= endMs) return "expired";
    return endMs - now <= 60 * 864e5 ? "soon" : "ok";
  }

  // ---------- 4. Identities and addresses ----------
  // "2026-11-01", "1/11/2026", "01.11.2026" (day first) → "YYYY-MM-DD" or "".
  function normDate(s) {
    var x = String(s || "").trim(), r, y, m, d;
    if ((r = x.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) { y = +r[1]; m = +r[2]; d = +r[3]; }
    else if ((r = x.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/))) { d = +r[1]; m = +r[2]; y = +r[3]; }
    else return "";
    var t = Date.UTC(y, m - 1, d), c = new Date(t);
    if (y < 1850 || y > 2199 || c.getUTCMonth() !== m - 1 || c.getUTCDate() !== d) return "";
    return y + "-" + pad2(m) + "-" + pad2(d);
  }
  function dateStatus(s, nowMs) {
    var d = normDate(s);
    if (!d) return "";
    var p = d.split("-");
    return dayStatus(Date.UTC(+p[0], +p[1] - 1, +p[2] + 1), nowMs);
  }
  var COUNTRIES = ("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS " +
    "BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET " +
    "FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO " +
    "IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH " +
    "MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM " +
    "PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG " +
    "TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW").split(" ");
  // A few names exports use instead of codes (EN / EL / DE).
  // i18n-inline-ok: Greek country names that imports may write, matched as data (parser), no UI text
  var COUNTRY_NAMES = {
    "greece": "GR", "ελλάδα": "GR", "ελλαδα": "GR", "hellas": "GR", "griechenland": "GR",
    "cyprus": "CY", "κύπρος": "CY", "κυπρος": "CY", "zypern": "CY",
    "germany": "DE", "deutschland": "DE", "γερμανία": "DE", "γερμανια": "DE",
    "united kingdom": "GB", "uk": "GB", "great britain": "GB", "england": "GB",
    "united states": "US", "usa": "US", "united states of america": "US",
    "france": "FR", "italy": "IT", "spain": "ES", "netherlands": "NL", "austria": "AT", "switzerland": "CH",
    "belgium": "BE", "bulgaria": "BG", "romania": "RO", "albania": "AL", "turkey": "TR", "türkiye": "TR",
    "ireland": "IE", "portugal": "PT", "sweden": "SE", "norway": "NO", "denmark": "DK", "finland": "FI",
    "poland": "PL", "canada": "CA", "australia": "AU"
  };
  function countryCode(s) {
    var x = String(s || "").trim();
    if (/^[A-Za-z]{2}$/.test(x) && COUNTRIES.indexOf(x.toUpperCase()) >= 0) return x.toUpperCase();
    return COUNTRY_NAMES[x.toLowerCase()] || "";
  }
  // Address as lines, for display and "Copy address". nameOf(code)
  // gives a country name in the app language.
  function addressLines(d, nameOf) {
    d = d || {};
    var out = [];
    if (d.name) out.push(d.name);
    if (d.street) out.push(d.street + (d.floor ? ", " + d.floor : ""));
    else if (d.floor) out.push(d.floor);
    if (d.line2) out.push(d.line2);
    var cityLine = [d.zip, d.city].filter(Boolean).join(" ");
    if (cityLine) out.push(cityLine);
    if (d.region) out.push(d.region);
    if (d.country) out.push(nameOf ? (nameOf(d.country) || d.country) : d.country);
    if (d.phone) out.push(d.phone);
    return out;
  }
  function fullName(d) { return [d.first, d.middle, d.last].filter(Boolean).join(" "); }
  // One line under the title in the list.
  function summary(e, nameOf) {
    var kind = kindOf(e), d = dataOf(e);
    if (kind === "card") {
      var b = BRAND_NAME[brand(d.num)] || "";
      return [b, last4(d.num) ? "•••• " + last4(d.num) : "", d.exp ? expShort(d.exp) : ""].filter(Boolean).join(" · ");
    }
    if (kind === "identity") return fullName(d) || d.email || "";
    if (kind === "address") return [d.street, d.city, d.country ? (nameOf ? nameOf(d.country) : d.country) : ""].filter(Boolean).join(", ");
    if (kind === "otp") return e.user || "";
    if (kind === "wifi") return d.ssid || "";
    if (kind === "idcard" || kind === "passport" || kind === "license") {
      return [[d.first, d.last].filter(Boolean).join(" "), kind === "license" ? d.cats : ""].filter(Boolean).join(" · ");
    }
    if (kind === "health") return d.holder || d.insurer || "";
    if (kind === "bank") return [d.bank, tail(d.iban || d.acct)].filter(Boolean).join(" · ");
    if (kind === "member") return d.holder || "";
    if (kind === "software") return d.ver || "";
    if (kind === "crypto") return [d.net, shortAddr(d.addr)].filter(Boolean).join(" · ");
    if (kind === "ssh") return d.fp || "";
    if (kind === "custom") return d.type || "";
    return "";
  }
  function tail(s) { var x = String(s || "").replace(/[^0-9A-Za-z]/g, ""); return x.length >= 4 ? "•••• " + x.slice(-4) : ""; }
  function shortAddr(s) { s = String(s || ""); return s.length > 16 ? s.slice(0, 8) + "…" + s.slice(-6) : s; }

  // "expired" | "soon" | "" (none) for an entry: the worst of its
  // expiry dates (card expiry, the identity's documents, every PW-K2
  // date field whose key ends in "exp").
  function status(e, nowMs) {
    var kind = kindOf(e), d = dataOf(e), worst = "";
    function take(st) { if (st === "expired" || (st === "soon" && worst !== "expired")) worst = st; }
    if (kind === "card") take(expStatus(d.exp, nowMs));
    specOf(kind).forEach(function (s) {
      if (s.t === "date" && /exp$/.test(s.k)) take(dateStatus(d[s.k], nowMs));
    });
    return worst;
  }
  // Expiry dates of an entry: [{ key, date "YYYY-MM-DD" }] (a card's
  // month → its last day), for "Expires soon" lists and reminders.
  function expiries(e) {
    var kind = kindOf(e), d = dataOf(e), out = [];
    if (kind === "card") {
      var p = parseExp(d.exp);
      if (p) out.push({ key: "exp", date: new Date(Date.UTC(p.y, p.m, 0)).toISOString().slice(0, 10) });
    }
    specOf(kind).forEach(function (s) {
      var v = s.t === "date" && /exp$/.test(s.k) ? normDate(d[s.k]) : "";
      if (v) out.push({ key: s.k, date: v });
    });
    return out;
  }

  // ---------- 4b. Wi-Fi QR codes (PW-K2) ----------
  // The "WIFI:" text phones read to join a network (ZXing format; WPA3
  // as T:SAE, which Android 10+ reads). Special characters escaped.
  function wifiEsc(v) { return String(v || "").replace(/([\\;,:"])/g, "\\$1"); }
  function wifiQr(d) {
    d = d || {};
    if (!d.ssid) return "";
    var sec = d.sec === "nopass" || !d.pw ? "nopass" : (d.sec || "WPA");
    var out = "WIFI:T:" + sec + ";S:" + wifiEsc(d.ssid) + ";";
    if (sec !== "nopass") out += "P:" + wifiEsc(d.pw) + ";";
    if (d.hidden) out += "H:true;";
    return out + ";";
  }
  // "WIFI:…" → { ssid, pw, sec, hidden } or null.
  function parseWifiQr(text) {
    var x = String(text || "");
    if (!/^WIFI:/i.test(x)) return null;
    x = x.slice(5);
    var out = {}, i = 0;
    while (i < x.length) {
      var c = x.indexOf(":", i);
      if (c < 0) break;
      var key = x.slice(i, c).toUpperCase(), v = "", j = c + 1;
      for (; j < x.length && x.charAt(j) !== ";"; j++) {
        if (x.charAt(j) === "\\" && j + 1 < x.length) j++;
        v += x.charAt(j);
      }
      if (key && out[key] === undefined) out[key] = v;
      i = j + 1;
      if (x.charAt(i) === ";") break;
    }
    if (!out.S) return null;
    var t = String(out.T || "").toUpperCase(), sec;
    if (t === "SAE" || t === "WPA3") sec = "SAE";
    else if (t === "WEP") sec = "WEP";
    else if (t === "NOPASS" || (!t && !out.P)) sec = "nopass";
    else sec = "WPA";
    return { ssid: one(out.S), pw: sec === "nopass" ? "" : str(out.P || ""), sec: sec,
             hidden: /^true$/i.test(out.H || "") ? "1" : "" };
  }

  // ---------- 4c. Identity → documents (PW-K2) ----------
  // The ID card, passport, driving licence and IBAN of an identity
  // become their own entries; the identity keeps the person, the tax,
  // social security and insurance numbers.
  // → { person: the identity without them, docs: [new entries] } or
  // null when there is nothing to move. titles: { idcard, passport,
  // license, bank } in the app's language; newId() gives the ids.
  function splitIdentity(e, titles, newId, nowMs) {
    if (kindOf(e) !== "identity") return null;
    var d = dataOf(e), now = nowMs || Date.now(), docs = [];
    var who = { first: [d.first, d.middle].filter(Boolean).join(" "), last: d.last || "", birth: d.birth || "" };
    function doc(kind, data) {
      var base = { id: newId(), c: now, m: now, title: (titles && titles[kind]) || kind, user: "", pw: "", totp: "",
                   hist: [], notes: "", urls: [], tags: (e.tags || []).slice(), fav: 0, fields: [] };
      docs.push(withData(base, kind, data, []));
    }
    if (d.idno) doc("idcard", { last: who.last, first: who.first, birth: who.birth, num: d.idno, exp: d.idexp });
    if (d.pass) doc("passport", { last: who.last, first: who.first, birth: who.birth, num: d.pass, exp: d.passexp });
    if (d.lic) doc("license", { last: who.last, first: who.first, birth: who.birth, num: d.lic, exp: d.licexp });
    if (d.iban) doc("bank", { holder: fullName(d), iban: d.iban });
    if (!docs.length) return null;
    var keep = {};
    Object.keys(d).forEach(function (k) {
      if (["idno", "idexp", "pass", "passexp", "lic", "licexp", "iban"].indexOf(k) < 0) keep[k] = d[k];
    });
    var person = withData(e, "identity", keep);
    person.m = Math.max(now, (e.m || 0) + 1);
    return { person: person, docs: docs };
  }

  // ---------- 4d. Barcodes of membership cards (PW-K2) ----------
  // → modules (1 = bar, 0 = space, no quiet zone) or null when the
  // text cannot be written in that code. Drawn by the app on a canvas.
  var C128 = ("212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 " +
    "122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 " +
    "322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 " +
    "132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 " +
    "332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 " +
    "142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 " +
    "212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 " +
    "211214 211232 2331112").split(" ");
  function widths(w) {
    var out = [];
    for (var i = 0; i < w.length; i++) for (var n = +w.charAt(i); n > 0; n--) out.push(i % 2 ? 0 : 1);
    return out;
  }
  // Code 128: digits only (even count) in code set C, else code set B
  // (printable ASCII).
  function code128(text) {
    var x = String(text || ""), vals;
    if (!x || x.length > 80) return null;
    if (/^\d+$/.test(x) && x.length % 2 === 0) {
      vals = [105];
      for (var i = 0; i < x.length; i += 2) vals.push(+x.slice(i, i + 2));
    } else {
      vals = [104];
      for (var j = 0; j < x.length; j++) {
        var c = x.charCodeAt(j);
        if (c < 32 || c > 126) return null;
        vals.push(c - 32);
      }
    }
    var sum = vals[0];
    for (var k = 1; k < vals.length; k++) sum += vals[k] * k;
    vals.push(sum % 103);
    var out = [];
    vals.forEach(function (v) { out = out.concat(widths(C128[v])); });
    return out.concat(widths(C128[106]));
  }
  var EAN_L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
  var EAN_G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
  var EAN_R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
  var EAN_P = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
  function eanCheck(d12) {
    var sum = 0;
    for (var i = 0; i < 12; i++) sum += (+d12.charAt(i)) * (i % 2 ? 3 : 1);
    return String((10 - sum % 10) % 10);
  }
  // EAN-13: 12 digits (check digit added) or 13 with a right check digit.
  function ean13(text) {
    var d = String(text || "").replace(/[\s-]+/g, "");
    if (/^\d{12}$/.test(d)) d += eanCheck(d);
    if (!/^\d{13}$/.test(d) || eanCheck(d.slice(0, 12)) !== d.charAt(12)) return null;
    var bits = "101", par = EAN_P[+d.charAt(0)];
    for (var i = 1; i <= 6; i++) bits += (par.charAt(i - 1) === "L" ? EAN_L : EAN_G)[+d.charAt(i)];
    bits += "01010";
    for (var j = 7; j <= 12; j++) bits += EAN_R[+d.charAt(j)];
    bits += "101";
    return bits.split("").map(Number);
  }
  // The code a membership card shows: its own choice, else EAN-13 for
  // 12–13 digits that check, else Code 128. → { code, modules } | null
  function memberCode(d) {
    d = d || {};
    var num = one(d.num);
    if (!num || d.code === "qr") return null;
    if (d.code === "ean13" || (!d.code && /^\d{12,13}$/.test(num) && ean13(num))) {
      var e = ean13(num);
      if (e) return { code: "ean13", modules: e };
      if (d.code === "ean13") return null;
    }
    var c = code128(num);
    return c ? { code: "c128", modules: c } : null;
  }

  // ---------- 4e. SSH keys (PW-K2) ----------
  // An Ed25519 key in OpenSSH form from its 32-byte public key and
  // 32-byte seed (WebCrypto makes them in the app). check: a random
  // 32-bit number. → { priv (PEM text), pub ("ssh-ed25519 …"), blob }
  function b64(u8) {
    var s = "";
    for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return typeof btoa === "function" ? btoa(s) : Buffer.from(s, "binary").toString("base64");
  }
  function sshBytes(parts) {
    var len = 0, list = [];
    parts.forEach(function (p) {
      var b;
      if (typeof p === "number") b = new Uint8Array([p >>> 24 & 255, p >>> 16 & 255, p >>> 8 & 255, p & 255]);
      else if (typeof p === "string") { var t8 = new TextEncoder().encode(p); b = sshBytes([t8.length, { raw: t8 }]); }
      else if (p && p.raw) b = p.raw;
      else b = sshBytes([p.length, { raw: p }]);
      list.push(b); len += b.length;
    });
    var out = new Uint8Array(len), o = 0;
    list.forEach(function (b) { out.set(b, o); o += b.length; });
    return out;
  }
  function sshEd25519(pub, seed, comment, check) {
    if (!pub || pub.length !== 32 || !seed || seed.length !== 32) return null;
    comment = one(comment);
    var blob = sshBytes(["ssh-ed25519", pub]);
    var both = new Uint8Array(64); both.set(seed, 0); both.set(pub, 32);
    var priv = sshBytes([check >>> 0, check >>> 0, "ssh-ed25519", pub, both, comment]);
    var padN = (8 - priv.length % 8) % 8, pad = new Uint8Array(padN);
    for (var i = 0; i < padN; i++) pad[i] = i + 1;
    priv = sshBytes([{ raw: priv }, { raw: pad }]);
    var file = sshBytes([{ raw: new TextEncoder().encode("openssh-key-v1\u0000") }, "none", "none", "", 1, blob, priv]);
    both.fill(0);
    var body = b64(file).replace(/(.{70})/g, "$1\n").replace(/\n$/, "");
    priv.fill(0); file.fill(0);
    return {
      priv: "-----BEGIN OPENSSH PRIVATE KEY-----\n" + body + "\n-----END OPENSSH PRIVATE KEY-----\n",
      pub: "ssh-ed25519 " + b64(blob) + (comment ? " " + comment : ""),
      blob: blob
    };
  }
  // The key blob of a public key line ("ssh-ed25519 AAAA… comment"),
  // for its fingerprint; null when it is not one.
  function sshBlob(pubLine) {
    var m = String(pubLine || "").trim().match(/^(ssh-[a-z0-9-]+|ecdsa-sha2-[a-z0-9-]+|sk-[a-z0-9@.-]+)\s+([A-Za-z0-9+\/]+=*)/);
    if (!m) return null;
    try {
      var bin = typeof atob === "function" ? atob(m[2]) : Buffer.from(m[2], "base64").toString("binary");
      var u = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return u.length >= 8 ? u : null;
    } catch (e) { return null; }
  }
  // SHA-256 digest of the blob → "SHA256:…" (as ssh-keygen -l prints it).
  function sshFingerprint(digest) { return "SHA256:" + b64(digest).replace(/=+$/, ""); }

  // ---------- 4f. Machine-readable zone of passports and ID cards (PW-K3) ----------
  // ICAO 9303 TD1 (ID cards, 3 × 30), TD2 (2 × 36) and TD3 (passports,
  // 2 × 44), read from the text a photo gave on the device (ocrkit.js).
  // Only fields whose check digit fits are taken. → { kind: "passport"
  // | "idcard", data: { last, first, num, nat, birth, sex, exp, country } }
  // or null.
  var A3 = ("ABWAW AFGAF AGOAO AIAAI ALAAX ALBAL ANDAD AREAE ARGAR ARMAM ASMAS ATAAQ ATFTF ATGAG AUSAU AUTAT AZEAZ BDIBI BELBE BENBJ BESBQ BFABF BGDBD BGRBG BHRBH BHSBS BIHBA BLMBL BLRBY BLZBZ BMUBM BOLBO BRABR BRBBB BRNBN BTNBT BVTBV BWABW CAFCF CANCA CCKCC CHECH CHLCL CHNCN CIVCI CMRCM CODCD COGCG COKCK COLCO COMKM CPVCV CRICR CUBCU CUWCW CXRCX CYMKY CYPCY CZECZ DEUDE DJIDJ DMADM DNKDK DOMDO DZADZ ECUEC EGYEG ERIER ESHEH ESPES ESTEE ETHET FINFI FJIFJ FLKFK FRAFR FROFO FSMFM GABGA GBRGB GEOGE GGYGG GHAGH GIBGI GINGN GLPGP GMBGM GNBGW GNQGQ GRCGR GRDGD GRLGL GTMGT GUFGF GUMGU GUYGY HKGHK HMDHM HNDHN HRVHR HTIHT HUNHU IDNID IMNIM INDIN IOTIO IRLIE IRNIR IRQIQ ISLIS ISRIL ITAIT JAMJM JEYJE JORJO JPNJP KAZKZ KENKE KGZKG KHMKH KIRKI KNAKN KORKR KWTKW LAOLA LBNLB LBRLR LBYLY LCALC LIELI LKALK LSOLS LTULT LUXLU LVALV MACMO MAFMF MARMA MCOMC MDAMD MDGMG MDVMV MEXMX MHLMH MKDMK MLIML MLTMT MMRMM MNEME MNGMN MNPMP MOZMZ MRTMR MSRMS MTQMQ MUSMU MWIMW MYSMY MYTYT NAMNA NCLNC NERNE NFKNF NGANG NICNI NIUNU NLDNL NORNO NPLNP NRUNR NZLNZ OMNOM PAKPK PANPA PCNPN PERPE PHLPH PLWPW PNGPG POLPL PRIPR PRKKP PRTPT PRYPY PSEPS PYFPF QATQA REURE ROURO RUSRU RWARW SAUSA SDNSD SENSN SGPSG SGSGS SHNSH SJMSJ SLBSB SLESL SLVSV SMRSM SOMSO SPMPM SRBRS SSDSS STPST SURSR SVKSK SVNSI SWESE SWZSZ SXMSX SYCSC SYRSY TCATC TCDTD TGOTG THATH TJKTJ TKLTK TKMTM TLSTL TONTO TTOTT TUNTN TURTR TUVTV TWNTW TZATZ UGAUG UKRUA UMIUM URYUY USAUS UZBUZ VATVA VCTVC VENVE VGBVG VIRVI VNMVN VUTVU WLFWF WSMWS YEMYE ZAFZA ZMBZM ZWEZW").split(" ");
  var MRZ_CC = { D: "DE", RKS: "XK" };
  for (var ai = 0; ai < A3.length; ai++) MRZ_CC[A3[ai].slice(0, 3)] = A3[ai].slice(3);
  function mrzCountry(c) { return MRZ_CC[String(c || "").replace(/<+$/, "")] || ""; }
  // Greek capitals that look like Latin ones (an OCR that knows Greek).
  var LOOK = { "Α": "A", "Β": "B", "Ε": "E", "Ζ": "Z", "Η": "H", "Ι": "I", "Κ": "K", "Μ": "M", "Ν": "N", "Ο": "O",
               "Ρ": "P", "Τ": "T", "Υ": "Y", "Χ": "X", "«": "<", "‹": "<", "≪": "<" };
  function mrzVal(c) {
    if (c === "<") return 0;
    var n = c.charCodeAt(0);
    if (n >= 48 && n <= 57) return n - 48;
    if (n >= 65 && n <= 90) return n - 55;
    return -1;
  }
  function mrzCheck(s) {
    var sum = 0, w = [7, 3, 1];
    for (var i = 0; i < s.length; i++) { var v = mrzVal(s.charAt(i)); if (v < 0) return -1; sum += v * w[i % 3]; }
    return sum % 10;
  }
  var TO_DIGIT = { O: "0", Q: "0", D: "0", I: "1", L: "1", Z: "2", S: "5", G: "6", B: "8", T: "7" };
  var TO_LETTER = { "0": "O", "1": "I", "2": "Z", "5": "S", "6": "G", "7": "T", "8": "B" };
  function digitsOnly(s) { return s.replace(/[A-Z]/g, function (c) { return TO_DIGIT[c] || c; }); }
  // s with its check digit c fits? (OCR letters in the digit places fixed)
  function fits(s, c, numeric) {
    var x = numeric ? digitsOnly(s) : s, d = digitsOnly(c);
    return /^\d$/.test(d) && mrzCheck(x) === +d ? x : null;
  }
  function mrzDate(yymmdd, future, nowMs) {
    if (!/^\d{6}$/.test(yymmdd || "")) return "";
    var yy = +yymmdd.slice(0, 2), cy = new Date(nowMs || Date.now()).getUTCFullYear() % 100;
    var y = future ? 2000 + yy : (yy > cy ? 1900 + yy : 2000 + yy);
    return normDate(y + "-" + yymmdd.slice(2, 4) + "-" + yymmdd.slice(4, 6));
  }
  function mrzNames(s) {
    // names hold no digits: OCR digits back to the letters they look like
    // and the filler read as K or L at the end: cut there
    var p = String(s || "").replace(/[0125678]/g, function (c) { return TO_LETTER[c]; })
      .replace(/<[<KL]{4,}.*$/, "").replace(/<[<KL]*$/, "").replace(/<+$/, "").split("<<");
    function w(x) { return (x || "").replace(/<+/g, " ").trim(); }
    return { last: w(p[0]), first: w(p.slice(1).join(" ")) };
  }
  function mrzLines(text) {
    var out = [];
    String(text || "").toUpperCase().split(/\r?\n/).forEach(function (ln) {
      var x = ln.replace(/[ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ«‹≪]/g, function (c) { return LOOK[c]; }).replace(/\s+/g, "")
        // OCR often reads the < filler as K: a run of them, or one between fillers
        .replace(/K{3,}/g, function (m) { return m.replace(/K/g, "<"); }).replace(/<K(?=<)/g, "<<");
      if (x.length >= 28 && /^[A-Z0-9<]+$/.test(x) && x.indexOf("<") >= 0) out.push(x);
    });
    return out;
  }
  function pad(s, n) { s = s.slice(0, n); while (s.length < n) s += "<"; return s; }
  function parseMrz(text, nowMs) {
    var L = mrzLines(text), r = null;
    for (var i = 0; i < L.length && !r; i++) {
      if (i + 2 < L.length && Math.abs(L[i].length - 30) <= 2 && Math.abs(L[i + 1].length - 30) <= 2) r = td1(pad(L[i], 30), pad(L[i + 1], 30), pad(L[i + 2], 30), nowMs);
      if (!r && i + 1 < L.length && L[i].length >= 40) r = td23(pad(L[i], 44), pad(L[i + 1], 44), 44, nowMs);
      if (!r && i + 1 < L.length && Math.abs(L[i].length - 36) <= 2) r = td23(pad(L[i], 36), pad(L[i + 1], 36), 36, nowMs);
    }
    return r;
  }
  function result(kind, o, nowMs) {
    var num = fits(o.num, o.numC, false) || fits(o.num.replace(/O/g, "0"), o.numC, false);
    var birth = fits(o.birth, o.birthC, true), exp = fits(o.exp, o.expC, true);
    if (!num && !birth && !exp) return null;
    var n = mrzNames(o.names), sex = o.sex === "F" || o.sex === "M" ? o.sex : (o.sex === "<" || o.sex === "X" ? "X" : "");
    var d = { last: n.last, first: n.first };
    if (num) d.num = num.replace(/<+$/, "");
    if (mrzCountry(o.nat)) d.nat = mrzCountry(o.nat);
    if (birth) d.birth = mrzDate(birth, false, nowMs);
    if (sex) d.sex = sex;
    if (exp) d.exp = mrzDate(exp, true, nowMs);
    if (mrzCountry(o.iss)) d.country = mrzCountry(o.iss);
    if (kind === "idcard") delete d.nat, delete d.sex;
    Object.keys(d).forEach(function (k) { if (!d[k]) delete d[k]; });
    return { kind: kind, data: d, checked: { num: !!num, birth: !!birth, exp: !!exp } };
  }
  function td1(a, b, c, nowMs) {
    if (!/^[AIC]/.test(a)) return null;
    return result("idcard", { iss: a.slice(2, 5), num: a.slice(5, 14), numC: a.charAt(14),
      birth: b.slice(0, 6), birthC: b.charAt(6), sex: b.charAt(7), exp: b.slice(8, 14), expC: b.charAt(14),
      nat: b.slice(15, 18), names: c }, nowMs);
  }
  function td23(a, b, len, nowMs) {
    if (!/^[PIAC]/.test(a)) return null;
    return result(a.charAt(0) === "P" ? "passport" : "idcard", { iss: a.slice(2, 5), names: a.slice(5),
      num: b.slice(0, 9), numC: b.charAt(9), nat: b.slice(10, 13), birth: b.slice(13, 19), birthC: b.charAt(19),
      sex: b.charAt(20), exp: b.slice(21, 27), expC: b.charAt(27) }, nowMs);
  }

  // ---------- 4g. Encrypted photos of a card or document (PW-K5) ----------
  // A photo is a file on the orOS disk (Files, synced like any file by
  // the person's cloud), encrypted on this device with its own random
  // AES-256-GCM key; the key lives only in the entry, a hidden reserved
  // field "oros:ph.<id>" = "1|<key base64>|<type>", so the photo opens
  // only from the unlocked vault. File: "OPWP" + version 1 + 12-byte IV
  // + ciphertext (the id is the additional data, so a file cannot be
  // passed off as another photo). The picture is drawn again on a
  // canvas first: no EXIF, no location. Older orOS builds keep the
  // field (reserved) and show nothing.
  var PHOTO_PRE = "oros:ph.", PHOTO_DIR = "/internal/Passwords/Photos", PHOTO_MAX = 6;
  var PHOTO_ID = /^[0-9a-f]{16}$/, PHOTO_KEY = /^[A-Za-z0-9+\/]{43}=$/, PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
  var PHOTO_KINDS = ["card", "identity", "idcard", "passport", "license", "health", "bank", "member", "software", "custom", "note"];
  var PHOTO_MAGIC = [79, 80, 87, 80, 1];
  function isPhotoField(n) { return typeof n === "string" && n.slice(0, PHOTO_PRE.length) === PHOTO_PRE; }
  function photoPath(id) { return PHOTO_ID.test(id || "") ? PHOTO_DIR + "/" + id + ".enc" : null; }
  function photoField(id, key, type) {
    if (!PHOTO_ID.test(id || "") || !PHOTO_KEY.test(key || "") || PHOTO_TYPES.indexOf(type) < 0) return null;
    return { h: 1, n: PHOTO_PRE + id, v: "1|" + key + "|" + type };
  }
  function photosOf(e) {
    var out = [], seen = {};
    (e && Array.isArray(e.fields) ? e.fields : []).forEach(function (f) {
      if (!f || !isPhotoField(f.n) || out.length >= PHOTO_MAX) return;
      var id = f.n.slice(PHOTO_PRE.length), p = String(f.v || "").split("|");
      if (!PHOTO_ID.test(id) || seen[id] || p[0] !== "1" || !PHOTO_KEY.test(p[1] || "") || PHOTO_TYPES.indexOf(p[2]) < 0) return;
      seen[id] = 1;
      out.push({ id: id, path: photoPath(id), key: p[1], type: p[2] });
    });
    return out;
  }
  function photoPack(iv, ct) {
    var out = new Uint8Array(PHOTO_MAGIC.length + 12 + ct.length);
    out.set(PHOTO_MAGIC, 0); out.set(iv, PHOTO_MAGIC.length); out.set(ct, PHOTO_MAGIC.length + 12);
    return out;
  }
  function photoUnpack(u8) {
    if (!u8 || u8.length < PHOTO_MAGIC.length + 12 + 16) return null;
    for (var i = 0; i < PHOTO_MAGIC.length; i++) if (u8[i] !== PHOTO_MAGIC[i]) return null;
    return { iv: u8.slice(PHOTO_MAGIC.length, PHOTO_MAGIC.length + 12), ct: u8.slice(PHOTO_MAGIC.length + 12) };
  }

  // ---------- 5. Labelled fields → types ----------
  // Labels (lower case, spaces collapsed) the importers and older
  // conversions write; → [kind, key].
  var LABELS = {};
  function lab(kind, key, names) { names.forEach(function (n) { LABELS[kind + "|" + n] = key; }); }
  lab("card", "holder", ["cardholder name", "cardholder", "name on card", "card holder", "cardholdername"]);
  lab("card", "num", ["number", "card number", "cardnumber", "credit card number", "ccnumber"]);
  lab("card", "cvv", ["security code", "cvv", "cvc", "cvv2", "verification number", "verification code", "card security code"]);
  lab("card", "pin", ["pin", "pin code"]);
  lab("card", "exp", ["expiry date", "expiration date", "expiry", "expires", "expiration", "exp date", "valid until", "expirydate"]);
  lab("card", "_m", ["expiry month", "expiration month", "exp month"]);
  lab("card", "_y", ["expiry year", "expiration year", "exp year"]);
  lab("card", "_brand", ["brand", "card type", "type"]);
  lab("card", "bank", ["bank", "issuer", "issuing bank", "bank name"]);
  lab("identity", "honor", ["title"]);
  lab("identity", "first", ["first name", "firstname", "given name"]);
  lab("identity", "middle", ["middle name", "middlename", "initial"]);
  lab("identity", "last", ["last name", "lastname", "surname", "family name"]);
  lab("identity", "_full", ["full name", "fullname", "name"]);
  lab("identity", "birth", ["birth date", "birthdate", "date of birth", "birthday", "dob"]);
  lab("identity", "email", ["email", "e-mail", "email address"]);
  lab("identity", "phone", ["phone", "phone number", "telephone", "mobile", "home phone", "cell phone", "mobile phone", "phonenumber"]);
  lab("identity", "company", ["company", "organization", "organisation", "employer"]);
  lab("identity", "idno", ["id card number", "id number", "identity card", "national id", "id card"]);
  lab("identity", "idexp", ["id card expiry"]);
  lab("identity", "pass", ["passport number", "passport"]);
  lab("identity", "passexp", ["passport expiry"]);
  lab("identity", "lic", ["license number", "licence number", "driver license", "driver's license", "driving license", "driving licence", "license"]);
  lab("identity", "licexp", ["license expiry", "licence expiry"]);
  lab("identity", "tax", ["tax number", "tax id", "tin", "vat number", "afm"]);
  lab("identity", "ssn", ["ssn", "social security number", "amka", "national insurance number"]);
  lab("identity", "ins", ["insurance number", "ama"]);
  lab("identity", "iban", ["iban", "bank account", "bank account number"]);
  lab("address", "street", ["address 1", "address1", "address", "street", "address line 1", "street address"]);
  lab("address", "line2", ["address 2", "address2", "address 3", "address3", "address line 2", "address line 3"]);
  lab("address", "floor", ["floor"]);
  lab("address", "city", ["city", "town"]);
  lab("address", "zip", ["postal code", "postcode", "zip", "zip code", "zipcode", "postalcode"]);
  lab("address", "region", ["state", "region", "province", "county", "state / province"]);
  lab("address", "country", ["country"]);

  function norm(n) { return String(n || "").toLowerCase().replace(/\s+/g, " ").trim(); }
  function keyFor(kind, n) { var k = LABELS[kind + "|" + norm(n)]; return k === undefined ? null : k; }

  // A login entry whose custom fields came from a card / identity of
  // another manager (or an older orOS import) → "card" | "identity" |
  // null. Only entries with no user name, password or 2FA qualify.
  function legacyKind(e) {
    if (!e || kindOf(e) !== "login" || e.user || e.pw || e.totp) return null;
    var f = (e.fields || []).filter(function (x) { return x && !isReserved(x.n); });
    var card = f.filter(function (x) { return keyFor("card", x.n); });
    var cardCore = card.some(function (x) { var k = keyFor("card", x.n); return k === "num" || k === "cvv"; });
    if (cardCore && card.length >= 2) return "card";
    var idn = f.filter(function (x) { return keyFor("identity", x.n) || keyFor("address", x.n); });
    var idCore = idn.some(function (x) { var k = keyFor("identity", x.n); return k === "first" || k === "last" || k === "_full" || k === "pass" || k === "ssn"; });
    if (idCore && idn.length >= 2) return "identity";
    return null;
  }

  // entry + kind ("card" | "identity" | "note") → [entries]. An
  // identity with an address becomes an identity and an address
  // (second id = idFor(first id)). Fields that fit no typed value stay
  // the person's own fields. A note keeps its text in `notes`.
  function fromLabels(e, kind, idFor) {
    if (!e || kindOf(e) !== "login") return [e];
    var tk = typedLabel(e);
    if (tk) return [fromEnLabels(e, tk)];
    if (K2.indexOf(kind) >= 0) return [fromEnLabels(e, kind)];
    if (kind === "note") {
      if (e.user || e.pw || e.totp || (e.urls && e.urls.length)) return [e];
      return [withData(e, "note", {}, e.fields || [])];
    }
    if (kind !== "card" && kind !== "identity") return [e];
    var data = {}, addr = {}, own = [], extra = {};
    (e.fields || []).forEach(function (f) {
      if (!f) return;
      var k = keyFor(kind, f.n);
      if (k && k.charAt(0) === "_") { if (!extra[k]) { extra[k] = f.v; return; } }
      else if (k && !data[k]) { data[k] = f.v; return; }
      if (kind === "identity") {
        var a = keyFor("address", f.n);
        if (a === "line2" && addr.line2) { addr.line2 += ", " + one(f.v); return; }
        if (a && !addr[a]) { addr[a] = f.v; return; }
      }
      own.push(f);
    });
    if (kind === "card") {
      if (!data.exp && extra._m && extra._y) data.exp = one(extra._m) + "/" + one(extra._y);
      else if (extra._m || extra._y) {
        if (extra._m) own.push({ h: 0, n: "Expiry month", v: extra._m });
        if (extra._y) own.push({ h: 0, n: "Expiry year", v: extra._y });
      }
      if (extra._brand && !brand(data.num)) own.push({ h: 0, n: "Brand", v: extra._brand });
    }
    if (kind === "identity" && extra._full) {
      if (!data.first && !data.last) {
        var parts = one(extra._full).split(" ");
        if (parts.length > 1) { data.last = parts.pop(); data.first = parts.join(" "); } else data.first = parts[0];
      } else own.push({ h: 0, n: "Full name", v: extra._full });
    }
    // An identity that holds only a name (and a phone) next to an
    // address is an address (that is also how an address exports).
    var onlyName = Object.keys(data).every(function (k) { return k === "first" || k === "middle" || k === "last" || k === "phone"; });
    if (kind === "identity" && Object.keys(addr).length && onlyName) {
      addr.name = fullName(data);
      if (data.phone && !addr.phone) addr.phone = data.phone;
      return [withData(e, "address", addr, own)];
    }
    var out = withData(e, kind, data, own);
    var list = [out];
    if (kind === "identity" && Object.keys(addr).length) {
      var a2 = JSON.parse(JSON.stringify(e));
      a2.id = idFor ? idFor(e.id) : e.id;
      a2.notes = ""; a2.tags = (e.tags || []).slice(); a2.fav = 0;
      a2.title = (e.title ? e.title + " · " : "") + "Address";
      addr.name = fullName(data) || "";
      list.push(withData(a2, "address", addr, []));
    }
    return list;
  }

  // A PW-K2 kind named by an "orOS type" field (our own export).
  function typedLabel(e) {
    var f = (e.fields || []).filter(function (x) { return x && norm(x.n) === norm(TYPE_LABEL); })[0];
    var k = f ? one(f.v) : "";
    return K2.indexOf(k) >= 0 ? k : "";
  }
  // Fields named with the English labels of a PW-K2 kind → that kind.
  function fromEnLabels(e, kind) {
    var pre = PRE[kind] + ".", data = {}, own = [];
    (e.fields || []).forEach(function (f) {
      if (!f || norm(f.n) === norm(TYPE_LABEL)) return;
      var key = null;
      specOf(kind).forEach(function (s) { if (!key && norm(EN[pre + s.k]) === norm(f.n)) key = s.k; });
      if (key && !data[key]) data[key] = f.v; else own.push(f);
    });
    if (kind === "custom" && !data.type) data.type = "";
    return withData(e, kind, data, own);
  }

  // ---------- 6. Bitwarden ----------
  function enLabel(kind, key) { return EN[PRE[kind] + "." + key] || key; }
  // entry → { type, card?|identity?|secureNote?, fields[] } (extra
  // typed values go to custom fields under their English names).
  function toBitwardenItem(e) {
    var kind = kindOf(e), d = dataOf(e), extra = [];
    function more(key, hidden) { if (d[key]) extra.push({ name: enLabel(kind, key), value: d[key], type: hidden ? 1 : 0, linkedId: null }); }
    var own = visibleFields(e).map(function (f) { return { name: f.n, value: f.v, type: f.h ? 1 : 0, linkedId: null }; });
    if (kind === "card") {
      var p = parseExp(d.exp);
      more("pin", 1); more("bank", 0);
      if (d.exp && !p) more("exp", 0);
      return { type: 3, fields: extra.concat(own), card: {
        cardholderName: d.holder || null, brand: BRAND_NAME[brand(d.num)] || null, number: d.num ? digits(d.num) : null,
        expMonth: p ? String(p.m) : null, expYear: p ? String(p.y) : null, code: d.cvv || null } };
    }
    if (kind === "identity") {
      ["birth", "idno", "idexp", "passexp", "licexp", "tax", "ins", "iban"].forEach(function (k) {
        var s = specOf("identity").filter(function (x) { return x.k === k; })[0];
        more(k, s && s.h);
      });
      return { type: 4, fields: extra.concat(own), identity: idObj({
        title: d.honor, firstName: d.first, middleName: d.middle, lastName: d.last, company: d.company,
        email: d.email, phone: d.phone, ssn: d.ssn, passportNumber: d.pass, licenseNumber: d.lic }) };
    }
    if (kind === "address") {
      more("floor", 0);
      return { type: 4, fields: extra.concat(own), identity: idObj({
        firstName: d.name, address1: d.street, address2: d.line2, city: d.city, state: d.region,
        postalCode: d.zip, country: d.country, phone: d.phone }) };
    }
    if (kind === "note") return { type: 2, fields: own, secureNote: { type: 0 } };
    if (kind === "ssh") {
      more("pass", 1);
      return { type: 5, fields: extra.concat(own), sshKey: {
        privateKey: d.priv || null, publicKey: d.pub || null, keyFingerprint: d.fp || null } };
    }
    if (K2.indexOf(kind) >= 0) {
      // Bitwarden has no such type: a secure note whose fields carry the
      // values under their English names and the orOS type (read back
      // on an import into orOS).
      extra.push({ name: TYPE_LABEL, value: kind, type: 0, linkedId: null });
      specOf(kind).forEach(function (s) { more(s.k, s.h); });
      return { type: 2, fields: extra.concat(own), secureNote: { type: 0 } };
    }
    return null;
  }
  var BW_ID_KEYS = ["title", "firstName", "middleName", "lastName", "address1", "address2", "address3", "city", "state",
                    "postalCode", "country", "company", "email", "phone", "ssn", "username", "passportNumber", "licenseNumber"];
  function idObj(o) { var out = {}; BW_ID_KEYS.forEach(function (k) { out[k] = o[k] || null; }); return out; }

  var PmKinds = {
    version: "1.2.0", KINDS: KINDS, K2: K2, PRE: PRE, SPEC: SPEC, EN: EN, KIND_FIELD: KIND_FIELD, BRAND_NAME: BRAND_NAME,
    COUNTRIES: COUNTRIES, TYPE_LABEL: TYPE_LABEL, URL_KINDS: URL_KINDS,
    status: status, expiries: expiries, wifiQr: wifiQr, parseWifiQr: parseWifiQr, splitIdentity: splitIdentity,
    code128: code128, ean13: ean13, memberCode: memberCode,
    sshEd25519: sshEd25519, sshBlob: sshBlob, sshFingerprint: sshFingerprint,
    parseMrz: parseMrz, mrzCheck: mrzCheck,
    PHOTO_PRE: PHOTO_PRE, PHOTO_DIR: PHOTO_DIR, PHOTO_MAX: PHOTO_MAX, PHOTO_KINDS: PHOTO_KINDS, isPhotoField: isPhotoField,
    photoPath: photoPath, photoField: photoField, photosOf: photosOf, photoPack: photoPack, photoUnpack: photoUnpack,
    isReserved: isReserved, fieldName: fieldName, specOf: specOf, kindOf: kindOf, dataOf: dataOf,
    userFields: userFields, visibleFields: visibleFields, withData: withData, hasContent: hasContent,
    digits: digits, luhn: luhn, brand: brand, last4: last4, groupNum: groupNum, parseExp: parseExp,
    expShort: expShort, expStatus: expStatus, normDate: normDate, dateStatus: dateStatus,
    countryCode: countryCode, addressLines: addressLines, fullName: fullName, summary: summary,
    legacyKind: legacyKind, fromLabels: fromLabels, toBitwardenItem: toBitwardenItem
  };
  if (NODE) module.exports = PmKinds;
  else root.PmKinds = PmKinds;
})(this);
