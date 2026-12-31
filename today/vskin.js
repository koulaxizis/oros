// ============================================================
// orOS Πίνακας — the Village skin (BR-TODAY-95, OrosTodayVillageSkin v1.1.0)
// ------------------------------------------------------------
// Chris 2026-12-27 16:20Z: «Πέρνα το χωριό στο orOS Dashboard …
// Dashboard και Χωριό είναι ουσιαστικά το ίδιο πράγμα με "διαφορετικό
// skin" που ορίζεται από τις ρυθμίσεις του. Ξεκινάει με το Dashboard
// ως default και αλλάζει με διακόπτη.»
// The Village view of the Dashboard, written for orOS from the
// Village's own description (Gate Claude/Κοινό/shared/village-src,
// village-src 1.19.1; that code is never run, it describes the look):
//   - the map: a strip of places, the buildings as pixel houses (one
//     sign each), two gardens with swaying trees, the season and the
//     next holiday (Greek holidays, Orthodox Easter), the Christmas
//     tree and lights, day and night by the working hours (after work
//     the offices go dark and the house is lit), «life in the village»
//     (today's late and due lines), the square's clock (the projects'
//     routines in the next 24 hours) and who waits for whom;
//   - each building is a room that shows the Dashboard's own cards
//     (OrosTodayCards.cards, drawn by today.js from the same data), so a
//     feature exists once and both looks have it (PARITY.md);
//   - the headquarters list every project by wing, with what waits.
// Loaded only when the Village view is switched on (today/skin.js).
// Settings of the look follow the person (synced slice, BR-TODAY-96).
// Text through textContent, SVG built node by node, no network of its
// own, nothing evaluated. EN + EL. Pure part tested in
// tests/today-vskin.test.js.
// ============================================================
(function (root) {
  "use strict";

  // ---------- 1. Pure part ----------
  var VERSION = "1.3.0";
  var KEY = "oros-today-village";
  function hm(s) {
    var m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s || ""));
    return m ? +m[1] * 60 + +m[2] : -1;
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function ymd(y, m, d) { var t = new Date(Date.UTC(y, m - 1, d)); return t.toISOString().slice(0, 10); }
  function addDays(iso, n) { return new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10); }
  function days(a, b) { return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5); }
  // Orthodox Easter (Meeus, Julian calendar + 13 days).
  function easter(y) {
    var a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
    var mo = Math.floor((d + e + 114) / 31), da = ((d + e + 114) % 31) + 1;
    return addDays(ymd(y, mo, da), 13);
  }
  function holidays(y) {
    var E = easter(y);
    return [[ymd(y, 1, 1), "newyear"], [ymd(y, 1, 6), "epiphany"], [addDays(E, -48), "cleanmon"], [ymd(y, 3, 25), "mar25"],
            [addDays(E, -2), "goodfri"], [E, "easter"], [addDays(E, 1), "eastermon"], [ymd(y, 5, 1), "may1"],
            [addDays(E, 50), "spirit"], [ymd(y, 8, 15), "aug15"], [ymd(y, 10, 28), "oct28"], [ymd(y, 12, 25), "xmas"],
            [ymd(y, 12, 26), "xmas2"]];
  }
  // A date's parts on this device's clock.
  function parts(d) {
    return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), hm: pad2(d.getHours()) + ":" + pad2(d.getMinutes()),
             wd: d.getDay(), min: d.getHours() * 60 + d.getMinutes() };
  }
  // The season and the chips over the map: {season, xmas, chips:[{k, n?, h?, iso?}]}.
  function seasonOf(p, decor) {
    var today = ymd(p.y, p.m, p.d), xmas = p.m === 12 || (p.m === 1 && p.d <= 7), E = easter(p.y);
    var easterWeek = days(addDays(E, -7), today) >= 0 && days(today, addDays(E, 1)) >= 0;
    var out = { season: !decor ? "" : xmas ? "xmas" : easterWeek ? "easter" : p.m >= 6 && p.m <= 8 ? "summer" : p.m >= 9 && p.m <= 11 ? "autumn" : "",
                xmas: !!(decor && xmas), chips: [] };
    if (decor && xmas) {
      var n = days(today, ymd(p.m === 1 ? p.y - 1 : p.y, 12, 25));
      out.chips.push(p.m === 1 && p.d === 1 ? { k: "sn.newyear" } : n > 1 ? { k: "sn.toXmas", n: n } : n === 1 ? { k: "sn.xmasEve" } : n === 0 || n === -1 ? { k: "sn.xmas" } : { k: "sn.fest" });
    }
    if (decor && easterWeek) { var e = days(today, E); out.chips.push(e > 0 ? { k: e === 1 ? "sn.easter1" : "sn.easterN", n: e } : { k: "sn.risen" }); }
    var H = holidays(p.y).concat(holidays(p.y + 1)), now = null, next = null;
    H.forEach(function (h) {
      if (h[0] === today) now = h;
      else if (!next && days(today, h[0]) > 0 && days(today, h[0]) <= 7) next = h;
    });
    if (now) out.chips.push({ k: "sn.off", h: now[1] });
    else if (next) out.chips.push({ k: "sn.next", h: next[1], iso: next[0] });
    return out;
  }
  // Night: outside the working hours, or at the weekend.
  function nightOf(cfg, p) {
    if (!cfg.night) return false;
    var f = hm(cfg.from), t = hm(cfg.to);
    if (f < 0 || t < 0 || f >= t) return false;
    return p.wd === 0 || p.wd === 6 || p.min < f || p.min >= t;
  }
  function clean(o) {
    var x = { decor: true, night: true, life: true, from: "09:00", to: "18:00", biz: "" };
    if (!o || typeof o !== "object") return x;
    if (typeof o.biz === "string") x.biz = o.biz.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
    ["decor", "night", "life"].forEach(function (k) { if (o[k] === false) x[k] = false; });
    if (hm(o.from) >= 0) x.from = o.from;
    if (hm(o.to) >= 0) x.to = o.to;
    return x;
  }
  // Chris 2026-12-27 (card): the business wing is everyone's, «Your
  // business»: the name set here, else the connected shop's, else the
  // office that lists roles (GL-ROLES-1), else the plain default ("").
  function bizName(cfg, shop, offices) {
    if (cfg && cfg.biz) return cfg.biz;
    if (typeof shop === "string" && shop.trim()) return shop.trim().replace(/^https?:\/\//, "").slice(0, 60);
    var o = (Array.isArray(offices) ? offices : []).filter(function (x) { return x && Array.isArray(x.roles) && x.roles.length; })[0];
    return o ? String(o.name || o.p).slice(0, 60) : "";
  }
  // The square's clock: routines of the next 24 hours (an hour back
  // too), busy when three or more fall within half an hour of each other.
  function clock(offices, now) {
    var L = [];
    (Array.isArray(offices) ? offices : []).forEach(function (o) {
      (o && Array.isArray(o.routines) ? o.routines : []).forEach(function (r) {
        var t = r && r.next;
        if (typeof t !== "number" || !t || t < now - 36e5 || t > now + 864e5) return;
        L.push({ t: t, name: String(r.name || ""), p: String(o.name || o.p || ""), service: r.service || "" });
      });
    });
    L.sort(function (a, b) { return a.t - b.t; });
    L.forEach(function (x) { x.busy = L.filter(function (y) { return Math.abs(y.t - x.t) <= 18e5; }).length >= 3; });
    return L;
  }
  // What waits on each building: {kx, gl, post, queue} counts.
  function badges(offices) {
    var out = { kx: 0, gl: 0 };
    (Array.isArray(offices) ? offices : []).forEach(function (o) {
      if (!o) return;
      var w = Array.isArray(o.waiting) ? o.waiting.length : 0;
      if (o.p === "glarolykoi") {
        out.gl += w + (Array.isArray(o.roles) ? o.roles.filter(function (r) { return r && r.state === "wait"; }).length : 0);
      } else out.kx += w;
    });
    return out;
  }
  // The headquarters: projects by wing, most waiting first.
  var WING_ORDER = ["software", "clients", "sound", "publishing", "personal", ""];
  function wings(offices) {
    var by = {};
    (Array.isArray(offices) ? offices : []).forEach(function (o) {
      if (!o || o.p === "glarolykoi") return;
      var w = WING_ORDER.indexOf(o.wing) >= 0 ? o.wing : "";
      (by[w] = by[w] || []).push({ p: o.p, name: String(o.name || o.p), wait: (o.waiting || []).length, work: (o.working || []).length,
                                   done: (o.done || []).length, o: o });
    });
    return WING_ORDER.filter(function (w) { return by[w]; }).map(function (w) {
      return { wing: w, rooms: by[w].sort(function (a, b) { return b.wait - a.wait || b.work - a.work || (a.name < b.name ? -1 : 1); }) };
    });
  }
  // Figures (village-src hq.html sprite(): 12×16, light from the top
  // left). A project's or a role's look comes from its id, so every
  // user's projects get their own people.
  var HAIR = ["#1a1a1a", "#3b2416", "#5a5a5a", "#a0522d", "#d98c3a", "#d9d9d9", "#7a7a7a", "#c8102e", "#3a6ea5", "#e04e8a"];
  var SKIN = ["#e8b48a", "#f1c29a", "#d9a07a", "#c98f6a", "#e0ac80", "#8d5a3b"];
  var SHIRT = ["#24405f", "#1d6b4f", "#7f1734", "#5b6b7a", "#ff9f1c", "#6b8e5a", "#4b2a5a", "#222222", "#f2b8c6", "#2f5d8a"];
  var ACC = [["long"], ["beard"], ["glasses"], ["cap2"], ["long", "bun"], ["phones"], ["glasses", "cardigan"], ["vest"], ["collar"], ["pencil"], ["headset", "long"], ["suit"]];
  function hash(s) { var h = 2166136261; String(s).split("").forEach(function (c) { h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; }); return h; }
  function lookOf(id) {
    var h = hash(id);
    return { hair: HAIR[h % HAIR.length], skin: SKIN[(h >>> 4) % SKIN.length], shirt: SHIRT[(h >>> 8) % SHIRT.length], acc: ACC[(h >>> 12) % ACC.length] };
  }
  var BASE = ["....hhhh....", "...hhhhhh...", "...hssssh...", "...sesses...", "...ssssss...", "....ssss....", ".....ss.....", "..cccccccc..",
              ".cccccccccc.", ".sccccccccs.", ".sccccccccs.", ".sccccccccs.", "..pppppppp..", "..ppp..ppp..", "..ppp..ppp..", "..bbb..bbb.."];
  function shade(c) {
    var m = /^#([0-9a-f]{6})$/i.exec(c || "");
    if (!m) return c;
    var n = parseInt(m[1], 16);
    return "#" + [n >> 16, n >> 8 & 255, n & 255].map(function (v) { var x = Math.round(v * 0.82).toString(16); return x.length < 2 ? "0" + x : x; }).join("");
  }
  // → 16 rows of colour letters and the palette, for any drawing code.
  function figure(L) {
    var g = BASE.map(function (r) { return r.split(""); }), A = L.acc || [];
    function set(x, y, c) { if (g[y] && x >= 0 && x < 12) g[y][x] = c; }
    function has(a) { return A.indexOf(a) >= 0; }
    var y, x;
    if (has("long")) for (y = 1; y < 8; y++) { set(2, y, "h"); set(9, y, "h"); }
    if (has("bun")) { set(5, 0, "h"); set(6, 0, "h"); }
    if (has("beard")) { [4, 5, 6, 7].forEach(function (x2) { set(x2, 5, "h"); }); set(3, 4, "h"); set(8, 4, "h"); }
    if (has("glasses")) { [3, 4, 5, 6, 7, 8].forEach(function (x2) { set(x2, 3, "g"); }); set(4, 3, "e"); set(7, 3, "e"); }
    if (has("captain")) { [3, 4, 5, 6, 7, 8].forEach(function (x2) { set(x2, 0, "K"); set(x2, 1, "W"); }); set(2, 1, "K"); set(9, 1, "K"); }
    if (has("cap2")) { [3, 4, 5, 6, 7, 8].forEach(function (x2) { set(x2, 0, "R"); }); [3, 4, 5, 6, 7, 8, 9, 10].forEach(function (x2) { set(x2, 1, "R"); }); }
    if (has("phones")) { [3, 4, 5, 6, 7, 8].forEach(function (x2) { set(x2, 0, "K"); }); [1, 2, 3].forEach(function (y2) { set(2, y2, "K"); set(9, y2, "K"); }); }
    if (has("headset")) { set(2, 3, "K"); set(2, 4, "K"); set(3, 5, "K"); }
    if (has("wings")) { set(2, 0, "W"); set(1, 1, "W"); set(10, 1, "W"); set(9, 0, "W"); }
    if (has("suit")) for (y = 7; y < 12; y++) { set(2, y, "S"); set(3, y, "S"); set(8, y, "S"); set(9, y, "S"); }
    if (has("collar")) { set(4, 7, "W"); set(7, 7, "W"); }
    if (has("vest")) for (y = 8; y < 12; y++) { set(2, y, "V"); set(3, y, "V"); set(8, y, "V"); set(9, y, "V"); }
    if (has("cardigan")) for (y = 7; y < 12; y++) { set(2, y, "V"); set(9, y, "V"); }
    if (has("smock")) for (y = 9; y < 13; y++) for (x = 3; x < 9; x++) set(x, y, "M");
    if (has("pencil")) { set(9, 2, "Y"); set(9, 3, "Y"); }
    for (y = 7; y < 12; y++) { [9, 10].forEach(function (x2) { if (g[y][x2] === "c") g[y][x2] = "D"; }); if (g[y][8] === "M") g[y][8] = "N"; }
    return { rows: g.map(function (r) { return r.join(""); }),
             C: { h: L.hair, s: L.skin, e: "#1a1a1a", c: L.shirt, D: shade(L.shirt), p: "#2c2c3a", b: "#1a1a1a", g: "#6b6b6b", K: "#1a1a1a", W: "#ffffff",
                  R: "#c8102e", Y: "#ffd84d", S: "#141c30", V: "#2f6f73", M: "#e9e2d6", N: "#cfc6b8" } };
  }
  // The six winds, the village's own staff.
  var STAFF = [
    { id: "maistros", e: "🧭", look: { hair: "#d9d9d9", skin: "#e8b48a", shirt: "#24405f", acc: ["captain", "beard"] } },
    { id: "levantes", e: "📇", look: { hair: "#d98c3a", skin: "#f1c29a", shirt: "#ffffff", acc: ["long", "headset"] } },
    { id: "pounentes", e: "🗄", look: { hair: "#5a5a5a", skin: "#d9a07a", shirt: "#5b6b7a", acc: ["glasses", "cardigan"] } },
    { id: "tramountana", e: "🛡", look: { hair: "#1a1a1a", skin: "#c98f6a", shirt: "#1f2d4a", acc: ["long", "vest"] } },
    { id: "ostria", e: "📈", look: { hair: "#a0522d", skin: "#f1c29a", shirt: "#1d6b4f", acc: ["long", "suit"] } },
    { id: "garbis", e: "🔥", look: { hair: "#c8102e", skin: "#e0ac80", shirt: "#ff9f1c", acc: ["glasses", "smock"] } }];
  // A wind's state at hour h: asleep at night; Μαΐστρος waits while a project waits.
  function staffState(id, h, waitingProjects) {
    if (id === "maistros" && waitingProjects) return { k: "wait", b: "!", n: waitingProjects };
    if (h < 7 || h >= 23) return { k: "sleep", b: "z" };
    return id === "maistros" || id === "levantes" || id === "pounentes" ? { k: "desk", b: "" } : { k: "off", b: "☕" };
  }
  // The business wing's office: the one that lists roles (glarolykoi.json first).
  function bizOffice(offices) {
    var L = (Array.isArray(offices) ? offices : []).filter(function (o) { return o && Array.isArray(o.roles) && o.roles.length; });
    return L.filter(function (o) { return o.p === "glarolykoi"; })[0] || L[0] || null;
  }
  function roleLink(o, r) { return o && o.chan && r && r.thread ? "https://claude.ai/code/project/" + o.chan + "?thread=" + r.thread : ""; }
  // EXPORT-1 (village-src DEPENDENCIES.md): the old Village page's
  // settings, pasted once. → { ok, why?, cfg, still, house, local }.
  // Only known fields are kept; the text is never stored or sent.
  var HOUSE_LISTS = ["hideLabels", "keepLabels", "soundLabels", "hideLists", "keepLists", "hideAreas", "keepAreas", "soundAreas", "hideWords", "keepWords",
                     "hideNotes", "keepNotes", "secretWords", "famWords"];
  var HOUSE_TEXT = { name: null, ownDay: /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, sign: null, activityFile: null, quietFrom: /^([01]\d|2[0-3]):[0-5]\d$/, quietTo: /^([01]\d|2[0-3]):[0-5]\d$/ };
  function plainText(v, n) { return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : ""; }
  // «My sites»: a typed list → plain host names, at most 20
  function hostList(v) {
    var out = [];
    String(v || "").split(/[\s,;]+/).forEach(function (w) {
      var h = w.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[\/?#].*$/, "").replace(/^www\./, "");
      if (/^(?=.{3,80}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(h) && out.indexOf(h) < 0 && out.length < 20) out.push(h);
    });
    return out;
  }
  function parseExport(text) {
    var o;
    if (typeof text !== "string" || !text.trim() || text.length > 500000) return { ok: false, why: "empty" };
    try { o = JSON.parse(text); } catch (e) { return { ok: false, why: "json" }; }
    if (!o || typeof o !== "object" || o.kind !== "oros-village-export") return { ok: false, why: "kind" };
    if (typeof o.v !== "number" || o.v < 1 || o.v > 1) return { ok: false, why: "version" };
    var out = { ok: true, cfg: {}, still: null, house: {}, local: {} };
    var sk = o.skin && typeof o.skin === "object" ? o.skin : {}, c = sk.cfg && typeof sk.cfg === "object" ? sk.cfg : {};
    if (typeof sk.still === "boolean") out.still = sk.still;
    ["decor", "night", "life"].forEach(function (k) { if (typeof c[k] === "boolean") out.cfg[k] = c[k]; });
    if (hm(c.workFrom) >= 0) out.cfg.from = c.workFrom;
    if (hm(c.workTo) >= 0) out.cfg.to = c.workTo;
    var hs = o.house && typeof o.house === "object" && o.house.settings && typeof o.house.settings === "object" ? o.house.settings : {};
    HOUSE_LISTS.forEach(function (k) {
      if (!Array.isArray(hs[k])) return;
      var L = hs[k].map(function (x) { return plainText(x, 80); }).filter(Boolean).slice(0, 60);
      out.house[k] = L;
    });
    ["calm", "notesAsk"].forEach(function (k) { if (typeof hs[k] === "boolean") out.house[k] = hs[k]; });
    if (typeof hs.leaveMin === "number" && hs.leaveMin >= 0 && hs.leaveMin <= 600) out.house.leaveMin = Math.round(hs.leaveMin);
    Object.keys(HOUSE_TEXT).forEach(function (k) {
      var v = plainText(hs[k], k === "activityFile" ? 200 : 80);
      if (v && (!HOUSE_TEXT[k] || HOUSE_TEXT[k].test(v))) out.house[k] = v;
    });
    ["asks", "run"].forEach(function (k) { if (o[k] && typeof o[k] === "object" && !Array.isArray(o[k])) out.local[k] = o[k]; });
    if (typeof o.hours === "number" && o.hours >= 0 && o.hours <= 80) out.local.hours = o.hours;
    if (o.gl && typeof o.gl === "object") {
      var gl = {};
      ["looks", "trust", "decisions"].forEach(function (k) { if (o.gl[k] && typeof o.gl[k] === "object" && !Array.isArray(o.gl[k])) gl[k] = o.gl[k]; });
      if (Object.keys(gl).length) out.local.gl = gl;
    }
    if (o.house && typeof o.house === "object") {
      var h2 = {};
      ["decide", "checks"].forEach(function (k) { if (o.house[k] && typeof o.house[k] === "object" && !Array.isArray(o.house[k])) h2[k] = o.house[k]; });
      if (Object.keys(h2).length) out.local.house = h2;
    }
    if (JSON.stringify(out.local).length > 200000) out.local = {};
    return out;
  }
  // The buildings and the cards each room shows (PARITY: the same cards).
  var PLACES = ["map", "queue", "gl", "hm", "kx", "line", "post", "hall"];
  // HM-FILT (BR-TODAY-99): the house applies the house settings that came
  // with «Import settings» (house.html classify, same order): a note whose
  // title has a secret word never shows, then hideNotes, hideWords, then
  // keepWords and keepNotes keep; with house settings in hand a note no
  // rule keeps stays out unless notesAsk. HM-TAGS (BR-TODAY-101): Calendar
  // labels, To-Do lists and Budget areas come on the lines as `tags`.
  // i18n-inline-ok: secret-word match data (house.html default list), never shown
  var SECRET = ["κωδικ", "password", "passphrase", "pass", "token", "TOTP", "2FA", "Client ID", "Key", "wallet", "λογαριασμ", "PIN", "seed", "backup codes"];
  function lowT(x) { return String(x || "").toLowerCase(); }
  function hasW(text, words) { var s = lowT(text); return (Array.isArray(words) ? words : []).some(function (w) { return w && s.indexOf(lowT(w)) >= 0; }); }
  function startsW(text, words) { var s = lowT(text).trim(); return (Array.isArray(words) ? words : []).some(function (w) { return w && s.indexOf(lowT(w)) === 0; }); }
  function houseRule(r, S) {
    S = S && typeof S === "object" ? S : {};
    if (!r || typeof r.title !== "string") return "";
    var note = r.app === "notes", all = [r.title, r.text || ""].concat(Array.isArray(r.more) ? r.more : []).join(" ");
    if (note && hasW(r.title, Array.isArray(S.secretWords) ? S.secretWords : SECRET)) return "hide";
    if (note && startsW(r.title, S.hideNotes)) return "hide";
    // HM-TAGS: the row's label (Calendar), list (To-Do) or area (Budget), exact names
    var tags = Array.isArray(r.tags) ? r.tags : [], app = r.app;
    function inL(k) { var L = Array.isArray(S[k]) ? S[k] : []; return tags.some(function (x) { return L.indexOf(x) >= 0; }); }
    if (app === "calendar" && inL("hideLabels")) return "hide";
    if (app === "calendar" && (inL("keepLabels") || inL("soundLabels"))) return "keep";
    if (app === "todo" && inL("hideLists")) return "hide";
    if (app === "budget" && (inL("hideAreas") || inL("soundAreas"))) return "hide";
    if (hasW(all, S.hideWords)) return "hide";
    if (app === "todo" && inL("keepLists")) return "keep";
    if (app === "budget" && inL("keepAreas")) return "keep";
    if (hasW(all, S.keepWords)) return "keep";
    if (note && startsW(r.title, S.keepNotes)) return "keep";
    if (note && S.set && !S.notesAsk) return "rest";
    return "";
  }
  // "MM-DD" of today, for the house's own day.
  function mmdd(d) { d = d || new Date(); return String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  var ROOMS = {
    queue: ["morning", "three", "queue", "attn", "waitsfor"],
    gl: ["glwing", "finplan", "titles", "pubplan", "press", "releases", "consign", "returns", "coupons", "carts", "shopgate"],
    hm: ["overdue", "today", "soon", "events", "todos", "habits", "weather", "water", "together", "fridge", "cash"],
    kx: ["office", "routines", "bench", "itroom", "accroom", "next24", "prs", "sites", "gateok", "devices", "sync"],
    line: ["line"],
    post: ["postoffice", "mailcli"],
    hall: ["hall", "review", "rules"]
  };
  var core = { VERSION: VERSION, KEY: KEY, hm: hm, easter: easter, holidays: holidays, parts: parts, seasonOf: seasonOf, nightOf: nightOf,
               clean: clean, bizName: bizName, clock: clock, lookOf: lookOf, figure: figure, parseExport: parseExport, hostList: hostList, HOUSE_LISTS: HOUSE_LISTS, houseRule: houseRule, mmdd: mmdd, staffState: staffState, bizOffice: bizOffice, roleLink: roleLink, STAFF: STAFF, badges: badges, wings: wings, PLACES: PLACES, ROOMS: ROOMS };
  if (typeof module !== "undefined" && module.exports) { module.exports = core; return; }

  // ---------- 2. Words ----------
  var W = {
    en: {
      "vs.strip": "Village map", "vs.map": "Village", "vs.mapS": "the map",
      "vs.queue": "Your queue", "vs.queueS": "what waits", "vs.gl": "Your business", "vs.glS": "the business wing",
      "vs.hm": "Your house", "vs.hmS": "the personal", "vs.kx": "Headquarters", "vs.kxS": "all projects",
      "vs.dash": "Dashboard", "vs.dashS": "the other look", "vs.line": "Shared notebook", "vs.lineS": "LINE.md",
      "vs.post": "Post office", "vs.postS": "messages", "vs.hall": "Town hall", "vs.hallS": "rules, load",
      "vs.title": "The village", "vs.lead": "Every building in one place. Pick where to go in; «Village» at the top always brings you back here.",
      "vs.queueL": "Whatever waits from every building, with the day's three.", "vs.glL": "Shop, publishing, studio: the roles and what they wait for.",
      "vs.hmL": "Your personal things, apart from the work.", "vs.hmDay": "Today is your day. Have a lovely one!",
      "vs.hmOut": "Kept out of the house: {n}.", "vs.hmHide": "Hidden: what mentions {w}, and notes that look like a password.", "vs.hmSecret": "Notes that look like a password never show here.", "vs.kxL": "The projects' wings, their IT and their accounts.",
      "vs.lineL": "The buildings' shared notebook.", "vs.postL": "Messages between the projects: which wait, and how long.",
      "vs.hallL": "The shared rules and the week's load.", "vs.in": "Go in →", "vs.read": "Read →",
      "vs.wait1": "1 waits for you", "vs.waitN": "{n} wait for you",
      "vs.still": "Motion in the village", "vs.stillOn": "Motion: off", "vs.stillOff": "Motion: on", "vs.gear": "Settings",
      "vs.life": "Life in the village", "vs.clock": "The square's clock", "vs.clockN": "The projects' routines in the next 24 hours.",
      "vs.clockAria": "Routines in the next 24 hours", "vs.now": "now", "vs.busy": "(several at once)",
      "vs.clockNone": "No project has written the time of its next routine yet. The clock fills as their files do.",
      "vs.empty": "Nothing to show here yet.", "vs.back": "Back to the map", "vs.wings": "The wings",
      "vs.w.software": "Software", "vs.w.clients": "Clients", "vs.w.sound": "Sound", "vs.w.publishing": "Publishing", "vs.w.personal": "Personal", "vs.w.": "Other",
      "vs.room": "{w} waiting · {k} under way · {d} done", "vs.waiting": "Waiting for you", "vs.working": "Under way", "vs.done": "Done",
      "vs.noOffice": "The projects' office files have not been read yet. They are read from Claude/Κοινό/shared/office when orOS Gate is on.",
      "vs.open": "Open the thread",
      "vs.set": "Village look", "vs.decor": "Season and holiday decorations", "vs.decorHint": "The Christmas tree and lights, Easter, summer, autumn, the holiday sign.",
      "vs.night": "Day and night with your working hours", "vs.nightHint": "After work the offices go dark and the house is lit.",
      "vs.from": "Work from", "vs.to": "to", "vs.bizSet": "Business name", "vs.bizHint": "On the business wing. Empty: the connected shop's name, or «Your business».",
      "vs.lifeSet": "«Life in the village» under the map", "vs.lifeHint": "Today's late and due lines, one click to open each.",
      "st.maistros": "Maistros", "st.levantes": "Levantes", "st.pounentes": "Pounentes", "st.tramountana": "Tramountana", "st.ostria": "Ostria", "st.garbis": "Garbis",
      "sj.maistros": "coordination, inboxes, routing", "sj.levantes": "secretary: updates, mail", "sj.pounentes": "copies, memory, routine health",
      "sj.tramountana": "security of the sites", "sj.ostria": "the money picture, amounts hidden", "sj.garbis": "research and trying things out",
      "ss.wait1": "1 project waits for you", "ss.waitN": "{n} projects wait for you", "ss.sleep": "asleep", "ss.desk": "at the desk", "ss.off": "on a break",
      "vs.staff": "The village staff", "vs.atrium": "Waiting at your desk", "vs.atriumNone": "Nobody waits at your desk.",
      "vs.roles": "The roles", "vs.roleW": "waits for you", "vs.roleK": "working", "vs.roleD": "done", "vs.roleO": "away", "vs.noRoles": "No office file lists roles yet. A project lists them in its office file (roles), and they come in here.",
      "vs.imp": "Import settings", "vs.impHint": "Paste the export of the old Village page (⚙️ › Export settings). The text is not kept or sent.", "vs.impGo": "Import",
      "vs.impOk": "Imported. House settings: {n}.", "vs.impBad.empty": "Paste the export first.", "vs.impBad.json": "That is not an export (not JSON).",
      "vs.impBad.kind": "That is not a Village export.", "vs.impBad.version": "That export is from a newer Village; it was not imported.",
      "vs.sites": "My sites", "vs.sitesHint": "Sites an office file may open for you, besides your connected sites, github.com and claude.ai (for example myshop.gr, separated by commas).",
      "sn.newyear": "🎆 Happy new year", "sn.toXmas": "🎄 {n} days to Christmas", "sn.xmasEve": "🎄 Christmas tomorrow", "sn.xmas": "🎄 Merry Christmas",
      "sn.fest": "✨ Happy holidays", "sn.easter1": "🐣 Easter in 1 day", "sn.easterN": "🐣 Easter in {n} days", "sn.risen": "🐣 Christ is risen",
      "sn.off": "🏖️ Holiday today: {h}. The routines run as usual; clients and banks do not.", "sn.next": "📅 Next holiday: {h}, {d}",
      "h.newyear": "New Year's Day", "h.epiphany": "Epiphany", "h.cleanmon": "Clean Monday", "h.mar25": "25 March", "h.goodfri": "Good Friday",
      "h.easter": "Easter", "h.eastermon": "Easter Monday", "h.may1": "May Day", "h.spirit": "Whit Monday", "h.aug15": "Assumption Day",
      "h.oct28": "28 October", "h.xmas": "Christmas", "h.xmas2": "Synaxis of the Theotokos"
    },
    el: {
      "vs.strip": "Χάρτης του χωριού", "vs.map": "Χωριό", "vs.mapS": "ο χάρτης",
      "vs.queue": "Η ουρά σου", "vs.queueS": "όσα περιμένουν", "vs.gl": "Η επιχείρησή σου", "vs.glS": "η πτέρυγα της επιχείρησης",
      "vs.hm": "Το σπίτι σου", "vs.hmS": "τα προσωπικά", "vs.kx": "Κεντρικά", "vs.kxS": "όλα τα projects",
      "vs.dash": "Πίνακας", "vs.dashS": "η άλλη όψη", "vs.line": "Κοινό τετράδιο", "vs.lineS": "LINE.md",
      "vs.post": "Ταχυδρομείο", "vs.postS": "μηνύματα", "vs.hall": "Δημαρχείο", "vs.hallS": "κανόνες, φόρτος",
      "vs.title": "Το χωριό", "vs.lead": "Όλα τα κτίρια σε ένα μέρος. Διάλεξε πού θα μπεις. Το «Χωριό» πάνω σε φέρνει πάντα πίσω εδώ.",
      "vs.queueL": "Ό,τι περιμένει από όλα τα κτίρια, με τα 3 της ημέρας.", "vs.glL": "Κατάστημα, εκδόσεις, στούντιο: οι ρόλοι και τι περιμένουν.",
      "vs.hmL": "Τα προσωπικά σου, χωριστά από τα έργα.", "vs.hmDay": "Σήμερα είναι η μέρα σου. Να την χαρείς!",
      "vs.hmOut": "Έξω από το σπίτι μένουν: {n}.", "vs.hmHide": "Κρύβω: ό,τι αναφέρει {w}, και σημειώσεις που μοιάζουν με κωδικό.", "vs.hmSecret": "Σημειώσεις που μοιάζουν με κωδικό δεν εμφανίζονται ποτέ εδώ.", "vs.kxL": "Οι πτέρυγες των projects, το IT και το λογιστήριό τους.",
      "vs.lineL": "Το κοινό τετράδιο των κτιρίων.", "vs.postL": "Τα μηνύματα ανάμεσα στα projects: ποια περιμένουν και πόσο.",
      "vs.hallL": "Οι κοινοί κανόνες και ο φόρτος της εβδομάδας.", "vs.in": "Μπες →", "vs.read": "Διάβασε →",
      "vs.wait1": "1 σε περιμένει", "vs.waitN": "{n} σε περιμένουν",
      "vs.still": "Κίνηση στο χωριό", "vs.stillOn": "Κίνηση: όχι", "vs.stillOff": "Κίνηση: ναι", "vs.gear": "Ρυθμίσεις",
      "vs.life": "Ζωή στο χωριό", "vs.clock": "Το ρολόι της πλατείας", "vs.clockN": "Οι ρουτίνες των projects τις επόμενες 24 ώρες.",
      "vs.clockAria": "Ρουτίνες στις επόμενες 24 ώρες", "vs.now": "τώρα", "vs.busy": "(πολλές μαζί)",
      "vs.clockNone": "Κανένα project δεν έχει γράψει ακόμα ώρα επόμενης ρουτίνας. Το ρολόι γεμίζει όσο γράφουν τα αρχεία τους.",
      "vs.empty": "Δεν υπάρχει κάτι να δείξω εδώ ακόμα.", "vs.back": "Πίσω στον χάρτη", "vs.wings": "Οι πτέρυγες",
      "vs.w.software": "Λογισμικό", "vs.w.clients": "Πελάτες", "vs.w.sound": "Ήχος", "vs.w.publishing": "Εκδόσεις", "vs.w.personal": "Προσωπικά", "vs.w.": "Άλλα",
      "vs.room": "{w} περιμένουν · {k} σε εξέλιξη · {d} έγιναν", "vs.waiting": "Σε περιμένουν", "vs.working": "Σε εξέλιξη", "vs.done": "Έγιναν",
      "vs.noOffice": "Τα αρχεία γραφείου των projects δεν έχουν διαβαστεί ακόμα. Διαβάζονται από το Claude/Κοινό/shared/office όταν είναι ανοιχτό το orOS Gate.",
      "vs.open": "Άνοιξε το νήμα",
      "vs.set": "Όψη του χωριού", "vs.decor": "Στολισμός εποχής και γιορτών", "vs.decorHint": "Δέντρο και φωτάκια τα Χριστούγεννα, πασχαλινά, καλοκαίρι, φθινόπωρο, πινακίδα «Αργία».",
      "vs.night": "Μέρα και νύχτα με το πρόγραμμά σου", "vs.nightHint": "Μετά τη δουλειά τα γραφεία σβήνουν και φωτίζει το σπίτι.",
      "vs.from": "Δουλειά από", "vs.to": "ως", "vs.bizSet": "Όνομα επιχείρησης", "vs.bizHint": "Στην πτέρυγα της επιχείρησης. Κενό: το όνομα του καταστήματος που συνδέθηκε, ή «Η επιχείρησή σου».",
      "vs.lifeSet": "«Ζωή στο χωριό» κάτω από τον χάρτη", "vs.lifeHint": "Τα εκπρόθεσμα και τα σημερινά, ένα κλικ για το καθένα.",
      "st.maistros": "Μαΐστρος", "st.levantes": "Λεβάντες", "st.pounentes": "Πουνέντες", "st.tramountana": "Τραμουντάνα", "st.ostria": "Όστρια", "st.garbis": "Γαρμπής",
      "sj.maistros": "συντονισμός, inbox, routing", "sj.levantes": "γραμματέας: ενημερώσεις, mail", "sj.pounentes": "αντίγραφα, μνήμη, υγεία ρουτινών",
      "sj.tramountana": "ασφάλεια των sites", "sj.ostria": "εικόνα χρημάτων, ποσά κρυφά", "sj.garbis": "έρευνα και δοκιμές",
      "ss.wait1": "σε περιμένει 1 project", "ss.waitN": "σε περιμένουν {n} projects", "ss.sleep": "κοιμάται", "ss.desk": "στο γραφείο", "ss.off": "διάλειμμα",
      "vs.staff": "Το προσωπικό του χωριού", "vs.atrium": "Περιμένουν στο γραφείο σου", "vs.atriumNone": "Κανείς δεν περιμένει στο γραφείο σου.",
      "vs.roles": "Οι ρόλοι", "vs.roleW": "σε περιμένει", "vs.roleK": "δουλεύει", "vs.roleD": "έγινε", "vs.roleO": "λείπει", "vs.noRoles": "Κανένα αρχείο γραφείου δεν έχει ρόλους ακόμα. Ένα project τους γράφει στο αρχείο γραφείου του (roles) και έρχονται εδώ.",
      "vs.imp": "Εισαγωγή ρυθμίσεων", "vs.impHint": "Επικόλλησε την εξαγωγή της παλιάς σελίδας του Χωριού (⚙️ › Εξαγωγή ρυθμίσεων). Το κείμενο δεν κρατιέται και δεν στέλνεται.", "vs.impGo": "Εισαγωγή",
      "vs.impOk": "Έγινε η εισαγωγή. Ρυθμίσεις σπιτιού: {n}.", "vs.impBad.empty": "Επικόλλησε πρώτα την εξαγωγή.", "vs.impBad.json": "Αυτό δεν είναι εξαγωγή (δεν είναι JSON).",
      "vs.impBad.kind": "Αυτό δεν είναι εξαγωγή του Χωριού.", "vs.impBad.version": "Η εξαγωγή είναι από νεότερο Χωριό· δεν έγινε εισαγωγή.",
      "vs.sites": "Δικά μου sites", "vs.sitesHint": "Sites που μπορεί να σου ανοίξει ένα αρχείο γραφείου, εκτός από τα συνδεδεμένα, το github.com και το claude.ai (π.χ. myshop.gr, με κόμματα).",
      "sn.newyear": "🎆 Καλή χρονιά", "sn.toXmas": "🎄 {n} μέρες ως τα Χριστούγεννα", "sn.xmasEve": "🎄 Αύριο Χριστούγεννα", "sn.xmas": "🎄 Καλά Χριστούγεννα",
      "sn.fest": "✨ Καλές γιορτές", "sn.easter1": "🐣 Πάσχα σε 1 μέρα", "sn.easterN": "🐣 Πάσχα σε {n} μέρες", "sn.risen": "🐣 Χριστός Ανέστη",
      "sn.off": "🏖️ Αργία σήμερα: {h}. Οι ρουτίνες τρέχουν κανονικά, οι πελάτες και οι τράπεζες όχι.", "sn.next": "📅 Επόμενη αργία: {h}, {d}",
      "h.newyear": "Πρωτοχρονιά", "h.epiphany": "Θεοφάνια", "h.cleanmon": "Καθαρά Δευτέρα", "h.mar25": "25η Μαρτίου", "h.goodfri": "Μεγάλη Παρασκευή",
      "h.easter": "Πάσχα", "h.eastermon": "Δευτέρα του Πάσχα", "h.may1": "Πρωτομαγιά", "h.spirit": "Αγίου Πνεύματος", "h.aug15": "Δεκαπενταύγουστος",
      "h.oct28": "28η Οκτωβρίου", "h.xmas": "Χριστούγεννα", "h.xmas2": "Σύναξη της Θεοτόκου"
    }
  };
  var LANG = root.orosI18n ? root.orosI18n.lang() : (document.documentElement.lang === "el" ? "el" : "en");
  function t(k, v) {
    var s = (W[LANG] && W[LANG][k]) || W.en[k] || k;
    if (v) Object.keys(v).forEach(function (n) { s = s.split("{" + n + "}").join(String(v[n])); });
    return s;
  }

  // ---------- 3. Small helpers ----------
  var NS = "http://www.w3.org/2000/svg";
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function sv(tag, a) {
    var e = document.createElementNS(NS, tag);
    Object.keys(a || {}).forEach(function (k) { e.setAttribute(k, String(a[k])); });
    return e;
  }
  function rect(g, x, y, w, h, c, cls) {
    var r = sv("rect", { x: x, y: y, width: w, height: h, fill: c });
    if (cls) r.setAttribute("class", cls);
    g.appendChild(r);
  }
  // BR-TODAY-96: the look's settings follow the person to every device
  // (the synced "today" slice, host.vk / host.setVk, each setting on its
  // own, newest wins); this device's copy is the fallback.
  var CFG = ["decor", "night", "life", "from", "to", "biz"];
  function syncHost() {
    try { var p = root.parent, h = p && p !== root ? p.orosToday : null; return h && typeof h.vk === "function" && typeof h.setVk === "function" ? h : null; } catch (e) { return null; }
  }
  function localCfg() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }
  function readCfg() {
    var o = localCfg(), H = syncHost();
    o = o && typeof o === "object" && !Array.isArray(o) ? o : {};
    if (H) { try { var v = H.vk(); CFG.forEach(function (k) { if (v[k] !== undefined) o[k] = v[k]; }); } catch (e) {} }
    return clean(o);
  }
  // The house settings: synced "hm.<name>" first, this device's import second.
  function houseSettings() {
    var o = localCfg(), S = {}, H = syncHost();
    var loc = o && o.house && o.house.settings && typeof o.house.settings === "object" ? o.house.settings : {};
    Object.keys(loc).forEach(function (k) { S[k] = loc[k]; });
    if (H) { try { var v = H.vk() || {}; Object.keys(v).forEach(function (k) { if (k.indexOf("hm.") === 0) S[k.slice(3)] = v[k]; }); } catch (e) {} }
    Object.keys(S).forEach(function (k) { if (S[k] === null) delete S[k]; });
    S.set = Object.keys(S).length > 0;
    return S;
  }
  function saveCfg(c) {
    var o = localCfg();
    if (!o || typeof o !== "object" || Array.isArray(o)) o = {};
    var x = clean(c), H = syncHost(), patch = {};
    Object.keys(x).forEach(function (k) { o[k] = x[k]; patch[k] = x[k] === "" ? null : x[k]; });   // other parts of the key (later waves) stay
    try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {}
    if (H) { try { H.setVk(patch); } catch (e) {} }
  }
  function skin() { return root.OrosTodaySkin || null; }
  function shopName() {
    try {
      var p = root.parent, L = p && p !== root ? p.orosLinks : null;
      var a = L && typeof L.list === "function" ? (L.list("woo") || []).filter(function (x) { return x && x.id && x.d !== 1; })[0] : null;
      return a ? String(a.name || a.site || "") : "";
    } catch (e) { return ""; }
  }
  function label(id) { if (id === "gl") { var n = bizName(readCfg(), shopName(), offices()); if (n) return n; } return t(place(id)[1]); }
  function cardsApi() { return root.OrosTodayCards || null; }
  function offices() { var V = root.OrosTodayVillage; try { return V && typeof V.offices === "function" ? V.offices() || [] : []; } catch (e) { return []; } }

  // ---------- 4. Pixel art (village-src shell.html, drawn here node by node) ----------
  var BLD = { gl: ["#c8102e", "office"], kx: ["#24405f", "hall"], hm: ["#8a5a2b", "house"], line: ["#7f1734", "well"],
              post: ["#b05a00", "shed"], hall: ["#3d4a5c", "hall"], queue: ["#4a5d23", "shed"] };
  function building(id) {
    var c = BLD[id][0], k = BLD[id][1];
    var s = sv("svg", { viewBox: "0 0 16 12", "aria-hidden": "true", "class": "vs-px" });
    if (k === "well") {
      rect(s, 3, 6, 10, 5, "#9a8f84"); rect(s, 4, 7, 8, 3, "#5b6b7a"); rect(s, 2, 1, 1, 6, "#5a3e2b"); rect(s, 13, 1, 1, 6, "#5a3e2b");
      rect(s, 1, 0, 14, 2, c); rect(s, 7, 2, 2, 4, "#c9a227");
      return s;
    }
    var wide = k === "hall" || k === "office", Wd = wide ? 16 : 12, x0 = wide ? 0 : 2, hall = k === "hall";
    var wall = hall ? "#f3ece4" : "#efe4d2", wallD = hall ? "#ddd3c6" : "#d9cbb4";
    for (var i = 0; i < 4; i++) rect(s, x0 + 3 - i, i, Wd - 6 + i * 2, 1, c);
    rect(s, x0 + 1, 4, Wd - 2, 7, wall); rect(s, x0 + 1, 4, Wd - 2, 1, wallD); rect(s, x0 + Wd - 2, 4, 1, 7, wallD);
    if (hall) [2, 5, 9, 12].forEach(function (x) { rect(s, x, 5, 2, 6, "#e6e0d6"); rect(s, x, 5, 1, 6, "#cfc4b2"); });
    rect(s, x0 + Math.floor(Wd / 2) - 1, 7, 2, 4, "#5a3e2b");
    if (!hall) { rect(s, x0 + 2, 6, 2, 2, "#8db6ff", "win"); rect(s, x0 + Wd - 4, 6, 2, 2, "#8db6ff", "win"); }
    if (k === "house") rect(s, x0 + Wd - 3, 0, 1, 3, "#5a5a5a");
    if (id === "gl") { rect(s, 5, 4, 6, 3, "#7f1734"); rect(s, 6, 5, 2, 1, "#ffffff"); rect(s, 8, 5, 2, 1, "#f3ece4"); }
    if (id === "post") { rect(s, 13, 7, 2, 3, "#ffd84d"); rect(s, 13, 8, 2, 1, "#5a3e2b"); rect(s, 13, 10, 1, 1, "#5a5a5a"); }
    if (id === "queue") { rect(s, 5, 4, 6, 2, "#ffffff"); rect(s, 5, 5, 6, 1, "#c9bdb2"); rect(s, 6, 4, 1, 1, "#c8102e"); }
    if (id === "hall") { rect(s, 7, 1, 2, 2, "#ffffff"); rect(s, 8, 1, 1, 1, "#1a1a1a"); }
    rect(s, 0, 11, 16, 1, "#7a6a55");
    return s;
  }
  var GC = { L: "#6db35a", G: "#3f8a4a", D: "#2f6b3a", B: "#8a5a2b", T: "#5a3e2b", R: "#c8102e", Y: "#ffd84d", W: "#ffffff" };
  var TREE = ["...LLGG...", "..LLLGGG..", ".LLLGGGGD.", ".LLGGGGGD.", "LLGGGGGGDD", "LGGGGGGGDD", ".GGGGGGDD.", "..GGGDDD..", "...DDDD...",
              "....BT....", "....BT....", "....BT....", "...BBTT..."];
  var BUSH = ["..LLGD..", ".LLGGDD.", "LLGGGGDD", "LGGGGDDD"];
  var FLOWER = [".R.", "RYR", ".R.", ".G."], FLOWER2 = [".W.", "WYW", ".W.", ".G."];
  var XC = { L: "#3f8a4a", D: "#2f6b3a", Y: "#ffd84d", R: "#c8102e", B: "#4a7fd0", W: "#ffffff", T: "#5a3e2b", K: "#8a5a2b" };
  var XTREE = ["....Y....", "...YYY...", "....L....", "...LLD...", "..LLRDD..", "...LLD...", "..LLLDD..", ".LYLLDBD.", "..LLLDD..",
               ".LLLDRDD.", "LLWLLDDDD", "....T....", "...KTT..."];
  function sprite(rows, colors, k, canopy, cls) {
    var s = sv("svg", { viewBox: "0 0 " + rows[0].length + " " + rows.length, width: rows[0].length * k, height: rows.length * k, "aria-hidden": "true", "class": "vs-px " + (cls || "") });
    var top = sv("g", { "class": "vs-cn" });
    s.appendChild(top);
    rows.forEach(function (row, y) {
      row.split("").forEach(function (ch, x) {
        if (!colors[ch]) return;
        var r = sv("rect", { x: x, y: y, width: 1, height: 1, fill: colors[ch] });
        r.setAttribute("data-c", ch);
        (y < canopy ? top : s).appendChild(r);
      });
    });
    return s;
  }
  function garden(two) {
    var g = el("div", "vs-garden");
    g.setAttribute("aria-hidden", "true");
    var a = el("span", "t1"); a.appendChild(sprite(TREE, GC, 4, 9)); g.appendChild(a);
    g.appendChild(sprite(FLOWER, GC, 4, 0));
    g.appendChild(sprite(BUSH, GC, 4, 0));
    var b = el("span", two ? "t3" : "t2"); b.appendChild(sprite(TREE, GC, 4, 9)); g.appendChild(b);
    g.appendChild(sprite(two ? FLOWER : FLOWER2, GC, 4, 0));
    return g;
  }

  function person(look, bubble, cls) {
    var f = figure(look), w = el("span", "vs-pp" + (cls ? " " + cls : ""));
    var s = sv("svg", { viewBox: "-1 -2 14 21", "aria-hidden": "true", "class": "vs-px vs-sp" });
    var g = sv("g", { "class": "vs-body" });
    f.rows.forEach(function (row, y) { row.split("").forEach(function (ch, x) { if (ch !== "." && f.C[ch]) rect(g, x, y, 1, 1, f.C[ch]); }); });
    s.appendChild(g);
    rect(s, -1, 16, 14, 3, "#8a5a2b"); rect(s, -1, 16, 14, 1, "#a87447");
    w.appendChild(s);
    if (bubble) w.appendChild(el("span", "vs-b", bubble));
    return w;
  }

  // ---------- 5. The view ----------
  var box = null, at = "map", room = "";   // room: a project's slug inside the headquarters
  function place(id) {
    return { map: ["🗺️", "vs.map", "vs.mapS"], queue: ["📥", "vs.queue", "vs.queueS"], gl: ["🏢", "vs.gl", "vs.glS"], hm: ["🏠", "vs.hm", "vs.hmS"],
             kx: ["🏛️", "vs.kx", "vs.kxS"], dash: ["📊", "vs.dash", "vs.dashS"], line: ["📓", "vs.line", "vs.lineS"],
             post: ["📮", "vs.post", "vs.postS"], hall: ["📜", "vs.hall", "vs.hallS"] }[id];
  }
  function go(id) {
    if (id === "dash") { var S = skin(); if (S) S.set({ view: "dashboard" }); return; }
    at = PLACES.indexOf(id) >= 0 ? id : "map";
    room = "";
    draw();
    if (box) box.scrollTop = 0;
  }
  function strip(B) {
    var nav = el("nav", "vs-strip");
    nav.setAttribute("aria-label", t("vs.strip"));
    var row = el("div", "vs-in");
    ["map", "queue", "gl", "hm", "kx", "dash", "line", "sep", "post", "hall"].forEach(function (id) {
      if (id === "sep") { var s = el("span", "vs-sep"); s.setAttribute("aria-hidden", "true"); row.appendChild(s); return; }
      var p = place(id), b = el("button", "vs-pl");
      b.type = "button";
      b.setAttribute("data-w", id);
      if (at === id) b.setAttribute("aria-current", "page");
      b.appendChild(document.createTextNode(p[0] + " " + (id === "map" || id === "dash" ? t(p[1]) : label(id))));
      b.appendChild(el("small", "", t(p[2])));
      var n = B[id] || 0;
      if (n) { var d = el("span", "vs-bdg", String(n)); d.setAttribute("aria-label", t(n === 1 ? "vs.wait1" : "vs.waitN", { n: n })); b.appendChild(d); }
      b.addEventListener("click", function () { go(id); });
      row.appendChild(b);
    });
    var S = skin(), still = !!(S && S.still());
    var mv = el("button", "vs-pref", still ? "🪨" : "🍃");
    mv.type = "button";
    mv.setAttribute("aria-pressed", still ? "false" : "true");
    mv.setAttribute("aria-label", still ? t("vs.stillOn") : t("vs.stillOff"));
    mv.title = t("vs.still");
    mv.addEventListener("click", function () { if (S) { S.set({ still: !S.still() }); draw(); } });
    row.appendChild(mv);
    var gear = el("button", "vs-pref", "⚙️");
    gear.type = "button";
    gear.setAttribute("aria-label", t("vs.gear"));
    gear.title = t("vs.gear");
    gear.addEventListener("click", function () { var sb = document.getElementById("set-btn"); if (sb) sb.click(); });
    row.appendChild(gear);
    nav.appendChild(row);
    return nav;
  }
  function counts() {
    var b = badges(offices()), q = 0;
    try { var C = cardsApi(); q = C && typeof C.nowCount === "function" ? C.nowCount() : 0; } catch (e) { q = 0; }
    return { kx: b.kx, gl: b.gl, queue: q || 0 };
  }
  function bld(id, B, area) {
    var a = el("button", "vs-bld" + (id === "line" ? " vs-sq" : ""));
    a.type = "button";
    a.style.gridArea = area;
    a.style.setProperty("--c", BLD[id][0]);
    a.setAttribute("data-b", id);
    a.appendChild(building(id));
    var p = place(id);
    a.appendChild(el("b", "", p[0] + " " + label(id)));
    a.appendChild(el("small", "", t("vs." + id + "L")));
    var n = B[id] || 0;
    if (n) a.appendChild(el("span", "vs-bdg", t(n === 1 ? "vs.wait1" : "vs.waitN", { n: n })));
    a.appendChild(el("span", "vs-go", t(id === "line" ? "vs.read" : "vs.in")));
    a.addEventListener("click", function () { go(id); });
    return a;
  }
  function seasonRow(cfg, p) {
    var s = seasonOf(p, cfg.decor), row = el("div", "vs-season");
    row.setAttribute("role", "status");
    s.chips.forEach(function (c) {
      var d = "";
      if (c.iso) { try { d = new Intl.DateTimeFormat(LANG === "el" ? "el-GR" : "en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(c.iso + "T00:00:00Z")); } catch (e) { d = c.iso; } }
      row.appendChild(el("span", "", t(c.k, { n: c.n, h: c.h ? t("h." + c.h) : "", d: d })));
    });
    return { row: row, season: s };
  }
  function lights() {
    var l = el("span", "vs-lights");
    l.setAttribute("aria-hidden", "true");
    ["#c8102e", "#ffd84d", "#4a7fd0", "#6db35a", "#ffffff"].forEach(function (c) { var i = el("i"); i.style.background = c; l.appendChild(i); });
    return l;
  }
  function lifeStrip(cfg) {
    if (!cfg.life) return null;
    var C = cardsApi(), items = [];
    try { items = C && typeof C.day === "function" ? C.day() : []; } catch (e) { items = []; }
    if (!items.length) return null;
    var sec = el("section", "vs-life");
    sec.appendChild(el("h2", "", "🏘️ " + t("vs.life")));
    var ul = el("ul");
    items.slice(0, 12).forEach(function (i) {
      var li = el("li", i.late ? "late" : "");
      var b = el("button");
      b.type = "button";
      b.appendChild(el("span", "i", i.late ? "⏰" : "•"));
      var tx = el("span", "", i.text);
      if (i.sub) tx.appendChild(el("small", "", i.sub));
      b.appendChild(tx);
      b.addEventListener("click", function () { try { i.open(); } catch (e) {} });
      li.appendChild(b);
      ul.appendChild(li);
    });
    sec.appendChild(ul);
    return sec;
  }
  function hhmmOf(ms) { var d = new Date(ms); return pad2(d.getHours()) + ":" + pad2(d.getMinutes()); }
  function clockBox() {
    var now = Date.now(), L = clock(offices(), now);
    var sec = el("section", "vs-clock");
    sec.appendChild(el("h2", "", "🕰️ " + t("vs.clock")));
    sec.appendChild(el("p", "more", t("vs.clockN")));
    var Wd = 960, X = function (m) { return 20 + m / 1440 * (Wd - 40); };
    var s = sv("svg", { viewBox: "0 0 " + Wd + " 70", role: "img", "aria-label": t("vs.clockAria") });
    s.appendChild(sv("rect", { x: 20, y: 30, width: Wd - 40, height: 8, rx: 4, "class": "vs-track" }));
    for (var h = 0; h <= 24; h += 3) {
      s.appendChild(sv("line", { x1: X(h * 60), x2: X(h * 60), y1: 26, y2: 42, stroke: "currentColor", "stroke-opacity": ".4" }));
      var tx = sv("text", { x: X(h * 60), y: 62, "font-size": 15, "text-anchor": "middle", fill: "currentColor" });
      tx.textContent = pad2(h % 24);
      s.appendChild(tx);
    }
    var nd = new Date(now), nm = nd.getHours() * 60 + nd.getMinutes();
    s.appendChild(sv("line", { x1: X(nm), x2: X(nm), y1: 14, y2: 46, stroke: "#c8102e", "stroke-width": 3 }));
    var nt = sv("text", { x: X(nm), y: 11, "font-size": 13, "text-anchor": "middle", fill: "#c8102e" });
    nt.textContent = t("vs.now");
    s.appendChild(nt);
    L.forEach(function (x) {
      var d = new Date(x.t), m = d.getHours() * 60 + d.getMinutes();
      var c = sv("circle", { cx: X(m), cy: 34, r: 7, fill: x.busy ? "#c8102e" : x.service === "it" ? "#1f4f99" : x.service === "acc" ? "#1d6b4f" : "#7f1734", stroke: "#fff", "stroke-width": 1.5 });
      var ti = sv("title");
      ti.textContent = hhmmOf(x.t) + " " + x.p + ": " + x.name;
      c.appendChild(ti);
      s.appendChild(c);
    });
    sec.appendChild(s);
    var ol = el("ol");
    if (!L.length) ol.appendChild(el("li", "", t("vs.clockNone")));
    L.forEach(function (x) { ol.appendChild(el("li", x.busy ? "busy" : "", hhmmOf(x.t) + " · " + x.p + ": " + x.name + (x.busy ? " " + t("vs.busy") : ""))); });
    sec.appendChild(ol);
    return sec;
  }
  function home(main, B) {
    var cfg = readCfg(), p = parts(new Date());
    var sec = el("section", "vs-home");
    sec.appendChild(el("h1", "", t("vs.title")));
    sec.appendChild(el("p", "vs-lead", t("vs.lead")));
    var sr = seasonRow(cfg, p);
    if (sr.row.childNodes.length) sec.appendChild(sr.row);
    var plan = el("div", "vs-plan");
    plan.setAttribute("role", "group");
    plan.setAttribute("aria-label", t("vs.strip"));
    var g1 = garden(false); g1.style.gridArea = "g1"; plan.appendChild(g1);
    var g2 = garden(true); g2.style.gridArea = "g2"; plan.appendChild(g2);
    [["gl", "gl"], ["hm", "hm"], ["kx", "kx"], ["post", "po"], ["queue", "qu"], ["hall", "th"], ["line", "sq"]].forEach(function (x) {
      var b = bld(x[0], B, x[1]);
      if (sr.season.xmas) {
        b.appendChild(lights());
        if (x[0] === "line") { var xt = el("span", "vs-xtree"); xt.appendChild(sprite(XTREE, XC, 4, 0)); b.appendChild(xt); }
      }
      plan.appendChild(b);
    });
    sec.appendChild(plan);
    box.setAttribute("data-season", sr.season.season);
    box.toggleAttribute("data-night", nightOf(cfg, p));
    var life = lifeStrip(cfg);
    if (life) sec.appendChild(life);
    sec.appendChild(clockBox());
    var C = cardsApi(), w = C ? C.cards(["waitsfor"]) : {};
    if (w.waitsfor) { var wr = el("div", "vs-cards"); wr.appendChild(w.waitsfor); sec.appendChild(wr); }
    main.appendChild(sec);
  }
  function roomHead(id) {
    var h = el("header", "vs-head");
    h.style.setProperty("--c", BLD[id] ? BLD[id][0] : "#7f1734");
    if (BLD[id]) h.appendChild(building(id));
    var tx = el("div");
    var p = place(id);
    var hn = id === "hm" ? plainText(houseSettings().name, 40) : "";
    tx.appendChild(el("h1", "", p[0] + " " + label(id) + (hn ? " · " + hn : "")));
    tx.appendChild(el("p", "vs-lead", t("vs." + id + "L")));
    h.appendChild(tx);
    return h;
  }
  function cardsOf(ids, keep) {
    var C = cardsApi(), got = C ? C.cards(ids, keep) : {}, wrap = el("div", "vs-cards");
    ids.forEach(function (id) { if (got[id]) wrap.appendChild(got[id]); });
    if (!wrap.childNodes.length) wrap.appendChild(el("p", "more", t("vs.empty")));
    return wrap;
  }
  function openLink(u) {
    var S = skin();
    if (S && S.beside(u, "right")) return;
    try { root.open(u, "_blank", "noopener,noreferrer"); } catch (e) {}
  }
  function list(title, items, linkOf) {
    var d = el("div", "vs-list");
    d.appendChild(el("h3", "", title + " (" + items.length + ")"));
    var ul = el("ul");
    items.forEach(function (x) {
      var li = el("li"), u = linkOf ? linkOf(x) : "";
      if (u) {
        var b = el("button", "vs-lnk", x.title);
        b.type = "button";
        b.title = t("vs.open");
        b.addEventListener("click", function () { openLink(u); });
        li.appendChild(b);
      } else li.appendChild(document.createTextNode(x.title));
      ul.appendChild(li);
    });
    d.appendChild(ul);
    return d;
  }
  function staffRow(main) {
    var W2 = wings(offices()), waitP = 0, h = new Date().getHours();
    W2.forEach(function (w) { w.rooms.forEach(function (r) { if (r.wait) waitP++; }); });
    var sec = el("section", "vs-atrium");
    sec.appendChild(el("h2", "", t("vs.atrium")));
    var q = el("div", "vs-queue");
    W2.forEach(function (w) {
      w.rooms.forEach(function (r) {
        if (!r.wait) return;
        var b = el("button", "vs-walker");
        b.type = "button";
        b.appendChild(person(lookOf(r.p), String(r.wait)));
        b.appendChild(el("small", "", r.name));
        b.setAttribute("aria-label", r.name + ": " + t(r.wait === 1 ? "vs.wait1" : "vs.waitN", { n: r.wait }));
        b.addEventListener("click", function () { room = r.p; draw(); var d = box && box.querySelector(".vs-detail"); if (d) { try { d.scrollIntoView({ block: "nearest" }); } catch (e) {} } });
        q.appendChild(b);
      });
    });
    if (!q.childNodes.length) q.appendChild(el("p", "more", t("vs.atriumNone")));
    sec.appendChild(q);
    sec.appendChild(el("h3", "", t("vs.staff")));
    var st = el("div", "vs-staff");
    STAFF.forEach(function (x) {
      var k = staffState(x.id, h, waitP);
      var d = el("div", "vs-mate " + k.k);
      d.appendChild(person(x.look, k.b, k.k));
      d.appendChild(el("b", "", x.e + " " + t("st." + x.id)));
      d.appendChild(el("small", "", (k.k === "wait" ? t(k.n === 1 ? "ss.wait1" : "ss.waitN", { n: k.n }) : t("ss." + k.k)) + " · " + t("sj." + x.id)));
      st.appendChild(d);
    });
    sec.appendChild(st);
    main.appendChild(sec);
  }
  function hq(main) {
    staffRow(main);
    var W2 = wings(offices());
    var sec = el("section", "vs-wings");
    sec.appendChild(el("h2", "", t("vs.wings")));
    if (!W2.length) sec.appendChild(el("p", "more", t("vs.noOffice")));
    W2.forEach(function (w) {
      var f = el("div", "vs-wing");
      f.appendChild(el("h3", "", t("vs.w." + w.wing)));
      var g = el("div", "vs-rooms");
      w.rooms.forEach(function (r) {
        var b = el("button", "vs-room" + (r.wait ? " wait" : "") + (room === r.p ? " on" : ""));
        b.type = "button";
        b.setAttribute("aria-expanded", room === r.p ? "true" : "false");
        b.appendChild(person(lookOf(r.p), r.wait ? "!" : ""));
        var tx = el("span", "vs-rt");
        tx.appendChild(el("b", "", r.name));
        tx.appendChild(el("small", "", t("vs.room", { w: r.wait, k: r.work, d: r.done })));
        b.appendChild(tx);
        b.addEventListener("click", function () { room = room === r.p ? "" : r.p; draw(); });
        g.appendChild(b);
      });
      f.appendChild(g);
      w.rooms.forEach(function (r) {
        if (room !== r.p) return;
        var o = r.o, det = el("div", "vs-detail");
        if (o.waiting.length) det.appendChild(list(t("vs.waiting"), o.waiting, function (x) { return x.link; }));
        if (o.working.length) det.appendChild(list(t("vs.working"), o.working, function (x) { return x.link; }));
        if (o.done.length) det.appendChild(list(t("vs.done"), o.done));
        if (!det.childNodes.length) det.appendChild(el("p", "more", t("vs.empty")));
        f.appendChild(det);
      });
      sec.appendChild(f);
    });
    main.appendChild(sec);
  }
  // what OrosTodayOffice.targets needs to know of the page
  function goCtx() {
    return { host: function () { try { var p = root.parent; return p && p !== root ? p.orosToday || null : null; } catch (e) { return null; } },
             editing: function () { return false; }, toast: null };
  }
  function house(main) {
    var S = houseSettings(), out = 0;
    if (S.calm) main.classList.add("vs-calm");
    if (S.ownDay && S.ownDay === mmdd()) main.appendChild(el("p", "vs-own", "🎉 " + t("vs.hmDay")));
    var cards = cardsOf(ROOMS.hm, function (r) { var c = houseRule(r, S); if (c === "hide" || c === "rest") { out++; return false; } return true; });
    main.appendChild(cards);
    if (S.set || out) {
      var words = ["hideWords", "hideLabels", "hideLists", "hideAreas"].reduce(function (a, k) { return a.concat(Array.isArray(S[k]) ? S[k] : []); }, []).slice(0, 8).join(", ");
      main.appendChild(el("p", "more vs-hmnote", (out ? t("vs.hmOut").replace("{n}", out) + " " : "") + (words ? t("vs.hmHide").replace("{w}", words) : t("vs.hmSecret"))));
    }
  }
  function floor(main) {
    var o = bizOffice(offices()), sec = el("section", "vs-floor");
    sec.appendChild(el("h2", "", t("vs.roles")));
    if (!o) { sec.appendChild(el("p", "more", t("vs.noRoles"))); main.appendChild(sec); return; }
    var g = el("div", "vs-staff");
    var ord = { wait: 0, work: 1, done: 2, off: 3 };
    o.roles.slice().sort(function (a, b) { return ord[a.state] - ord[b.state] || (a.name < b.name ? -1 : 1); }).forEach(function (r) {
      // OPEN-1: the role's targets (its thread, an order, an orOS item…)
      var Of = root.OrosTodayOffice, cx = goCtx(), op = r.open || (roleLink(o, r) ? { claude: roleLink(o, r) } : null);
      var many = Of && typeof Of.targets === "function" ? Of.targets(cx, op, r.name) : [];
      var d = el("div", "vs-mate " + r.state), face = el(many.length ? "button" : "div", "vs-face");
      if (many.length) {
        face.type = "button";
        face.title = many.length === 1 ? many[0].label : t("vs.open");
        face.addEventListener("click", function () { Of.goTo(cx, d, op, r.name, null); });
      }
      face.appendChild(person(lookOf(o.p + ":" + r.id), r.state === "wait" ? "!" : r.state === "work" ? "…" : r.state === "off" ? "z" : "", r.state));
      face.appendChild(el("b", "", r.name));
      face.appendChild(el("small", "", t({ wait: "vs.roleW", work: "vs.roleK", done: "vs.roleD", off: "vs.roleO" }[r.state]) + (r.note ? " · " + r.note : "")));
      d.appendChild(face);
      g.appendChild(d);
    });
    sec.appendChild(g);
    main.appendChild(sec);
  }
  function draw() {
    if (!box) return;
    var keep = box.scrollTop || 0, B = counts();
    box.textContent = "";
    box.appendChild(strip(B));
    var main = el("div", "vs-main");
    if (at === "map") home(main, B);
    else {
      main.appendChild(roomHead(at));
      if (at === "kx") hq(main);
      if (at === "gl") floor(main);
      if (at === "hm") house(main);
      else main.appendChild(cardsOf(ROOMS[at] || []));
      var back = el("button", "txt-btn vs-back", "🗺️ " + t("vs.back"));
      back.type = "button";
      back.addEventListener("click", function () { go("map"); });
      main.appendChild(back);
    }
    box.appendChild(main);
    if (box.scrollTop !== keep) box.scrollTop = keep;
  }
  // The board drew again (new data): the open place follows, unless
  // something in it is being typed in.
  var redrawT = 0;
  function redraw() {
    if (!box) return;
    clearTimeout(redrawT);
    redrawT = setTimeout(function () {
      var a = document.activeElement;
      if (a && box.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return;
      draw();
    }, 120);
  }
  function render(b) { box = b; box.classList.add("vs"); draw(); }
  function destroy() { if (box) box.textContent = ""; box = null; at = "map"; room = ""; }

  // ---------- 6. Settings rows (in the Dashboard's settings, under the view) ----------
  function settings(pane, check) {
    var c = readCfg();
    function put(o) { Object.keys(o).forEach(function (k) { c[k] = o[k]; }); saveCfg(c); redraw(); }
    pane.appendChild(el("div", "set-sub", t("vs.set")));
    pane.appendChild(check(t("vs.decor"), t("vs.decorHint"), c.decor, function (v) { put({ decor: v }); }));
    pane.appendChild(check(t("vs.night"), t("vs.nightHint"), c.night, function (v) { put({ night: v }); }));
    var r = el("div", "set-row sk-times");
    [["from", "vs.from"], ["to", "vs.to"]].forEach(function (p) {
      var lab = el("label", "", t(p[1]) + " ");
      var inp = el("input");
      inp.type = "time"; inp.value = c[p[0]]; inp.step = 300;
      inp.addEventListener("change", function () { if (hm(inp.value) >= 0) { var o = {}; o[p[0]] = inp.value; put(o); } });
      lab.appendChild(inp);
      r.appendChild(lab);
    });
    pane.appendChild(r);
    pane.appendChild(check(t("vs.lifeSet"), t("vs.lifeHint"), c.life, function (v) { put({ life: v }); }));
    var br = el("div", "set-row sk-biz");
    var bl = el("label");
    bl.htmlFor = "vs-biz";
    bl.appendChild(document.createTextNode(t("vs.bizSet")));
    bl.appendChild(el("span", "hint", t("vs.bizHint")));
    var bi = el("input");
    bi.id = "vs-biz"; bi.type = "text"; bi.maxLength = 60; bi.value = c.biz;
    bi.addEventListener("change", function () { put({ biz: bi.value }); bi.value = readCfg().biz; });
    br.appendChild(bl); br.appendChild(bi);
    pane.appendChild(br);
    // OPEN-1 «My sites»: hosts an office file may send you to, beside
    // the connected sites, github.com and claude.ai (synced as vk.sites)
    var sr = el("div", "set-row sk-biz");
    var sl = el("label");
    sl.htmlFor = "vs-sites";
    sl.appendChild(document.createTextNode(t("vs.sites")));
    sl.appendChild(el("span", "hint", t("vs.sitesHint")));
    var si = el("input");
    si.id = "vs-sites"; si.type = "text"; si.maxLength = 400; si.spellcheck = false; si.autocomplete = "off";
    var Hs = syncHost(), cur = [];
    try { cur = Hs && Array.isArray(Hs.vk().sites) ? Hs.vk().sites : []; } catch (e) { cur = []; }
    si.value = cur.join(", ");
    si.addEventListener("change", function () {
      var L = hostList(si.value), H2 = syncHost();
      if (H2) { try { H2.setVk({ sites: L.length ? L : null }); } catch (e) {} }
      si.value = L.join(", ");
    });
    sr.appendChild(sl); sr.appendChild(si);
    pane.appendChild(sr);
    // EXPORT-1: «Import settings» from the old Village page, once.
    var ir = el("div", "set-row sk-biz");
    var il = el("label");
    il.htmlFor = "vs-imp";
    il.appendChild(document.createTextNode(t("vs.imp")));
    il.appendChild(el("span", "hint", t("vs.impHint")));
    var ta = el("textarea", "vs-imp");
    ta.id = "vs-imp"; ta.rows = 3; ta.spellcheck = false; ta.autocomplete = "off";
    var ib = el("button", "txt-btn", t("vs.impGo"));
    ib.type = "button";
    var msg = el("div", "more");
    msg.setAttribute("role", "status");
    ib.addEventListener("click", function () {
      var r = parseExport(ta.value);
      ta.value = "";                                   // the text is not kept anywhere
      if (!r.ok) { msg.textContent = t("vs.impBad." + r.why); return; }
      applyImport(r);
      msg.textContent = t("vs.impOk", { n: Object.keys(r.house).length });
      redraw();
    });
    ir.appendChild(il); ir.appendChild(ta); ir.appendChild(ib); ir.appendChild(msg);
    pane.appendChild(ir);
  }
  function applyImport(r) {
    var c = readCfg();
    Object.keys(r.cfg).forEach(function (k) { c[k] = r.cfg[k]; });
    saveCfg(c);
    var S = skin();
    if (S && r.still !== null) S.set({ still: r.still });
    // the house settings follow the person (synced vk, "hm.<name>")
    var H = syncHost(), patch = {};
    Object.keys(r.house).forEach(function (k) { patch["hm." + k] = Array.isArray(r.house[k]) && !r.house[k].length ? null : r.house[k]; });
    if (H && Object.keys(patch).length) { try { H.setVk(patch); } catch (e) {} }
    var o = localCfg();
    if (!o || typeof o !== "object" || Array.isArray(o)) o = {};
    Object.keys(r.local).forEach(function (k) { o[k] = r.local[k]; });
    o.house = o.house && typeof o.house === "object" ? o.house : {};
    o.house.settings = r.house;
    try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {}
  }

  root.OrosTodayVillageSkin = { VERSION: VERSION, core: core, render: render, destroy: destroy, redraw: redraw, settings: settings, go: go, t: t };
})(typeof window !== "undefined" ? window : globalThis);
