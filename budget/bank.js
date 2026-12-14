// ============================================================
// orOS Budget — bank statement core (budget/bank.js)
// i18n-inline-ok: Greek bank-statement words (column names, month abbreviations, transaction kinds) and letter folding are parser data, no UI text
// Pure logic, no DOM, no storage: loaded by budget/index.html as
// window.OrosBudgetBank and by tests/budget-bank.test.js in Node.
//   1. Text: decode (UTF-8 / UTF-16 / windows-1253 sniff), fold
//   2. Numbers and dates of any bank (1.234,56 · 1,234.56 ·
//      dd/mm/yyyy · mm/dd/yyyy · yyyy-mm-dd · 14 Oct 2026)
//   3. CSV: separator, header row, column guess, rows
//   4. OFX / QFX, QIF, CAMT.053 (also .052 / .054), MT940 (and
//      MT942), PayPal's activity CSV, Revolut's statement CSV
//   5. Rules: match (longest "contains" wins), apply, re-run
//   6. Plan: ids, duplicates (same id, FITID, or same account +
//      date + amount + similar text), deleted earlier, skipped;
//      money already in Budget another way: an Invoices payment, a
//      transfer between own accounts, the other side of a PayPal
//      payment (BK-1), a shop record or a shop payout (Production
//      Ledger)
// Nothing here runs imported code: files are read as text only.
// ============================================================
(function (root) {
  "use strict";

  var MAX_ROWS = 5000;
  var MAX_CENTS = 100000000000;
  var NOTE_LEN = 140;

  // ---------- 1. Text ----------
  function decoderOk(enc) {
    try { new TextDecoder(enc); return true; } catch (e) { return false; }
  }
  // Greek single-byte text (windows-1253 / iso-8859-7) has long runs
  // of high bytes (every letter is one); Western text has the odd
  // accented letter between ASCII ones.
  function sniffLegacy(b) {
    var high = 0, paired = 0, greekRange = 0;
    for (var i = 0; i < b.length; i++) {
      if (b[i] < 0x80) continue;
      high++;
      if (b[i] >= 0xB6 && b[i] <= 0xFE) greekRange++;
      if ((i > 0 && b[i - 1] >= 0x80) || (i + 1 < b.length && b[i + 1] >= 0x80)) paired++;
    }
    if (!high) return "windows-1252";
    return paired / high >= 0.5 && greekRange / high >= 0.8 ? "windows-1253" : "windows-1252";
  }
  // bytes (Uint8Array) → { text, enc }. enc "auto" sniffs: BOM, then
  // strict UTF-8, then an XML/OFX charset declaration, then Greek vs
  // Western single-byte.
  function decode(bytes, enc) {
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    var use = enc && enc !== "auto" ? enc : "";
    if (!use) {
      if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) use = "utf-8";
      else if (b[0] === 0xFF && b[1] === 0xFE) use = "utf-16le";
      else if (b[0] === 0xFE && b[1] === 0xFF) use = "utf-16be";
    }
    if (!use) {
      try { return { text: new TextDecoder("utf-8", { fatal: true }).decode(b), enc: "utf-8" }; } catch (e) {}
      var head = "";
      for (var i = 0; i < Math.min(b.length, 400); i++) head += String.fromCharCode(b[i]);
      var m = /encoding=[\x22\x27]([\w.:-]+)[\x22\x27]/i.exec(head) || /CHARSET:\s*([\w-]+)/i.exec(head);
      if (m) {
        var c = m[1].toLowerCase();
        if (/^\d{4}$/.test(c)) c = "windows-" + c;
        if (c === "iso-8859-7" || c === "windows-1253" || c === "windows-1252" || c === "iso-8859-1") use = c;
      }
      if (!use) use = sniffLegacy(b);
    }
    if (!decoderOk(use)) use = "utf-8";
    var text = new TextDecoder(use).decode(b);
    return { text: text.charAt(0) === "﻿" ? text.slice(1) : text, enc: use };
  }

  // Case-, accent- and final-sigma-free form for matching.
  function fold(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
      .replace(/ς/g, "σ").replace(/\s+/g, " ").trim();
  }
  function clean(s, max) {
    return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max || NOTE_LEN);
  }

  // ---------- 2. Numbers and dates ----------
  // Which decimal mark a column of amounts uses: "," or "." (or
  // `fallback` when nothing tells, e.g. only whole numbers).
  function detectDec(values, fallback) {
    var com = 0, dot = 0;
    values.forEach(function (v) {
      var s = String(v || "").replace(/[^0-9.,]/g, "");
      if (/\d,\d{1,2}$/.test(s) || /\.\d{3},/.test(s)) com++;
      else if (/\d\.\d{1,2}$/.test(s) || /,\d{3}\./.test(s)) dot++;
    });
    if (com > dot) return ",";
    if (dot > com) return ".";
    return fallback === "," ? "," : ".";
  }
  // "−1.234,56 €", "(12.50)", "12,50-", "12.50 DR" → signed cents;
  // "" / not a number → null. Rounds to the cent.
  function parseMoney(v, dec) {
    var s = String(v == null ? "" : v).trim();
    if (!s) return null;
    var neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/\s*(dr|db|debit)\.?$/i.test(s)) { neg = true; s = s.replace(/\s*(dr|db|debit)\.?$/i, ""); }
    else s = s.replace(/\s*(cr|credit)\.?$/i, "");
    s = s.replace(/[A-Za-z€$£¥₺  \s\x27’]/g, "");
    if (/^[-−–]/.test(s)) { neg = !neg; s = s.slice(1); }
    else if (/[-−–]$/.test(s)) { neg = !neg; s = s.slice(0, -1); }
    else if (/^\+/.test(s)) s = s.slice(1);
    if (!/^[0-9.,]+$/.test(s) || !/[0-9]/.test(s)) return null;
    if (dec === ",") s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
    if (!/^\d*\.?\d*$/.test(s)) return null;
    var parts = s.split("."), whole = parts[0] || "0", frac = (parts[1] || "") + "000";
    var cents = Number(whole) * 100 + Number(frac.slice(0, 2)) + (Number(frac.charAt(2)) >= 5 ? 1 : 0);
    if (!isFinite(cents) || cents > MAX_CENTS) return null;
    return neg && cents ? -cents : cents;
  }

  var MON = {};
  ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].forEach(function (m, i) { MON[m] = i + 1; });
  ["ιαν", "φεβ", "μαρ", "απρ", "μαι", "ιουν", "ιουλ", "αυγ", "σεπ", "οκτ", "νοε", "δεκ"].forEach(function (m, i) { MON[m] = i + 1; });
  MON.sept = 9;
  function monthWord(w) {
    var f = fold(w).replace(/\.$/, "");
    if (MON[f]) return MON[f];
    if (MON[f.slice(0, 4)]) return MON[f.slice(0, 4)];
    return MON[f.slice(0, 3)] || 0;
  }
  function ymd(y, m, d) {
    if (y < 100) y += 2000;
    if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1) return null;
    var dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    if (d > dim) return null;
    return y + "-" + (m < 10 ? "0" : "") + m + "-" + (d < 10 ? "0" : "") + d;
  }
  // A date in any common shape → "YYYY-MM-DD" | null. order: "dmy"
  // (Greece, most of Europe), "mdy" (USA) or "ymd"; only used when
  // the shape itself does not tell.
  function parseDate(v, order) {
    var s = String(v == null ? "" : v).trim().replace(/\x27/g, "/");
    var m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[T\s])/.exec(s);
    if (m) return ymd(+m[1], +m[2], +m[3]);
    m = /^(\d{4})(\d{2})(\d{2})(?:$|[\d.\[T\s])/.exec(s);
    if (m && +m[1] >= 1900) return ymd(+m[1], +m[2], +m[3]);
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:$|[T\s,])/.exec(s);
    if (m) {
      var a = +m[1], b = +m[2], y = +m[3];
      return order === "mdy" ? ymd(y, a, b) : ymd(y, b, a);
    }
    m = /^(\d{1,2})[-/. ]+([^\d\s/.,-]{3,})\.?[-/. ]+(\d{4}|\d{2})(?:$|[T\s,])/.exec(s);
    if (m && monthWord(m[2])) return ymd(+m[3], monthWord(m[2]), +m[1]);
    m = /^([^\d\s/.,-]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})(?:$|[T\s,])/.exec(s);
    if (m && monthWord(m[1])) return ymd(+m[3], monthWord(m[1]), +m[2]);
    return null;
  }
  // "dmy" | "mdy" | "ymd" from sample values: a first number over 12
  // means day-first, a second over 12 month-first; else `fallback`.
  function detectDateOrder(values, fallback) {
    var dmy = 0, mdy = 0, iso = 0;
    values.forEach(function (v) {
      var s = String(v || "").trim().replace(/\x27/g, "/");
      if (/^\d{4}[-/.]?\d{1,2}/.test(s) && !/^\d{1,2}[-/.]/.test(s)) { iso++; return; }
      var m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(s);
      if (!m) return;
      if (+m[1] > 12) dmy++;
      else if (+m[2] > 12) mdy++;
    });
    if (dmy > mdy) return "dmy";
    if (mdy > dmy) return "mdy";
    if (iso && !dmy && !mdy) return "ymd";
    return fallback === "mdy" ? "mdy" : "dmy";
  }

  // ---------- 3. CSV ----------
  function parseCsv(text, sep) {
    var rows = [], row = [], cell = "", q = false, i = 0, n = text.length;
    for (; i < n; i++) {
      var ch = text.charAt(i);
      if (q) {
        if (ch === '"') {
          if (text.charAt(i + 1) === '"') { cell += '"'; i++; } else q = false;
        } else cell += ch;
      } else if (ch === '"' && cell.trim() === "") { q = true; cell = ""; }
      else if (ch === sep) { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text.charAt(i + 1) === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
        if (rows.length > MAX_ROWS + 60) break;
      } else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.map(function (r) { return r.map(function (c) { return c.trim(); }); })
      .filter(function (r) { return r.some(function (c) { return c !== ""; }); });
  }
  function modal(nums) {
    var cnt = {}, best = 0, bestN = 0;
    nums.forEach(function (x) { cnt[x] = (cnt[x] || 0) + 1; });
    Object.keys(cnt).forEach(function (k) {
      if (cnt[k] > bestN || (cnt[k] === bestN && +k > best)) { best = +k; bestN = cnt[k]; }
    });
    return { v: best, n: bestN };
  }
  var SEPS = [";", ",", "\t", "|"];
  function guessSep(text) {
    var sample = text.split(/\r?\n/).filter(function (l) { return l.trim(); }).slice(0, 40).join("\n");
    var best = ",", score = -1;
    SEPS.forEach(function (sep) {
      var rows = parseCsv(sample, sep);
      if (!rows.length) return;
      var md = modal(rows.map(function (r) { return r.length; }));
      if (md.v < 2) return;
      var sc = md.n / rows.length * 100 + Math.min(md.v, 12);
      if (sc > score) { score = sc; best = sep; }
    });
    return best;
  }
  function isDateCell(v) { return !!parseDate(v, "dmy") || !!parseDate(v, "mdy"); }
  function isMoneyCell(v) {
    var s = String(v || "");
    return /\d/.test(s) && !/[^\d\s.,\x27’()+\-−–€$£¥]/.test(s.replace(/\b(eur|usd|gbp|chf|cr|dr)\b/gi, "")) &&
      parseMoney(s, ",") !== null && !isDateCell(s) && s.replace(/\D/g, "").length < 16;
  }
  // The header row: the first row as wide as most rows, unless that
  // row already looks like data (has a date and an amount).
  function findHeader(rows) {
    var md = modal(rows.slice(0, 200).map(function (r) { return r.length; }));
    var width = md.v, first = 0;
    for (var i = 0; i < rows.length; i++) { if (rows[i].length >= width && width > 1) { first = i; break; } }
    var r = rows[first] || [];
    var looksData = r.some(isDateCell) && r.some(function (c) { return isMoneyCell(c) && !isDateCell(c); });
    return looksData ? { header: -1, start: first, width: width } : { header: first, start: first + 1, width: width };
  }
  var KW = {
    date: ["date", "ημερομηνια", "ημ/νια", "ημ. συναλλαγης", "ημερ", "booking", "posted", "datum", "fecha", "data", "valuta", "buchungstag", "transaction date"],
    desc: ["description", "περιγραφη", "αιτιολογια", "payee", "details", "narrative", "merchant", "name", "δικαιουχος", "συναλλαγη", "λεπτομερειες", "beneficiary", "counterparty", "verwendungszweck", "libelle", "concepto", "text", "transaction"],
    memo: ["memo", "σχολια", "παρατηρησεις", "notes", "πληροφοριες"],
    amount: ["amount", "ποσο", "betrag", "importe", "montant", "value", "ποσο συναλλαγης"],
    debit: ["debit", "χρεωση", "χρεωσεις", "withdrawal", "withdrawals", "paid out", "money out", "out", "αναληψη", "soll", "outflow"],
    credit: ["credit", "πιστωση", "πιστωσεις", "deposit", "deposits", "paid in", "money in", "in", "καταθεση", "haben", "inflow"],
    sign: ["χ/π", "d/c", "dr/cr", "cr/dr", "debit/credit", "χρεωση/πιστωση", "προσημο", "sign", "πρoσημο", "type", "ειδος"],
    skip: ["balance", "υπολοιπο", "saldo", "solde", "running balance", "λογιστικο υπολοιπο"]
  };
  function kwHit(h, list) {
    var f = fold(h);
    if (!f) return 0;
    for (var i = 0; i < list.length; i++) {
      var k = list[i];
      if (f === k) return 3;
      if (k.length > 3 && f.indexOf(k) >= 0) return 2;
    }
    return 0;
  }
  var SIGN_RE = /^(d|c|dr|cr|db|debit|credit|χ|π|χρ|πι|χρεωση|πιστωση|-|\+)$/;
  function isSignWord(v) { return SIGN_RE.test(fold(v).replace(/\.$/, "")); }
  function signOf(v) {
    var f = fold(v).replace(/\.$/, "");
    if (/^(d|dr|db|debit|χ|χρ|χρεωση|-)$/.test(f)) return -1;
    if (/^(c|cr|credit|π|πι|πιστωση|\+)$/.test(f)) return 1;
    return 0;
  }
  // Does the language of the app write 12,50 (el, de, ...)? orosI18n
  // (../i18n.js, in the browser) gives the locale of a pack language.
  function decComma(lang) {
    if (lang === "el") return true;
    if (!lang || lang === "en" || lang === "en-us") return false;
    var I = typeof window !== "undefined" && window.orosI18n;
    try { return new Intl.NumberFormat(I ? I.locale(lang) : lang).format(1.5).indexOf(",") >= 0; } catch (e) { return false; }
  }
  // Guess the mapping from the header and some data rows.
  // → { cd, cp, cm, ca, cdb, ccr, cs, df, dec } (column indexes, -1 = none)
  function guessMap(rows, hd, lang) {
    var head = hd.header >= 0 ? rows[hd.header] : [];
    var data = rows.slice(hd.start, hd.start + 60);
    var W = hd.width, stats = [];
    for (var c = 0; c < W; c++) {
      var vals = data.map(function (r) { return r[c] || ""; }).filter(function (v) { return v !== ""; });
      var n = vals.length || 1;
      stats.push({
        date: vals.filter(isDateCell).length / n,
        money: vals.filter(isMoneyCell).length / n,
        sign: vals.length && vals.every(isSignWord) ? 1 : 0,
        len: vals.reduce(function (s, v) { return s + v.length; }, 0) / n,
        filled: vals.length
      });
    }
    var used = {};
    function pick(kind, test) {
      var best = -1, bs = 0;
      for (var c = 0; c < W; c++) {
        if (used[c] || kwHit(head[c], KW.skip)) continue;
        var s = kwHit(head[c], KW[kind]);
        if (s && test(stats[c]) && s > bs) { best = c; bs = s; }
      }
      if (best >= 0) used[best] = 1;
      return best;
    }
    var m = { cd: -1, cp: -1, cm: -1, ca: -1, cdb: -1, ccr: -1, cs: -1 };
    m.cd = pick("date", function (s) { return s.date >= 0.6; });
    if (m.cd < 0) for (var i = 0; i < W; i++) if (stats[i].date >= 0.8) { m.cd = i; used[i] = 1; break; }
    m.cdb = pick("debit", function (s) { return s.money >= 0.5 || !s.filled; });
    m.ccr = pick("credit", function (s) { return s.money >= 0.5 || !s.filled; });
    if (m.cdb < 0 || m.ccr < 0) {
      if (m.cdb >= 0) delete used[m.cdb];
      if (m.ccr >= 0) delete used[m.ccr];
      m.cdb = m.ccr = -1;
      m.ca = pick("amount", function (s) { return s.money >= 0.6; });
      if (m.ca < 0) {
        for (var j = W - 1; j >= 0; j--) {
          if (!used[j] && stats[j].money >= 0.8 && !kwHit(head[j], KW.skip)) { m.ca = j; used[j] = 1; break; }
        }
      }
      m.cs = pick("sign", function (s) { return s.sign === 1; });
      if (m.cs < 0) for (var k = 0; k < W; k++) if (!used[k] && stats[k].sign && stats[k].filled) { m.cs = k; used[k] = 1; break; }
    }
    m.cp = pick("desc", function (s) { return s.money < 0.9; });
    if (m.cp < 0) {
      var bl = 0;
      for (var x = 0; x < W; x++) if (!used[x] && stats[x].money < 0.5 && stats[x].date < 0.5 && stats[x].len > bl) { bl = stats[x].len; m.cp = x; }
      if (m.cp >= 0) used[m.cp] = 1;
    }
    m.cm = pick("memo", function (s) { return s.money < 0.9; });
    var dates = data.map(function (r) { return m.cd >= 0 ? r[m.cd] : ""; });
    m.df = detectDateOrder(dates, lang === "en-us" ? "mdy" : "dmy");
    var money = [];
    data.forEach(function (r) { [m.ca, m.cdb, m.ccr].forEach(function (c) { if (c >= 0 && r[c]) money.push(r[c]); }); });
    m.dec = detectDec(money, decComma(lang) ? "," : ".");
    return m;
  }
  // Rows of a CSV table → items { line, d, amt (signed cents), text, err? }.
  function csvItems(rows, start, m) {
    var out = [];
    for (var i = start; i < rows.length && out.length < MAX_ROWS; i++) {
      var r = rows[i], get = function (c) { return c >= 0 && c < r.length ? r[c] : ""; };
      var d = parseDate(get(m.cd), m.df), amt = null;
      if (m.ca >= 0) {
        amt = parseMoney(get(m.ca), m.dec);
        if (amt !== null && m.cs >= 0) {
          var sg = signOf(get(m.cs));
          if (sg) amt = sg * Math.abs(amt);
        }
      } else {
        var db = parseMoney(get(m.cdb), m.dec), cr = parseMoney(get(m.ccr), m.dec);
        if (db !== null || cr !== null) amt = Math.abs(cr || 0) - Math.abs(db || 0);
      }
      if (amt !== null && m.inv) amt = -amt;
      var text = clean([get(m.cp), m.cm >= 0 && m.cm !== m.cp ? get(m.cm) : ""].filter(Boolean).join(" · "));
      var it = { line: i + 1, d: d, amt: amt, text: text, fit: "" };
      if (!d) it.err = "date";
      else if (amt === null) it.err = "amount";
      out.push(it);
    }
    return out;
  }
  function headerSig(row) { return fold((row || []).join("|")).slice(0, 400); }

  // ---------- 4. OFX / QFX, QIF, CAMT ----------
  function xmlDecode(s) {
    return String(s).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, function (m, e) {
      var l = e.toLowerCase();
      if (l === "amp") return "&";
      if (l === "lt") return "<";
      if (l === "gt") return ">";
      if (l === "quot") return '"';
      if (l === "apos") return "'";
      var cp = l.charAt(1) === "x" ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
      return cp > 31 && cp < 0x110000 ? String.fromCodePoint(cp) : " ";
    });
  }
  // OFX 1.x is SGML (no closing tags), 2.x is XML: a value runs to
  // the next "<" or line end in both.
  function ofxTag(block, tag) {
    var m = new RegExp("<" + tag + ">\\s*([^<\\r\\n]*)", "i").exec(block);
    return m ? clean(xmlDecode(m[1]), 200) : "";
  }
  function parseOfx(text) {
    var out = { items: [], cur: ofxTag(text, "CURDEF").toUpperCase(), acct: ofxTag(text, "ACCTID") };
    var parts = text.split(/<STMTTRN>/i).slice(1);
    parts.forEach(function (p, i) {
      if (out.items.length >= MAX_ROWS) return;
      var blk = p.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0];
      var raw = ofxTag(blk, "TRNAMT");
      var dec = /,\d{1,2}$/.test(raw) && raw.indexOf(".") < 0 ? "," : ".";
      var amt = parseMoney(raw, dec);
      var dt = ofxTag(blk, "DTPOSTED") || ofxTag(blk, "DTUSER");
      var d = /^\d{8}/.test(dt) ? ymd(+dt.slice(0, 4), +dt.slice(4, 6), +dt.slice(6, 8)) : null;
      var name = ofxTag(blk, "NAME"), memo = ofxTag(blk, "MEMO");
      var txt = name && memo && fold(memo).indexOf(fold(name)) < 0 && fold(name).indexOf(fold(memo)) < 0
        ? name + " · " + memo : (name.length >= memo.length ? name : memo);
      var it = { line: i + 1, d: d, amt: amt, text: clean(txt), fit: ofxTag(blk, "FITID").slice(0, 80) };
      if (!d) it.err = "date";
      else if (amt === null) it.err = "amount";
      out.items.push(it);
    });
    return out;
  }
  // QIF: records end with "^"; D date, T/U amount, P payee, M memo.
  function qifRecords(text) {
    var recs = [], cur = {};
    text.split(/\r?\n/).forEach(function (line) {
      if (!line) return;
      var c = line.charAt(0), v = line.slice(1).trim();
      if (c === "!") return;
      if (c === "^") { if (cur.D || cur.T) recs.push(cur); cur = {}; return; }
      if ((c === "D" || c === "T" || c === "U" || c === "P" || c === "M") && cur[c] === undefined) cur[c] = v;
    });
    if (cur.D || cur.T) recs.push(cur);
    return recs.slice(0, MAX_ROWS);
  }
  function qifDates(text) { return qifRecords(text).map(function (r) { return r.D || ""; }); }
  function parseQif(text, order) {
    var recs = qifRecords(text);
    var dec = detectDec(recs.map(function (r) { return r.T || r.U || ""; }), ".");
    return { items: recs.map(function (r, i) {
      var d = parseDate(r.D || "", order || "mdy");
      var amt = parseMoney(r.T || r.U || "", dec);
      var p = r.P || "", m = r.M || "";
      var txt = p && m && fold(m).indexOf(fold(p)) < 0 ? p + " · " + m : (p || m);
      var it = { line: i + 1, d: d, amt: amt, text: clean(txt), fit: "" };
      if (!d) it.err = "date";
      else if (amt === null) it.err = "amount";
      return it;
    }), cur: "", acct: "" };
  }
  function xBlock(s, tag) {
    var m = new RegExp("<(?:[\\w.-]+:)?" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?" + tag + ">").exec(s);
    return m ? m[1] : "";
  }
  function xText(s, tag) { return clean(xmlDecode(xBlock(s, tag).replace(/<[^>]*>/g, " ")), 200); }
  function xAll(s, tag) {
    var re = new RegExp("<(?:[\\w.-]+:)?" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?" + tag + ">", "g"), out = [], m;
    while ((m = re.exec(s)) && out.length < MAX_ROWS + 1) out.push(m[1]);
    return out;
  }
  // ISO 20022 bank-to-customer statement (camt.053; .052 / .054 have
  // the same entries). One entry (Ntry) = one Budget entry.
  function parseCamt(text) {
    var stmt = xBlock(text, "Stmt") || xBlock(text, "Rpt") || xBlock(text, "Ntfctn") || text;
    var acct = xText(xBlock(stmt, "Acct"), "IBAN") || xText(xBlock(stmt, "Acct"), "Id");
    var out = { items: [], cur: "", acct: acct };
    var ccy = /<(?:[\w.-]+:)?Ccy>([A-Z]{3})</.exec(xBlock(stmt, "Acct"));
    out.cur = ccy ? ccy[1] : "";
    xAll(stmt, "Ntry").forEach(function (e, i) {
      if (out.items.length >= MAX_ROWS) return;
      var am = /<(?:[\w.-]+:)?Amt(?:\s+Ccy=\x22([A-Z]{3})\x22)?[^>]*>([^<]*)</.exec(e);
      var amt = am ? parseMoney(am[2], ".") : null;
      var ind = xText(e, "CdtDbtInd");
      if (amt !== null && ind === "DBIT") amt = -Math.abs(amt);
      var dt = xText(xBlock(e, "BookgDt"), "Dt") || xText(xBlock(e, "BookgDt"), "DtTm") ||
               xText(xBlock(e, "ValDt"), "Dt") || xText(xBlock(e, "ValDt"), "DtTm");
      var d = parseDate(dt.slice(0, 10), "ymd");
      var parties = xBlock(e, "RltdPties");
      var who = xText(xBlock(parties, ind === "DBIT" ? "Cdtr" : "Dbtr"), "Nm");
      var ustrd = xAll(e, "Ustrd").map(function (u) { return clean(xmlDecode(u), 140); }).join(" ");
      var info = xText(e, "AddtlNtryInf") || xText(e, "AddtlTxInf");
      var txt = [who, ustrd].filter(Boolean).join(" · ") || info;
      var ref = xText(e, "AcctSvcrRef") || xText(e, "NtryRef");
      if (!ref) { var e2e = xText(e, "EndToEndId"); if (e2e && e2e !== "NOTPROVIDED") ref = e2e; }
      var sts = xText(e, "Sts");
      var it = { line: i + 1, d: d, amt: amt, text: clean(txt), fit: ref.slice(0, 80), cur: am && am[1] ? am[1] : "" };
      if (!d) it.err = "date";
      else if (amt === null) it.err = "amount";
      else if (sts && !/BOOK/.test(sts)) it.err = "pending";
      out.items.push(it);
    });
    return out;
  }
  // SWIFT MT940 / MT942 (many banks' "statement for accounting
  // software"). :25: account, :60F: (or :60M:) opening balance with
  // the currency, :61: one booking, :86: its text (free, or German
  // structured ?20..?29 / ?32 ?33 name, or /NAME/ /REMI/ codes).
  function mt940Text(s) {
    var t = String(s || "").replace(/\r?\n/g, "");
    if (/\?\d\d/.test(t)) {
      var parts = {}, re = /\?(\d\d)([^?]*)/g, m;
      while ((m = re.exec(t))) parts[m[1]] = (parts[m[1]] || "") + m[2];
      var name = [parts["32"], parts["33"]].filter(Boolean).join("");
      var ref = [];
      for (var k = 20; k <= 29; k++) if (parts[String(k)]) ref.push(parts[String(k)]);
      [60, 61, 62, 63].forEach(function (k2) { if (parts[String(k2)]) ref.push(parts[String(k2)]); });
      var post = parts["00"] || "";
      var refTxt = ref.join("").replace(/^(SVWZ\+|EREF\+\S*\s*)/, "");
      return clean([name, refTxt || post].filter(Boolean).join(" · "), 200);
    }
    if (/\/(NAME|REMI|ORDP|BENM)\//.test(t)) {
      var get = function (code) {
        var mm = new RegExp("/" + code + "/(?:NAME/)?(.*?)(?=/(?:NAME|REMI|ORDP|BENM|EREF|BREF|IREF|PURP|ULTD|ULTB|ULTC|TRCD|CDTR|DBTR|ADDR)/|$)").exec(t);
        return mm ? mm[1].replace(/\/+$/, "") : "";
      };
      var who = get("NAME") || get("BENM") || get("ORDP");
      var rem = get("REMI").replace(/^USTD\/\/?/, "");
      if (who || rem) return clean([who, rem].filter(Boolean).join(" · "), 200);
    }
    return clean(t, 200);
  }
  function parseMt940(text) {
    var out = { items: [], cur: "", acct: "" };
    var lines = String(text).replace(/\r\n?/g, "\n").split("\n"), fields = [], cur = null;
    lines.forEach(function (ln) {
      var m = /^:(\d\d[A-Z]?):(.*)$/.exec(ln);
      if (m) { cur = { tag: m[1], val: m[2] }; fields.push(cur); }
      else if (cur && !/^-\}?\s*$/.test(ln) && !/^\{/.test(ln)) cur.val += "\n" + ln;
    });
    var last = null;
    fields.forEach(function (f) {
      if (f.tag === "25" && !out.acct) out.acct = clean(f.val, 60);
      else if ((f.tag === "60F" || f.tag === "60M" || f.tag === "34F") && !out.cur) {
        var c = /^[CD]?\d{6}([A-Z]{3})/.exec(f.val) || /^([A-Z]{3})/.exec(f.val);
        if (c) out.cur = c[1];
      } else if (f.tag === "61") {
        if (out.items.length >= MAX_ROWS) { last = null; return; }
        var v = f.val.split("\n");
        var m = /^(\d{2})(\d{2})(\d{2})(\d{4})?(R?[CD])([A-Z])?(\d+(?:,\d*)?)[A-Z]([A-Z0-9]{3})?([^\n]*)$/.exec(v[0]);
        var it = { line: out.items.length + 1, d: null, amt: null, text: "", fit: "" };
        if (m) {
          it.d = ymd(2000 + +m[1], +m[2], +m[3]);
          var a = parseMoney(m[7], ",");
          if (a !== null) it.amt = (m[5] === "D" || m[5] === "RC") ? -a : a;
          var refs = m[9] || "";
          var own = refs.split("//");
          var bankRef = clean(own[1] || "", 40), custRef = clean(own[0] || "", 40);
          it.fit = (bankRef || (custRef && custRef !== "NONREF" ? custRef : "")).slice(0, 80);
          if (v[1]) it.text = clean(v[1], 140);
        }
        if (!it.d) it.err = "date";
        else if (it.amt === null) it.err = "amount";
        out.items.push(it);
        last = it;
      } else if (f.tag === "86" && last) {
        var tx = mt940Text(f.val);
        last.text = clean([tx, last.text && fold(tx).indexOf(fold(last.text)) < 0 ? last.text : ""].filter(Boolean).join(" · "));
        last = null;
      }
    });
    // Two bookings with the same bank reference in one file stay two.
    var seenRef = {};
    out.items.forEach(function (it) {
      if (!it.fit) return;
      if (seenRef[it.fit]) it.fit = "";
      else seenRef[it.fit] = 1;
    });
    return out;
  }

  // PayPal › Activity › Download (CSV, "balance affecting" or all):
  // one row per money movement, columns named in the language of the
  // account. A purchase in another currency is a pair: the payment in
  // that currency and "General Currency Conversion" rows that point
  // at it (Reference Txn ID); the one in the Budget currency is what
  // left the account. Money that only moves between PayPal and the
  // person's own card or bank (funding a payment, a withdrawal) is a
  // transfer, not income or an expense: skipped, with the reason.
  var PP = {
    date: ["date", "ημερομηνια", "datum", "fecha"],
    name: ["name", "ονομα", "ονοματεπωνυμο", "nombre"],
    type: ["type", "τυπος", "typ", "tipo"],
    status: ["status", "κατασταση", "estado"],
    cur: ["currency", "νομισμα", "wahrung", "divisa", "moneda"],
    gross: ["gross", "μικτο", "μεικτο", "ακαθαριστο", "μικτο ποσο", "brutto", "bruto"],
    fee: ["fee", "χρεωση", "προμηθεια", "gebuhr", "tarifa", "comision"],
    net: ["net", "καθαρο", "καθαρο ποσο", "netto", "neto"],
    id: ["transaction id", "κωδικος συναλλαγης", "αναγνωριστικο συναλλαγης", "transaktionscode", "id de transaccion", "codigo de transaccion"],
    ref: ["reference txn id", "κωδικος συναλλαγης αναφορας", "αναγνωριστικο συναλλαγης αναφορας", "zugehoriger transaktionscode", "id. de referencia de la transaccion", "id de transaccion de referencia"],
    item: ["item title", "τιτλος αντικειμενου", "artikelbezeichnung", "titulo del objeto"],
    impact: ["balance impact", "επιπτωση στο υπολοιπο", "επιδραση στο υπολοιπο", "auswirkung auf guthaben", "impacto en el saldo"]
  };
  function ppCol(head, list) {
    var fl = list.map(fold);
    for (var i = 0; i < head.length; i++) if (fl.indexOf(fold(head[i])) >= 0) return i;
    return -1;
  }
  // A header row → the PayPal column map, or null when it is not one.
  function paypalMap(head) {
    if (!head || head.length < 6) return null;
    var m = {};
    Object.keys(PP).forEach(function (k) { m[k] = ppCol(head, PP[k]); });
    if (m.date < 0 || m.cur < 0 || m.net < 0 || m.id < 0 || (m.gross < 0 && m.fee < 0)) return null;
    return m;
  }
  var PP_DONE = /^(completed|ολοκληρωθηκε|ολοκληρωμενη|ολοκληρωμενο|abgeschlossen|completado|completada)$/;
  var PP_MOVE = /(card deposit|bank deposit|deposit to pp|withdrawal|transfer to bank|transfer from bank|user initiated withdrawal|καταθεση|αναληψη|μεταφορα σε τραπεζ|μεταφορα απο τραπεζ|bankeinzahlung|abbuchung|ruckzahlung von bank|retirada|deposito)/;
  var PP_CONV = /(currency conversion|μετατροπη νομισματ|wahrungsumrechnung|conversion de divisa)/;
  var PP_HOLD = /(hold|authori[sz]ation|δεσμευση|εξουσιοδοτηση|einbehalt|autorizacion|retencion)/;
  function paypalItems(rows, start, m, home) {
    var data = rows.slice(start), conv = {}, out = [];
    var order = detectDateOrder(data.map(function (r) { return r[m.date] || ""; }), "dmy");
    var dec = detectDec(data.map(function (r) { return r[m.net] || ""; }), ".");
    function g(r, c) { return c >= 0 && c < r.length ? r[c] : ""; }
    data.forEach(function (r) {
      var ty = fold(g(r, m.type));
      if (PP_CONV.test(ty) && m.ref >= 0 && g(r, m.ref)) {
        var ref = g(r, m.ref), cc = String(g(r, m.cur)).toUpperCase();
        (conv[ref] = conv[ref] || {})[cc] = (conv[ref][cc] || 0) + (parseMoney(g(r, m.net), dec) || 0);
      }
    });
    for (var i = 0; i < data.length && out.length < MAX_ROWS; i++) {
      var r = data[i], ty = fold(g(r, m.type)), id = clean(g(r, m.id), 80);
      var cur = String(g(r, m.cur)).toUpperCase().trim();
      var it = { line: start + i + 1, d: parseDate(g(r, m.date), order), amt: parseMoney(g(r, m.net), dec),
                 text: "", fit: id, cur: cur };
      var name = clean(g(r, m.name), 80), title = clean(g(r, m.item), 80);
      it.text = clean([name, title && fold(title) !== fold(name) ? title : ""].filter(Boolean).join(" · ") || g(r, m.type));
      var stt = fold(g(r, m.status)), imp = fold(g(r, m.impact));
      if (PP_CONV.test(ty)) continue;                     // folded into its payment below
      if (!it.d) it.err = "date";
      else if (it.amt === null) it.err = "amount";
      else if (imp === "memo" || imp === "υπομνημα" || imp === "σημειωμα" || PP_HOLD.test(ty)) it.err = "memo";
      else if (stt && !PP_DONE.test(stt)) it.err = "pending";
      else if (PP_MOVE.test(ty)) it.err = "xfer";
      else if (home && cur && cur !== home && conv[id] && conv[id][home]) {
        it.amt = conv[id][home];                          // what left the account in the Budget currency
        it.cur = home;
      }
      out.push(it);
    }
    return out;
  }
  // Revolut › Statement › Excel/CSV (personal accounts): Type, Product,
  // Started Date, Completed Date, Description, Amount, Fee, Currency,
  // State, Balance (column names in English in every app language).
  // What left or reached the account is Amount − Fee, on the completed
  // day. Pending rows wait; reverted, declined and failed ones moved no
  // money. A top-up (money from the person's own card or bank) and an
  // exchange between their own currency pockets are transfers.
  var RV = { type: "type", prod: "product", start: "started date", done: "completed date", desc: "description",
             amt: "amount", fee: "fee", cur: "currency", state: "state", bal: "balance" };
  function revolutMap(head) {
    if (!head || head.length < 8) return null;
    var fl = head.map(fold), m = {};
    Object.keys(RV).forEach(function (k) { m[k] = fl.indexOf(RV[k]); });
    if (m.type < 0 || m.start < 0 || m.done < 0 || m.desc < 0 || m.amt < 0 || m.cur < 0 || m.state < 0) return null;
    return m;
  }
  var RV_MOVE = /^(topup|top-up|exchange)$/;
  function revolutItems(rows, start, m) {
    var data = rows.slice(start), out = [];
    var order = detectDateOrder(data.map(function (r) { return r[m.done] || r[m.start] || ""; }), "dmy");
    var dec = detectDec(data.map(function (r) { return r[m.amt] || ""; }), ".");
    function g(r, c) { return c >= 0 && c < r.length ? r[c] : ""; }
    for (var i = 0; i < data.length && out.length < MAX_ROWS; i++) {
      var r = data[i];
      if (!r.some(function (v) { return String(v).trim(); })) continue;
      var amt = parseMoney(g(r, m.amt), dec), fee = m.fee >= 0 ? parseMoney(g(r, m.fee), dec) : 0;
      if (amt !== null && fee) amt -= Math.abs(fee);
      var stt = fold(g(r, m.state)), ty = fold(g(r, m.type)).replace(/\s+/g, "_");
      var it = { line: start + i + 1, d: parseDate(g(r, m.done) || g(r, m.start), order), amt: amt,
                 text: clean(g(r, m.desc)) || clean(g(r, m.type)), fit: "", cur: String(g(r, m.cur)).toUpperCase().trim() };
      if (stt === "pending") it.err = "pending";
      else if (stt && stt !== "completed") it.err = "void";
      else if (!it.d) it.err = "date";
      else if (it.amt === null) it.err = "amount";
      else if (RV_MOVE.test(ty)) it.err = "xfer";
      out.push(it);
    }
    return out;
  }
  function detectFormat(text, name) {
    var head = text.slice(0, 4000);
    if (/<(?:[\w.-]+:)?BkToCstmr(Stmt|AcctRpt|DbtCdtNtfctn)\b/.test(head) || /camt\.05[234]/.test(head)) return "camt";
    if (/OFXHEADER|<OFX>/i.test(head)) return "ofx";
    if (/(^|\n):20:/.test(head) && /(^|\n):61:\d{6}/.test(text.slice(0, 20000))) return "mt940";
    if (/^\s*!(Type|Account|Option)/im.test(head) || /\.qif$/i.test(name || "")) return "qif";
    return "csv";
  }

  // ---------- 5. Rules ----------
  // rule = { id, m, k ("o"|"i"), c (category), q (contains), lo, hi
  // (amount range in cents, 0 = open), py (rename to), nt (note) }.
  // The matching rule with the longest "contains" text wins (amount-
  // only rules last), then the newest.
  // MR-1 (10.21.00, «Αλάνθαστο Budget» proposal 4): banks write the same
  // merchant with Greek or Latin look-alike letters («ΑΒ ΒΑΣΙΛΟΠΟΥΛΟΣ»
  // with a Latin A, «KΩΤΣΟΒΟΛΟΣ» with a Latin K), so a rule's text also
  // matches when both read the same with look-alikes made one letter.
  var LOOK = { "α": "a", "β": "b", "ε": "e", "ζ": "z", "η": "h", "ι": "i", "κ": "k", "μ": "m", "ν": "n", "ο": "o", "ρ": "p", "τ": "t", "υ": "y", "χ": "x" };
  function glyph(s) { return fold(s).replace(/[αβεζηικμνορτυχ]/g, function (c) { return LOOK[c]; }); }
  function ruleMatches(r, k, a, text) {
    if (!r || r.k !== k || (!r.q && !r.lo && !r.hi)) return false;
    if (r.lo && a < r.lo) return false;
    if (r.hi && a > r.hi) return false;
    return !r.q || fold(text).indexOf(fold(r.q)) >= 0 || glyph(text).indexOf(glyph(r.q)) >= 0;
  }
  // MR-1: a rule's area (dm), when it is one of `areas` (or areas unknown)
  function ruleArea(r, areas) {
    if (!r || typeof r.dm !== "string" || !r.dm) return "";
    if (!Array.isArray(areas)) return r.dm;
    return areas.some(function (x) { return x && x.id === r.dm; }) ? r.dm : "";
  }
  function matchRule(rules, k, a, text) {
    var best = null;
    (rules || []).forEach(function (r) {
      if (!ruleMatches(r, k, a, text)) return;
      if (!best) { best = r; return; }
      var lr = fold(r.q).length, lb = fold(best.q).length;
      if (lr > lb || (lr === lb && (r.m > best.m || (r.m === best.m && r.id > best.id)))) best = r;
    });
    return best;
  }
  // Areas (PL-2): the area whose word is found in the bank's text; the
  // longest word wins, then the area id (the same on every device).
  // areas = [{ id, q: "viva, stripe, box now" }] → id | "".
  function matchArea(areas, text) {
    var t0 = fold(text), best = "", bl = 0;
    if (!t0) return "";
    (areas || []).forEach(function (ar) {
      if (!ar || typeof ar.id !== "string" || typeof ar.q !== "string") return;
      ar.q.split(",").forEach(function (w) {
        var f = fold(w);
        if (f.length < 2 || t0.indexOf(f) < 0) return;
        if (f.length > bl || (f.length === bl && ar.id < best)) { best = ar.id; bl = f.length; }
      });
    });
    return best;
  }
  function noteFor(text, r) {
    var base = r && r.py ? r.py : text;
    return clean(base + (r && r.nt ? " · " + r.nt : ""), NOTE_LEN);
  }
  // Uncategorised entries a rule now covers → [{ id, c, n }]. The
  // note is rewritten only on an imported entry whose note is still
  // what the import wrote (its own text, maybe renamed by a rule).
  // learn: also the learned category (BK-4) where no rule matches.
  function rerun(txs, rules, learn, areas) {
    var out = [], map = learn ? learnMap(txs) : null;
    (txs || []).forEach(function (x) {
      if (x.c) return;
      var text = x.ot || x.n || "";
      var r = matchRule(rules, x.k, x.a, text);
      if (!r && map) {
        var lc = learned(map, x.k, text);
        if (lc) out.push({ id: x.id, c: lc, n: x.n });
        return;
      }
      if (!r) return;
      var ch = { id: x.id, c: r.c, n: x.n };
      if (!x.dm && ruleArea(r, areas)) ch.dm = ruleArea(r, areas);   // MR-1: an entry without an area takes the rule's
      if (x.ot && (x.n === x.ot || x.n === "")) ch.n = noteFor(x.ot, r);
      out.push(ch);
    });
    return out;
  }
  // A short "contains" text for a rule made from a correction: the
  // first word of letters (3+), with the next one when it is a word too.
  var NOISE = {};
  ["pos", "eft", "eftpos", "card", "visa", "mastercard", "maestro", "debit", "credit", "purchase", "payment",
   "transfer", "online", "contactless", "αγορα", "αγορεσ", "πληρωμη", "καρτα", "καρτασ", "μεταφορα", "χρεωση",
   "πιστωση", "αναληψη", "καταθεση", "εμβασμα", "συναλλαγη", "ηλεκτρονικη"].forEach(function (w) { NOISE[w] = 1; });
  function wordOk(w) { return w.length >= 3 && /^[\p{L}][\p{L}&.\x27-]*$/u.test(w) && !NOISE[fold(w)]; }
  function suggestQ(text) {
    var words = clean(text).split(/[\s·*#/:,;]+/);
    for (var i = 0; i < words.length; i++) {
      var w = words[i].replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
      if (wordOk(w)) {
        var nx = (words[i + 1] || "").replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
        var two = wordOk(nx) ? w + " " + nx : w;
        return clean(text).indexOf(two) >= 0 ? two : w;
      }
    }
    return clean(text).slice(0, 20);
  }

  // ---------- 6. Plan ----------
  function fnv(s, seed) {
    var h = seed >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h;
  }
  // Same file, same Budget account → same ids on every device, so a
  // statement imported twice (here or elsewhere) never doubles.
  function bankId(key) {
    var a = fnv(key, 2166136261).toString(36), b = fnv(key, 3335557771).toString(36);
    return "b" + ("000000" + a).slice(-7) + ("000000" + b).slice(-7);
  }
  function words(s) { return fold(s).split(/[^\p{L}\p{N}]+/u).filter(function (w) { return w.length >= 2; }); }
  function similar(a, b) {
    var fa = fold(a), fb = fold(b);
    if (!fa || !fb) return true;
    if (fa === fb) return true;
    if ((fa.length >= 4 && fb.indexOf(fa) >= 0) || (fb.length >= 4 && fa.indexOf(fb) >= 0)) return true;
    var wa = words(a), wb = words(b), set = {}, inter = 0, uni = {};
    wa.forEach(function (w) { set[w] = 1; uni[w] = 1; });
    wb.forEach(function (w) { if (set[w] === 1) { inter++; set[w] = 2; } uni[w] = 1; });
    var nu = Object.keys(uni).length;
    return nu > 0 && inter / nu >= 0.5;
  }
  // items + ctx { tx, tombs, ac, cur, fileCur, rules } → rows:
  // { id, d, a, k, text, fit, st "new"|"dup"|"same"|"gone"|"skip",
  //   why, on, c, n, rule }
  // "same": that very entry is here already (same id), cannot be
  // ticked; "dup": looks like one that is here (FITID, or same
  // account, date, amount and similar text), unticked; "gone":
  // imported and deleted here earlier, unticked.
  function dayGap(a, b) {
    var x = Date.parse(a + "T00:00:00Z"), y = Date.parse(b + "T00:00:00Z");
    return isFinite(x) && isFinite(y) ? Math.abs(x - y) / 86400000 : 999;
  }
  var PAYPAL_RE = /paypal|pp \*|pypl/;
  var PAYOUT_RE = /\bviva\b|vivawallet|stripe|paypal|pypl|box ?now|allover/;
  // Money already in Budget another way (BK-1), for a row that is not
  // a plain duplicate: → { x, dk } | null. dk "inv": an Invoices
  // payment kept here (BR-B3) with the same amount within 10 days;
  // "xfer": a transfer between own accounts that left / reached this
  // account within 3 days; "pp": the other side of a PayPal payment
  // (a bank's "PAYPAL *…" line and a row from PayPal's own file,
  // pp 1) within 4 days, whatever Budget accounts they went to; "shop":
  // a shop record (src "pl", budget/shop.js) of the same kind and
  // amount within 10 days; "payout" (x null): a payout of a payment
  // provider or courier while shop orders are here (they are counted
  // one by one).
  function crossTwin(row, ctx, ac, used) {
    var hit = null;
    (ctx.tx || []).some(function (x) {
      if (used[x.id] || x.a !== row.a || x.k !== row.k) return false;
      if (row.k === "i" && x.src === "invoices" && dayGap(x.d, row.d) <= 10) { hit = { x: x, dk: "inv" }; return true; }
      // a shop's order paid by bank transfer, or a ledger cost paid from the
      // bank (not a line whose words put it in another area than the shop's)
      // PL-INFO (10.20.00, Chris 2026-12-12): the shop's Ledger records
      // are information, the bank line is the money: never a twin of one
      if (x.src === "pl") return false;
      if (x.src === "bank" && dayGap(x.d, row.d) <= 4 &&
          (ctx.pp ? !x.pp && PAYPAL_RE.test(fold(x.ot || x.n)) : x.pp === 1 && PAYPAL_RE.test(fold(row.text)))) {
        hit = { x: x, dk: "pp" };
        return true;
      }
      return false;
    });
    if (hit) return hit;
    // A payment provider's or courier's payout (Viva, Stripe, PayPal, BOX
    // NOW / Allover cash on delivery) while shop records are here: the
    // orders in it are already income, one by one (Production Ledger).
    // PL-INFO: a payout is money in the bank, counted (the shop's orders
    // in it are Ledger records, information only)
    if (!ac) return hit;
    (ctx.xfer || []).some(function (x) {
      if (used[x.id] || dayGap(x.d, row.d) > 3) return false;
      var out = row.k === "o" && x.f === ac && x.a === row.a;
      var inn = row.k === "i" && x.t === ac && (x.ta || x.a) === row.a;
      if (out || inn) { hit = { x: x, dk: "xfer" }; return true; }
      return false;
    });
    return hit;
  }
  // Learned categories (BK-4, Chris 2026-11-01 "Ναι σε όλα"): without
  // a rule, a row takes the category the person gave most often to
  // earlier entries of the same kind from the same merchant (the
  // merchant = the first word or two suggestQ picks from the text;
  // a tie goes to the newest). Rules always win.
  function merchantKey(text) {
    var q = fold(suggestQ(text || ""));
    return q.length >= 3 ? q : "";
  }
  function learnMap(tx) {
    var m = {};
    (tx || []).forEach(function (x) {
      if (!x || !x.c) return;
      var key = merchantKey(x.ot || x.n);
      if (!key) return;
      var e = (m[x.k + "|" + key] = m[x.k + "|" + key] || {});
      var c = (e[x.c] = e[x.c] || { n: 0, d: "" });
      c.n++;
      if ((x.d || "") > c.d) c.d = x.d || "";
    });
    return m;
  }
  function learned(map, k, text) {
    var key = merchantKey(text), e = key ? map[k + "|" + key] : null, best = "", bn = 0, bd = "";
    if (!e) return "";
    Object.keys(e).sort().forEach(function (c) {
      var v = e[c];
      if (v.n > bn || (v.n === bn && v.d > bd)) { best = c; bn = v.n; bd = v.d; }
    });
    return best;
  }
  function plan(items, ctx) {
    var tx = ctx.tx || [], tombs = ctx.tombs || {}, ac = ctx.ac || "";
    var learnt = ctx.learn === false ? null : learnMap(tx);
    var byId = {}, byFit = {}, byKey = {}, noFit = {};
    tx.forEach(function (x) {
      byId[x.id] = x;
      if (x.fit && (x.ac || "") === ac) byFit[x.fit] = x;
      // NA-2: read for an account, an entry WITHOUT an account (read
      // before the bank had its account, or a file imported without
      // one) is the same money: found as a twin and moved there
      if (ac && x.fit && !x.ac) noFit[x.fit] = x;
      var key = (x.ac || "") + "|" + x.d + "|" + x.k + "|" + x.a;
      (byKey[key] = byKey[key] || []).push(x);
    });
    var seen = {}, used = {};
    return (items || []).map(function (it) {
      var row = { line: it.line, d: it.d || "", a: 0, k: "o", text: it.text || "", fit: it.fit || "",
                  st: "new", why: "", on: true, c: "", n: "", rule: "", id: "" };
      if (it.err) { row.st = "skip"; row.why = it.err; row.on = false; return row; }
      if (!it.amt) { row.st = "skip"; row.why = "zero"; row.on = false; return row; }
      var fc = it.cur || ctx.fileCur || "";
      if (fc && ctx.cur && fc !== ctx.cur) { row.st = "skip"; row.why = "cur"; row.cur = fc; row.on = false; return row; }
      row.k = it.amt < 0 ? "o" : "i";
      row.a = Math.abs(it.amt);
      if (row.a > MAX_CENTS) { row.st = "skip"; row.why = "amount"; row.on = false; return row; }
      var key = it.fit ? "f|" + ac + "|" + it.fit
                       : "t|" + ac + "|" + it.d + "|" + it.amt + "|" + fold(it.text);
      seen[key] = (seen[key] || 0) + 1;
      row.id = bankId(key + "|" + seen[key]);
      var r = matchRule(ctx.rules, row.k, row.a, row.text);
      row.c = r ? r.c : "";
      row.rule = r ? r.id : "";
      if (!r && learnt) { row.c = learned(learnt, row.k, row.text); if (row.c) row.learn = 1; }
      row.n = noteFor(row.text, r);
      var dm = ruleArea(r, ctx.areas) || matchArea(ctx.areas, row.text);   // MR-1: the rule's area first
      if (dm) row.dm = dm;
      if (byId[row.id]) { row.st = "same"; row.on = false; used[row.id] = 1; return row; }
      if (("tx:" + row.id) in tombs) { row.st = "gone"; row.on = false; return row; }
      // BK-GONE (6.04.01, Chris's check 2026-11-10: two deleted Telekom
      // lines came back): the same line read earlier WITHOUT an account
      // (another id) and deleted here stays deleted when read for one
      if (ac) {
        var key0 = it.fit ? "f||" + it.fit : "t||" + it.d + "|" + it.amt + "|" + fold(it.text);
        if (("tx:" + bankId(key0 + "|" + seen[key])) in tombs) { row.st = "gone"; row.on = false; return row; }
      }
      var twin = it.fit && byFit[it.fit] && !used[byFit[it.fit].id] ? byFit[it.fit] : null;
      var keyTwin = function (k) {
        var hit = null;
        (byKey[k + "|" + it.d + "|" + row.k + "|" + row.a] || []).some(function (x) {
          if (used[x.id] || !similar(x.ot || x.n, row.text)) return false;
          hit = x;
          return true;
        });
        return hit;
      };
      if (!twin) twin = keyTwin(ac);
      if (!twin && ac) {
        twin = it.fit && noFit[it.fit] && !used[noFit[it.fit].id] && noFit[it.fit].k === row.k && noFit[it.fit].a === row.a ? noFit[it.fit] : keyTwin("");
        if (twin) row.adopt = 1;
      }
      if (twin) { used[twin.id] = 1; row.st = "dup"; row.on = false; row.why = twin.id; if (row.adopt) row.dk = "noacc"; return row; }
      var cross = crossTwin(row, ctx, ac, used);
      if (cross) {
        if (cross.x) used[cross.x.id] = 1;
        row.st = "dup"; row.on = false; row.why = cross.x ? cross.x.id : ""; row.dk = cross.dk;
        // PL-3: a shop record without an account goes into this one, so
        // the account's balance keeps the money the bank line carried
        if (cross.dk === "shop" && ac && !cross.x.ac) row.adopt = 1;
      }
      return row;
    });
  }
  // Ticked rows → Budget entries (m is stamped by the app).
  // bf (CARD-ECHO): the bank row (live reading) the line was read with.
  function entries(rows, ac, pp, bf) {
    return rows.filter(function (r) { return r.on && r.id && r.st !== "same" && r.st !== "skip"; }).map(function (r) {
      var x = { id: r.id, d: r.d, a: r.a, k: r.k, c: r.c || "", n: r.n || "", src: "bank" };
      if (ac) x.ac = ac;
      if (typeof bf === "string" && bf) x.bf = bf;
      if (r.text) x.ot = r.text;
      if (r.fit) x.fit = r.fit;
      if (pp) x.pp = 1;
      if (r.dm) x.dm = r.dm;
      return x;
    });
  }
  // NA-2: the entries without an account that a reading for account
  // `ac` found as its own (plan rows with adopt): { <entry id>: ac }.
  function adopts(rows, ac) {
    var out = {};
    if (!ac) return out;
    (rows || []).forEach(function (r) { if (r.adopt && r.why) out[r.why] = ac; });
    return out;
  }
  // NA-1: entries of month `mk` without an account (no ac, or an
  // account that is gone) and, for each, its twin in an account: same
  // day, kind and amount, and the same bank FITID or a similar text.
  // An account entry is the twin of one entry at most.
  // → { dups: [{ x, twin }], rest: [x] }
  function noAccount(txs, mk, accIds) {
    var known = {}, byKey = {}, used = {}, dups = [], rest = [];
    (accIds || []).forEach(function (id) { known[id] = 1; });
    (txs || []).forEach(function (x) {
      if (!x || !x.ac || !known[x.ac]) return;
      var key = x.d + "|" + x.k + "|" + x.a;
      (byKey[key] = byKey[key] || []).push(x);
    });
    (txs || []).forEach(function (x) {
      if (!x || typeof x.d !== "string" || x.d.slice(0, 7) !== mk) return;
      if (x.ac && known[x.ac]) return;
      var twin = null;
      (byKey[x.d + "|" + x.k + "|" + x.a] || []).some(function (y) {
        if (used[y.id]) return false;
        if (x.fit && y.fit ? x.fit === y.fit : similar(x.ot || x.n, y.ot || y.n)) { twin = y; return true; }
        return false;
      });
      if (twin) { used[twin.id] = 1; dups.push({ x: x, twin: twin }); } else rest.push(x);
    });
    return { dups: dups, rest: rest };
  }
  // PL-3 (Chris 2026-11-28): bank lines already kept here that carry
  // the same money as a shop record (src "pl") read later, the rule of
  // crossTwin "shop": same kind and amount within 10 days, not a line
  // whose area is another than the shop's. Only shop records without an
  // account are paired (one already in an account was paired before);
  // each side is used once, the nearest day first.
  // → [{ bank, shop }]
  function shopTwins(txs, plArea, accIds) {
    var known = {}, used = {}, out = [];
    (accIds || []).forEach(function (id) { known[id] = 1; });
    var shop = (txs || []).filter(function (x) {
      return x && x.src === "pl" && !(x.ac && known[x.ac]) && typeof x.d === "string";
    }).sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : (a.id < b.id ? -1 : 1); });
    var bank = (txs || []).filter(function (x) {
      return x && x.src === "bank" && x.ac && known[x.ac] && typeof x.d === "string" &&
        !(x.dm && plArea && x.dm !== plArea);
    });
    shop.forEach(function (p) {
      var best = null, gap = 99;
      bank.forEach(function (b) {
        if (used[b.id] || b.k !== p.k || b.a !== p.a) return;
        var g = dayGap(b.d, p.d);
        if (g <= 10 && (g < gap || (g === gap && best && b.id < best.id))) { best = b; gap = g; }
      });
      if (best) { used[best.id] = 1; out.push({ bank: best, shop: p }); }
    });
    return out;
  }
  // CARD-ECHO (10.15.00, Chris 2026-12-11 card «Συγχώνευση στο orOS»):
  // a bank whose debit card and account are read as two feeds into one
  // Budget account (Alpha Bank) books each card purchase twice: the card
  // feed's line («LAGANO E E · Αγορά») and, 0–6 days later, the
  // account's echo of it («LΑGΑΝΟ Ε Ε», Greek capitals that look Latin).
  // The account line counts (the account also carries RF, IRIS and
  // transfers). cardKey: the text without what follows " · ", folded,
  // Greek letters that look Latin read as Latin, letters and digits only.
  var HOMO = { "α": "a", "β": "b", "ε": "e", "ζ": "z", "η": "h", "ι": "i", "κ": "k", "μ": "m", "ν": "n", "ο": "o", "ρ": "p", "τ": "t", "υ": "y", "χ": "x" };
  function cardKey(text) {
    var s = String(text || "");
    var cut = s.indexOf(" · ");
    if (cut > 0) s = s.slice(0, cut);
    return fold(s).replace(/[αβεζηικμνορτυχ]/g, function (c) { return HOMO[c]; }).replace(/[^\p{L}\p{N}]+/gu, "");
  }
  // Card / account pairs among the live entries: both bank lines (not
  // PayPal) in the same known Budget account, same kind and amount, the
  // same cardKey (4+ characters), from two feeds (their bf, the bank row
  // each was read with, differ; without bf, their bank texts differ:
  // one feed writes a merchant one way), the account line 0–6 days
  // after the card line. A card line: one of a card feed (cardFeeds:
  // { <bank row id>: 1 }), or one with " · " where the same money also
  // came without it; everything else is an account line, and a group
  // that tells neither stays apart. Oldest card line first, each with
  // the earliest account line not yet joined (mg) or used. Never across
  // accounts. → [{ card, acct }]
  var CARD_PFX = 10;
  function cardPairs(txs, accIds, cardFeeds) {
    var known = {}, cf = cardFeeds || {}, by = {}, out = [];
    (accIds || []).forEach(function (id) { known[id] = 1; });
    (txs || []).forEach(function (x) {
      if (!x || x.src !== "bank" || x.pp === 1 || !x.ac || !known[x.ac] || typeof x.d !== "string") return;
      var key = cardKey(x.ot || x.n);
      if (key.length < 4) return;
      // CARD-PFX (Chris 2026-12-14): the account cuts its text at 20
      // characters («ΑΝΤΗRΟΡΙC* CLΑUDΕ SU» for «ANTHROPIC* CLAUDE SUB»),
      // so texts are compared pair by pair (keyOk), not grouped by key
      var g = x.ac + "|" + x.k + "|" + x.a;
      (by[g] = by[g] || []).push(x);
    });
    function dot(x) { return String(x.ot || "").indexOf(" · ") > 0; }
    function ord(p, q) { return p.d < q.d ? -1 : p.d > q.d ? 1 : (p.id < q.id ? -1 : p.id > q.id ? 1 : 0); }
    function apart(p, q) { return p.bf && q.bf ? p.bf !== q.bf : (p.ot || "") !== (q.ot || ""); }
    // the same text, or one cut short of the other (at least 10 letters and digits)
    function keyOk(p, q) {
      var a = cardKey(p.ot || p.n), b = cardKey(q.ot || q.n);
      if (a === b) return true;
      var sh = a.length < b.length ? a : b, lg = sh === a ? b : a;
      return sh.length >= CARD_PFX && lg.indexOf(sh) === 0;
    }
    Object.keys(by).sort().forEach(function (g) {
      var list = by[g].slice().sort(ord);
      if (list.length < 2) return;
      var anyCf = list.some(function (x) { return x.bf && cf[x.bf]; });
      var plain = list.some(function (x) { return !dot(x); });
      var isCard = function (x) { return anyCf ? !!(x.bf && cf[x.bf]) : dot(x) && plain; };
      var cards = list.filter(isCard), accts = list.filter(function (x) { return !isCard(x) && (anyCf || !dot(x)); });
      if (!cards.length || !accts.length) return;
      var used = {};
      cards.forEach(function (c) {
        if (c.mg) return;
        var t0 = Date.parse(c.d + "T00:00:00Z");
        accts.some(function (y) {
          if (used[y.id] || y.mg || !apart(c, y) || !keyOk(c, y)) return false;
          var gap = (Date.parse(y.d + "T00:00:00Z") - t0) / 86400000;
          if (!(gap >= 0 && gap <= 6)) return false;
          used[y.id] = 1;
          out.push({ card: c, acct: y });
          return true;
        });
      });
    });
    return out;
  }
  // Card lines still waiting for the account's echo: bank lines of a
  // feed whose lines were joined before (an account line's mf) in the
  // same Budget account, not joined themselves. → { <entry id>: 1 }
  function cardPending(txs) {
    var feeds = {}, out = {};
    (txs || []).forEach(function (x) { if (x && x.mg && x.mf && x.ac) feeds[x.ac + "|" + x.mf] = 1; });
    (txs || []).forEach(function (x) {
      if (x && x.src === "bank" && x.bf && !x.mg && feeds[(x.ac || "") + "|" + x.bf]) out[x.id] = 1;
    });
    return out;
  }
  // FEED-STALE (10.21.00, Chris 2026-12-12 card, «Αλάνθαστο Budget»
  // proposal 1): a bank-linked account whose feed stopped bringing lines.
  // For each account with a bank connection (feeds: data.bnk) and at
  // least one bank line: the day of its last bank line; when that is
  // STALE_DAYS or more before today while money that should land there
  // has been seen elsewhere since (an Invoices payment booked to the
  // account, or a shop order whose payment method names the account or
  // its bank, e.g. «Viva Wallet» → «Viva Business», paid at least
  // GRACE_DAYS ago), the account is stale. balance_old: the bank's
  // balance is dated after the last line but equals Budget's balance on
  // that line's day (balAt), i.e. it has not moved since: an old number,
  // not a check. Pure: accs/txs/feeds are the live lists.
  var STALE_DAYS = 3, GRACE_DAYS = 2;
  var PM_SKIP = { card: 1, cards: 1, credit: 1, debit: 1, wallet: 1, payment: 1, payments: 1, bank: 1, transfer: 1,
    business: 1, account: 1, online: 1, direct: 1, gateway: 1, checkout: 1, "καρτα": 1, "πληρωμη": 1, "τραπεζα": 1, "μεταφορα": 1 };
  function ymdDays(a) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(a || "");
    return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) : NaN;
  }
  function pmWords(n) {
    var i = String(n || "").indexOf(" \u00b7 ");
    if (i < 0) return [];
    return fold(n.slice(i + 3)).split(/[^a-z0-9α-ω]+/).filter(function (w) { return w.length >= 4 && !PM_SKIP[w]; });
  }
  function feedStale(accs, txs, feeds, today, balAt) {
    var now = ymdDays(today), out = [];
    if (isNaN(now)) return out;
    (accs || []).forEach(function (a) {
      if (!a || typeof a.id !== "string") return;
      var mine = (feeds || []).filter(function (f) { return f && f.ac === a.id; });
      if (!mine.length) return;
      var last = "";
      (txs || []).forEach(function (x) { if (x && x.ac === a.id && x.src === "bank" && typeof x.d === "string" && x.d > last) last = x.d; });
      if (!last) return;
      var days = now - ymdDays(last);
      if (!(days >= STALE_DAYS)) return;
      var hay = fold([a.n].concat(mine.map(function (f) { return (f.bk || "") + " " + (f.nm || ""); })).join(" "));
      var n = 0, amt = 0, first = "";
      (txs || []).forEach(function (x) {
        if (!x || x.k !== "i" || typeof x.d !== "string" || x.d <= last || now - ymdDays(x.d) < GRACE_DAYS) return;
        var hit = false;
        if (x.src === "invoices") hit = x.ac === a.id;
        else if (x.src === "pl" && /-o\d+$/.test(x.id || "")) hit = !x.ac && pmWords(x.n).some(function (w) { return hay.indexOf(w) >= 0; });
        if (!hit) return;
        n++; amt += x.a || 0;
        if (!first || x.d < first) first = x.d;
      });
      if (!n) return;
      var o = { ac: a.id, name: String(a.n || a.id), last_line: last, days: days, waiting: n, amount: amt, since: first, balance_old: false };
      var r = null;
      mine.forEach(function (f) { if (f.src !== "pp" && typeof f.bb === "number" && typeof f.bd === "string" && (!r || f.bd > r.bd)) r = f; });
      if (r && r.bd > last && typeof balAt === "function") {
        var b = balAt(a.id, last);
        if (typeof b === "number" && b === r.bb) { o.balance_old = true; o.bank_day = r.bd; }
      }
      out.push(o);
    });
    return out;
  }
  function counts(rows) {
    var c = { "new": 0, dup: 0, same: 0, gone: 0, skip: 0, on: 0 };
    rows.forEach(function (r) { c[r.st]++; if (r.on) c.on++; });
    return c;
  }

  var api = {
    MAX_ROWS: MAX_ROWS, decode: decode, sniffLegacy: sniffLegacy, fold: fold, clean: clean,
    detectDec: detectDec, parseMoney: parseMoney, parseDate: parseDate, detectDateOrder: detectDateOrder,
    parseCsv: parseCsv, guessSep: guessSep, findHeader: findHeader, guessMap: guessMap, csvItems: csvItems,
    headerSig: headerSig, parseOfx: parseOfx, parseMt940: parseMt940, paypalMap: paypalMap, paypalItems: paypalItems, revolutMap: revolutMap, revolutItems: revolutItems, parseQif: parseQif, qifDates: qifDates, parseCamt: parseCamt,
    detectFormat: detectFormat, ruleMatches: ruleMatches, matchRule: matchRule, glyph: glyph, ruleArea: ruleArea, noteFor: noteFor, rerun: rerun,
    suggestQ: suggestQ, matchArea: matchArea, merchantKey: merchantKey, learnMap: learnMap, learned: learned, bankId: bankId, similar: similar, plan: plan, entries: entries, adopts: adopts, noAccount: noAccount, shopTwins: shopTwins, cardKey: cardKey, cardPairs: cardPairs, cardPending: cardPending, feedStale: feedStale, counts: counts
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OrosBudgetBank = api;
})(typeof window !== "undefined" ? window : this);
