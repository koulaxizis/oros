// ============================================================
// orOS Newsletter — shared core (pure, no DOM)
// The model of the synced slice "newsletter" (oros-newsletter-data):
// normalize, the symmetric sync merge, subscriber status, ids and
// tokens, audiences, imports (CSV, pasted addresses), CSV export,
// the pre-send check, Inbox requests (subscribe / confirm /
// unsubscribe by e-mail) and delivery-failure reports (DSN), the
// sending-provider presets and the daily limit.
// Exposed as window.OrosNewsletterCore; module.exports in Node (tests).
//
// Data (v1):
//   { ver: 1,
//     chans:  [{ id, m, name, kind: "mail"|"smtp", acct, preset, host, port, sec, user,
//                inbox, rate (s between messages), cap (messages a day),
//                via: "smtp"|"api" (a provider's HTTP API, phase 3C), dom (Mailgun domain) }],
//     lists:  [{ id, m, name, chan, from, fromName, reply, lang, addr, why, theme, color, salt }],
//     subs:   [{ id, m, list, email, name, lang, tags[], src, basis, at, conf, off, offSt, inv, bnc, c }],
//     issues: [{ id, m, list, subj, pre, fmt: "blocks"|"md"|"html", blocks[], md, tags[], seg,
//                html, txt (only with fmt "html": the cleaned HTML, its own plain text),
//                l2: { lang, subj, pre, fmt, blocks[], md }|null   (the other-language version),
//                st: "draft"|"sched"|"sending"|"paused"|"sent", when (sched: start time),
//                lock: { dev, at }|null, start, done, n, err, fail: { subId: code } }],
//     segs:   [{ id, m, list, name, tags[], match: "any"|"all", lang: ""|"en"|"el" }],
//     tpls:   [{ id, m, name, subj, pre, fmt, blocks[], md, l2 }],
//     rss:    [{ id, m, list, url, name, every: "day"|"week"|"month", wd, hour,
//                mode: "draft"|"send", max, seg, last (newest item used), ran, dev, on }],
//   issues may carry imp: 1 (imported from an archive: sent elsewhere).
//     blks:   [{ id, m, name, b (one block) }]   saved blocks (wave E3), any
//              list may use them; left out while empty, like plinks
//     plinks: [{ id, m, list, acct, p: "mlite"|"mchimp"|"brevo", grp, gname, last, tag? }]
//              tag (N6): the group is the list's subscribers with this tag
//              a list linked to a group / audience on an email platform
//              (Connected services account acct; 1.59.00). The key is left
//              out while empty, so older data keeps its bytes; an older
//              device drops it in its own copy and the union restores it.
//     sers:   [{ id, m, list, name, on (when turned on, 0 = off), trig: "join"|"tag"|"buy"|"idle", tag, old,
//                first, again (buy), months, day (idle),
//                steps: [{ tpl, d (days after the start) }] }]   series of mails
//              (N1 2026-12); left out while empty, like plinks
//     sent:   { issueId: [subId, …] },     grow-only while an issue is out
//     supp:   [hash, …] }                   grow-only suppression list
//   Every record may instead be a tombstone { id, m, del: 1 }.
// A subscriber's status is never stored: it comes from three event
// times (status()), so two devices always agree on it after a merge.
// ============================================================
(function (root) {
  "use strict";

  var STORAGE_KEY = "oros-newsletter-data";
  var LIM = {
    chans: 10, lists: 20, subs: 5000, issues: 200, blocks: 60, text: 20000, md: 50000,
    name: 120, subj: 200, pre: 200, tags: 20, tag: 40, fail: 500, why: 1000, addr: 600,
    imgBytes: 400 * 1024, email: 254, segs: 50, tpls: 50, rss: 20, archive: 500, blks: 100,
    dataChars: 2500000, cn: 120, cols: 30, html: 100000, sers: 20, steps: 10, stepDays: 365
  };
  var KINDS = ["mail", "smtp"];
  var SECS = { 465: "tls", 587: "starttls" };
  var THEMES = ["classic", "warm", "dark", "plain"];
  var BASES = ["consent", "customer", "optin"];
  var SRCS = ["manual", "paste", "csv", "contacts", "mail", "crm", "form", "platform", "shop", "chk"];
  var PLINK_PS = ["mlite", "mchimp", "brevo"];
  var OFF_STS = ["off", "bounce", "spam"];
  var ISSUE_STS = ["draft", "sched", "sending", "paused", "sent"];
  var BLOCK_KINDS = ["h", "p", "img", "btn", "hr", "cols", "quote", "sp", "list", "head", "foot", "social",
                     "imgtxt", "cols3", "gallery", "video", "table", "event", "prod", "cpn"];
  // shops a product block can come from (wave E4: links/ accounts)
  var SHOP_PS = ["woo", "shopify"];
  var S = root.OrosNewsletterSocial || (typeof require === "function" ? require("./social.js") : null);
  var ALIGNS = ["left", "center", "right"];
  var HR_STYLES = ["solid", "dashed", "dotted"];
  var FONTS = ["sans", "serif", "mono"];
  var BTN_SHAPES = ["round", "square", "pill"];
  var HEAD_SIZES = ["s", "m", "l"];
  var LOCK_STALE = 15 * 60 * 1000;       // a sending device silent this long lets another take over
  var SOFT_LIMIT = 3;                    // soft bounces before an address counts as bounced
  // List clean-up (inactive subscribers): days, 0 = never.
  var CLEAN_PEND = [7, 14, 30, 60], CLEAN_GONE = [30, 90, 180, 365];
  var CLEAN_IDLE = [6, 12, 24];                              // months without a sign of life before "Stay?"
  var CLEAN_DFLT = { pend: 30, gone: 90, idle: 12 };
  var ASK_WAIT = 30;                                         // days to answer "Stay?" before they are unsubscribed
  var ASK_DAY = 20, ASK_SHARE = 0.05;                        // "Stay?" e-mails per list and day: max(20, 5% of the active)
  var CLEAN_MAX = 200, CLEAN_SHARE = 0.2, CLEAN_FLOOR = 10;   // more than this in one day waits for the user
  var DAY = 864e5;

  // Sending providers (SMTP). Starting points: the user checks the
  // host and their plan's limits in the provider's own docs.
  var PRESETS = {
    brevo:      { host: "smtp-relay.brevo.com", port: 587, rate: 1, cap: 300 },
    ses:        { host: "email-smtp.eu-west-1.amazonaws.com", port: 587, rate: 1, cap: 200 },
    mailgun:    { host: "smtp.mailgun.org", port: 587, rate: 1, cap: 100 },
    "mailgun-eu": { host: "smtp.eu.mailgun.org", port: 587, rate: 1, cap: 100 },
    postmark:   { host: "smtp.postmarkapp.com", port: 587, rate: 1, cap: 100, hdr: ["X-PM-Message-Stream", "broadcast"] },
    sendgrid:   { host: "smtp.sendgrid.net", port: 587, rate: 1, cap: 100, user: "apikey" },
    smtp2go:    { host: "mail.smtp2go.com", port: 587, rate: 1, cap: 200 },
    mailersend: { host: "smtp.mailersend.net", port: 587, rate: 1, cap: 100 },   // MailerLite's sending service
    gmail:      { host: "smtp.gmail.com", port: 465, rate: 6, cap: 450 },
    // Proton Mail (paid plans with an own domain; the password is an SMTP
    // token). Proton isn't made for bulk mail and limits by reputation:
    // slow defaults the user may raise (W4 2026-11).
    proton:     { host: "smtp.protonmail.ch", port: 587, rate: 15, cap: 150 },
    // The mail of a web hosting plan (cPanel, Plesk): mail.<domain>, the
    // host's own limits (usually per hour), so slow defaults (MV-1 2026-11).
    hosting:    { host: "", port: 465, rate: 10, cap: 300 },
    other:      { host: "", port: 587, rate: 6, cap: 450 }
  };
  var MAIL_DEFAULTS = { rate: 6, cap: 450 };   // an ordinary mailbox (Mail account)
  // Providers whose HTTP API the relay's "papi" operation reaches
  // (relay/papi.js): up to API_BATCH messages per relay call, and their
  // bounces, complaints and unsubscribes can be read back.
  var API_PROVS = { brevo: 1, postmark: 1, sendgrid: 1, mailgun: 1, "mailgun-eu": 1 };
  var API_BATCH = 10;           // per relay call: keeps the relay within its CPU limit (the relay allows 40)

  // ---------- small helpers ----------
  function isInt(v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v; }
  function nat(v, max) { return isInt(v) && v >= 0 && v <= (max || 9e15) ? v : 0; }
  function clamp(v, lo, hi, dflt) { return isInt(v) && v >= lo && v <= hi ? v : dflt; }
  function oneLine(v, max) {
    return typeof v === "string" ? v.replace(/[\x00-\x1f\x7f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
  }
  function multi(v, max) {
    return typeof v === "string"
      ? v.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").replace(/[ \t]+$/gm, "").slice(0, max)
      : "";
  }
  function validId(v) { return typeof v === "string" && /^[a-z0-9][a-z0-9-]{2,39}$/.test(v); }
  var ADDR = /^[^\s@<>()",;:\\\[\]]+@[^\s@<>()",;:\\\[\]]+\.[^\s@<>()",;:\\\[\]]+$/;
  function validEmail(v) { return typeof v === "string" && v.length <= LIM.email && ADDR.test(v); }
  function normEmail(v) {
    var e = typeof v === "string" ? v.trim().replace(/^mailto:/i, "") : "";
    return validEmail(e) ? e : "";
  }
  function emailKey(e) { return String(e || "").trim().toLowerCase(); }
  function validHost(h) {
    if (typeof h !== "string") return false;
    h = h.trim().toLowerCase();
    return h.length >= 4 && h.length <= 253 && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(h) &&
           !/^[0-9.]+$/.test(h);
  }
  function validColor(c) { return typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c); }
  function safeUrl(u) {
    u = typeof u === "string" ? u.trim() : "";
    if (u.length > 2000 || /[\x00-\x20"'<>\\`]/.test(u)) return "";
    return /^(https?:\/\/[^\/\s]+|mailto:[^\s]+@)/i.test(u) ? u : "";
  }
  function fold(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ς/g, "σ");
  }

  // cyrb53 (public domain, bryc): a fast 53-bit string hash, the same
  // in every browser and in Node. Ids and tokens only, never secrets.
  function hash53(str) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    var n = 4294967296 * (2097151 & h2) + (h1 >>> 0);
    var s = n.toString(36);
    while (s.length < 11) s = "0" + s;
    return s;
  }
  // The same address on the same list is the same subscriber on every
  // device: two devices adding it never make two records.
  function subId(listId, email) { return "s" + hash53(listId + "|" + emailKey(email)); }
  function suppHash(email) { return "x" + hash53("supp|" + emailKey(email)); }
  // The unsubscribe / confirm token of a subscriber (never stored):
  // derived from the list's random salt, so it can't be guessed from
  // the address, and it is the same on every device.
  function token(list, sid) { return "nl-" + hash53((list && list.salt || "") + "|" + sid); }
  // The code people put in the subject to subscribe to a list.
  function listCode(list) { return "nl-" + String(list && list.salt || "").slice(0, 6); }
  function randomId(prefix, rnd) {
    var r = rnd || Math.random, s = "";
    for (var i = 0; i < 10; i++) s += "abcdefghijklmnopqrstuvwxyz0123456789".charAt(Math.floor(r() * 36));
    return prefix + s;
  }

  // ---------- normalize ----------
  function tomb(x) { return { id: x.id, m: nat(x.m), del: 1 }; }
  function normTags(v) {
    var seen = {}, out = [];
    (Array.isArray(v) ? v : []).forEach(function (t) {
      var s = oneLine(t, LIM.tag);
      var k = fold(s);
      if (s && !seen[k] && out.length < LIM.tags) { seen[k] = 1; out.push(s); }
    });
    return out.sort();
  }
  function normChan(x) {
    var kind = KINDS.indexOf(x.kind) >= 0 ? x.kind : "mail";
    var o = { id: x.id, m: nat(x.m), name: oneLine(x.name, LIM.name), kind: kind,
              acct: "", preset: "", host: "", port: 587, sec: "starttls", user: "", inbox: "", via: "smtp", dom: "",
              rate: clamp(x.rate, 1, 600, kind === "mail" ? MAIL_DEFAULTS.rate : 1),
              cap: clamp(x.cap, 1, 100000, kind === "mail" ? MAIL_DEFAULTS.cap : 300) };
    if (kind === "mail") {
      o.acct = typeof x.acct === "string" && /^[a-z0-9]{6,40}$/.test(x.acct) ? x.acct : "";
      o.inbox = o.acct;
    } else {
      o.preset = PRESETS[x.preset] ? x.preset : "other";
      o.host = validHost(x.host) ? x.host.trim().toLowerCase() : "";
      o.port = SECS[x.port] ? x.port : 587;
      o.sec = SECS[o.port];
      o.user = oneLine(x.user, 320);
      o.inbox = typeof x.inbox === "string" && /^[a-z0-9]{6,40}$/.test(x.inbox) ? x.inbox : "";
      if (x.via === "api" && API_PROVS[o.preset]) {
        o.via = "api";
        if (/^mailgun/.test(o.preset) && validHost(x.dom)) o.dom = x.dom.trim().toLowerCase();
      }
    }
    return o;
  }
  function isApi(ch) { return !!ch && ch.kind === "smtp" && ch.via === "api"; }
  // The host the "hosting" preset suggests: mail.<domain> of the user name
  // (hosting plans log in with the full address) or else of a From.
  function hostingHost(user, from) {
    var a = [user, from].map(function (v) { return String(v || "").trim().toLowerCase().split("@"); })
      .filter(function (p) { return p.length === 2 && validHost(p[1]) && p[1].indexOf(".") > 0; })[0];
    return a ? "mail." + a[1] : "";
  }
  // ---------- moving from another platform (MV-1) ----------
  // a sending account + domain, a test, import, linked group, one issue
  // from orOS, old forms off, export archived, old account closed
  var MOVE_STEPS = ["a", "b", "c", "d", "e", "f", "g", "h"];
  function normMove(v) {
    if (typeof v !== "string") return "";
    return MOVE_STEPS.filter(function (k) { return v.indexOf(k) >= 0; }).join("");
  }
  function moveTick(l, step, on) {
    var cur = normMove(l && l.mv);
    if (MOVE_STEPS.indexOf(step) < 0) return cur;
    return normMove(on ? cur + step : cur.split(step).join(""));
  }
  var PREV_KEYS = ["pvOpen", "pvClick", "pvUnsub"];
  function pct(v) {
    if (typeof v === "string" && v.trim()) v = +v.trim().replace(",", ".").replace(/%$/, "");
    if (typeof v !== "number" || !isFinite(v) || v < 0 || v > 100) return null;
    return Math.round(v * 10) / 10;
  }
  // The previous platform's figures of a list, or null when none.
  function prevFigures(l) {
    if (!l) return null;
    var o = { open: l.pvOpen, click: l.pvClick, unsub: l.pvUnsub, note: l.pvNote || "" };
    return PREV_KEYS.some(function (k) { return typeof l[k] === "number"; }) || o.note ? o : null;
  }
  // Lists the one-time one-click offer is for: no relay registration yet
  // and the offer never answered.
  function oneClickOffers(d) {
    return live(d.lists).filter(function (l) { return !l.form && !l.ocAsk; });
  }
  // Has the list sent an issue from orOS yet (imported past issues don't count)?
  function firstSend(d, x) {
    return !live(d.issues).some(function (y) {
      return y.id !== x.id && y.list === x.list && !y.imp && (y.st === "sent" || y.st === "sending" || y.st === "paused");
    });
  }
  // The domain check of the From (DNS-over-HTTPS) as findings: rec =
  // { spf, dmarc, dkim (strings, "" = none), fail (couldn't read) } or
  // null (not looked at: a public mailbox, or no From).
  var DNS_TTL = DAY;
  function domFindings(rec) {
    if (!rec) return [];
    if (rec.fail) return [{ lvl: "warn", k: "domUnread" }];
    var out = [];
    if (!rec.spf) out.push({ lvl: "warn", k: "noSpf" });
    if (!rec.dmarc) out.push({ lvl: "warn", k: "noDmarc" });
    return out;
  }
  function normList(x) {
    var o = {
      id: x.id, m: nat(x.m), name: oneLine(x.name, LIM.name),
      chan: validId(x.chan) ? x.chan : "",
      from: normEmail(x.from), fromName: oneLine(x.fromName, LIM.name),
      reply: normEmail(x.reply), lang: x.lang === "el" ? "el" : "en",
      addr: multi(x.addr, LIM.addr).trim(), why: multi(x.why, LIM.why).trim(),
      theme: THEMES.indexOf(x.theme) >= 0 ? x.theme : "classic",
      color: validColor(x.color) ? x.color.toLowerCase() : "#2f6fde",
      salt: typeof x.salt === "string" && /^[a-z0-9]{8,32}$/.test(x.salt) ? x.salt : hash53("salt|" + x.id),
      form: normForm(x.form)
    };
    var sty = normSty(x.sty);
    if (sty) o.sty = sty;
    var hf = normHf(x.hf);
    if (hf) o.hf = hf;
    // clean-up: defaults are left out, 0 = never
    if (x.clnPend === 0 || (CLEAN_PEND.indexOf(x.clnPend) >= 0 && x.clnPend !== CLEAN_DFLT.pend)) o.clnPend = x.clnPend;
    if (x.clnGone === 0 || (CLEAN_GONE.indexOf(x.clnGone) >= 0 && x.clnGone !== CLEAN_DFLT.gone)) o.clnGone = x.clnGone;
    if (x.clnIdle === 0 || (CLEAN_IDLE.indexOf(x.clnIdle) >= 0 && x.clnIdle !== CLEAN_DFLT.idle)) o.clnIdle = x.clnIdle;
    if (typeof x.clnDev === "string" && /^[a-z0-9]{6,20}$/.test(x.clnDev)) o.clnDev = x.clnDev;
    // welcome mail (W3 2026-11): a template sent once to each person who
    // signs up (form or e-mail) and becomes active after welAt. Plain
    // scalars, so an older orOS keeps them (keepExtra).
    if (validId(x.welTpl)) { o.welTpl = x.welTpl; o.welAt = nat(x.welAt); }
    // purchases (N2): when they were last read from which shop, its currency
    if (nat(x.buyAt) && typeof x.buyAcct === "string" && /^[a-z0-9]{8,24}$/.test(x.buyAcct)) {
      o.buyAt = nat(x.buyAt); o.buyAcct = x.buyAcct; o.buyCur = typeof x.buyCur === "string" && /^[A-Z]{3}$/.test(x.buyCur) ? x.buyCur : "EUR";
    }
    // "issue sent" notice (N3): an https address and the key it is signed with
    var hu = typeof x.hookUrl === "string" && x.hookUrl.length <= 500 && /^https:\/\/[^\s<>"']+$/i.test(x.hookUrl) ? x.hookUrl : "";
    if (hu && typeof x.hookKey === "string" && SHOP_KEY.test(x.hookKey)) { o.hookUrl = hu; o.hookKey = x.hookKey; }
    // MV-1 (2026-11, moving from another platform): when the one-time
    // one-click offer was answered, the ticked steps of the moving
    // checklist (letters of MOVE_STEPS), the previous platform's figures
    // (percent, one decimal) and a note. Scalars, so an older orOS keeps them.
    if (nat(x.ocAsk)) o.ocAsk = nat(x.ocAsk);
    var mv = normMove(x.mv);
    if (mv) o.mv = mv;
    PREV_KEYS.forEach(function (k) { var v = pct(x[k]); if (v !== null) o[k] = v; });
    var pn = oneLine(x.pvNote, 200);
    if (pn) o.pvNote = pn;
    return keepExtra(x, o, LIST_KEYS);
  }
  // The web sign-up form + one-click unsubscribe kept by the relay
  // (relay/newsletter.js): its list key k, secret sec and private key
  // (RSA-OAEP-256 JWK). They guard only sign-ups for this list's data,
  // so they sync with it. dev: the device that collects (pulls) them.
  var JWK_PARTS = ["n", "e", "d", "p", "q", "dp", "dq", "qi"];
  function normForm(f) {
    if (!f || typeof f !== "object") return null;
    if (typeof f.k !== "string" || !/^[a-z0-9]{16}$/.test(f.k)) return null;
    if (typeof f.sec !== "string" || !/^[A-Za-z0-9]{32}$/.test(f.sec)) return null;
    var j = f.priv;
    if (!j || typeof j !== "object" || j.kty !== "RSA") return null;
    var priv = { kty: "RSA", alg: "RSA-OAEP-256" };
    for (var i = 0; i < JWK_PARTS.length; i++) {
      var v = j[JWK_PARTS[i]];
      if (typeof v !== "string" || !/^[A-Za-z0-9_-]{1,700}$/.test(v)) return null;
      priv[JWK_PARTS[i]] = v;
    }
    var back = safeUrl(f.back);
    return { k: f.k, sec: f.sec, priv: priv, back: /^https:\/\//i.test(back) && back.length <= 300 ? back : "",
             dev: typeof f.dev === "string" && /^[a-z0-9]{6,20}$/.test(f.dev) ? f.dev : "", at: nat(f.at),
             shk: typeof f.shk === "string" && SHOP_KEY.test(f.shk) ? f.shk : "",
             // MV-1 W3: registered for one-click unsubscribe only (the relay
             // refuses sign-ups until the form is set up); 0 = the form is open
             oc: f.oc === 1 ? 1 : 0 };
  }
  // N2: the shop key a checkout sign-up is signed with (orOS Connect:
  // sig = HMAC-SHA256(key, lower-case e-mail + "|" + ts), ts in seconds).
  // A signed sign-up within SHOP_SKEW of the relay's own time is active
  // at once; anything else asks for confirmation as usual.
  var SHOP_KEY = /^[A-Za-z0-9]{32}$/, SHOP_SKEW = 900;
  function shopSigned(o) {
    return !!(o && o.s === "shop" && typeof o.ts === "string" && /^[0-9]{9,11}$/.test(o.ts) &&
              typeof o.sig === "string" && /^[0-9a-f]{64}$/.test(o.sig) && typeof o.t === "number" &&
              Math.abs(o.t / 1000 - +o.ts) <= SHOP_SKEW);
  }
  // The "issue sent" notice (N3) a list posts through the relay: fixed
  // keys in a fixed order (the relay checks the same shape).
  function hookBody(l, x, now) {
    return JSON.stringify({ event: "issue.sent", list: oneLine(l.name, 120), subject: oneLine(x.subj, 300), sent: nat(x.n),
                            at: new Date(x.done || now).toISOString().slice(0, 19) + "Z", issue: String(x.id).slice(0, 40),
                            lang: l.lang === "el" ? "el" : "en" });
  }
  function shopSigText(email, ts) { return String(email || "").trim().toLowerCase() + "|" + ts; }
  // The public half (what the relay keeps) of a form's private key.
  function formPub(f) { return f && f.priv ? { kty: "RSA", alg: "RSA-OAEP-256", n: f.priv.n, e: f.priv.e } : null; }
  // The subscriber's token as the relay's unsubscribe path wants it.
  // ?p=1 (N8): the relay's page also offers "fewer mails"; a one-click
  // POST to it still unsubscribes
  function unsubPath(l, s) { return l && l.form && s ? "/nl/u/" + l.form.k + "/" + token(l, s.id).slice(3) + "?p=1" : ""; }
  // The HTML form for the user's own site: no script, a hidden field
  // bots fill in (honeypot), the list's language.
  function formHtml(l, relay, words) {
    if (!l || !l.form) return "";
    var e = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]; }); };
    return "<form method=\"post\" action=\"" + e(relay + "/nl/s/" + l.form.k) + "\">\n" +
      "  <input type=\"email\" name=\"email\" required maxlength=\"254\" placeholder=\"" + e(words.email) + "\" aria-label=\"" + e(words.email) + "\">\n" +
      "  <input type=\"text\" name=\"name\" maxlength=\"120\" placeholder=\"" + e(words.name) + "\" aria-label=\"" + e(words.name) + "\">\n" +
      "  <input type=\"hidden\" name=\"lang\" value=\"" + l.lang + "\">\n" +
      "  <div style=\"position:absolute;left:-5000px\" aria-hidden=\"true\"><input type=\"text\" name=\"website\" tabindex=\"-1\" autocomplete=\"off\"></div>\n" +
      "  <button type=\"submit\">" + e(words.btn) + "</button>\n" +
      "</form>";
  }
  // MV-1 W2: the same form as a pop-up for any site (replaces a hosted
  // platform's pop-up). One <div>, a scoped <style> and a small script:
  // shows after `delay` seconds, closes with its button, Esc or a click
  // outside, keeps the focus inside while open, and remembers "closed"
  // (or "signed up") for `days` in localStorage. No cookies, no request
  // anywhere but the relay's form address, the same honeypot; double
  // opt-in like the form. words: title, text, email, name, btn, close
  // (in the list's language). Only the list key and numbers reach the script.
  var POP_DELAYS = [0, 5, 10, 20, 30, 60], POP_DAYS = [1, 7, 30, 90];
  function popupHtml(l, relay, words, opt) {
    if (!l || !l.form) return "";
    opt = opt || {};
    var e = function (s) { return String(s || "").replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]; }); };
    var delay = POP_DELAYS.indexOf(opt.delay) >= 0 ? opt.delay : 20, days = POP_DAYS.indexOf(opt.days) >= 0 ? opt.days : 30;
    var id = "onl-" + l.form.k, c = validColor(l.color) ? l.color.toLowerCase() : "#2f6fde";
    var q = "#" + id;
    var css = q + "{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.45);font:16px/1.45 system-ui,sans-serif}" +
      q + "[hidden]{display:none}" +
      q + " .onl-box{position:relative;box-sizing:border-box;width:100%;max-width:420px;max-height:100%;overflow:auto;padding:24px 20px 20px;border-radius:14px;background:#fff;color:#1d2228;box-shadow:0 10px 40px rgba(0,0,0,.3)}" +
      q + " h2{margin:0 32px 8px 0;font-size:20px}" + q + " p{margin:0 0 14px}" +
      q + " label{display:block;margin:10px 0 4px;font-size:14px;font-weight:600}" +
      q + " input{box-sizing:border-box;width:100%;padding:10px 12px;border:1px solid #9aa3ad;border-radius:8px;font:inherit;color:inherit;background:transparent}" +
      q + " button[type=submit]{width:100%;margin-top:16px;padding:12px;border:0;border-radius:8px;font:inherit;font-weight:700;color:#fff;background:" + c + ";cursor:pointer}" +
      q + " .onl-x{position:absolute;top:8px;right:8px;width:40px;height:40px;border:0;border-radius:8px;font-size:24px;line-height:1;color:inherit;background:transparent;cursor:pointer}" +
      q + " :focus-visible{outline:2px solid " + c + ";outline-offset:2px}" +
      "@media (prefers-color-scheme:dark){" + q + " .onl-box{background:#1f2429;color:#eef1f4}" + q + " input{border-color:#5c6670}}";
    var js = "(function(){var r=document.getElementById(\"" + id + "\"),K=\"oros-nl-pop-" + l.form.k + "\",D=" + days + ",last;" +
      "function seen(){try{var v=+localStorage.getItem(K);return v>0&&Date.now()-v<D*864e5}catch(x){return false}}" +
      "function mark(){try{localStorage.setItem(K,String(Date.now()))}catch(x){}}" +
      "if(!r||seen())return;" +
      "function key(ev){if(ev.key===\"Escape\"){shut();return}if(ev.key!==\"Tab\")return;" +
      "var f=r.querySelectorAll(\"button,input:not([type=hidden]):not([tabindex='-1'])\"),a=f[0],z=f[f.length-1];" +
      "if(ev.shiftKey&&document.activeElement===a){ev.preventDefault();z.focus()}else if(!ev.shiftKey&&document.activeElement===z){ev.preventDefault();a.focus()}}" +
      "function show(){if(!r.hidden||seen())return;last=document.activeElement;r.hidden=false;r.querySelector(\"input[type=email]\").focus();document.addEventListener(\"keydown\",key)}" +
      "function shut(){mark();r.hidden=true;document.removeEventListener(\"keydown\",key);if(last&&last.focus)last.focus()}" +
      "r.querySelector(\".onl-x\").addEventListener(\"click\",shut);" +
      "r.addEventListener(\"click\",function(ev){if(ev.target===r)shut()});" +
      "r.querySelector(\"form\").addEventListener(\"submit\",mark);" +
      "setTimeout(show," + (delay * 1000) + ")})();";
    return "<div id=\"" + id + "\" hidden role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"" + id + "-t\" lang=\"" + l.lang + "\">\n" +
      " <div class=\"onl-box\">\n" +
      "  <button type=\"button\" class=\"onl-x\" aria-label=\"" + e(words.close) + "\">&times;</button>\n" +
      "  <h2 id=\"" + id + "-t\">" + e(words.title) + "</h2>\n" +
      (words.text ? "  <p>" + e(words.text) + "</p>\n" : "") +
      "  <form method=\"post\" action=\"" + e(relay + "/nl/s/" + l.form.k) + "\">\n" +
      "   <label for=\"" + id + "-e\">" + e(words.email) + "</label>\n" +
      "   <input id=\"" + id + "-e\" type=\"email\" name=\"email\" required maxlength=\"254\" autocomplete=\"email\">\n" +
      "   <label for=\"" + id + "-n\">" + e(words.name) + "</label>\n" +
      "   <input id=\"" + id + "-n\" type=\"text\" name=\"name\" maxlength=\"120\" autocomplete=\"name\">\n" +
      "   <input type=\"hidden\" name=\"lang\" value=\"" + l.lang + "\">\n" +
      "   <div style=\"position:absolute;left:-5000px\" aria-hidden=\"true\"><input type=\"text\" name=\"website\" tabindex=\"-1\" autocomplete=\"off\"></div>\n" +
      "   <button type=\"submit\">" + e(words.btn) + "</button>\n" +
      "  </form>\n" +
      " </div>\n" +
      "</div>\n" +
      "<style>" + css + "</style>\n" +
      "<script>" + js + "</script>";
  }
  function normSub(x) {
    var email = normEmail(x.email);
    if (!email || !validId(x.list)) return null;
    var off = nat(x.off);
    var o = {
      id: x.id, m: nat(x.m), list: x.list, email: email, name: oneLine(x.name, LIM.name),
      lang: x.lang === "el" || x.lang === "en" ? x.lang : "",
      tags: normTags(x.tags),
      src: SRCS.indexOf(x.src) >= 0 ? x.src : "manual",
      basis: BASES.indexOf(x.basis) >= 0 ? x.basis : "consent",
      at: nat(x.at), conf: nat(x.conf), off: off,
      offSt: off ? (OFF_STS.indexOf(x.offSt) >= 0 ? x.offSt : "off") : "",
      inv: nat(x.inv), bnc: clamp(x.bnc, 0, 99, 0),
      c: typeof x.c === "string" && x.c.length <= 60 && !/[\x00-\x1f]/.test(x.c) ? x.c : ""
    };
    // consent note (W1, 2026-11): where and how they signed up, e.g.
    // "MailerLite, form Popup"; left out while empty
    var cn = oneLine(x.cn, LIM.cn);
    if (cn) o.cn = cn;
    var ask = nat(x.ask);                // when "Stay?" was sent (left out while never)
    if (ask) o.ask = ask;
    var wel = nat(x.wel);                // when the welcome mail was sent (W3; left out while never)
    if (wel) o.wel = wel;
    // purchases in the list's shop (N2): orders, spent (cents), first
    // and last order (ms); left out while none
    var bn = clamp(x.bn, 1, 1e6, 0);
    if (bn) { o.bn = bn; o.bs = clamp(x.bs, 0, 1e13, 0); o.bf = nat(x.bf); o.bl = nat(x.bl); }
    var sq = normSq(x.sq);               // where they are in each series (N1; left out while none)
    if (sq) o.sq = sq;
    // N8 (preference centre): pf "m" = only the first issue of each month; ps =
    // paused until (ms): no issues and no series mails before then.
    // Left out while unset.
    if (x.pf === "m") o.pf = "m";
    var ps = nat(x.ps);
    if (ps) o.ps = ps;
    return o;
  }
  var PREF_PAUSE = 90 * 864e5;
  // N8: the subscriber's own choice from the relay's page (tok row "p").
  // → the changed copy, or null when it changes nothing.
  function applyPref(s, pref, now) {
    if (!s || (pref !== "month" && pref !== "pause")) return null;
    var z = JSON.parse(JSON.stringify(s));
    if (pref === "month") { if (z.pf === "m") return null; z.pf = "m"; }
    else { var until = now + PREF_PAUSE; if (z.ps && z.ps >= until - 864e5) return null; z.ps = until; }
    z.m = Math.max(now, (s.m || 0) + 1);
    return normSub(z);
  }
  function paused(s, now) { return !!(s && s.ps && s.ps > now); }
  // A subscriber's place in the series: { serId: [n, last, start] }
  // n = steps sent (-1 = left the series: no more of its mails), last =
  // when the last one went, start = when they entered it.
  function normSq(x) {
    if (!x || typeof x !== "object" || Array.isArray(x)) return null;
    var o = {}, n = 0;
    Object.keys(x).sort().forEach(function (k) {
      var v = x[k];
      if (n >= LIM.sers * 2 || !validId(k) || NO_KEYS[k] === 1 || !Array.isArray(v)) return;
      var c = Math.round(Number(v[0]));
      if (!isFinite(c) || c < -1 || c > LIM.steps) return;
      o[k] = [c, nat(v[1]), nat(v[2])];
      n++;
    });
    return n ? o : null;
  }
  // Fields a newer orOS may add to a block or a list: kept as they are
  // (short scalars only), so this device never strips them on a save.
  var NO_KEYS = { __proto__: 1, constructor: 1, prototype: 1 };
  var BLOCK_KEYS = ["k", "t", "href", "a", "b", "f", "alt", "w", "h", "lv", "st", "full", "more", "c", "wd", "by", "ord", "al", "pad", "bg", "url",
                    "lw", "sub", "links", "items", "sz", "hd", "side", "bt", "bh", "per", "rows", "d", "tm", "te", "loc", "ics", "sh", "acct", "at", "sec",
                    "code", "dt", "amt", "exp", "min", "made"];
  var LIST_KEYS = ["id", "m", "del", "name", "chan", "from", "fromName", "reply", "lang", "addr", "why", "theme", "color", "salt", "form", "sty", "hf",
                   "clnPend", "clnGone", "clnIdle", "clnDev", "welTpl", "welAt", "buyAt", "buyCur", "buyAcct", "hookUrl", "hookKey",
                   "ocAsk", "mv", "pvOpen", "pvClick", "pvUnsub", "pvNote"];
  function keepExtra(src, out, skip) {
    var n = 0;
    Object.keys(src).forEach(function (k) {
      if (n >= 16 || k in out || skip.indexOf(k) >= 0 || NO_KEYS[k] === 1 || !/^[a-z][A-Za-z0-9]{0,15}$/.test(k)) return;
      var v = src[k];
      if ((typeof v === "string" && v.length <= 2000 && !/[\x00-\x08\x0b-\x1f]/.test(v)) || typeof v === "boolean" ||
          (typeof v === "number" && isFinite(v))) { out[k] = v; n++; }
    });
    return out;
  }
  // A block of a kind this version doesn't know (from a newer orOS):
  // kept whole (as JSON data, never rendered) so a save here keeps it.
  function keepUnknown(b) {
    if (typeof b.k !== "string" || !/^[a-z][a-z0-9]{0,11}$/.test(b.k)) return null;
    var j;
    try { j = JSON.stringify(b); } catch (e) { return null; }
    if (!j || j.length > 20000) return null;
    var o = JSON.parse(j);
    Object.keys(NO_KEYS).forEach(function (k) { if (Object.prototype.hasOwnProperty.call(o, k)) delete o[k]; });
    o.k = b.k;
    return o;
  }
  function known(b) { return BLOCK_KINDS.indexOf(b.k) >= 0; }
  // Settings any block may carry (wave E1): alignment, padding (px,
  // top and bottom), background colour. Left out while default.
  // header, footer and social icons are centred unless told otherwise
  var CENTRED = { head: 1, foot: 1, social: 1 };
  function alignOf(b) { return b.al || (CENTRED[b.k] ? "center" : "left"); }
  function blockLook(b, o) {
    if (ALIGNS.indexOf(b.al) >= 0 && b.al !== (CENTRED[o.k] ? "center" : "left")) o.al = b.al;
    var pad = clamp(b.pad, 0, 48, 0);
    if (pad) o.pad = pad;
    if (validColor(b.bg)) o.bg = b.bg.toLowerCase();
    if (SECTIONS.indexOf(b.sec) >= 0 && o.k !== "head" && o.k !== "foot") o.sec = b.sec;
    return o;
  }
  function normBtnStyle(b, o) {
    if (b.st === "line") o.st = "line";
    if (b.full === 1) o.full = 1;
    return o;
  }
  function normBlock(b) {
    if (!b || typeof b !== "object") return null;
    if (!known(b)) return keepUnknown(b);
    var o = null;
    switch (b.k) {
      case "h":
        o = { k: "h", t: oneLine(b.t, 300) };
        if (b.lv === 1 || b.lv === 3) o.lv = b.lv;
        break;
      case "p": o = { k: "p", t: multi(b.t, LIM.text) }; break;
      case "btn": {
        o = normBtnStyle(b, { k: "btn", t: oneLine(b.t, 80), href: safeUrl(b.href) });
        // up to two more buttons in the same row
        var more = (Array.isArray(b.more) ? b.more : []).slice(0, 2).map(function (m) {
          return m && typeof m === "object" ? { t: oneLine(m.t, 80), href: safeUrl(m.href) } : null;
        }).filter(Boolean);
        if (more.length) { o.more = more; delete o.full; }
        break;
      }
      case "hr": {
        o = { k: "hr" };
        if (HR_STYLES.indexOf(b.st) > 0) o.st = b.st;
        var w = clamp(b.w, 1, 8, 1);
        if (w > 1) o.w = w;
        if (validColor(b.c)) o.c = b.c.toLowerCase();
        var wd = clamp(b.wd, 10, 100, 100);
        if (wd < 100) o.wd = wd;
        break;
      }
      case "cols": o = { k: "cols", a: multi(b.a, LIM.text), b: multi(b.b, LIM.text) }; break;
      case "img":
        o = { k: "img",
              f: imgPath(b.f),
              alt: oneLine(b.alt, 300), href: safeUrl(b.href),
              w: clamp(b.w, 1, 4000, 600), h: clamp(b.h, 1, 8000, 400), b: clamp(b.b, 0, 10000000, 0) };
        break;
      case "quote": o = { k: "quote", t: multi(b.t, 4000), by: oneLine(b.by, 200) }; break;
      case "sp": o = { k: "sp", h: clamp(b.h, 4, 120, 24) }; break;
      case "list":
        o = { k: "list", t: multi(b.t, LIM.text) };
        if (b.ord === 1) o.ord = 1;
        break;
      // wave E2: header (logo, name, line under it, up to 4 links),
      // footer (text + social icons), social icons
      case "head":
        o = { k: "head", f: imgPath(b.f), w: clamp(b.w, 1, 4000, 600), h: clamp(b.h, 1, 8000, 200), b: clamp(b.b, 0, 10000000, 0),
              lw: clamp(b.lw, 40, 300, 140), t: oneLine(b.t, 120), sub: oneLine(b.sub, 200), links: links(b.links, 4) };
        break;
      case "foot":
        o = { k: "foot", t: multi(b.t, 2000), items: socialItems(b.items), st: S.STYLES.indexOf(b.st) >= 0 ? b.st : "c" };
        break;
      case "social":
        o = { k: "social", items: socialItems(b.items), st: S.STYLES.indexOf(b.st) >= 0 ? b.st : "c",
              sz: S.SIZES.indexOf(b.sz) >= 0 ? b.sz : 32 };
        break;
      // wave E3: picture + text side by side, 3 columns, gallery,
      // video (a picture with a play mark, linked), table, event card
      case "imgtxt":
        o = pic(b, { k: "imgtxt" });
        o.alt = oneLine(b.alt, 300); o.href = safeUrl(b.href);
        o.hd = oneLine(b.hd, 200); o.t = multi(b.t, 4000);
        o.bt = oneLine(b.bt, 80); o.bh = safeUrl(b.bh);
        if (b.side === "r") o.side = "r";
        break;
      case "cols3": o = { k: "cols3", a: multi(b.a, LIM.text), b: multi(b.b, LIM.text), c: multi(b.c, LIM.text) }; break;
      case "gallery":
        o = { k: "gallery", items: (Array.isArray(b.items) ? b.items : []).slice(0, 9).map(function (g) {
          if (!g || typeof g !== "object") return null;
          var q = pic(g, {});
          q.alt = oneLine(g.alt, 300); q.href = safeUrl(g.href);
          return q;
        }).filter(Boolean) };
        if (b.per === 3) o.per = 3;
        break;
      case "video":
        o = pic(b, { k: "video" });
        o.url = webUrl(b.url); o.alt = oneLine(b.alt, 300); o.t = oneLine(b.t, 300);
        break;
      case "table": {
        var rows = (Array.isArray(b.rows) ? b.rows : []).filter(Array.isArray).slice(0, 20), n = 0;
        rows.forEach(function (r) { n = Math.max(n, Math.min(r.length, 6)); });
        o = { k: "table", rows: rows.map(function (r) {
          var out = [];
          for (var j = 0; j < n; j++) out.push(oneLine(r[j], 200));
          return out;
        }) };
        if (b.hd === 1) o.hd = 1;
        break;
      }
      case "event":
        o = { k: "event", t: oneLine(b.t, 200), d: validDay(b.d) ? b.d : "", tm: validTime(b.tm) ? b.tm : "",
              te: validTime(b.te) ? b.te : "", loc: oneLine(b.loc, 200), sub: multi(b.sub, 1000),
              bt: oneLine(b.bt, 80), bh: safeUrl(b.bh) };
        if (!o.tm) o.te = "";
        if (b.ics === 1) o.ics = 1;
        break;
      // wave E4: products from a connected shop (sh + acct: which one,
      // at: when the prices were last read from it)
      case "prod":
        o = { k: "prod", items: (Array.isArray(b.items) ? b.items : []).slice(0, 9).map(normProd).filter(Boolean), bt: oneLine(b.bt, 40) };
        if (b.per === 1 || b.per === 3) o.per = b.per;
        if (SHOP_PS.indexOf(b.sh) >= 0 && typeof b.acct === "string" && /^[a-z0-9]{8,24}$/.test(b.acct)) { o.sh = b.sh; o.acct = b.acct; }
        if (clamp(b.at, 1, 1e14, 0)) o.at = b.at;
        break;
      // N1: a discount code (shared, or one per subscriber: per)
      case "cpn":
        o = normCoupon(b);
        o.k = "cpn";
        break;
    }
    return keepExtra(b, blockLook(b, o), BLOCK_KEYS);
  }
  // ---------- coupons (N1) ----------
  // A coupon: code (A-Z 0-9 _ -; with per = the start of each person's
  // own code), dt "pct" | "fix", amt ("10", "5.50"), exp (last day,
  // YYYY-MM-DD), min (smallest order, "" = none), a line of text, a
  // button; sh + acct = the shop that makes it, made = when the shared
  // code was made there.
  // the address shape links/core.js accepts in a coupon
  var CPN_MAIL = /^[^\s@<>"',;:\\\/()\[\]]{1,64}@[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63})*\.[A-Za-z]{2,63}$/;
  var CPN_RE = /^[A-Z0-9_-]{3,30}$/, CPN_AMT = /^[0-9]{1,6}(\.[0-9]{1,2})?$/, CPN_MIN = /^[0-9]{1,7}(\.[0-9]{1,2})?$/;
  function normCoupon(b) {
    b = b && typeof b === "object" ? b : {};
    var code = typeof b.code === "string" ? b.code.trim().toUpperCase() : "";
    var dt = b.dt === "fix" ? "fix" : "pct";
    var amt = typeof b.amt === "string" && CPN_AMT.test(b.amt) && +b.amt > 0 && (dt === "fix" || +b.amt <= 100) ? b.amt : "";
    var o = { code: CPN_RE.test(code) ? code : "", dt: dt, amt: amt, exp: validDay(b.exp) ? b.exp : "",
              min: typeof b.min === "string" && CPN_MIN.test(b.min) && +b.min > 0 ? b.min : "",
              t: oneLine(b.t, 300), bt: oneLine(b.bt, 40), bh: safeUrl(b.bh) };
    if (b.per === 1) o.per = 1;
    if (b.sh === "woo" && typeof b.acct === "string" && /^[a-z0-9]{8,24}$/.test(b.acct)) { o.sh = "woo"; o.acct = b.acct; }
    if (o.sh && !o.per && clamp(b.made, 1, 1e14, 0)) o.made = b.made;
    return o;
  }
  // The code one subscriber gets: the shared one, or the start + 6
  // letters fixed by the issue and the person (the same on every
  // device, so making it twice changes nothing). No subscriber (a test,
  // the preview): the start + "-TEST00".
  function couponCode(b, issueId, sub) {
    if (!b || !b.code) return "";
    if (!b.per) return b.code;
    if (!sub || !sub.id) return b.code + "-TEST00";
    return b.code + "-" + hash53("cpn|" + issueId + "|" + sub.id).slice(-6).toUpperCase();
  }
  // Every coupon of an issue or template (blocks of both languages and
  // the HTML coupon), each once.
  function couponsOf(x) {
    var out = [], seen = {};
    [x].concat(x && x.l2 ? [x.l2] : []).forEach(function (v) {
      var list = v.fmt === "html" ? (v.cpn ? [v.cpn] : []) : v.fmt === "blocks" ? (v.blocks || []).filter(function (b) { return b.k === "cpn"; }) : [];
      list.forEach(function (b) {
        if (!b.code) return;
        var key = (b.per ? "p:" : "s:") + b.code + "|" + (b.acct || "");
        if (seen[key]) return;
        seen[key] = 1;
        out.push(b);
      });
    });
    return out;
  }
  // How the coupon is written in the e-mail ("10%", "5,50 €")
  function couponValue(b, lang, cur) {
    if (!b.amt) return "";
    if (b.dt === "pct") return b.amt.replace(/\.0+$/, "") + "%";
    var n = +b.amt;
    try { return new Intl.NumberFormat(lang === "el" ? "el-GR" : "en-IE", { style: "currency", currency: cur || "EUR" }).format(n); }
    catch (e) { return n.toFixed(2) + " " + (cur || "EUR"); }
  }
  // The WooCommerce request that makes coupons: codes = [{ code, email? }]
  // (email: that person's own code, once). Each lasts to the end of exp.
  function couponReq(b, codes, desc) {
    return { m: "POST", path: "/coupons/batch", body: { create: codes.slice(0, 100).map(function (c) {
      var o = { code: c.code, discount_type: b.dt === "fix" ? "fixed_cart" : "percent", amount: b.amt, date_expires: b.exp + "T23:59:59",
                individual_use: true, description: oneLine(desc || "orOS Newsletter", 200) };
      if (b.min) o.minimum_amount = b.min;
      // an address the shop's rules can't hold keeps the code to one use
      if (c.email !== undefined) { o.usage_limit = 1; if (CPN_MAIL.test(c.email) && c.email.length <= 254) o.email_restrictions = [c.email]; }
      else o.usage_limit_per_user = 1;
      return o;
    }) } };
  }
  // WooCommerce's answer to couponReq → { ok: [code], bad: [code] }; a
  // code that is already there counts as made (another device, or a
  // try that got cut off, made it).
  function couponResult(codes, data) {
    var out = { ok: [], bad: [] };
    var list = data && Array.isArray(data.create) ? data.create : [];
    codes.forEach(function (c, i) {
      var r = list[i];
      var made = r && ((r.id > 0 && !r.error) || (r.error && r.error.code === "woocommerce_rest_coupon_code_already_exists"));
      (made ? out.ok : out.bad).push(c.code);
    });
    return out;
  }
  // A coupon that can't go out: no code or value, no end date, an end
  // date gone by, a personal code without a shop to make it.
  function badCoupon(b, today) {
    if (!b.code || !b.amt || !b.exp) return "badCoupon";
    if (today && b.exp < today) return "oldCoupon";
    if (b.per && !b.sh) return "perShop";
    if (!!b.bt !== !!b.bh) return "badCoupon";
    return "";
  }

  // One product of a product block: the shop's id, name, a line of
  // text, price and old price (cents; -1 = not known), currency, the
  // product page, its picture (copied into the issue) and the shop's
  // address of that picture (to copy it again).
  var PROD_ID = /^[A-Za-z0-9:\/._-]{1,80}$/;
  function normProd(x) {
    if (!x || typeof x !== "object") return null;
    var q = pic(x, {});
    q.id = typeof x.id === "string" && PROD_ID.test(x.id) ? x.id : "";
    q.name = oneLine(x.name, 200); q.t = oneLine(x.t, 300); q.alt = oneLine(x.alt, 300);
    q.href = webUrl(x.href); q.src = webUrl(x.src);
    q.price = clamp(x.price, 0, 1e11, -1);
    q.was = q.price >= 0 && clamp(x.was, q.price + 1, 1e11, 0) ? x.was : 0;
    q.cur = typeof x.cur === "string" && /^[A-Z]{3}$/.test(x.cur) ? x.cur : "EUR";
    if (x.out === 1) q.out = 1;
    return q;
  }
  // the picture fields of a block or a gallery item
  function pic(src, o) {
    o.f = imgPath(src.f); o.w = clamp(src.w, 1, 4000, 600); o.h = clamp(src.h, 1, 8000, 400); o.b = clamp(src.b, 0, 10000000, 0);
    return o;
  }
  function webUrl(u) { u = safeUrl(u); return /^https?:/i.test(u) ? u : ""; }
  function validDay(v) {
    var m = typeof v === "string" && /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return false;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && +m[1] >= 2000 && +m[1] <= 2200;
  }
  function validTime(v) { return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v); }
  // The objects holding a picture of a block (f, w, h, b): the block
  // itself or its gallery items. Callers may set f/w/h/b on them.
  function picRefs(b) {
    if (!b || typeof b !== "object") return [];
    if (b.k === "gallery" || b.k === "prod") return (Array.isArray(b.items) ? b.items : []).filter(function (g) { return g && typeof g === "object"; });
    return PIC_KINDS[b.k] ? [b] : [];
  }
  var PIC_KINDS = { img: 1, head: 1, imgtxt: 1, video: 1 };
  function imgPath(f) { return typeof f === "string" && /^\/internal\/Newsletter\/[A-Za-z0-9._-]{1,80}\.(jpg|png)$/.test(f) ? f : ""; }
  function links(v, max) {
    return (Array.isArray(v) ? v : []).slice(0, max).map(function (x) {
      return x && typeof x === "object" ? { t: oneLine(x.t, 60), href: safeUrl(x.href) } : null;
    }).filter(Boolean);
  }
  // [{ n: network, href }]: one per network, in the order given
  function socialItems(v) {
    var seen = {};
    return (Array.isArray(v) ? v : []).filter(function (x) {
      if (!x || typeof x !== "object" || !S.NETS[x.n] || seen[x.n]) return false;
      seen[x.n] = 1;
      return true;
    }).slice(0, S.ORDER.length).map(function (x) {
      var u = safeUrl(x.href);
      if (x.n !== "email" && /^mailto:/i.test(u)) u = "";
      if (x.n === "email" && !/^mailto:/i.test(u) && validEmail(String(x.href || "").trim())) u = "mailto:" + String(x.href).trim();
      return { n: x.n, href: u };
    });
  }
  // The pictures blocks need: files on the orOS disk (with their size)
  // and social icons ("icon:…", drawn when sending).
  function picsOf(blocks) {
    var seen = {}, out = [];
    var add = function (f, n) { if (f && !seen[f]) { seen[f] = 1; out.push({ f: f, b: n || 0 }); } };
    (blocks || []).forEach(function (b) {
      // a video's picture is sent with its play mark drawn on it
      picRefs(b).forEach(function (r) { add(r.f && b.k === "video" ? "play:" + r.f : r.f, r.b); });
      if (b.k === "social" || b.k === "foot") {
        b.items.forEach(function (x) { if (x.href) add(S.key(x.n, b.st, b.k === "foot" ? 24 : b.sz)); });
      }
    });
    return out;
  }
  // A list's own header and footer, put into every new blank issue
  // (wave E2). null while there are none.
  function normHf(v) {
    if (!v || typeof v !== "object") return null;
    var o = {};
    var hd = v.head && v.head.k === "head" ? normBlock(v.head) : null;
    var ft = v.foot && v.foot.k === "foot" ? normBlock(v.foot) : null;
    if (hd) o.head = hd;
    if (ft) o.foot = ft;
    return hd || ft ? o : null;
  }

  // The list's look beyond theme + colour (wave E1). null = defaults.
  function normSty(v) {
    if (!v || typeof v !== "object") return null;
    var o = {};
    if (FONTS.indexOf(v.font) > 0) o.font = v.font;
    if (HEAD_SIZES.indexOf(v.hs) >= 0 && v.hs !== "m") o.hs = v.hs;
    if (BTN_SHAPES.indexOf(v.btn) > 0) o.btn = v.btn;
    if (validColor(v.link)) o.link = v.link.toLowerCase();
    if (validColor(v.bg)) o.bg = v.bg.toLowerCase();
    return Object.keys(o).length ? o : null;
  }
  // Every button of a button block (the first plus "more").
  function buttonsOf(b) { return b && b.k === "btn" ? [{ t: b.t, href: b.href }].concat(b.more || []) : []; }
  function normIssue(x) {
    var fail = {};
    if (x.fail && typeof x.fail === "object") {
      Object.keys(x.fail).sort().slice(0, LIM.fail).forEach(function (k) {
        if (validId(k)) fail[k] = oneLine(x.fail[k], 40) || "error";
      });
    }
    var lock = null;
    if (x.lock && typeof x.lock === "object" && typeof x.lock.dev === "string" && /^[a-z0-9]{6,20}$/.test(x.lock.dev)) {
      lock = { dev: x.lock.dev, at: nat(x.lock.at) };
    }
    var st = ISSUE_STS.indexOf(x.st) >= 0 ? x.st : "draft";
    var when = st === "sched" ? nat(x.when) : 0;
    if (st === "sched" && !when) st = "draft";
    var c = withHtml(normContent(x), x);
    var o = {
      id: x.id, m: nat(x.m), list: validId(x.list) ? x.list : "",
      subj: c.subj, pre: c.pre, fmt: c.fmt, blocks: c.blocks, md: c.md,
      tags: normTags(x.tags), seg: validId(x.seg) ? x.seg : "",
      l2: normL2(x.l2),
      st: st, when: when, lock: st === "sending" || st === "sched" ? lock : null,
      start: nat(x.start), done: st === "sent" ? nat(x.done) : 0, n: nat(x.n),
      err: oneLine(x.err, 300), fail: fail, imp: x.imp === 1 && st === "sent" ? 1 : 0
    };
    if (c.fmt === "html") { o.html = c.html; o.txt = c.txt; if (c.cpn) o.cpn = c.cpn; }
    return o;
  }
  // The written part of an issue or template (subject … Markdown).
  function normContent(x) {
    return {
      subj: oneLine(x.subj, LIM.subj), pre: oneLine(x.pre, LIM.pre),
      fmt: x.fmt === "md" || x.fmt === "html" ? x.fmt : "blocks",
      blocks: (Array.isArray(x.blocks) ? x.blocks : []).map(normBlock).filter(Boolean).slice(0, LIM.blocks),
      md: multi(x.md, LIM.md)
    };
  }
  // fmt "html" (W2): the cleaned HTML and its own plain text (empty:
  // built from the HTML). Both keys only on HTML content, so other
  // records keep their bytes. An older orOS reads such an issue as an
  // empty "blocks" one and can't send it ("noBody").
  function withHtml(c, x) {
    if (c.fmt !== "html") return c;
    c.html = typeof x.html === "string" && x.html.length <= LIM.html ? sanitizeHtml(x.html) : "";
    c.txt = multi(x.txt, LIM.md);
    // N1: the coupon that fills {{COUPON}}
    if (x.cpn && typeof x.cpn === "object") { var cp = normCoupon(x.cpn); if (cp.code) c.cpn = cp; }
    return c;
  }
  function normL2(v) {
    if (!v || typeof v !== "object" || (v.lang !== "en" && v.lang !== "el")) return null;
    var c = withHtml(normContent(v), v);
    c.lang = v.lang;
    return c;
  }
  // N2 purchase rules: buy "" (any) | "none" | "one" | "ever" | "more"
  // (bn or more orders), bs spent at least (cents), bago last order more
  // than that many months ago (needs a purchase)
  var SEG_BUY = ["none", "one", "ever", "more"];
  function normSeg(x) {
    if (!validId(x.list)) return null;
    var o = { id: x.id, m: nat(x.m), list: x.list, name: oneLine(x.name, LIM.name), tags: normTags(x.tags),
              match: x.match === "all" ? "all" : "any", lang: x.lang === "en" || x.lang === "el" ? x.lang : "" };
    if (SEG_BUY.indexOf(x.buy) >= 0) o.buy = x.buy;
    if (o.buy === "more") o.bn = clampInt(x.bn, 2, 9999, 2);
    var bs = clamp(x.bs, 1, 1e13, 0);
    if (bs && o.buy !== "none") o.bs = Math.round(bs);
    var bago = clampInt(x.bago, 1, 120, 0);
    if (bago && o.buy !== "none") o.bago = bago;
    return keepExtra(x, o, ["id", "m", "del", "list", "name", "tags", "match", "lang", "buy", "bn", "bs", "bago"]);
  }
  function segBuys(g) { return !!(g && (g.buy || g.bs || g.bago)); }
  // Does a subscriber's purchase record fit the segment's rules?
  function buyMatch(g, s, now) {
    var n = s.bn || 0;
    if (g.buy === "none" && n) return false;
    if (g.buy === "one" && n !== 1) return false;
    if (g.buy === "ever" && !n) return false;
    if (g.buy === "more" && n < (g.bn || 2)) return false;
    if (g.bs && (s.bs || 0) < g.bs) return false;
    if (g.bago && (!n || !s.bl || s.bl > (now || Date.now()) - g.bago * 30 * DAY)) return false;
    return true;
  }
  // WooCommerce orders → purchases by e-mail: { key: { n, s, f, l } }.
  // Only paid orders count (the request asks for processing and
  // completed; anything else here is skipped too), refunds taken off.
  var BUY_STS = { processing: 1, completed: 1 };
  function purchasesOf(orders, into) {
    var out = into || {};
    (Array.isArray(orders) ? orders : []).forEach(function (o) {
      if (!o || typeof o !== "object" || !BUY_STS[o.status]) return;
      var email = normEmail(o.billing && o.billing.email);
      if (!email) return;
      var tot = typeof o.total === "string" && /^-?[0-9]{1,12}(\.[0-9]{1,4})?$/.test(o.total) ? Math.round(+o.total * 100) : 0;
      var at = Date.parse(typeof o.date_created_gmt === "string" ? o.date_created_gmt + "Z" : "");
      if (!isFinite(at)) at = 0;
      var k = emailKey(email), r = out[k] || (out[k] = { n: 0, s: 0, f: 0, l: 0 });
      r.n++;
      r.s += Math.max(0, tot);
      if (at && (!r.f || at < r.f)) r.f = at;
      if (at > r.l) r.l = at;
    });
    return out;
  }
  // Put purchases on a list's subscribers (changes d) → how many changed.
  // A subscriber with none any more loses theirs.
  function applyPurchases(d, listId, buys, meta, now) {
    var n = 0;
    subsOf(d, listId).forEach(function (s) {
      var r = buys[emailKey(s.email)];
      var want = r && r.n ? { bn: Math.min(r.n, 1e6), bs: r.s, bf: r.f, bl: r.l } : null;
      var same = want ? s.bn === want.bn && s.bs === want.bs && s.bf === want.bf && s.bl === want.bl : !s.bn;
      if (same) return;
      var y = JSON.parse(JSON.stringify(s));
      delete y.bn; delete y.bs; delete y.bf; delete y.bl;
      if (want) { y.bn = want.bn; y.bs = want.bs; y.bf = want.bf; y.bl = want.bl; }
      y.m = Math.max(now, (y.m || 0) + 1);
      var i = d.subs.indexOf(s);
      d.subs[i] = normSub(y);
      n++;
    });
    var l = list(d, listId);
    if (l && meta) {
      var z = JSON.parse(JSON.stringify(l));
      z.buyAt = now; z.buyAcct = meta.acct; z.buyCur = meta.cur || "EUR";
      z.m = Math.max(now, (z.m || 0) + 1);
      d.lists[d.lists.indexOf(l)] = normList(z);
    }
    return n;
  }
  function normTpl(x) {
    var c = withHtml(normContent(x), x);
    var o = { id: x.id, m: nat(x.m), name: oneLine(x.name, LIM.name), subj: c.subj, pre: c.pre, fmt: c.fmt,
              blocks: c.blocks, md: c.md, l2: normL2(x.l2) };
    if (c.fmt === "html") { o.html = c.html; o.txt = c.txt; if (c.cpn) o.cpn = c.cpn; }
    return o;
  }
  // A feed that becomes issues (RSS to e-mail), run by the device that
  // set it up (dev), on its schedule; `last` is the date of the newest
  // article already used, `ran` when it last ran.
  var EVERY = ["day", "week", "month"];
  function normRss(x) {
    if (!validId(x.list)) return null;
    var url = safeUrl(x.url);
    if (!/^https?:/i.test(url)) return null;
    return { id: x.id, m: nat(x.m), list: x.list, url: url, name: oneLine(x.name, LIM.name),
             every: EVERY.indexOf(x.every) >= 0 ? x.every : "week", wd: clampInt(x.wd, 0, 6, 1), hour: clampInt(x.hour, 0, 23, 9),
             mode: x.mode === "send" ? "send" : "draft", max: clampInt(x.max, 1, 20, 10), seg: validId(x.seg) ? x.seg : "",
             last: nat(x.last), ran: nat(x.ran),
             dev: typeof x.dev === "string" && /^[a-z0-9]{6,20}$/.test(x.dev) ? x.dev : "", on: x.on === 0 ? 0 : 1 };
  }
  // A list ↔ a group on an email platform. id = "pl" + hash of the
  // three, so linking the same pair on two devices gives one record.
  function normPlink(x) {
    if (!validId(x.list) || PLINK_PS.indexOf(x.p) < 0) return null;
    if (typeof x.acct !== "string" || !/^[a-z0-9]{8,24}$/.test(x.acct)) return null;
    if (typeof x.grp !== "string" || !/^[A-Za-z0-9]{1,20}$/.test(x.grp)) return null;
    var o = { id: x.id, m: nat(x.m), list: x.list, acct: x.acct, p: x.p, grp: x.grp,
             gname: oneLine(x.gname, LIM.name), last: nat(x.last) };
    var tg = oneLine(x.tag, LIM.tag);   // N6: one group ↔ one tag of the list
    if (tg) o.tag = tg;
    return o;
  }
  // A saved block (wave E3): a name and one block of a kind this
  // version knows (an unknown one is kept whole, like in an issue).
  function normBlk(x) {
    var b = x.b && typeof x.b === "object" ? normBlock(x.b) : null;
    if (!b) return null;
    return { id: x.id, m: nat(x.m), name: oneLine(x.name, LIM.name), b: b };
  }
  // A series of mails (N1): steps are templates sent a number of days
  // after a person entered (signed up themselves, or got a tag), in
  // day order. on = when it was turned on (0 = off); a new series is off.
  // buy (N2): after an order (first: only the first one; again: once per
  // person every that many months, 0 = once); idle (N3, win-back): no
  // order for `months`, once per person, at most `day` people a day.
  var SER_TRIGS = ["join", "tag", "buy", "idle"];
  function normSer(x) {
    if (!validId(x.list)) return null;
    var trig = SER_TRIGS.indexOf(x.trig) >= 0 ? x.trig : "join";
    var tag = trig === "tag" ? normTags([x.tag])[0] || "" : "";
    if (trig === "tag" && !tag) return null;
    var steps = (Array.isArray(x.steps) ? x.steps : []).filter(function (p) { return p && validId(p.tpl); })
      .slice(0, LIM.steps).map(function (p) { return { tpl: p.tpl, d: clampInt(p.d, 0, LIM.stepDays, 0) }; });
    steps.sort(function (a, b) { return a.d - b.d; });
    var o = { id: x.id, m: nat(x.m), list: x.list, name: oneLine(x.name, LIM.name), on: steps.length ? nat(x.on) : 0, trig: trig, steps: steps };
    if (tag) { o.tag = tag; if (x.old === 1) o.old = 1; }
    if (trig === "buy") { if (x.first === 1) o.first = 1; else o.again = clampInt(x.again, 0, 36, 0); }
    if (trig === "idle") { o.months = clampInt(x.months, 3, 60, 12); o.day = clampInt(x.day, 1, 500, 20); }
    return o;
  }
  function plinkId(list, acct, grp) { return "pl" + hash53("plink|" + list + "|" + acct + "|" + grp); }
  function clampInt(v, lo, hi, def) {
    v = Math.round(Number(v));
    return isFinite(v) && v >= lo && v <= hi ? v : def;
  }
  function byId(a, b) { return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0); }
  function normColl(arr, fn, max) {
    var seen = {}, out = [];
    (Array.isArray(arr) ? arr : []).forEach(function (x) {
      if (!x || typeof x !== "object" || !validId(x.id) || seen[x.id]) return;
      var r = x.del ? tomb(x) : fn(x);
      if (!r) return;
      seen[x.id] = 1;
      out.push(r);
    });
    out.sort(byId);
    return max ? out.slice(0, max) : out;
  }
  function empty() { return { ver: 1, chans: [], lists: [], subs: [], issues: [], segs: [], tpls: [], rss: [], sent: {}, supp: [] }; }
  function normalize(d) {
    d = d && typeof d === "object" ? d : {};
    var o = empty();
    o.chans = normColl(d.chans, normChan, 200);
    o.lists = normColl(d.lists, normList, 400);
    var liveLists = {};
    o.lists.forEach(function (l) { if (!l.del) liveLists[l.id] = 1; });
    // a subscriber / issue of a deleted (or unknown) list goes with it
    o.subs = normColl(d.subs, normSub, 40000).filter(function (s) { return s.del || liveLists[s.list]; });
    o.issues = normColl(d.issues, normIssue, 2000).filter(function (x) { return x.del || liveLists[x.list]; });
    o.segs = normColl(d.segs, normSeg, 400).filter(function (x) { return x.del || liveLists[x.list]; });
    o.tpls = normColl(d.tpls, normTpl, 400);
    o.rss = normColl(d.rss, normRss, 200).filter(function (x) { return x.del || liveLists[x.list]; });
    var pl = normColl(d.plinks, normPlink, 200).filter(function (x) { return x.del || liveLists[x.list]; });
    if (pl.length) o.plinks = pl;
    var bk = normColl(d.blks, normBlk, 400);
    if (bk.length) o.blks = bk;
    var sr = normColl(d.sers, normSer, LIM.sers * 4).filter(function (x) { return x.del || liveLists[x.list]; });
    if (sr.length) o.sers = sr;
    var open = {};
    o.issues.forEach(function (x) { if (!x.del && (x.st === "sending" || x.st === "paused")) open[x.id] = 1; });
    var sent = d.sent && typeof d.sent === "object" ? d.sent : {};
    Object.keys(sent).sort().forEach(function (k) {
      if (!open[k] || !Array.isArray(sent[k])) return;
      var seen = {}, ids = [];
      sent[k].forEach(function (s) { if (validId(s) && !seen[s]) { seen[s] = 1; ids.push(s); } });
      if (ids.length) o.sent[k] = ids.sort();
    });
    var sp = {};
    (Array.isArray(d.supp) ? d.supp : []).forEach(function (h) { if (typeof h === "string" && /^x[0-9a-z]{11}$/.test(h)) sp[h] = 1; });
    o.supp = Object.keys(sp).sort();
    return o;
  }
  function parse(raw) {
    if (raw === null || raw === undefined || raw === "") return empty();
    try {
      var d = JSON.parse(raw);
      return d && typeof d === "object" ? normalize(d) : null;
    } catch (e) { return null; }
  }

  // ---------- HTML issues (W2 2026-11): the user's own e-mail HTML ----------
  // sanitizeHtml: an allowlist, never a DOM (it runs in Node too).
  // Kept: layout and text tags, inline styles without url()/expression,
  // links http(s)/mailto/#, pictures https only (no 1×1 tracking
  // pixels). Dropped with their content: script, style, head, title,
  // iframe, object, embed, svg, math, template, noscript, form parts.
  // Other tags (html, body, unknown) are dropped, their text kept.
  // The unsubscribe placeholders {$unsubscribe}, {{UNSUBSCRIBE}},
  // [unsubscribe] in a link become {{UNSUBSCRIBE}} (render fills it).
  var H_TAGS = ("table thead tbody tfoot tr td th caption colgroup col div span p br hr a img h1 h2 h3 h4 h5 h6 strong b em i u s " +
                "small sup sub ul ol li blockquote center font pre code").split(" ");
  var H_VOID = { br: 1, hr: 1, img: 1, col: 1 };
  var H_DROP = ("script style head title iframe frame frameset object embed applet svg math template noscript form input " +
                "textarea select option button xml base link meta audio video canvas noembed").split(" ");
  var H_ATTRS = ("style align valign width height bgcolor border cellpadding cellspacing role colspan rowspan alt title " +
                 "lang dir color face size").split(" ");
  var UNSUB = "{{UNSUBSCRIBE}}";
  var SLOT_RE = /^\{\{\s*[A-Za-z0-9_]{1,40}\s*\}\}$/;
  var UNSUB_RE = /^(\{\$unsubscribe\}|\{\{\s*unsubscribe\s*\}\}|\[unsubscribe\]|\{unsubscribe\})$/i;
  function hDecode(s) {
    return String(s).replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos|nbsp);?/gi, function (m, e) {
      var k = e.toLowerCase();
      if (k.charAt(0) === "#") {
        var n = k.charAt(1) === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
        return n > 0 && n < 0x110000 && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
      }
      return { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " }[k];
    });
  }
  function hEsc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  // text between tags: keep valid entities, escape the rest
  function hText(s) {
    return String(s).replace(/&(?!(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,31});)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function hStyle(v) {
    var out = [];
    String(v).split(";").forEach(function (d) {
      var i = d.indexOf(":");
      if (i < 0) return;
      var p = d.slice(0, i).trim().toLowerCase(), val = d.slice(i + 1).trim();
      if (!/^-?[a-z][a-z-]{0,40}$/.test(p) || !val || val.length > 300) return;
      if (/url\s*\(|expression|javascript:|vbscript:|@import|behavior|binding|[<>\\{}]|\/\*/i.test(val)) return;
      if (/^(position|behavior|-moz-binding)$/.test(p)) return;
      out.push(p + ":" + val);
    });
    return out.join(";");
  }
  function hUrl(v, img) {
    var u = hDecode(v).trim();
    if (!img && UNSUB_RE.test(u)) return UNSUB;
    if (SLOT_RE.test(u)) return u;                // a slot still to fill: Check stops the send
    if (!img && u === "#") return "#";
    if (/[\x00-\x1f"'<>\\`]/.test(u) || u.length > 2000) return "";
    if (img) return /^https:\/\/[^\/\s]+/i.test(u) ? u : "";
    return safeUrl(u);
  }
  // one tag's attributes (the text after the name) → [[name, value]]
  function hAttrs(s) {
    var out = [], re = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g, m;
    while ((m = re.exec(s)) && out.length < 40) {
      out.push([m[1].toLowerCase(), m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : ""]);
    }
    return out;
  }
  function sanitizeHtml(src) {
    src = String(src || "").slice(0, LIM.html * 2).replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
    var out = "", i = 0, n = src.length, skip = null, open = [];
    while (i < n) {
      var lt = src.indexOf("<", i);
      if (lt < 0) { if (!skip) out += hText(src.slice(i)); break; }
      if (!skip) out += hText(src.slice(i, lt));
      // comments, doctype, CDATA, processing instructions
      if (src.substr(lt, 4) === "<!--") { var ce = src.indexOf("-->", lt + 4); i = ce < 0 ? n : ce + 3; continue; }
      if (src.charAt(lt + 1) === "!" || src.charAt(lt + 1) === "?") { var de = src.indexOf(">", lt); i = de < 0 ? n : de + 1; continue; }
      var m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/.exec(src.slice(lt, lt + 64));
      if (!m) { if (!skip) out += "&lt;"; i = lt + 1; continue; }
      // the end of the tag, outside quotes
      var j = lt + m[0].length, q = "";
      while (j < n) {
        var ch = src.charAt(j);
        if (q) { if (ch === q) q = ""; } else if (ch === "\"" || ch === "'") q = ch; else if (ch === ">") break;
        j++;
      }
      var close = m[1] === "/", name = m[2].toLowerCase(), rest = src.slice(lt + m[0].length, j);
      i = j + 1;
      if (skip) { if (close && name === skip) skip = null; continue; }
      if (H_DROP.indexOf(name) >= 0) {
        if (!close && !H_VOID[name] && !/\/\s*$/.test(rest) && name !== "input" && name !== "meta" && name !== "link" && name !== "base") skip = name;
        continue;
      }
      if (H_TAGS.indexOf(name) < 0) continue;
      if (close) {
        if (H_VOID[name]) continue;
        var k = open.lastIndexOf(name);
        if (k < 0) continue;
        while (open.length > k) out += "</" + open.pop() + ">";
        continue;
      }
      var attrs = hAttrs(rest), keep = [], w = 0, h = 0, ok = true;
      attrs.forEach(function (a) {
        var an = a[0], av = a[1];
        if (/^on/.test(an)) return;
        if (an === "href" && name === "a") { var u = hUrl(av, false); if (u) keep.push(["href", u]); return; }
        if (an === "src" && name === "img") { var s = hUrl(av, true); if (s) keep.push(["src", s]); else ok = false; return; }
        if (H_ATTRS.indexOf(an) < 0) return;
        if (an === "style") { var st = hStyle(hDecode(av)); if (st) keep.push(["style", st]); return; }
        var v = hDecode(av).replace(/[\x00-\x1f]/g, "").slice(0, 300);
        if (an === "width") w = parseInt(v, 10) || 0;
        if (an === "height") h = parseInt(v, 10) || 0;
        if ((an === "bgcolor" || an === "color") && !/^#?[0-9a-z]{1,20}$/i.test(v)) return;
        keep.push([an, v]);
      });
      if (name === "img") {
        if (!ok || !keep.some(function (a) { return a[0] === "src"; })) continue;
        if ((w > 0 && w <= 2) || (h > 0 && h <= 2)) continue;        // a tracking pixel
      }
      out += "<" + name + keep.map(function (a) { return " " + a[0] + "=\"" + hEsc(a[1]) + "\""; }).join("") + ">";
      if (!H_VOID[name]) { open.push(name); if (open.length > 200) return ""; }
      if (out.length > LIM.html) break;
    }
    while (open.length) out += "</" + open.pop() + ">";
    return out.length > LIM.html ? "" : out.trim();
  }
  // HTML (already safe) → plain text: block tags become line breaks,
  // links "text (address)", pictures their alt text.
  function htmlToText(html) {
    var s = String(html || "")
      .replace(/<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, function (m, u, t) {
        var txt = t.replace(/<[^>]*>/g, "").trim(), url = hDecode(u);
        if (url === UNSUB || url === "#" || !txt) return t;
        return t + " (" + url.replace(/^mailto:/i, "") + ")";
      })
      .replace(/<img\s[^>]*alt="([^"]*)"[^>]*>/gi, " $1 ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<li[^>]*>/gi, "\n- ")
      .replace(/<\/(p|div|h[1-6]|tr|table|blockquote|ul|ol|pre|center)>/gi, "\n\n")
      .replace(/<\/t[dh]>/gi, " ")
      .replace(/<[^>]*>/g, "");
    return hDecode(s).replace(/[ \t ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  // {{SLOT}} placeholders still in an HTML issue (not the unsubscribe one)
  // (and not {{COUPON}} when the issue has a coupon: cpn)
  function htmlSlots(html, cpn) {
    var out = [], m, re = /\{\{\s*([A-Za-z0-9_]{1,40})\s*\}\}/g;
    while ((m = re.exec(String(html || "")))) {
      var up = m[1].toUpperCase();
      if (up !== "UNSUBSCRIBE" && !(cpn && up === "COUPON") && out.indexOf(m[1]) < 0) out.push(m[1]);
    }
    return out;
  }

  // ---------- subscriber status ----------
  // Three event times decide: the latest of "subscribed" (at),
  // "confirmed" (conf) and "left" (off).
  function status(s) {
    if (!s || s.del) return "";
    if (s.off && s.off > Math.max(s.at, s.conf)) return s.offSt || "off";
    return s.conf && s.conf >= s.at ? "on" : "pend";
  }

  // ---------- merge (symmetric: merge(a, b) equals merge(b, a)) ----------
  function cmpRec(a, b) {
    if (a.m !== b.m) return a.m > b.m ? a : b;
    if (!!a.del !== !!b.del) return a.del ? a : b;       // delete wins ties
    var ja = JSON.stringify(a), jb = JSON.stringify(b);
    return ja >= jb ? a : b;
  }
  var OFF_RANK = { off: 1, bounce: 2, spam: 3 };
  function mergeSub(a, b) {
    var w = cmpRec(a, b);
    if (a.del || b.del) return w;
    var o = JSON.parse(JSON.stringify(w));
    o.at = Math.max(a.at, b.at);
    o.conf = Math.max(a.conf, b.conf);
    o.inv = Math.max(a.inv, b.inv);
    o.bnc = Math.max(a.bnc, b.bnc);
    var ask = Math.max(a.ask || 0, b.ask || 0);
    if (ask) o.ask = ask; else delete o.ask;
    var wel = Math.max(a.wel || 0, b.wel || 0);
    if (wel) o.wel = wel; else delete o.wel;
    // series: per series the further place wins, "left" (-1) over any
    // (an older orOS drops sq; the other side brings it back)
    var sq = {};
    [a.sq, b.sq].forEach(function (q) {
      Object.keys(q || {}).forEach(function (k) {
        var v = q[k], c = sq[k];
        if (!c || (v[0] === -1 && c[0] !== -1) || (c[0] !== -1 && (v[0] > c[0] || (v[0] === c[0] && v[1] > c[1])))) sq[k] = v.slice();
      });
    });
    if (Object.keys(sq).length) o.sq = sq; else delete o.sq;
    var src = a.off !== b.off ? (a.off > b.off ? a : b) : ((OFF_RANK[a.offSt] || 0) >= (OFF_RANK[b.offSt] || 0) ? a : b);
    o.off = src.off;
    o.offSt = src.off ? src.offSt : "";
    return o;
  }
  function mergeColl(a, b, fn) {
    var map = {};
    (a || []).forEach(function (x) { map[x.id] = x; });
    (b || []).forEach(function (x) { map[x.id] = map[x.id] ? (fn || cmpRec)(map[x.id], x) : x; });
    return Object.keys(map).map(function (k) { return map[k]; });
  }
  function mergeNewsletter(a, b) {
    var A = normalize(a), B = normalize(b);
    var o = {
      ver: 1,
      chans: mergeColl(A.chans, B.chans),
      lists: mergeColl(A.lists, B.lists),
      subs: mergeColl(A.subs, B.subs, mergeSub),
      issues: mergeColl(A.issues, B.issues),
      segs: mergeColl(A.segs, B.segs),
      tpls: mergeColl(A.tpls, B.tpls),
      rss: mergeColl(A.rss, B.rss),
      plinks: mergeColl(A.plinks, B.plinks),
      blks: mergeColl(A.blks, B.blks),
      sers: mergeColl(A.sers, B.sers),
      sent: {},
      supp: A.supp.concat(B.supp)
    };
    [A.sent, B.sent].forEach(function (s) {
      Object.keys(s).forEach(function (k) { o.sent[k] = (o.sent[k] || []).concat(s[k]); });
    });
    return normalize(o);
  }

  // ---------- lookups ----------
  function live(arr) { return (arr || []).filter(function (x) { return x && !x.del; }); }
  function find(arr, id) {
    for (var i = 0; i < (arr || []).length; i++) if (arr[i].id === id && !arr[i].del) return arr[i];
    return null;
  }
  function list(d, id) { return find(d.lists, id); }
  function chan(d, id) { return find(d.chans, id); }
  function issue(d, id) { return find(d.issues, id); }
  function sub(d, id) { return find(d.subs, id); }
  function subsOf(d, listId) { return live(d.subs).filter(function (s) { return s.list === listId; }); }
  function counts(d, listId) {
    var c = { all: 0, on: 0, pend: 0, off: 0, bounce: 0, spam: 0 };
    subsOf(d, listId).forEach(function (s) { c.all++; c[status(s)]++; });
    return c;
  }
  function allTags(d, listId) {
    var seen = {};
    subsOf(d, listId).forEach(function (s) { s.tags.forEach(function (t) { seen[t] = 1; }); });
    return Object.keys(seen).sort(function (x, y) { return fold(x) < fold(y) ? -1 : 1; });
  }
  function byToken(d) {
    var lists = {}, map = {};
    live(d.lists).forEach(function (l) { lists[l.id] = l; });
    live(d.subs).forEach(function (s) { if (lists[s.list]) map[token(lists[s.list], s.id)] = s; });
    return map;
  }
  function byCode(d) {
    var map = {};
    live(d.lists).forEach(function (l) { map[listCode(l)] = l; });
    return map;
  }

  // ---------- audience + sending progress ----------
  // Does a subscriber fit a segment? tags: any or all of them (none:
  // everyone); lang: the subscriber's language (or the list's).
  function segMatch(seg, s, list, now) {
    if (seg.lang && (s.lang || (list && list.lang) || "en") !== seg.lang) return false;
    if (segBuys(seg) && !buyMatch(seg, s, now)) return false;
    if (!seg.tags.length) return true;
    var have = {};
    s.tags.forEach(function (t) { have[fold(t)] = 1; });
    var hit = seg.tags.filter(function (t) { return have[fold(t)]; }).length;
    return seg.match === "all" ? hit === seg.tags.length : hit > 0;
  }
  function seg(d, id) { return find(d.segs, id); }
  function segsOf(d, listId) { return live(d.segs).filter(function (g) { return g.list === listId; }); }
  // Active subscribers of the issue's list: those of its segment, or
  // with any of its tags (no tags: everyone), in id order.
  function audience(d, x) {
    var g = x.seg ? seg(d, x.seg) : null;
    if (x.seg && (!g || g.list !== x.list)) return [];      // its segment was deleted: nobody, never everyone
    var l = list(d, x.list);
    var want = {};
    (x.tags || []).forEach(function (t) { want[fold(t)] = 1; });
    var any = !(x.tags && x.tags.length);
    // N8: paused people, and "once a month" people when another issue of
    // the list already started earlier in the same calendar month (UTC):
    // they get the month's first issue only (no per-person record needed)
    var ref = x.start || Date.now(), mon = new Date(ref).toISOString().slice(0, 7), notFirst = null;
    var monthly = function (s) {
      if (s.pf !== "m") return false;
      if (notFirst === null) notFirst = live(d.issues).some(function (y) {
        return y.id !== x.id && y.list === x.list && y.start && y.start < ref && new Date(y.start).toISOString().slice(0, 7) === mon;
      });
      return notFirst;
    };
    return subsOf(d, x.list).filter(function (s) {
      if (status(s) !== "on") return false;
      if (paused(s, ref) || monthly(s)) return false;
      if (g) return segMatch(g, s, l);
      if (any) return true;
      return s.tags.some(function (t) { return want[fold(t)]; });
    });
  }
  // The language a subscriber reads: their own, else the list's.
  function langOf(s, l) { return (s && s.lang) || (l && l.lang) || "en"; }
  // The version of an issue (or template) for one language: the
  // second-language version when it is that language, else the main.
  function contentFor(x, lang) {
    var v = x.l2 && x.l2.lang === lang ? x.l2 : x;
    var o = { id: x.id, list: x.list, subj: v.subj, pre: v.pre, fmt: v.fmt, blocks: v.blocks, md: v.md };
    if (v.fmt === "html") { o.html = v.html || ""; o.txt = v.txt || ""; if (v.cpn) o.cpn = v.cpn; }
    return o;
  }
  // A scheduled issue whose time has come, on the device that
  // scheduled it (lock.dev: the sending passwords live there).
  function schedMine(x, dev) { return x.st === "sched" && (!dev || !x.lock || x.lock.dev === dev); }
  function schedDue(d, now, dev) {
    return live(d.issues).filter(function (x) { return schedMine(x, dev) && x.when <= now; })
      .sort(function (a, b) { return a.when - b.when || (a.id < b.id ? -1 : 1); });
  }
  function sentSet(d, issueId) {
    var m = {};
    (d.sent[issueId] || []).forEach(function (id) { m[id] = 1; });
    return m;
  }
  // → { total, sent, failed, left, next (subscriber or null) }
  // The next n subscribers of an issue's audience still to send to
  // (in the order progress() walks them).
  function nextSubs(d, x, n) {
    var done = sentSet(d, x.id), fail = x.fail || {}, out = [];
    audience(d, x).forEach(function (s) { if (out.length < n && !done[s.id] && !fail[s.id]) out.push(s); });
    return out;
  }
  function progress(d, x) {
    var aud = audience(d, x), done = sentSet(d, x.id), fail = x.fail || {};
    var sent = Object.keys(done).length, failed = Object.keys(fail).length, next = null, left = 0;
    aud.forEach(function (s) {
      if (done[s.id] || fail[s.id]) return;
      left++;
      if (!next) next = s;
    });
    if (x.st === "sent") return { total: x.n + failed, sent: x.n, failed: failed, left: 0, next: null };
    return { total: sent + failed + left, sent: sent, failed: failed, left: left, next: next };
  }
  // Who may send the issue now: this device holds the lock, or the
  // lock is free or stale.
  function canSend(x, dev, now) {
    if (x.st !== "sending") return false;
    return !x.lock || x.lock.dev === dev || now - x.lock.at > LOCK_STALE;
  }
  // Pending subscribers whose confirmation request has not gone out yet.
  function invitesDue(d, listId) {
    return subsOf(d, listId).filter(function (s) { return status(s) === "pend" && s.inv < s.at; });
  }
  // ---------- clean-up (inactive subscribers) ----------
  // A list's settings: { pend, gone } in days (0 = never), dev = the
  // one device that cleans it every day ("" = not chosen yet).
  function cleanOf(l) {
    l = l || {};
    return { pend: l.clnPend === 0 || CLEAN_PEND.indexOf(l.clnPend) >= 0 ? l.clnPend : CLEAN_DFLT.pend,
             gone: l.clnGone === 0 || CLEAN_GONE.indexOf(l.clnGone) >= 0 ? l.clnGone : CLEAN_DFLT.gone,
             idle: l.clnIdle === 0 || CLEAN_IDLE.indexOf(l.clnIdle) >= 0 ? l.clnIdle : CLEAN_DFLT.idle,
             dev: typeof l.clnDev === "string" ? l.clnDev : "" };
  }
  // Who goes now: pend = still unconfirmed `pend` days after their
  // confirmation request went out (never before it went out); gone =
  // left (unsubscribed, bounced, spam) more than `gone` days ago.
  // Active people never. A record changed in the last day is left for
  // the next day (a change on its way from another device).
  // `set` overrides the list's settings ({ pend, gone }).
  // → { list, set, pend: [sub], gone: [sub], n, all, ok } (ok: few
  // enough to go without asking the user)
  function cleanPlan(d, listId, now, set) {
    var c = set || cleanOf(list(d, listId)), all = subsOf(d, listId);
    var out = { list: listId, set: { pend: c.pend, gone: c.gone }, pend: [], gone: [], n: 0, all: all.length, ok: true };
    all.forEach(function (s) {
      if (now - s.m < DAY) return;
      var st = status(s);
      if (st === "pend") {
        if (c.pend && s.inv && s.inv >= s.at && now - s.inv >= c.pend * DAY) out.pend.push(s);
      } else if (st === "off" || st === "bounce" || st === "spam") {
        if (c.gone && now - s.off >= c.gone * DAY) out.gone.push(s);
      }
    });
    out.n = out.pend.length + out.gone.length;
    out.ok = out.n <= CLEAN_MAX && out.n <= Math.max(CLEAN_FLOOR, Math.floor(out.all * CLEAN_SHARE));
    return out;
  }
  // Carry out a plan on d (changed in place, re-checked on d): the
  // unconfirmed are deleted (they never agreed, so an import may add
  // them again); those who left are deleted for good, a fingerprint of
  // the address stays (supp) so an import never adds them back, while
  // their own new sign-up still counts. → { pend, gone } counts
  function cleanApply(d, plan, now) {
    var n = { pend: 0, gone: 0 }, supp = {};
    d.supp.forEach(function (h) { supp[h] = 1; });
    var fresh = cleanPlan(d, plan.list, now, plan.set);
    var ok = {};
    fresh.pend.concat(fresh.gone).forEach(function (s) { ok[s.id] = s; });
    ["pend", "gone"].forEach(function (k) {
      plan[k].forEach(function (p) {
        var s = ok[p.id];
        if (!s) return;
        for (var i = 0; i < d.subs.length; i++) {
          if (d.subs[i].id !== s.id) continue;
          d.subs[i] = { id: s.id, m: Math.max(now, s.m + 1), del: 1 };
          break;
        }
        if (k === "gone") { var h = suppHash(s.email); if (!supp[h]) { supp[h] = 1; d.supp.push(h); } }
        n[k]++;
      });
    });
    return n;
  }

  // "Stay?" (wave 2). The last sign of life of an active subscriber:
  // their sign-up or (re)confirmation. Newsletter counts no opens.
  function lastSeen(s) { return Math.max(s.at, s.conf); }
  function monthsMs(n) { return n * 30 * DAY; }
  // Active people with no sign of life for `idle` months who were not
  // asked since: oldest first, at most max(20, 5% of the active) a day
  // per list (counting those asked in the last 24 h). → [sub]
  function asksDue(d, listId, now) {
    var c = cleanOf(list(d, listId));
    if (!c.idle) return [];
    var on = subsOf(d, listId).filter(function (s) { return status(s) === "on"; });
    var today = on.filter(function (s) { return s.ask && now - s.ask < DAY; }).length;
    var room = Math.max(ASK_DAY, Math.ceil(on.length * ASK_SHARE)) - today;
    if (room <= 0) return [];
    return on.filter(function (s) { return now - lastSeen(s) >= monthsMs(c.idle) && !(s.ask > lastSeen(s)); })
      .sort(function (a, b) { return lastSeen(a) - lastSeen(b) || (a.id < b.id ? -1 : 1); })
      .slice(0, room);
  }
  // Welcome mails due on a list (W3): people who signed up themselves
  // (web form or e-mail), became active after the welcome mail was
  // turned on, within WEL_DAYS, and were not welcomed yet. Oldest first.
  var WEL_DAYS = 30;
  function welcomeTpl(d, l) {
    var tp = l && l.welTpl ? find(d.tpls, l.welTpl) : null;
    return tp && !tp.del ? tp : null;
  }
  function welcomesDue(d, listId, now) {
    var l = list(d, listId);
    if (!welcomeTpl(d, l)) return [];
    return subsOf(d, listId).filter(function (s) {
      return status(s) === "on" && (s.src === "form" || s.src === "mail" || s.src === "chk") && !s.wel &&
             s.conf >= (l.welAt || 0) && now - s.conf <= WEL_DAYS * DAY;
    }).sort(function (a, b) { return a.conf - b.conf || (a.id < b.id ? -1 : 1); });
  }
  // The welcome template as an issue of the list (never stored).
  function welcomeIssue(d, l) {
    var tp = welcomeTpl(d, l);
    if (!tp) return null;
    return normIssue({ id: tp.id, m: tp.m, list: l.id, subj: tp.subj, pre: tp.pre, fmt: tp.fmt, blocks: tp.blocks, md: tp.md,
                       html: tp.html, txt: tp.txt, cpn: tp.cpn, l2: tp.l2, st: "draft" });
  }
  // ---------- series of mails (N1) ----------
  var SER_GAP = 20 * 3600 * 1000;        // at least this long between two steps for one person
  function sersOf(d, listId) { return live(d.sers).filter(function (x) { return x.list === listId; }); }
  function hasTag(s, tag) {
    var f = fold(tag);
    return s.tags.some(function (t) { return fold(t) === f; });
  }
  // Who enters or leaves which series now: [{ id (sub), ser, v: [n, last, start] }].
  // join: people who signed up themselves (form, e-mail, checkout) and
  // became active after the series was turned on, within WEL_DAYS. tag:
  // people who have the tag. Someone who is no longer active (or lost
  // the tag) leaves: no more mails of that series, also if they return.
  // Purchases count for buy / idle series only while they were read
  // from the shop in the last BUY_FRESH days (else nobody enters).
  var BUY_FRESH = 3 * DAY, MONTH = 30 * DAY;
  function serMoves(d, now) {
    var out = [];
    live(d.sers).forEach(function (x) {
      var l = list(d, x.list);
      if (!x.on || !x.steps.length || !l) return;
      var buys = (x.trig === "buy" || x.trig === "idle") && l.buyAt && now - l.buyAt <= BUY_FRESH;
      var room = x.trig === "idle" ? x.day : Infinity;
      if (x.trig === "idle") {
        subsOf(d, x.list).forEach(function (s) { var c = s.sq && s.sq[x.id]; if (c && c[0] >= 0 && now - c[2] < DAY) room--; });
      }
      subsOf(d, x.list).sort(function (a, b) { return (a.bl || 0) - (b.bl || 0) || (a.id < b.id ? -1 : 1); }).forEach(function (s) {
        var cur = s.sq && s.sq[x.id], on = status(s) === "on";
        if (cur) {
          if (cur[0] < 0) return;
          var going = cur[0] < x.steps.length;
          // left the list, lost the tag, or (win-back) ordered again: no more of it
          if (going && (!on || (x.trig === "tag" && !hasTag(s, x.tag)) || (x.trig === "idle" && buys && s.bl > cur[2]))) {
            out.push({ id: s.id, ser: x.id, v: [-1, cur[1], cur[2]] });
          } else if (!going && on && buys && x.trig === "buy" && x.again && s.bl > cur[2] + x.again * MONTH && now - s.bl <= WEL_DAYS * DAY) {
            out.push({ id: s.id, ser: x.id, v: [0, cur[1], s.bl] });     // a new order, its turn again
          }
          return;
        }
        if (!on) return;
        if (x.trig === "join") {
          if ((s.src === "form" || s.src === "mail" || s.src === "chk") && s.conf >= x.on && now - s.conf <= WEL_DAYS * DAY) {
            out.push({ id: s.id, ser: x.id, v: [0, 0, s.conf] });
          }
        } else if (x.trig === "tag") {
          if (hasTag(s, x.tag)) out.push({ id: s.id, ser: x.id, v: [0, 0, now] });
        } else if (x.trig === "buy") {
          if (buys && s.bn && s.bl >= x.on && now - s.bl <= WEL_DAYS * DAY && (!x.first || (s.bn === 1 && s.bf >= x.on))) {
            out.push({ id: s.id, ser: x.id, v: [0, 0, s.bl] });
          }
        } else if (x.trig === "idle") {
          if (buys && room > 0 && s.bn && s.bl && now - s.bl >= x.months * MONTH) {
            out.push({ id: s.id, ser: x.id, v: [0, 0, now] });
            room--;
          }
        }
      });
    });
    return out;
  }
  // Turning a series on: for a tag series without "old", the people who
  // already have the tag are marked as left, so only new ones get it.
  function serTurnOn(d, x, now) {
    var y = JSON.parse(JSON.stringify(x));
    y.on = now;
    var marks = [];
    if (y.trig === "tag" && !y.old) {
      subsOf(d, y.list).forEach(function (s) {
        if (!(s.sq && s.sq[y.id]) && hasTag(s, y.tag)) marks.push({ id: s.id, ser: y.id, v: [-1, 0, now] });
      });
    }
    return { ser: y, marks: marks };
  }
  function applyMoves(d, moves, stampFn) {
    var by = {};
    moves.forEach(function (mv) { (by[mv.id] = by[mv.id] || []).push(mv); });
    Object.keys(by).forEach(function (id) {
      var s = sub(d, id);
      if (!s) return;
      var y = JSON.parse(JSON.stringify(s));
      y.sq = y.sq || {};
      by[id].forEach(function (mv) { y.sq[mv.ser] = mv.v; });
      y.m = stampFn ? stampFn(y.m) : y.m + 1;
      var r = normSub(y);
      for (var i = 0; i < d.subs.length; i++) if (d.subs[i].id === id) { d.subs[i] = r; break; }
    });
    return Object.keys(by).length;
  }
  // Steps due on a list: [{ sub, ser, i, at (when it was due) }], the
  // earliest first. One step a person at a time, SER_GAP apart.
  function serDue(d, listId, now) {
    var out = [];
    sersOf(d, listId).forEach(function (x) {
      if (!x.on || !x.steps.length) return;
      subsOf(d, listId).forEach(function (s) {
        var cur = s.sq && s.sq[x.id];
        if (!cur || cur[0] < 0 || cur[0] >= x.steps.length || status(s) !== "on" || paused(s, now)) return;
        if (x.trig === "tag" && !hasTag(s, x.tag)) return;
        var at = cur[2] + x.steps[cur[0]].d * DAY;
        if (now < at || now - cur[1] < SER_GAP) return;
        if (!serTpl(d, x, cur[0])) return;
        out.push({ sub: s, ser: x.id, i: cur[0], at: at });
      });
    });
    return out.sort(function (a, b) { return a.at - b.at || (a.sub.id < b.sub.id ? -1 : 1); });
  }
  function serTpl(d, x, i) {
    var p = x && x.steps[i], tp = p ? find(d.tpls, p.tpl) : null;
    return tp && !tp.del ? tp : null;
  }
  // A step's template as an issue of the list (never stored).
  function serIssue(d, x, i) {
    var tp = serTpl(d, x, i), l = x ? list(d, x.list) : null;
    if (!tp || !l) return null;
    return normIssue({ id: tp.id, m: tp.m, list: l.id, subj: tp.subj, pre: tp.pre, fmt: tp.fmt, blocks: tp.blocks, md: tp.md,
                       html: tp.html, txt: tp.txt, cpn: tp.cpn, l2: tp.l2, st: "draft" });
  }
  // Where people are in a series: { now (in it), done, left, late (a
  // step due more than a day ago that has not gone) }.
  function serStats(d, x, now) {
    var o = { now: 0, done: 0, left: 0, late: 0 };
    subsOf(d, x.list).forEach(function (s) {
      var cur = s.sq && s.sq[x.id];
      if (!cur) return;
      if (cur[0] === -1) { if (cur[1]) o.left++; return; }
      if (cur[0] >= x.steps.length) { o.done++; return; }
      o.now++;
      if (x.on && status(s) === "on" && now - (cur[2] + x.steps[cur[0]].d * DAY) > DAY) o.late++;
    });
    return o;
  }

  // What happened after an issue (W3 report): people of its list who
  // left from its start until REPORT_DAYS after it was done (or now),
  // by kind. Counts only.
  var REPORT_DAYS = 14;
  function issueReport(d, x, now) {
    var from = x.start || x.done || 0, to = (x.done || now || Date.now()) + REPORT_DAYS * DAY;
    var out = { unsub: 0, bounce: 0, spam: 0, days: REPORT_DAYS };
    if (!from) return out;
    subsOf(d, x.list).forEach(function (s) {
      if (!s.off || s.off < from || s.off > to || status(s) === "on" || status(s) === "pend") return;
      if (s.offSt === "bounce") out.bounce++;
      else if (s.offSt === "spam") out.spam++;
      else out.unsub++;
    });
    return out;
  }
  // Asked more than ASK_WAIT days ago and no answer (no reconfirmation
  // since): unsubscribed (reversible; the clean-up deletes them later
  // like anyone who left). Changes d in place. → count
  function askTimeouts(d, listId, now) {
    var n = 0;
    for (var i = 0; i < d.subs.length; i++) {
      var s = d.subs[i];
      if (s.del || s.list !== listId || status(s) !== "on" || !(s.ask > lastSeen(s)) || now - s.ask < ASK_WAIT * DAY) continue;
      var z = JSON.parse(JSON.stringify(s));
      z.off = now; z.offSt = "off"; z.m = Math.max(now, s.m + 1);
      d.subs[i] = z;
      n++;
    }
    return n;
  }
  // Who would be asked now with `idle` months (the clean-up dialog's
  // preview; no daily limit). → count
  function idleCount(d, listId, now, idle) {
    if (!idle) return 0;
    return subsOf(d, listId).filter(function (s) {
      return status(s) === "on" && now - lastSeen(s) >= monthsMs(idle) && !(s.ask > lastSeen(s));
    }).length;
  }

  // Device-local daily counter { chanId: { d: "YYYY-MM-DD", n } }.
  function usedToday(used, chanId, dayKey) {
    var u = used && used[chanId];
    return u && u.d === dayKey ? nat(u.n) : 0;
  }

  // ---------- imports ----------
  function parseCsv(text) {
    text = String(text || "").replace(/^﻿/, "");
    var first = text.split(/\r?\n/)[0] || "";
    var delims = [",", ";", "\t"], delim = ",", best = -1;
    delims.forEach(function (c) { var n = first.split(c).length; if (n > best) { best = n; delim = c; } });
    var rows = [], row = [], cur = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (q) {
        if (ch === "\"") {
          if (text.charAt(i + 1) === "\"") { cur += "\""; i++; } else q = false;
        } else cur += ch;
        continue;
      }
      if (ch === "\"" && cur === "") { q = true; continue; }
      if (ch === delim) { row.push(cur); cur = ""; continue; }
      if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text.charAt(i + 1) === "\n") i++;
        row.push(cur); cur = "";
        if (row.some(function (c) { return c.trim(); })) rows.push(row);
        row = [];
        if (rows.length > LIM.subs * 4) break;
        continue;
      }
      cur += ch;
    }
    row.push(cur);
    if (row.some(function (c) { return c.trim(); })) rows.push(row);
    return rows;
  }
  // A date from an export: ISO "2024-03-02", "2024-03-02 10:11(:12)"
  // or "2024-03-02T10:11:12Z", read as UTC. Before 2000 or in the
  // future (more than a day) → 0.
  function exportDate(v, now) {
    var m = /^\s*(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(v || ""));
    if (!m) return 0;
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    if (!isFinite(t) || +m[1] < 2000 || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) return 0;
    return t > (now || Date.now()) + DAY ? 0 : t;
  }
  // A status word from an export → "on" | "pend" | "off" | "bounce" | "spam" | "".
  function exportStatus(v) {
    var w = fold(String(v || "").trim()).replace(/[\s_-]+/g, "");
    if (/^(active|subscribed|confirmed|ενεργ|εγγεγραμμεν)/.test(w)) return "on";
    if (/^(unconfirmed|pending|waiting|σεαναμονη|ανεπιβεβαιωτ)/.test(w)) return "pend";
    if (/^(unsubscribed|unsub|optedout|cleaned|αποεγγραφ|διαγραφ)/.test(w)) return "off";
    if (/^(bounced|bounce|hardbounce|invalid)/.test(w)) return "bounce";
    if (/^(junk|spam|complain|abuse)/.test(w)) return "spam";
    return "";
  }
  // Columns that mean "has bought": their tag is suggested (W1).
  var BUY_COL = /(ordercount|orderscount|numorders|orders|totalspent|totalspend|spent|παραγγελιες)$/;
  // CSV rows → { people: [{ email, name, tags[], lang, st, at0, cn, x[] }],
  //              bad (rows without an address),
  //              hasSt (a status column was found),
  //              cols: [{ i, name, buy }] (the other columns, for the
  //              mapping step; x[i] of each person is that column's cell) }
  function peopleFromRows(rows, now) {
    if (!rows.length) return { people: [], bad: 0, hasSt: false, cols: [] };
    var raw = rows[0].map(function (h) { return oneLine(String(h), 60); });
    var head = rows[0].map(function (h) { return fold(String(h).trim()).replace(/[\s_-]+/g, ""); });
    var used = {};
    var col = function (re) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) { used[i] = 1; return i; } return -1; };
    var ie = col(/^(e?mail|emailaddress|email1|subscriber|ηλεκτρονικοταχυδρομειο|διευθυνσηemail)$/);
    var hasHead = ie >= 0;
    var iname = col(/^(name|fullname|ονομα|ονοματεπωνυμο|displayname)$/);
    var ifirst = col(/^(firstname|first|givenname|μικροονομα)$/);
    var ilast = col(/^(lastname|last|surname|familyname|επωνυμο)$/);
    var itags = col(/^(tags?|groups?|labels?|ετικετεσ|ομαδεσ)$/);
    var ilang = col(/^(lang|language|γλωσσα)$/);
    var ist = col(/^(status|subscriberstatus|state|κατασταση)$/);
    var idate = col(/^(subscribed|subscribedat|datesubscribed|subscriptiondate|signupdate|signedupat|optintime|optinat|dateadded|createdat|created|ημερομηνιαεγγραφησ)$/);
    var isrc = col(/^(source|signupsource|form|signupform|πηγη)$/);
    var body = rows;
    var cols = [];
    if (hasHead) {
      body = rows.slice(1);
      for (var c = 0; c < head.length && cols.length < LIM.cols; c++) {
        if (used[c] || !head[c]) continue;
        // a column with no value in any row is left out of the mapping
        if (!body.some(function (r) { return colValue(r[c]); })) continue;
        cols.push({ i: c, name: raw[c] || String(c + 1), buy: BUY_COL.test(head[c]) });
      }
    } else {
      // no header: the first column holding an address in the first row
      ie = rows[0].findIndex(function (c) { return validEmail(String(c).trim()); });
      if (ie < 0) return { people: [], bad: rows.length, hasSt: false, cols: [] };
    }
    var people = [], bad = 0;
    body.forEach(function (r) {
      var email = normEmail(String(r[ie] || ""));
      if (!email) { bad++; return; }
      var name = iname >= 0 ? String(r[iname] || "") : "";
      if (!name && (ifirst >= 0 || ilast >= 0)) name = [ifirst >= 0 ? r[ifirst] : "", ilast >= 0 ? r[ilast] : ""].join(" ");
      // "Name" + "Last name" (MailerLite): the name column is the first name
      else if (name && ifirst < 0 && ilast >= 0) {
        var ln = String(r[ilast] || "").trim();
        if (ln && name.indexOf(ln) < 0) name = name.trim() + " " + ln;
      }
      var tags = itags >= 0 ? String(r[itags] || "").split(/[,;|]/) : [];
      var lang = ilang >= 0 ? fold(String(r[ilang] || "")).trim() : "";
      var p = { email: email, name: oneLine(name, LIM.name), tags: normTags(tags),
                lang: /^(el|gr|ελληνικα|greek)/.test(lang) ? "el" : (/^(en|english|αγγλικα)/.test(lang) ? "en" : "") };
      if (ist >= 0) p.st = exportStatus(r[ist]);
      if (idate >= 0) p.at0 = exportDate(r[idate], now);
      if (isrc >= 0) p.cn = oneLine(r[isrc], LIM.cn);
      if (cols.length) p.x = cols.map(function (k) { return String(r[k.i] === undefined ? "" : r[k.i]); });
      people.push(p);
    });
    return { people: people, bad: bad, hasSt: ist >= 0, cols: cols };
  }
  // Is a cell "set"? Empty, 0, 0.00, false, no, όχι are not.
  function colValue(v) {
    var w = fold(String(v === undefined || v === null ? "" : v).trim());
    return !!w && !/^(0+([.,]0+)?|false|no|n|οχι|-)$/.test(w);
  }
  // The mapping step: tags[k] is the tag for column k of cols (empty:
  // the column is left out). Each person gets the tag when the cell is
  // set; several columns may give the same tag. Returns new people.
  function applyColumnTags(people, tags) {
    tags = (tags || []).map(function (tg) { return normTags([tg])[0] || ""; });
    if (!tags.some(Boolean)) return people;
    return people.map(function (p) {
      var add = [];
      (p.x || []).forEach(function (v, k) { if (tags[k] && colValue(v)) add.push(tags[k]); });
      if (!add.length) return p;
      var q = {};
      Object.keys(p).forEach(function (k) { q[k] = p[k]; });
      q.tags = normTags((p.tags || []).concat(add));
      return q;
    });
  }
  // Pasted text: "Name <a@b>, c@d" or one per line.
  function peopleFromText(text) {
    var people = [], bad = 0;
    String(text || "").split(/[\n,;]+/).forEach(function (p) {
      p = p.trim();
      if (!p) return;
      var m = /^(.*?)<\s*([^<>\s]+)\s*>\s*$/.exec(p);
      var name = m ? m[1].trim().replace(/^"(.*)"$/, "$1") : "";
      var email = normEmail(m ? m[2] : p);
      if (!email) { bad++; return; }
      people.push({ email: email, name: oneLine(name, LIM.name), tags: [], lang: "" });
    });
    return { people: people, bad: bad };
  }
  // What adding `people` to a list would do. Nothing is changed.
  //   → { add: [subscriber], leave: [subscriber], suppAdd: [hash],
  //       dup, supp, left, over, bad }
  // dup: already on the list (kept as they are); supp: deleted for good
  // earlier; left: unsubscribed or bounced earlier (an import never
  // brings them back); over: past the subscriber limit.
  // A person whose status (their own st, or opts.st for the whole file)
  // is off / bounce / spam is never added: someone on the list now is
  // marked as left (leave), anyone else goes on the suppression list as
  // a fingerprint only (suppAdd), so no later import can add them.
  // opts.rowSt: read each person's own st (CSV with a status column);
  // opts.cn: the consent note for people whose row has none.
  function planImport(d, listId, people, opts) {
    opts = opts || {};
    var now = opts.now || Date.now();
    var basis = BASES.indexOf(opts.basis) >= 0 ? opts.basis : "optin";
    var src = SRCS.indexOf(opts.src) >= 0 ? opts.src : "csv";
    var fileSt = ["on", "off", "bounce", "spam"].indexOf(opts.st) >= 0 ? opts.st : "";
    var note = oneLine(opts.cn, LIM.cn);
    var supp = {};
    d.supp.forEach(function (h) { supp[h] = 1; });
    var existing = {};
    d.subs.forEach(function (s) { existing[s.id] = s; });
    var room = LIM.subs - live(d.subs).length;
    var out = { add: [], leave: [], suppAdd: [], dup: 0, supp: 0, left: 0, over: 0, bad: opts.bad || 0 };
    var seen = {};
    people.forEach(function (p) {
      var id = subId(listId, p.email);
      if (seen[id]) { out.dup++; return; }
      seen[id] = 1;
      var cur = existing[id];
      var st = fileSt || (opts.rowSt && p.st) || "on";
      if (OFF_STS.indexOf(st) >= 0) {
        if (cur && !cur.del && OFF_STS.indexOf(status(cur)) < 0) {
          var x = JSON.parse(JSON.stringify(cur));
          x.m = Math.max(now, cur.m + 1); x.off = Math.max(now, x.at + 1, x.conf + 1); x.offSt = st;
          out.leave.push(normSub(x));
          return;
        }
        if (cur && !cur.del) { out.left++; return; }
        var h = suppHash(p.email);
        if (supp[h]) { out.supp++; return; }
        supp[h] = 1;
        out.suppAdd.push(h);
        return;
      }
      if (cur && !cur.del) {
        if (OFF_STS.indexOf(status(cur)) >= 0) out.left++;
        else out.dup++;
        return;
      }
      if (supp[suppHash(p.email)]) { out.supp++; return; }
      if (out.add.length >= room) { out.over++; return; }
      var b = st === "pend" ? "optin" : basis;
      var at = p.at0 > 0 && p.at0 <= now ? p.at0 : now;
      out.add.push(normSub({
        id: id, m: Math.max(now, cur ? cur.m + 1 : 0), list: listId, email: p.email, name: p.name,
        lang: p.lang, tags: (p.tags || []).concat(opts.tags || []), src: src, basis: b,
        at: at, conf: b === "optin" ? 0 : at, c: p.c || "", cn: p.cn || note
      }));
    });
    return out;
  }

  // ---------- export ----------
  function csvCell(v) {
    var s = String(v === undefined || v === null ? "" : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;                   // no formulas in Excel / Calc
    return /[";\n\r]/.test(s) ? "\"" + s.replace(/"/g, "\"\"") + "\"" : s;
  }
  function iso(ms) { return ms ? new Date(ms).toISOString().slice(0, 16).replace("T", " ") : ""; }
  // heads: column titles in the user's language; st(s) → status name
  // only: { subId: 1 } to export just those (the clean-up's list)
  function subsCsv(d, listId, heads, stName, basisName, only) {
    var lines = [heads.map(csvCell).join(";")];
    subsOf(d, listId).filter(function (s) { return !only || only[s.id]; }).sort(function (a, b) { return a.email < b.email ? -1 : 1; }).forEach(function (s) {
      lines.push([s.email, s.name, s.lang, s.tags.join(", "), stName(status(s)), s.src, basisName(s.basis),
                  iso(s.at), iso(s.conf), iso(s.off)].map(csvCell).join(";"));
    });
    return "﻿" + lines.join("\r\n") + "\r\n";
  }
  // Everything kept about one person (right of access).
  function personData(d, email) {
    var k = emailKey(email);
    return {
      email: email,
      exported: new Date().toISOString(),
      subscriptions: live(d.subs).filter(function (s) { return emailKey(s.email) === k; }).map(function (s) {
        var l = list(d, s.list) || {};
        return { list: l.name || "", name: s.name, language: s.lang, tags: s.tags, status: status(s),
                 source: s.src, basis: s.basis, consentNote: s.cn || "", consentText: l.why || "",
                 subscribed: s.at ? new Date(s.at).toISOString() : "",
                 confirmed: s.conf ? new Date(s.conf).toISOString() : "",
                 left: s.off ? new Date(s.off).toISOString() : "",
                 invitationSent: s.inv ? new Date(s.inv).toISOString() : "", bounces: s.bnc };
      })
    };
  }

  // ---------- pre-send check ----------
  // {name}, {first}, {name|friend}, {first|friend} are the only
  // placeholders; anything else in braces is probably a typo.
  function badPlaceholders(text) {
    var m, re = /\{([^{}\n]{0,80})\}/g;
    while ((m = re.exec(String(text || "")))) {
      if (!/^(name|first)(\|[^{}|]{0,60})?$/.test(m[1])) return true;
    }
    return false;
  }
  // wave E3 blocks that can't be sent as they are: a picture block
  // with no picture, a button / video with half a link, an event
  // with no title or day
  function badE3(b) {
    switch (b.k) {
      case "imgtxt": return !b.f || (!!b.bt !== !!b.bh);
      case "gallery": return !b.items.length || b.items.some(function (g) { return !g.f; });
      case "video": return !b.url;
      case "event": return !b.t || !b.d || (!!b.bt !== !!b.bh);
      case "prod": return !b.items.length || b.items.some(function (p) { return !p.name || !p.href; });
      case "cpn": return !b.code;           // the rest: badCoupon
    }
    return false;
  }
  // Prices read from the shop more than a day ago (wave E4)
  var PRICE_AGE = 24 * 3600 * 1000;
  function oldPrices(blocks, now) {
    return (blocks || []).some(function (b) { return b.k === "prod" && b.sh && b.items.length && (!b.at || now - b.at > PRICE_AGE); });
  }
  // An event block → an iCalendar file (RFC 5545), attached to the
  // e-mail when the block asks (ics: 1). Times are "floating": the
  // reader's calendar shows them at the same clock time wherever it is.
  // uid: stable for this issue + block; now: ms (DTSTAMP).
  function icsOf(b, uid, now) {
    if (!b || b.k !== "event" || !validDay(b.d) || !b.t) return "";
    var esc = function (v) { return String(v || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); };
    // lines of at most 75 octets, continued with a space (UTF-8 safe)
    var fold = function (line) {
      var out = [], cur = "", n = 0;
      for (var i = 0; i < line.length; i++) {
        var ch = line.charAt(i), code = line.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff && i + 1 < line.length) ch += line.charAt(++i);
        var len = unescape(encodeURIComponent(ch)).length;
        if (n + len > (out.length ? 74 : 75)) { out.push(cur); cur = ""; n = 0; }
        cur += ch; n += len;
      }
      out.push(cur);
      return out.join("\r\n ");
    };
    var day = b.d.replace(/-/g, "");
    var stamp = new Date(now || 0).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    var L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//orOS//Newsletter//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT",
             "UID:" + String(uid).replace(/[^A-Za-z0-9.@_-]/g, "") + "@oros", "DTSTAMP:" + stamp];
    if (b.tm) {
      L.push("DTSTART:" + day + "T" + b.tm.replace(":", "") + "00");
      var end = b.te && b.te > b.tm ? b.te : "";
      if (end) L.push("DTEND:" + day + "T" + end.replace(":", "") + "00");
      else L.push("DURATION:PT1H");
    } else {
      var nx = new Date(Date.UTC(+b.d.slice(0, 4), +b.d.slice(5, 7) - 1, +b.d.slice(8, 10) + 1));
      L.push("DTSTART;VALUE=DATE:" + day, "DTEND;VALUE=DATE:" + nx.toISOString().slice(0, 10).replace(/-/g, ""));
    }
    L.push("SUMMARY:" + esc(b.t));
    if (b.loc) L.push("LOCATION:" + esc(b.loc));
    if (b.sub) L.push("DESCRIPTION:" + esc(b.sub));
    if (b.bh && /^https?:/i.test(b.bh)) L.push("URL:" + b.bh);
    L.push("END:VEVENT", "END:VCALENDAR");
    return L.map(fold).join("\r\n") + "\r\n";
  }
  // info: { imgBytes, chan (resolved or null), inbox (bool), aud (number), relay (bool),
  //         dom (the From domain check, see domFindings) }
  // → [{ lvl: "err"|"warn", k }]
  var FP_PCT = 10;   // N4: the most a fixed-price book may go under its price (%)
  function preflight(d, x, info) {
    info = info || {};
    var out = [];
    var add = function (lvl, k) { out.push({ lvl: lvl, k: k }); };
    var l = list(d, x.list);
    // the main version and, when there is one, the other language
    [x].concat(x.l2 ? [x.l2] : []).forEach(function (v) {
      if (!v.subj) add("err", "noSubj");
      else {
        if (v.subj.length > 90) add("warn", "longSubj");
        var letters = v.subj.replace(/[^A-Za-zΑ-Ωα-ωΆ-ώ]/g, "");
        if (letters.length >= 8 && letters === letters.toUpperCase()) add("warn", "shouty");
        if (/!!|\$\$\$|€€€/.test(v.subj)) add("warn", "shouty");
      }
      if (v.fmt === "html") {
        if (!htmlToText(v.html).replace(/\{\{\s*UNSUBSCRIBE\s*\}\}/gi, "").trim() && !/<img\s/i.test(v.html || "")) add("err", "noBody");
        if (htmlSlots(v.html, v.cpn).length || htmlSlots(v.txt, v.cpn).length) add("err", "slots");
        if (/<img\s[^>]*src="https:/i.test(v.html || "")) add("warn", "webImgs");
        if (badPlaceholders((htmlToText(v.html) + " " + v.txt).replace(/\{\{[^{}]*\}\}/g, "") + " " + v.subj)) add("warn", "placeholder");
        return;
      }
      var hasBody = v.fmt === "md" ? !!v.md.trim() : v.blocks.some(function (b) {
        if (!known(b)) return false;
        if (b.k === "img" || b.k === "video") return !!(b.f || (b.k === "video" && b.url));
        if (b.k === "head" || b.k === "foot" || b.k === "social") return false;    // a frame, not the content
        if (b.k === "gallery") return b.items.some(function (g) { return !!g.f; });
        if (b.k === "prod") return b.items.length > 0;
        if (b.k === "cpn") return !!b.code;
        if (b.k === "table") return b.rows.some(function (r) { return r.some(Boolean); });
        return b.k !== "hr" && b.k !== "sp" && !!(b.t || b.a || b.hd || b.f || ((b.k === "cols" || b.k === "cols3") && (b.b || b.c)));
      });
      if (!hasBody) add("err", "noBody");
      if (v.fmt === "blocks" && v.blocks.some(function (b) {
        return (b.k === "btn" && buttonsOf(b).some(function (x) { return !x.href || !x.t; })) || (b.k === "img" && !b.f) ||
               ((b.k === "social" || b.k === "foot") && b.items.some(function (x) { return !x.href; })) ||
               (b.k === "head" && b.links.some(function (x) { return !x.href || !x.t; })) || badE3(b);
      })) {
        add("err", "badBlock");
      }
      // a block from a newer orOS: this device can't draw it, so it doesn't send it
      if (v.fmt === "blocks" && v.blocks.some(function (b) { return !known(b); })) add("err", "newerBlock");
      if (v.fmt === "blocks" && oldPrices(v.blocks, info.now || Date.now())) add("warn", "oldPrices");
      var text = v.fmt === "md" ? v.md : v.blocks.map(function (b) {
        if (!known(b)) return "";
        var parts = [b.t, b.a, b.k === "cols" || b.k === "cols3" ? b.b : "", b.k === "cols3" ? b.c : "", b.by, b.k === "head" || b.k === "event" ? b.sub : "", b.hd, b.bt, b.loc];
        if (b.k === "table") parts = parts.concat.apply(parts, b.rows);
        return parts.concat(buttonsOf(b).slice(1).map(function (x) { return x.t; })).join(" ");
      }).join(" ");
      if (badPlaceholders(text + " " + v.subj)) add("warn", "placeholder");
    });
    // N1: coupons (blocks and the HTML one)
    var today = new Date(info.now || Date.now()).toISOString().slice(0, 10);
    couponsOf(x).forEach(function (b) {
      var bad = badCoupon(b, today);
      if (bad) add("err", bad);
      else if (b.sh && !b.per && !b.made) add("warn", "cpnNotMade");
    });
    [x].concat(x.l2 ? [x.l2] : []).forEach(function (v) {
      if (v.fmt === "html" && v.cpn && !/\{\{\s*COUPON\s*\}\}/i.test((v.html || "") + " " + (v.txt || ""))) add("warn", "cpnUnused");
    });
    // N4 (FBP, Greek law 4549/2018): books still inside their 18 months
    // may go at most 10% under their price. info.fp = { rows (Publishing's
    // fpList), lines (its fpDocLines) }, given by the app when this device
    // has Publishing; warnings only, never a price change.
    var fp = info.fp && Array.isArray(info.fp.rows) && typeof info.fp.lines === "function" ? info.fp : null;
    if (fp && fp.rows.some(function (r) { return r && r.floor > 0; })) {
      [x].concat(x.l2 ? [x.l2] : []).forEach(function (v) {
        if (v.fmt !== "blocks") return;
        v.blocks.forEach(function (b) {
          if (!known(b) || b.k !== "prod") return;
          var lines = b.items.filter(function (p) { return p.price > 0; }).map(function (p) { return { code: "", name: p.name, unit: p.price / 100, disc: 0, vat: 0 }; });
          if (lines.length && fp.lines(fp.rows, lines, 0).length) add("warn", "fpProd");
        });
      });
      couponsOf(x).forEach(function (b) {
        var amt = +b.amt || 0;
        if ((b.dt === "pct" && amt > FP_PCT) || (b.dt === "fix" && amt > 0 && (!(+b.min > 0) || amt > +b.min * FP_PCT / 100))) add("warn", "fpCoupon");
      });
    }
    if (!l || !l.addr) add("err", "noAddr");
    // info.relay: the app can turn on one-click unsubscribe (the relay's /nl)
    if (info.relay && l && !l.form) add("warn", "noOneClick");
    // MV-1: the From domain's SPF / DMARC (never an error: DNS may just be unreadable)
    domFindings(info.dom).forEach(function (r) { add(r.lvl, r.k); });
    if (!l || !l.from) add("err", "noFrom");
    if (!info.chan) add("err", "noChan");
    // Brevo's API can't carry pictures inside a message (no Content-ID)
    else if (isApi(info.chan) && info.chan.preset === "brevo" &&
             [x].concat(x.l2 ? [x.l2] : []).some(function (v) { return v.fmt === "blocks" && picsOf(v.blocks).length > 0; })) {
      add("err", "apiImg");
    }
    if (info.inbox === false) add("warn", "noInbox");
    if ((info.imgBytes || 0) > LIM.imgBytes) add("warn", "bigImgs");
    if (x.seg && !seg(d, x.seg)) add("err", "segGone");
    else if (!(info.aud > 0)) add("err", "noAudience");
    // keep each finding once, errors first
    var seen = {};
    return out.filter(function (r) { var k = r.lvl + r.k; if (seen[k]) return false; seen[k] = 1; return true; })
      .sort(function (a, b) { return a.lvl === b.lvl ? 0 : (a.lvl === "err" ? -1 : 1); });
  }

  // ---------- Inbox requests ----------
  // The subject of a request e-mail: "unsubscribe nl-…", "confirm nl-…",
  // "subscribe nl-…" (also after "Re:" and similar).
  function classify(subject) {
    var s = String(subject || "").toLowerCase();
    var m = /\b(unsubscribe|subscribe|confirm)\s+(nl-[a-z0-9]{6,11})\b/.exec(s);
    if (!m) return null;
    var tok = m[2];
    if (m[1] === "subscribe") return tok.length === 9 ? { act: "sub", code: tok } : null;
    return tok.length === 14 ? { act: m[1] === "confirm" ? "confirm" : "unsub", tok: tok } : null;
  }
  function isBounceFrom(addr, name) {
    return /^(mailer-daemon|postmaster|mail-daemon|bounce[s]?)@/i.test(String(addr || "")) ||
           /mail delivery (sub)?system|mail delivery subsystem|delivery status notification/i.test(String(name || ""));
  }
  // A delivery-failure report (RFC 3464, plus the common
  // X-Failed-Recipients header) → [{ addr, hard }]. "delayed" reports
  // are ignored: the server is still trying.
  function parseDsn(raw) {
    var text = String(raw || "").replace(/\r\n?/g, "\n");
    var out = [], seen = {};
    var push = function (addr, hard) {
      var e = normEmail(String(addr || "").replace(/^<|>$/g, ""));
      if (!e || seen[emailKey(e)]) return;
      seen[emailKey(e)] = 1;
      out.push({ addr: e, hard: hard });
    };
    var xf = /^X-Failed-Recipients:\s*(.+(?:\n[ \t].+)*)/im.exec(text);
    if (xf) xf[1].split(/[,\s]+/).forEach(function (a) { if (a) push(a, true); });
    var cur = null;
    var flush = function () {
      if (cur && cur.addr && cur.action === "failed") push(cur.addr, !/^4/.test(cur.status || "5"));
      cur = null;
    };
    text.split("\n").forEach(function (line) {
      var m;
      if ((m = /^Final-Recipient:\s*[a-z0-9-]+\s*;\s*(\S+)/i.exec(line))) { flush(); cur = { addr: m[1] }; return; }
      if (!cur) return;
      if ((m = /^Action:\s*([a-z]+)/i.exec(line))) cur.action = m[1].toLowerCase();
      else if ((m = /^Status:\s*([245]\.\d{1,3}\.\d{1,3})/i.exec(line))) cur.status = m[1];
      else if (!line.trim()) flush();
    });
    flush();
    return out;
  }

  // ---------- the issue as a web page / file name ----------
  function slug(s) {
    return fold(s).replace(/[^a-z0-9α-ω]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60)
      .replace(/σ(?=-|$)/g, "ς") || "issue";
  }

  // ---------- backup ----------
  function toBackup(d) { return JSON.stringify({ app: "newsletter", ver: 1, data: normalize(d) }); }
  function fromBackup(text) {
    try {
      var j = JSON.parse(text);
      if (!j || j.app !== "newsletter" || !j.data || typeof j.data !== "object") return null;
      return normalize(j.data);
    } catch (e) { return null; }
  }

  // ---------- RSS to e-mail ----------
  // The next run after `after` (local time): every day at `hour`, every
  // week on weekday `wd` (0 = Sunday), every month on the 1st.
  function rssNext(r, after) {
    var d = new Date(after);
    d.setMinutes(0, 0, 0);
    d.setHours(r.hour);
    if (r.every === "month") { d.setDate(1); if (d.getTime() <= after) d.setMonth(d.getMonth() + 1); return d.getTime(); }
    if (d.getTime() <= after) d.setDate(d.getDate() + 1);
    if (r.every === "week") while (d.getDay() !== r.wd) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  // Due on this device: on, set up here, and its time came since it last
  // ran (a new feed waits for its first slot).
  function rssDue(d, now, dev) {
    return live(d.rss).filter(function (r) {
      return r.on && (!r.dev || r.dev === dev) && now >= rssNext(r, r.ran || r.m);
    });
  }
  // Articles newer than the last ones used (all the newest on the first
  // run), newest first, at most r.max. items: Reader's parsed items.
  function rssPick(r, items) {
    return (items || []).filter(function (it) { return it && it.title && safeUrl(it.link) && (!r.last || (it.date || 0) > r.last); })
      .sort(function (a, b) { return (b.date || 0) - (a.date || 0); }).slice(0, r.max);
  }
  // The digest's button, in the list's language (e-mails exist in
  // English and Greek).
  var MORE = { en: { "digest.more": "Read more" }, el: { "digest.more": "Διαβάστε περισσότερα" } };
  // A feed's text as one plain paragraph: nothing at its start that the
  // Markdown reader would take for a heading, list, picture or button.
  function mdLine(s) { return oneLine(s, 600).replace(/^(?:[#>*_+=|-]|\d+[.)]|!?\[+|\s)+/, ""); }
  // The issue's Markdown: per article a heading, its picture, a few
  // lines and a button to the article.
  function digestMd(items, lang) {
    return items.map(function (it) {
      var out = ["## " + oneLine(it.title, 300)];
      var img = safeUrl(it.img);
      if (/^https:\/\/[^)\s]+$/.test(img)) out.push("![](" + img + ")");
      var snip = oneLine(it.snip, 600);
      if (snip) out.push(mdLine(snip));
      out.push("[[" + (MORE[lang] || MORE.en)["digest.more"] + "](" + safeUrl(it.link).replace(/\)/g, "%29") + ")]");
      return out.join("\n\n");
    }).join("\n\n---\n\n").slice(0, LIM.md);
  }
  // A new issue (draft) from a feed run.
  function digestIssue(r, l, items, id) {
    var lang = (l && l.lang) || "en";
    var first = items[0] ? oneLine(items[0].title, 160) : "";
    return normIssue({ id: id, m: 0, list: r.list, seg: r.seg, fmt: "md", md: digestMd(items, lang),
                       subj: r.name ? r.name + (first ? ": " + first : "") : first,
                       pre: items.slice(1, 4).map(function (it) { return oneLine(it.title, 80); }).join(" · "),
                       tags: [], st: "draft" });
  }

  // ---------- provider HTTP APIs (phase 3C) ----------
  // The request that checks an API key (relay "papi").
  function apiCheckReq(ch) {
    var p = ch.preset;
    if (p === "brevo") return { m: "GET", path: "/account" };
    if (p === "postmark") return { m: "GET", path: "/server" };
    if (p === "sendgrid") return { m: "GET", path: "/user/profile" };
    return { m: "GET", path: "/domains/" + ch.dom };
  }
  function ymd(ms) { return new Date(ms).toISOString().slice(0, 10); }
  // Requests that read bounces, complaints and unsubscribes since `since`
  // (ms) → [{ m, path, k }], k says how to read the answer (apiEvents).
  function apiEventReqs(ch, since, now) {
    var p = ch.preset, from = ymd(since), to = ymd(now), secs = Math.floor(since / 1000);
    var q = function (path, k) { return { m: "GET", path: path, k: k }; };
    if (p === "brevo") {
      return ["hardBounces", "spam", "unsubscribed"].map(function (ev) {
        return q("/smtp/statistics/events?event=" + ev + "&limit=500&offset=0&startDate=" + from + "&endDate=" + to, ev);
      });
    }
    if (p === "postmark") return [q("/bounces?count=500&offset=0&fromdate=" + from, "bounces")];
    if (p === "sendgrid") {
      return ["bounces", "spam_reports", "unsubscribes"].map(function (k) { return q("/suppression/" + k + "?start_time=" + secs + "&limit=500", k); });
    }
    return ["bounces", "complaints", "unsubscribes"].map(function (k) { return q("/" + ch.dom + "/" + k + "?limit=1000", k); });
  }
  // One answer of apiEventReqs → [{ addr, ev: "bounce"|"spam"|"off", at (ms, 0 unknown) }]
  // (soft bounces are left out: the provider retries them itself)
  function apiEvents(prov, k, body) {
    var j = null;
    try { j = JSON.parse(body); } catch (e) { return []; }
    var out = [];
    var add = function (addr, ev, at) {
      addr = normEmail(addr);
      if (addr && out.length < 2000) out.push({ addr: addr, ev: ev, at: isFinite(at) && at > 0 ? at : 0 });
    };
    var arr = function (v) { return Array.isArray(v) ? v : []; };
    if (prov === "brevo") {
      var bev = { hardBounces: "bounce", spam: "spam", unsubscribed: "off" }[k];
      arr(j && j.events).forEach(function (e) { if (e && bev) add(e.email, bev, Date.parse(e.date)); });
    } else if (prov === "postmark") {
      var ptype = { HardBounce: "bounce", BadEmailAddress: "bounce", SpamComplaint: "spam", Unsubscribe: "off" };
      arr(j && j.Bounces).forEach(function (b) { if (b && ptype[b.Type]) add(b.Email, ptype[b.Type], Date.parse(b.BouncedAt)); });
    } else if (prov === "sendgrid") {
      var sev = { bounces: "bounce", spam_reports: "spam", unsubscribes: "off" }[k];
      arr(j).forEach(function (e) { if (e && sev) add(e.email, sev, typeof e.created === "number" ? e.created * 1000 : 0); });
    } else {
      var mev = { bounces: "bounce", complaints: "spam", unsubscribes: "off" }[k];
      arr(j && j.items).forEach(function (e) {
        // Mailgun keeps soft failures out of "bounces" unless they turned permanent (5xx)
        if (e && mev && (mev !== "bounce" || !e.code || /^5/.test(String(e.code)))) add(e.address, mev, Date.parse(e.created_at));
      });
    }
    return out;
  }
  // One send answer ({ status, body } | { err }) → { k: "ok"|"refused"|"auth"|"rate"|"retry"|"no", msg }
  function apiOutcome(prov, r) {
    if (!r || r.err || !r.status) return { k: "retry", msg: r && r.err || "" };
    var st = r.status, j = null;
    try { j = JSON.parse(r.body || "null"); } catch (e) {}
    var text = j ? (j.Message || j.message || (Array.isArray(j.errors) && j.errors[0] && j.errors[0].message) || "") : "";
    var msg = oneLine("HTTP " + st + (text ? " " + text : ""), 120);
    if (st >= 200 && st < 300) {
      if (prov === "postmark" && j && j.ErrorCode) {            // Postmark answers some refusals with 200
        return j.ErrorCode === 300 || j.ErrorCode === 406 ? { k: "refused", msg: msg } : { k: "no", msg: msg };
      }
      return { k: "ok", msg: "" };
    }
    if (st === 401 || st === 403) return { k: "auth", msg: msg };
    if (st === 429) return { k: "rate", msg: msg };
    if (st >= 500) return { k: "retry", msg: msg };
    // a refused address (and not the whole message)
    if (prov === "postmark" && j && (j.ErrorCode === 300 || j.ErrorCode === 406)) return { k: "refused", msg: msg };
    if (prov === "sendgrid" && j && Array.isArray(j.errors) && j.errors.some(function (e) { return e && /^personalizations\.\d+\.to/.test(e.field || ""); })) {
      return { k: "refused", msg: msg };
    }
    if (prov === "brevo" && j && /email/i.test(String(j.message || "")) && /invalid|not valid|blocked|blacklist/i.test(String(j.message || ""))) return { k: "refused", msg: msg };
    return { k: "no", msg: msg };
  }

  // ---------- Blocks from the Assistant (chat compose, waves N1-N2) ----------
  // __orosOpenAt("newsletter", { asAdd: { blocks, subj?, issue? } }) is
  // the Assistant's newsletter_add card. Only kinds that need no shop
  // come this way; each block goes through normBlock like a saved one,
  // and empty ones are dropped. A picture never comes as a file: img /
  // imgtxt carry `src`, the https address the app copies the picture
  // from (pics), and start with no picture of their own.
  // A product block (wave N3) brings products from other sites (each
  // item's src is copied the same way, pics with j = the item) or asks
  // for the user's own shop: `shop: { n, q? }` (shops), filled by
  // shop.js when it is added; it never carries a shop link of its own.
  // → { blocks, pics: [{ i, j?, src }], shops: [{ i, n, q }], subj, issue } | null
  var AS_KINDS = ["h", "p", "quote", "btn", "list", "hr", "sp", "img", "imgtxt", "prod"];
  var AS_MAX = 20;
  function picSrc(u) {
    u = webUrl(u);
    return /^https:\/\/[^\s\/?#@]+/i.test(u) && u.length <= 2000 ? u : "";
  }
  function asAdd(v) {
    if (!v || typeof v !== "object" || !Array.isArray(v.blocks)) return null;
    var blocks = [], pics = [], shops = [];
    v.blocks.slice(0, AS_MAX).forEach(function (raw) {
      if (!raw || typeof raw !== "object" || AS_KINDS.indexOf(raw.k) < 0) return;
      var b = normBlock(raw);
      if (!b) return;
      var src = "";
      if (b.k === "img" || b.k === "imgtxt") {
        src = picSrc(raw.src);
        delete b.src;
        b.f = ""; b.b = 0;
        if (b.k === "imgtxt" && !b.hd && !b.t) return;
      } else if (b.k === "prod") {
        delete b.sh; delete b.acct; delete b.at;
        b.items.forEach(function (it, j) {
          it.f = ""; it.b = 0; it.id = "";
          var ps = picSrc(it.src);
          if (ps) pics.push({ i: blocks.length, j: j, src: ps });
          it.src = "";
        });
        var sh = raw.shop && typeof raw.shop === "object" ? raw.shop : null;
        if (sh && !b.items.length) shops.push({ i: blocks.length, n: clamp(sh.n, 1, 9, 1), q: oneLine(sh.q, 100) });
        else if (!b.items.length) return;
      } else if (b.k === "btn") {
        if (!b.t || !b.href) return;
      } else if (b.k !== "hr" && b.k !== "sp" && !b.t) return;
      if (src) pics.push({ i: blocks.length, src: src });
      blocks.push(b);
    });
    if (!blocks.length) return null;
    return { blocks: blocks, pics: pics, shops: shops, subj: oneLine(v.subj, LIM.subj), issue: validId(v.issue) ? v.issue : "" };
  }
  // Where an added block goes: before the closing footer (and a social
  // row right above it), else at the end. A block with a section (wave
  // N4: top story, news, products, promotion, closing; `sec`, only the
  // Assistant sets it) goes after the blocks of its own and earlier
  // sections, before the first block of a later one; blocks without a
  // section (the user's own) are left where they are.
  var SECTIONS = ["top", "news", "prod", "promo", "end"];
  function insertAt(blocks, sec) {
    var end = blocks.length;
    while (end > 0 && blocks[end - 1] && (blocks[end - 1].k === "foot" || blocks[end - 1].k === "social")) end--;
    var r = SECTIONS.indexOf(sec);
    if (r < 0) return end;
    for (var i = 0; i < end; i++) {
      var s = blocks[i] && SECTIONS.indexOf(blocks[i].sec);
      if (s > r) return i;
    }
    return end;
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY, LIM: LIM, applyPref: applyPref, paused: paused, PREF_PAUSE: PREF_PAUSE, hasTag: hasTag, PRESETS: PRESETS, MAIL_DEFAULTS: MAIL_DEFAULTS, SECS: SECS,
    THEMES: THEMES, FONTS: FONTS, BTN_SHAPES: BTN_SHAPES, HEAD_SIZES: HEAD_SIZES, ALIGNS: ALIGNS, HR_STYLES: HR_STYLES,
    BLOCK_KINDS: BLOCK_KINDS, knownBlock: known, alignOf: alignOf, picsOf: picsOf, picRefs: picRefs, normBlk: normBlk, icsOf: icsOf, SHOP_PS: SHOP_PS, normProd: normProd, oldPrices: oldPrices, PRICE_AGE: PRICE_AGE, validDay: validDay, validTime: validTime, normHf: normHf, socialItems: socialItems, buttonsOf: buttonsOf, normSty: normSty,
    BASES: BASES, OFF_STS: OFF_STS, LOCK_STALE: LOCK_STALE, SOFT_LIMIT: SOFT_LIMIT,
    CLEAN_PEND: CLEAN_PEND, CLEAN_GONE: CLEAN_GONE, CLEAN_DFLT: CLEAN_DFLT, CLEAN_MAX: CLEAN_MAX, cleanOf: cleanOf, cleanPlan: cleanPlan, cleanApply: cleanApply,
    CLEAN_IDLE: CLEAN_IDLE, ASK_WAIT: ASK_WAIT, lastSeen: lastSeen, asksDue: asksDue,
    welcomesDue: welcomesDue, welcomeTpl: welcomeTpl, welcomeIssue: welcomeIssue,
    normSer: normSer, normSq: normSq, SER_TRIGS: SER_TRIGS, SER_GAP: SER_GAP, sersOf: sersOf, serMoves: serMoves, serTurnOn: serTurnOn,
    applyMoves: applyMoves, serDue: serDue, serTpl: serTpl, serIssue: serIssue, serStats: serStats, issueReport: issueReport, WEL_DAYS: WEL_DAYS, askTimeouts: askTimeouts, idleCount: idleCount,
    validEmail: validEmail, normEmail: normEmail, emailKey: emailKey, validHost: validHost, validColor: validColor,
    normCoupon: normCoupon, couponCode: couponCode, couponsOf: couponsOf, couponValue: couponValue, couponReq: couponReq,
    couponResult: couponResult, badCoupon: badCoupon,
    shopSigned: shopSigned, shopSigText: shopSigText, hookBody: hookBody, SHOP_SKEW: SHOP_SKEW, SHOP_KEY: SHOP_KEY,
    purchasesOf: purchasesOf, applyPurchases: applyPurchases, buyMatch: buyMatch, segBuys: segBuys, SEG_BUY: SEG_BUY,
    safeUrl: safeUrl, fold: fold, hash53: hash53, subId: subId, suppHash: suppHash, token: token, listCode: listCode,
    randomId: randomId, oneLine: oneLine, multi: multi,
    empty: empty, normalize: normalize, parse: parse, normBlock: normBlock, AS_KINDS: AS_KINDS, AS_MAX: AS_MAX, asAdd: asAdd, insertAt: insertAt, SECTIONS: SECTIONS, normSub: normSub,
    normChan: normChan, normList: normList, normIssue: normIssue,
    status: status, mergeNewsletter: mergeNewsletter, normSeg: normSeg, normTpl: normTpl, normL2: normL2,
    segMatch: segMatch, seg: seg, segsOf: segsOf, langOf: langOf, contentFor: contentFor, schedDue: schedDue, schedMine: schedMine,
    live: live, list: list, chan: chan, issue: issue, sub: sub, subsOf: subsOf, counts: counts, allTags: allTags,
    byToken: byToken, byCode: byCode,
    audience: audience, sentSet: sentSet, progress: progress, canSend: canSend, invitesDue: invitesDue, usedToday: usedToday,
    parseCsv: parseCsv, peopleFromRows: peopleFromRows, exportDate: exportDate, exportStatus: exportStatus,
    colValue: colValue, applyColumnTags: applyColumnTags,
    sanitizeHtml: sanitizeHtml, htmlToText: htmlToText, htmlSlots: htmlSlots, UNSUB: UNSUB, peopleFromText: peopleFromText, planImport: planImport,
    csvCell: csvCell, subsCsv: subsCsv, personData: personData,
    preflight: preflight, badPlaceholders: badPlaceholders, classify: classify, isBounceFrom: isBounceFrom, parseDsn: parseDsn, slug: slug,
    toBackup: toBackup, fromBackup: fromBackup,
    hostingHost: hostingHost, MOVE_STEPS: MOVE_STEPS, normMove: normMove, moveTick: moveTick, pct: pct, PREV_KEYS: PREV_KEYS, prevFigures: prevFigures,
    oneClickOffers: oneClickOffers, firstSend: firstSend, domFindings: domFindings, DNS_TTL: DNS_TTL,
    normForm: normForm, formPub: formPub, unsubPath: unsubPath, formHtml: formHtml, popupHtml: popupHtml, POP_DELAYS: POP_DELAYS, POP_DAYS: POP_DAYS,
    API_PROVS: API_PROVS, API_BATCH: API_BATCH, isApi: isApi, nextSubs: nextSubs,
    apiCheckReq: apiCheckReq, apiEventReqs: apiEventReqs, apiEvents: apiEvents, apiOutcome: apiOutcome,
    normRss: normRss, normPlink: normPlink, plinkId: plinkId, PLINK_PS: PLINK_PS, rssNext: rssNext, rssDue: rssDue, rssPick: rssPick, digestMd: digestMd, digestIssue: digestIssue
  };
  root.OrosNewsletterCore = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
