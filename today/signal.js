// ============================================================
// orOS Πίνακας — attention signals (contract v1, PIN-SIG / PIN-FEED)
// ------------------------------------------------------------
// Pure logic, no DOM, no storage, no network: the Today app
// (today/today.js) draws what this decides; node tests require it
// (tests/today-signal.test.js). The contract is OROS_BIBLE.md
// «Πίνακας contract (PIN)»; other projects read the copy in Gate
// Claude/Κοινό/shared/pinakas/CONTRACT-v1.md. Version 1 only grows.
//   - norm(item, producer) → a clean signal or null: plain text cut
//     to its length, level unknown → "fyi", due a date or a date-time
//     with offset, amount { value, currency? }, link https only,
//     action only "url" / "open" from outside ("app" only for orOS's
//     own rows, fromRows), unknown fields dropped
//   - parseFeed(text | object) → { ok, version, producer, name,
//     updated, ttl, items, err }: a feed file or URL answer
//   - fromRows(res): the local rules (no AI): the Today summary's
//     task rows of EVERY app → signals (late or due today = now,
//     the next days = soon, a dated row with a hard end = deadline)
//   - rank(list, state, opts): snooze / «ξέρω» / muted sources /
//     privacy areas applied, most urgent first, at most NOW_MAX "now"
//     items open (the rest folded), de-duplicated by key
//   - state: device-local { v: 1, s: { key: { u: "YYYY-MM-DD" | "",
//     g: sig } }, mute: { source: 1 }, areas: { area: 0|1 },
//     hide: 0|1, folder: "", urls: [{ u, e }] } (the app keeps it in localStorage
//     "oros-today-attn", R10; since W5 its s and mute are kept in the
//     synced "today" slice, today/agg.js setAttn)
//   - W3: normWidgets(decl, producer) (PIN-WG, a site's widgets as
//     data), siteProducer(site), extId / parseExtId (the Dashboard's
//     "x:<site>:<widget>" ids), feeds from a web address (urls in
//     the state, urlDue)
// Exposed as window.OrosSignal (module.exports in node).
// ============================================================
(function (root) {
  "use strict";

  var VERSION = 1;
  var LEVELS = ["now", "soon", "deadline", "fyi"];
  var RANK = { now: 0, soon: 1, deadline: 2, fyi: 3 };
  var AREAS = ["work", "money", "shop", "home", "health", "family", "travel", "learning", "system", "personal"];
  // Personal sources are off until the person turns them on (spec §7).
  var AREAS_OFF = { personal: 1, health: 1, family: 1 };
  var NOW_MAX = 7;                 // «ΤΩΡΑ» items shown open (Π16)
  var FORGOT_DAYS = 14;            // «Ξεχασμένα»: late this many days (Π19)
  var MAX_ITEMS = 200;             // per producer
  var LEN = { id: 80, title: 120, source: 40, label: 32, why: 200, link: 500, name: 40 };
  var FEED_MAX_BYTES = 512 * 1024;
  var TTL_MIN = 60, TTL_MAX = 604800;
  var STALE_FILE_S = 24 * 3600, STALE_URL_S = 3600;
  var STATE_DAYS = 60;             // snoozes older than this are forgotten

  var ID_RE = /^[A-Za-z0-9._:-]{1,80}$/;
  var PRODUCER_RE = /^[a-z0-9][a-z0-9.-]{0,62}$/;
  var YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var DT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
  var CUR_RE = /^[A-Z]{3}$/;
  var CTRL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;
  var CTRL_ONE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

  // orOS apps → area (the privacy toggles and the source colour). An app
  // not named here has no area: it always shows.
  var APP_AREA = {
    budget: "money", invoices: "money", split: "money",
    shop: "shop", stock: "shop", publish: "shop", newsletter: "shop", forms: "work",
    crm: "work", kanban: "work", timesheet: "work", base: "work", todo: "work", mail: "work",
    calendar: "work", files: "system", scanpdf: "system", transfer: "system", passwords: "system",
    plants: "home", chores: "home", garage: "home", household: "home", meals: "home", minimalism: "home",
    shelf: "home", stickies: "work",
    health: "health", fitness: "health", water: "health", cycle: "health", mood: "health",
    baby: "family", familytree: "family", together: "family", petcare: "family", contacts: "personal",
    travel: "travel", flashcards: "learning", typing: "learning", library: "learning",
    habits: "personal", music: "personal", gamecenter: "personal", time: "personal", weather: "home"
  };

  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }

  // Plain text: control characters become one space, ends trimmed, cut
  // to n characters (code points, so a Greek or emoji letter is never
  // split) with "…".
  function plain(v, n) {
    if (typeof v !== "string") return "";
    var s = v.replace(CTRL_RE, " ").replace(/\s+/g, " ").trim();
    var cp = Array.from ? Array.from(s) : s.split("");
    return cp.length > n ? cp.slice(0, n - 1).join("") + "…" : s;
  }
  function validYmd(y, m, d) {
    var t = new Date(Date.UTC(+y, +m - 1, +d));
    return t.getUTCFullYear() === +y && t.getUTCMonth() === +m - 1 && t.getUTCDate() === +d;
  }
  // due: "YYYY-MM-DD" or an RFC 3339 date-time WITH offset / Z.
  function normDue(v) {
    if (typeof v !== "string") return null;
    var m = YMD_RE.exec(v);
    if (m) return validYmd(m[1], m[2], m[3]) ? v : null;
    m = DT_RE.exec(v);
    if (!m || !validYmd(m[1], m[2], m[3]) || +m[4] > 23 || +m[5] > 59 || (m[6] && +m[6] > 59)) return null;
    return isNaN(Date.parse(v)) ? null : v;
  }
  // The local calendar day of a due (a date stays; a date-time is read
  // in the viewer's zone). → "YYYY-MM-DD" | "".
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ymdOf(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function dueDay(due) {
    if (!due) return "";
    if (YMD_RE.test(due)) return due;
    var t = Date.parse(due);
    return isNaN(t) ? "" : ymdOf(new Date(t));
  }
  function normAmount(v) {
    if (typeof v === "number") v = { value: v };
    if (!isObj(v) || typeof v.value !== "number" || !isFinite(v.value) || Math.abs(v.value) >= 1e12) return null;
    var out = { value: v.value };
    if (typeof v.currency === "string" && CUR_RE.test(v.currency)) out.currency = v.currency;
    return out;
  }
  // https only; http only for this computer.
  function normUrl(v) {
    if (typeof v !== "string" || !v || v.length > LEN.link || CTRL_ONE.test(v)) return null;
    var u;
    try { u = new URL(v); } catch (e) { return null; }
    if (u.username || u.password) return null;
    if (u.protocol === "https:") return u.href;
    if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) return u.href;
    return null;
  }
  var APP_ID_RE = /^[a-z0-9][a-z0-9_-]{0,40}$/;
  // own = orOS's own rows (fromRows): may carry kind "app".
  function normAction(v, link, own) {
    if (!isObj(v)) return null;
    var label = plain(v.label, LEN.label);
    if (!label) return null;
    if (v.kind === "url") {
      var url = normUrl(v.url);
      return url ? { label: label, kind: "url", url: url } : null;
    }
    if (v.kind === "open") return link ? { label: label, kind: "open" } : null;
    if (own && v.kind === "app" && typeof v.app === "string" && APP_ID_RE.test(v.app)) {
      var tg = v.target;
      try { if (tg !== undefined && JSON.stringify(tg).length > 2000) tg = undefined; } catch (e) { tg = undefined; }
      return { label: label, kind: "app", app: v.app, target: tg === undefined ? null : tg };
    }
    return null;
  }

  // One item → a clean signal or null. producer = { id, name } (the
  // feed's), own = true only for orOS's own rows.
  function norm(x, producer, own) {
    if (!isObj(x)) return null;
    if (typeof x.id !== "string" || !ID_RE.test(x.id)) return null;
    var title = plain(x.title, LEN.title);
    if (!title) return null;
    var p = isObj(producer) ? producer : {};
    var pid = typeof p.id === "string" && (own || PRODUCER_RE.test(p.id)) ? p.id : "";
    if (!pid) return null;
    var s = {
      key: pid + "/" + x.id,
      id: x.id,
      producer: pid,
      title: title,
      level: has(RANK, x.level) ? x.level : "fyi",
      source: plain(x.source, LEN.source) || plain(p.name, LEN.source) || pid
    };
    var due = normDue(x.due);
    if (due) s.due = due;
    if (typeof x.area === "string" && AREAS.indexOf(x.area) >= 0) s.area = x.area;
    var amt = normAmount(x.amount);
    if (amt) s.amount = amt;
    var link = normUrl(x.link);
    if (link) s.link = link;
    var act = normAction(x.action, link, own);
    if (act) s.action = act;
    var why = plain(x.why, LEN.why);
    if (why) s.why = why;
    if (own && typeof x.app === "string" && APP_ID_RE.test(x.app)) s.app = x.app;
    if (own && typeof x.late === "number" && x.late >= 1 && x.late < 100000) s.late = Math.floor(x.late);
    return s;
  }

  // «Until it changes»: what the person saw.
  function sig(s) {
    return [s.level, s.title, s.due || "", s.amount ? s.amount.value + (s.amount.currency || "") : ""].join("|");
  }

  function byUrgency(a, b) {
    var d = RANK[a.level] - RANK[b.level];
    if (d) return d;
    var da = a.due ? Date.parse(a.due.length === 10 ? a.due + "T00:00:00Z" : a.due) : Infinity;
    var db = b.due ? Date.parse(b.due.length === 10 ? b.due + "T00:00:00Z" : b.due) : Infinity;
    if (da !== db) return da < db ? -1 : 1;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  }
  // The producer's items, cleaned, doubles out, at most MAX_ITEMS (the
  // most urgent kept).
  function cleanList(items, producer, own) {
    var seen = {}, out = [];
    (Array.isArray(items) ? items : []).forEach(function (x) {
      var s = norm(x, producer, own);
      if (!s || seen[s.key]) return;
      seen[s.key] = 1;
      out.push(s);
    });
    out.sort(byUrgency);
    return out.slice(0, MAX_ITEMS);
  }

  // A feed (file text or parsed object) → { ok, ... } | { ok: false, err }.
  // err: "size" | "json" | "shape" | "version" | "producer" | "updated".
  function parseFeed(src) {
    var o = src;
    if (typeof src === "string") {
      if (src.length > FEED_MAX_BYTES) return { ok: false, err: "size" };
      try { o = JSON.parse(src.charCodeAt(0) === 0xfeff ? src.slice(1) : src); } catch (e) { return { ok: false, err: "json" }; }
    }
    if (!isObj(o)) return { ok: false, err: "shape" };
    if (typeof o.version !== "number" || Math.floor(o.version) !== o.version || o.version < 1) return { ok: false, err: "shape" };
    if (o.version > VERSION) return { ok: false, err: "version", version: o.version };
    if (typeof o.producer !== "string" || !PRODUCER_RE.test(o.producer)) return { ok: false, err: "producer" };
    var upd = normDue(o.updated);
    if (!upd || upd.length === 10) return { ok: false, err: "updated" };
    if (!Array.isArray(o.items)) return { ok: false, err: "shape" };
    var name = plain(o.name, LEN.name) || o.producer;
    var ttl = typeof o.ttl === "number" && isFinite(o.ttl) ? Math.max(TTL_MIN, Math.min(TTL_MAX, Math.round(o.ttl))) : 0;
    return {
      ok: true, version: o.version, producer: o.producer, name: name, updated: upd, ttl: ttl,
      items: cleanList(o.items, { id: o.producer, name: name }, false)
    };
  }
  // Is a feed stale at now (ms)? kind "file" | "url".
  function stale(feed, now, kind, staleAfterS) {
    if (!feed || !feed.ok) return false;
    var lim = staleAfterS > 0 ? staleAfterS : (feed.ttl || (kind === "url" ? STALE_URL_S : STALE_FILE_S));
    var t = Date.parse(feed.updated);
    return !isNaN(t) && now - t > lim * 1000;
  }

  // ---------- Widget declarations (PIN-WG, Πίνακας W3) ----------
  // A site's (orOS Connect digest area "widgets") declaration → the
  // same shape, cleaned, or null: { version: 1, list: [{ id, name:
  // { en, el?, de? }, template, sizes, size, area?, link? }], data:
  // { <id>: data } }. Data only: orOS draws it with its own templates.
  // A template orOS does not know stays in the list (the catalogue
  // says «needs a newer orOS») without data. Clean(clean(x)) = clean(x).
  var TEMPLATES = ["stat", "list", "signals"];
  var WG_SIZES = ["S", "M", "L", "F"];
  var WG_MAX = 12, STAT_MAX = 6, ROWS_MAX = 20, WG_SIG_MAX = 30;
  var WG_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
  var TPL_RE = /^[a-z][a-z0-9-]{0,30}$/;
  function wgName(v) {
    if (typeof v === "string") v = { en: v };
    if (!isObj(v)) return null;
    var o = {};
    ["en", "el", "de"].forEach(function (k) { var s = plain(v[k], LEN.name); if (s) o[k] = s; });
    if (!o.en) o.en = o.el || o.de;
    return o.en ? o : null;
  }
  function wgData(template, d, producer) {
    if (!isObj(d)) return null;
    if (d.source_missing === true) return { source_missing: true };
    if (template === "stat") {
      var items = (Array.isArray(d.items) ? d.items : []).map(function (x) {
        if (!isObj(x)) return null;
        var label = plain(x.label, LEN.name);
        var value = typeof x.value === "number" && isFinite(x.value) && Math.abs(x.value) < 1e12 ? x.value : plain(x.value, 24);
        if (!label || value === "") return null;
        var o = { label: label, value: value };
        if (typeof value === "number" && typeof x.currency === "string" && CUR_RE.test(x.currency)) o.currency = x.currency;
        var unit = plain(x.unit, 12);
        if (unit) o.unit = unit;
        if (typeof x.delta === "number" && isFinite(x.delta) && Math.abs(x.delta) < 1e6) o.delta = Math.round(x.delta * 10) / 10;
        var hint = plain(x.hint, 60);
        if (hint) o.hint = hint;
        return o;
      }).filter(Boolean).slice(0, STAT_MAX);
      return { items: items };
    }
    if (template === "list") {
      var rows = (Array.isArray(d.rows) ? d.rows : []).map(function (x) {
        if (!isObj(x)) return null;
        var title = plain(x.title, LEN.title);
        if (!title) return null;
        var o = { title: title };
        var text = plain(x.text, LEN.why);
        if (text) o.text = text;
        var amt = normAmount(x.amount);
        if (amt) o.amount = amt;
        var due = normDue(x.due);
        if (due) o.due = due;
        var link = normUrl(x.link);
        if (link) o.link = link;
        return o;
      }).filter(Boolean).slice(0, ROWS_MAX);
      var out = { rows: rows };
      if (typeof d.more === "number" && d.more >= 1 && d.more < 1e9) out.more = Math.floor(d.more);
      return out;
    }
    if (template === "signals") {
      return { items: cleanList(d.items, producer, false).slice(0, WG_SIG_MAX).map(signalOut) };
    }
    return null;
  }
  // A clean signal as the producer would send it (no key / producer:
  // those come from where it is kept), so cleaning it again is the same.
  function signalOut(s) {
    var o = { id: s.id, title: s.title, level: s.level };
    ["due", "source", "area", "amount", "link", "action", "why"].forEach(function (k) { if (s[k] !== undefined) o[k] = s[k]; });
    return o;
  }
  function normWidgets(w, producer) {
    if (!isObj(w) || typeof w.version !== "number" || w.version !== 1 || !Array.isArray(w.list)) return null;
    var p = isObj(producer) ? producer : {};
    if (typeof p.id !== "string" || !PRODUCER_RE.test(p.id)) return null;
    var list = [], data = {}, seen = {}, dd = isObj(w.data) ? w.data : {};
    w.list.forEach(function (x) {
      if (!isObj(x) || list.length >= WG_MAX) return;
      if (typeof x.id !== "string" || !WG_ID_RE.test(x.id) || seen[x.id]) return;
      if (typeof x.template !== "string" || !TPL_RE.test(x.template)) return;
      var name = wgName(x.name);
      if (!name) return;
      var sizes = WG_SIZES.filter(function (s) { return Array.isArray(x.sizes) && x.sizes.indexOf(s) >= 0; });
      if (!sizes.length) sizes = ["M"];
      var o = { id: x.id, name: name, template: x.template, sizes: sizes, size: sizes.indexOf(x.size) >= 0 ? x.size : sizes[0] };
      if (typeof x.area === "string" && AREAS.indexOf(x.area) >= 0) o.area = x.area;
      var link = normUrl(x.link);
      if (link) o.link = link;
      seen[x.id] = 1;
      list.push(o);
      if (TEMPLATES.indexOf(x.template) >= 0 && has(dd, x.id)) {
        var v = wgData(x.template, dd[x.id], { id: p.id, name: p.name });
        if (v) data[x.id] = v;
      }
    });
    return list.length ? { version: 1, list: list, data: data } : null;
  }
  // A site's address → its producer id (the host name), or "".
  function siteProducer(site) {
    var u = normUrl(site);
    if (!u) return "";
    var h = new URL(u).hostname.toLowerCase().replace(/^www\./, "");
    return PRODUCER_RE.test(h) ? h : "";
  }
  // The Dashboard's id of a site widget: "x:<producer>:<widget id>".
  var EXT_RE = /^x:([a-z0-9][a-z0-9.-]{0,62}):([a-z0-9][a-z0-9-]{0,39})$/;
  function extId(producer, wid) { var s = "x:" + producer + ":" + wid; return EXT_RE.test(s) ? s : ""; }
  function parseExtId(id) {
    var m = typeof id === "string" ? EXT_RE.exec(id) : null;
    return m ? { producer: m[1], id: m[2] } : null;
  }

  // ---------- Feeds from a web address (PIN-FEED / PIN-REF) ----------
  // The person adds an https address; orOS reads it every 5/15/30/60
  // minutes while Πίνακας shows (15 by default), never sooner.
  var URL_EVERY = [5, 15, 30, 60], URLS_MAX = 10;
  function normFeedUrl(v) {
    var u = normUrl(typeof v === "string" ? v.trim() : v);
    return u && /^https:/.test(u) ? u : "";
  }
  function urlDue(lastAt, every, now) {
    var m = URL_EVERY.indexOf(every) >= 0 ? every : 15;
    return !(lastAt > 0) || lastAt > now || now - lastAt >= m * 60000;
  }

  // ---------- Local rules: orOS apps → signals ----------
  // res = the Today summary (today/agg.js build): { today, groups:
  // { overdue, today, soon: [{ day, rows }] }, apps: [{ id, name }] }.
  // Only "task" rows (something to DO) become signals; events and top
  // lines stay in their own widgets. tr = the app's words (Greek or
  // English): { late1, lateN, today, soon }.
  function fromRows(res, tr) {
    res = isObj(res) ? res : {};
    var g = isObj(res.groups) ? res.groups : {};
    var names = {};
    (Array.isArray(res.apps) ? res.apps : []).forEach(function (a) { if (a && a.id) names[a.id] = a.name || a.id; });
    tr = isObj(tr) ? tr : {};
    function T(k, n) { var s = typeof tr[k] === "string" ? tr[k] : k; return s.split("{n}").join(String(n)); }
    var out = [];
    function one(r, level, why, late) {
      if (!r || r.kind !== "task" || typeof r.app !== "string" || !APP_ID_RE.test(r.app)) return;
      var rid = String(r.id == null ? "" : r.id).replace(/[^A-Za-z0-9._:-]/g, "_").slice(0, 60);
      if (!rid) return;
      var item = {
        id: r.app + ":" + rid,
        title: (r.title || "") + (r.text ? " · " + r.text : ""),
        level: level,
        source: names[r.app] || r.app,
        due: r.due || res.today || undefined,
        why: why,
        app: r.app,
        action: { label: tr.open || "Open", kind: "app", app: r.app, target: r.target === undefined ? null : r.target }
      };
      if (late) item.late = late;
      if (has(APP_AREA, r.app)) item.area = APP_AREA[r.app];
      var s = norm(item, { id: "oros", name: "orOS" }, true);
      if (s) out.push(s);
    }
    (g.overdue || []).forEach(function (r) {
      var n = r.due && res.today ? Math.max(1, Math.round((Date.parse(res.today + "T00:00:00Z") - Date.parse(r.due + "T00:00:00Z")) / 86400000)) : 1;
      one(r, "now", n === 1 ? T("late1", 1) : T("lateN", n), n);
    });
    (g.today || []).forEach(function (r) { one(r, "now", T("today", 0)); });
    (g.soon || []).forEach(function (d) {
      (d && d.rows || []).forEach(function (r) { one(r, "soon", T("soon", 0)); });
    });
    return cleanList(out, { id: "oros", name: "orOS" }, true);
  }

  // ---------- State (snooze, «ξέρω», mutes, privacy) ----------
  function normState(raw) {
    var o = isObj(raw) ? raw : {};
    var st = { v: 1, s: {}, mute: {}, areas: {}, hide: o.hide ? 1 : 0, folder: "" };
    if (isObj(o.s)) Object.keys(o.s).slice(0, 2000).forEach(function (k) {
      var e = o.s[k];
      if (typeof k !== "string" || k.length > 200 || !isObj(e)) return;
      var x = {};
      if (typeof e.u === "string" && YMD_RE.test(e.u)) x.u = e.u;
      if (typeof e.g === "string" && e.g.length <= 600) x.g = e.g;
      if (typeof e.d === "string" && YMD_RE.test(e.d)) x.d = e.d;
      if (x.u || x.g) st.s[k] = x;
    });
    if (isObj(o.mute)) Object.keys(o.mute).slice(0, 300).forEach(function (k) { if (k.length <= 80 && o.mute[k]) st.mute[k] = 1; });
    if (isObj(o.areas)) AREAS.forEach(function (a) { if (has(o.areas, a)) st.areas[a] = o.areas[a] ? 1 : 0; });
    if (typeof o.folder === "string") st.folder = normFolder(o.folder);
    var useen = {};
    st.urls = (Array.isArray(o.urls) ? o.urls : []).map(function (x) {
      var u = isObj(x) ? normFeedUrl(x.u) : "";
      if (!u || useen[u]) return null;
      useen[u] = 1;
      return { u: u, e: URL_EVERY.indexOf(x.e) >= 0 ? x.e : 15 };
    }).filter(Boolean).slice(0, URLS_MAX);
    return st;
  }
  function areaOn(st, a) {
    if (!a) return true;
    if (has(st.areas, a)) return !!st.areas[a];
    return !AREAS_OFF[a];
  }
  // Monday after today (a Monday → the next one).
  function nextMonday(today) {
    var t = Date.parse(today + "T12:00:00Z"), d = new Date(t).getUTCDay();
    var add = ((8 - d) % 7) || 7;
    return new Date(t + add * 86400000).toISOString().slice(0, 10);
  }
  function addDay(today, n) { return new Date(Date.parse(today + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10); }
  // how: "tomorrow" | "monday" | "change" («ξέρω»: until it changes).
  function snooze(st, s, how, today) {
    var n = normState(st);
    var e = { d: today };
    if (how === "tomorrow") e.u = addDay(today, 1);
    else if (how === "monday") e.u = nextMonday(today);
    else e.g = sig(s);
    n.s[s.key] = e;
    return n;
  }
  function unsnooze(st, key) { var n = normState(st); delete n.s[key]; return n; }
  function mute(st, source, on) {
    var n = normState(st), k = plain(source, 80);
    if (!k) return n;
    if (on) n.mute[k] = 1; else delete n.mute[k];
    return n;
  }
  function setArea(st, a, on) {
    var n = normState(st);
    if (AREAS.indexOf(a) >= 0) n.areas[a] = on ? 1 : 0;
    return n;
  }
  function setHide(st, on) { var n = normState(st); n.hide = on ? 1 : 0; return n; }
  // A Files folder: "Claude/X/attention" (no "..", no leading /internal).
  function normFolder(p) {
    if (typeof p !== "string") return "";
    var s = p.replace(CTRL_RE, "").trim().replace(/\\/g, "/").replace(/^\/+/, "").replace(/^internal\//, "").replace(/\/+$/, "");
    if (!s || s.length > 300 || s.split("/").some(function (x) { return !x || x === "." || x === ".."; })) return "";
    return s;
  }
  function setFolder(st, p) { var n = normState(st); n.folder = normFolder(p); return n; }
  // Feeds from a web address: add (or change how often), remove.
  function setUrl(st, u, every) {
    var n = normState(st), v = normFeedUrl(u);
    if (!v) return n;
    var e = URL_EVERY.indexOf(every) >= 0 ? every : 15, found = false;
    n.urls.forEach(function (x) { if (x.u === v) { x.e = e; found = true; } });
    if (!found && n.urls.length < URLS_MAX) n.urls.push({ u: v, e: e });
    return n;
  }
  function dropUrl(st, u) { var n = normState(st); n.urls = n.urls.filter(function (x) { return x.u !== u; }); return n; }
  // Forget snoozes that ended, and any older than STATE_DAYS.
  function prune(st, today) {
    var n = normState(st), lim = addDay(today, -STATE_DAYS);
    Object.keys(n.s).forEach(function (k) {
      var e = n.s[k];
      if ((e.u && e.u <= today) || (e.d && e.d < lim)) delete n.s[k];
    });
    return n;
  }

  // lists → { now: [open], folded: [more now], rest: [soon, deadline,
  // fyi], hidden: n snoozed or muted, off: n in closed areas }.
  function rank(lists, st, today) {
    st = normState(st);
    var all = [], seen = {}, hidden = 0, off = 0;
    (Array.isArray(lists) ? lists : []).forEach(function (l) {
      (Array.isArray(l) ? l : []).forEach(function (s) {
        if (!s || !s.key || seen[s.key]) return;
        seen[s.key] = 1;
        if (!areaOn(st, s.area)) { off++; return; }
        if (st.mute[s.source] || st.mute["p:" + s.producer]) { hidden++; return; }
        var e = st.s[s.key];
        if (e && ((e.u && e.u > today) || (e.g && e.g === sig(s)))) { hidden++; return; }
        all.push(s);
      });
    });
    all.sort(byUrgency);
    // «Ξεχασμένα» (Π19, W4b): orOS's own rows late FORGOT_DAYS or more
    // leave «ΤΩΡΑ» for a folded list of their own.
    var forgotten = all.filter(function (s) { return s.level === "now" && s.late >= FORGOT_DAYS; });
    var now = all.filter(function (s) { return s.level === "now" && !(s.late >= FORGOT_DAYS); });
    return {
      now: now.slice(0, NOW_MAX), folded: now.slice(NOW_MAX), forgotten: forgotten,
      rest: all.filter(function (s) { return s.level !== "now"; }),
      hidden: hidden, off: off, total: all.length
    };
  }

  var api = {
    VERSION: VERSION, LEVELS: LEVELS, AREAS: AREAS, AREAS_OFF: AREAS_OFF, APP_AREA: APP_AREA,
    NOW_MAX: NOW_MAX, FORGOT_DAYS: FORGOT_DAYS, MAX_ITEMS: MAX_ITEMS, LEN: LEN, FEED_MAX_BYTES: FEED_MAX_BYTES,
    STALE_FILE_S: STALE_FILE_S, STALE_URL_S: STALE_URL_S,
    plain: plain, normDue: normDue, dueDay: dueDay, normAmount: normAmount, normUrl: normUrl,
    norm: norm, sig: sig, cleanList: cleanList, parseFeed: parseFeed, stale: stale, fromRows: fromRows,
    normState: normState, areaOn: areaOn, snooze: snooze, unsnooze: unsnooze, mute: mute,
    setArea: setArea, setHide: setHide, normFolder: normFolder, setFolder: setFolder, prune: prune,
    nextMonday: nextMonday, rank: rank,
    TEMPLATES: TEMPLATES, WG_MAX: WG_MAX, normWidgets: normWidgets, siteProducer: siteProducer,
    extId: extId, parseExtId: parseExtId, signalOut: signalOut,
    URL_EVERY: URL_EVERY, URLS_MAX: URLS_MAX, normFeedUrl: normFeedUrl, urlDue: urlDue, setUrl: setUrl, dropUrl: dropUrl
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root && root.document) root.OrosSignal = api;
})(typeof window !== "undefined" ? window : this);
