// ============================================================
// orOS Settings › System › System health (settings/health.js, Σ13)
// Wave C of the 2026-12 improvement study (Chris approved 2026-12-26):
// one card at the top of System that says how this orOS is doing, in
// place of five pages to look through: the version and offline copy,
// the space every app shares (localStorage) and the device's storage,
// sync (state, last good round, apps that wait, last backup copy), the
// disk's upload queue, the Gate link, memory, errors noticed, and the
// network. Each line has a level (ok / warn / bad / off) and, where
// something can be done, a link to the page that does it. "Prepare a
// report" opens the existing Report a problem card below.
// Loaded by settings/settings.js only when System first opens
// (Settings size budget). Read only: it reads the shell's public
// modules (orosMonitor, orosGate, orosDiag) and only the LENGTHS of
// localStorage keys and values, never a value's content; it writes
// nothing. Text through textContent only.
// rows(info, now, lang) is pure (node tests: tests/settings-health.test.js).
// ============================================================
(function (root) {
  "use strict";

  var STR = {
    en: {
      "hl.hint": "How orOS is doing on this device, in one place. A yellow or red line says what to look at; the arrow opens the page that fixes it.",
      "hl.version": "orOS {v}",
      "hl.sw.ok": "kept for use without internet",
      "hl.sw.no": "not kept for use without internet yet (open orOS once more with internet)",
      "hl.room": "Space the apps share: {p}% of about 5 MB",
      "hl.room.high": "Space the apps share: {p}% of about 5 MB. Over 80% an app can stop saving: see the space per app.",
      "hl.disk": "Device storage for orOS: {used} of {quota}",
      "hl.disk.kept": "the browser keeps it for good",
      "hl.disk.loose": "the browser may clear it when the device runs low on space",
      "hl.sync.off": "Sync is off: the data lives only on this device",
      "hl.sync.locked": "Sync is connected but locked: enter the passphrase",
      "hl.sync.ok": "Sync: up to date, last round {ago}",
      "hl.sync.okNever": "Sync: up to date",
      "hl.sync.busy": "Sync: changes wait to go up, last round {ago}",
      "hl.sync.err": "Sync: the last round failed, last good round {ago}",
      "hl.sync.held": "Sync holds {n} app(s) for you to look at: {list}",
      "hl.sync.merge": "Sync: {n} app(s) wait to merge until they open",
      "hl.backup": "Last backup copy in the cloud: {ago}",
      "hl.backup.old": "Last backup copy in the cloud: {ago}. Make one in Sync.",
      "hl.backup.never": "No backup copy in the cloud yet. Make one in Sync.",
      "hl.files.ok": "orOS disk: nothing waits to upload",
      "hl.files.queue": "orOS disk: {n} file(s) wait to upload",
      "hl.files.err": "orOS disk: an upload failed ({e})",
      "hl.gate.off": "orOS Gate (Claude): off",
      "hl.gate.on": "orOS Gate (Claude): connected",
      "hl.gate.down": "orOS Gate (Claude): not connected since {ago}",
      "hl.gate.wait": "orOS Gate (Claude): connecting",
      "hl.mem": "Memory in use: {used} of {limit} ({p}%)",
      "hl.mem.high": "Memory in use: {used} of {limit} ({p}%). Close apps you do not use; orOS reloads itself when idle if it stays high.",
      "hl.err.none": "No errors noticed in the last 24 hours",
      "hl.err.some": "{n} error(s) noticed in the last 24 hours: a report helps whoever looks into it",
      "hl.net.on": "Internet: connected",
      "hl.net.off": "Internet: none now (orOS works on; sync goes on when it is back)",
      "hl.report": "Prepare a report",
      "hl.again": "Check again",
      "hl.now": "just now", "hl.min": "{n} min ago", "hl.hour": "{n} h ago", "hl.day": "{n} days ago", "hl.never": "never",
      "hl.ok": "OK", "hl.warn": "Look at it", "hl.bad": "Needs you", "hl.off": "Off",
      "hl.loading": "Checking…"
    },
    el: {
      "hl.hint": "Πώς πάει το orOS σε αυτή τη συσκευή, σε ένα σημείο. Μια κίτρινη ή κόκκινη γραμμή λέει τι να κοιτάξεις· το βέλος ανοίγει τη σελίδα που το διορθώνει.",
      "hl.version": "orOS {v}",
      "hl.sw.ok": "φυλαγμένο για χρήση χωρίς internet",
      "hl.sw.no": "δεν έχει φυλαχτεί ακόμη για χρήση χωρίς internet (άνοιξε το orOS άλλη μία φορά με internet)",
      "hl.room": "Χώρος που μοιράζονται οι εφαρμογές: {p}% από περίπου 5 MB",
      "hl.room.high": "Χώρος που μοιράζονται οι εφαρμογές: {p}% από περίπου 5 MB. Πάνω από 80% μια εφαρμογή μπορεί να σταματήσει να αποθηκεύει: δες τον χώρο ανά εφαρμογή.",
      "hl.disk": "Αποθηκευτικός χώρος συσκευής για το orOS: {used} από {quota}",
      "hl.disk.kept": "ο browser τον κρατά μόνιμα",
      "hl.disk.loose": "ο browser μπορεί να τον καθαρίσει όταν η συσκευή μείνει χωρίς χώρο",
      "hl.sync.off": "Ο συγχρονισμός είναι κλειστός: τα δεδομένα είναι μόνο σε αυτή τη συσκευή",
      "hl.sync.locked": "Ο συγχρονισμός είναι συνδεδεμένος αλλά κλειδωμένος: γράψε τη φράση πρόσβασης",
      "hl.sync.ok": "Συγχρονισμός: ενημερωμένος, τελευταίος γύρος {ago}",
      "hl.sync.okNever": "Συγχρονισμός: ενημερωμένος",
      "hl.sync.busy": "Συγχρονισμός: αλλαγές περιμένουν να ανέβουν, τελευταίος γύρος {ago}",
      "hl.sync.err": "Συγχρονισμός: ο τελευταίος γύρος απέτυχε, τελευταίος επιτυχημένος {ago}",
      "hl.sync.held": "Ο συγχρονισμός κρατά {n} εφαρμογή(ές) για να τις δεις: {list}",
      "hl.sync.merge": "Συγχρονισμός: {n} εφαρμογή(ές) περιμένουν να ανοίξουν για να ενωθούν",
      "hl.backup": "Τελευταίο αντίγραφο ασφαλείας στο cloud: {ago}",
      "hl.backup.old": "Τελευταίο αντίγραφο ασφαλείας στο cloud: {ago}. Φτιάξε ένα στον Συγχρονισμό.",
      "hl.backup.never": "Δεν υπάρχει ακόμη αντίγραφο ασφαλείας στο cloud. Φτιάξε ένα στον Συγχρονισμό.",
      "hl.files.ok": "Δίσκος orOS: τίποτα δεν περιμένει να ανέβει",
      "hl.files.queue": "Δίσκος orOS: {n} αρχείο(α) περιμένουν να ανέβουν",
      "hl.files.err": "Δίσκος orOS: ένα ανέβασμα απέτυχε ({e})",
      "hl.gate.off": "orOS Gate (Claude): κλειστό",
      "hl.gate.on": "orOS Gate (Claude): συνδεδεμένο",
      "hl.gate.down": "orOS Gate (Claude): χωρίς σύνδεση από {ago}",
      "hl.gate.wait": "orOS Gate (Claude): συνδέεται",
      "hl.mem": "Μνήμη σε χρήση: {used} από {limit} ({p}%)",
      "hl.mem.high": "Μνήμη σε χρήση: {used} από {limit} ({p}%). Κλείσε εφαρμογές που δεν χρησιμοποιείς· αν μείνει ψηλά, το orOS ξαναφορτώνει μόνο του όταν δεν το χρησιμοποιείς.",
      "hl.err.none": "Κανένα σφάλμα τις τελευταίες 24 ώρες",
      "hl.err.some": "{n} σφάλμα(τα) τις τελευταίες 24 ώρες: μια αναφορά βοηθά όποιον το κοιτάξει",
      "hl.net.on": "Internet: συνδεδεμένο",
      "hl.net.off": "Internet: όχι τώρα (το orOS δουλεύει κανονικά· ο συγχρονισμός συνεχίζει όταν επιστρέψει)",
      "hl.report": "Ετοίμασε αναφορά",
      "hl.again": "Έλεγξε ξανά",
      "hl.now": "μόλις τώρα", "hl.min": "πριν από {n} λεπτά", "hl.hour": "πριν από {n} ώρες", "hl.day": "πριν από {n} ημέρες", "hl.never": "ποτέ",
      "hl.ok": "Εντάξει", "hl.warn": "Ρίξε μια ματιά", "hl.bad": "Σε χρειάζεται", "hl.off": "Κλειστό",
      "hl.loading": "Έλεγχος…"
    }
  };

  var ROOM_LIMIT = 5242880;          // as shell.js SY-ROOM: 10 MiB of UTF-16
  var BACKUP_OLD = 14 * 86400000;    // a backup copy older than two weeks
  var GATE_DOWN = 10 * 60000;        // a Gate down this long is worth a look
  var DAY = 86400000;

  function fmt(s, vars) {
    return String(s).replace(/\{(\w+)\}/g, function (m, k) { return vars && vars[k] != null ? String(vars[k]) : m; });
  }
  function tr(lang, key, vars) {
    var L = STR[lang === "el" ? "el" : "en"];
    return fmt(L[key] != null ? L[key] : STR.en[key] != null ? STR.en[key] : key, vars);
  }
  function bytes(n) {
    if (!(n >= 0)) return "?";
    var u = ["B", "KB", "MB", "GB", "TB"], i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i === 0 || n >= 10 ? Math.round(n) : Math.round(n * 10) / 10) + " " + u[i];
  }
  function ago(lang, at, now) {
    if (!(at > 0)) return tr(lang, "hl.never");
    var d = Math.max(0, now - at);
    if (d < 60000) return tr(lang, "hl.now");
    if (d < 3600000) return tr(lang, "hl.min", { n: Math.floor(d / 60000) });
    if (d < DAY) return tr(lang, "hl.hour", { n: Math.floor(d / 3600000) });
    return tr(lang, "hl.day", { n: Math.floor(d / DAY) });
  }
  function pct(a, b) { return b > 0 ? Math.min(100, Math.round(a / b * 1000) / 10) : 0; }

  // info: what gather() found; every field may be missing.
  //   version, sw (bool), room (chars used), disk { usage, quota, persisted },
  //   sync { connected, unlocked, dirty, deferred, held: [labels], err, okAt, backupAt, files { queued, busy, lastError } },
  //   gate { on, conn, down }, heap { used, limit }, errors: [{ t }], online
  // → [{ id, level: "ok"|"warn"|"bad"|"off", text, go: section id | null }]
  function rows(info, now, lang) {
    info = info || {};
    now = typeof now === "number" ? now : Date.now();
    var out = [];
    function add(id, level, key, vars, go) { out.push({ id: id, level: level, text: tr(lang, key, vars), go: go || null }); }

    add("version", info.sw === false ? "warn" : "ok", "hl.version", { v: info.version || "?" }, null);
    if (typeof info.sw === "boolean") out[0].text += " · " + tr(lang, info.sw ? "hl.sw.ok" : "hl.sw.no");

    if (typeof info.room === "number") {
      var rp = pct(info.room, ROOM_LIMIT);
      add("room", rp >= 95 ? "bad" : rp >= 80 ? "warn" : "ok", rp >= 80 ? "hl.room.high" : "hl.room", { p: Math.floor(rp) }, "device");
    }
    var dk = info.disk;
    if (dk && dk.quota > 0) {
      var dp = pct(dk.usage || 0, dk.quota);
      add("disk", dp >= 95 ? "bad" : dp >= 80 ? "warn" : "ok", "hl.disk", { used: bytes(dk.usage || 0), quota: bytes(dk.quota) }, "device");
      if (typeof dk.persisted === "boolean") out[out.length - 1].text += " · " + tr(lang, dk.persisted ? "hl.disk.kept" : "hl.disk.loose");
    }

    var s = info.sync;
    if (s) {
      if (!s.connected) add("sync", "off", "hl.sync.off", null, "sync");
      else if (s.unlocked === false) add("sync", "bad", "hl.sync.locked", null, "sync");
      else {
        var f = s.files || null;
        if (s.err) add("sync", "bad", "hl.sync.err", { ago: ago(lang, s.okAt, now) }, "sync");
        else if (s.dirty) add("sync", "ok", "hl.sync.busy", { ago: ago(lang, s.okAt, now) }, "sync");
        else if (s.okAt > 0) add("sync", "ok", "hl.sync.ok", { ago: ago(lang, s.okAt, now) }, "sync");
        else add("sync", "ok", "hl.sync.okNever", null, "sync");
        var held = Array.isArray(s.held) ? s.held : [];
        if (held.length) add("held", "bad", "hl.sync.held", { n: held.length, list: held.slice(0, 5).join(", ") + (held.length > 5 ? "…" : "") }, "sync");
        if (s.deferred > 0) add("merge", "ok", "hl.sync.merge", { n: s.deferred }, null);
        if (!(s.backupAt > 0)) add("backup", "warn", "hl.backup.never", null, "sync");
        else if (now - s.backupAt > BACKUP_OLD) add("backup", "warn", "hl.backup.old", { ago: ago(lang, s.backupAt, now) }, "sync");
        else add("backup", "ok", "hl.backup", { ago: ago(lang, s.backupAt, now) }, "sync");
        if (f) {
          if (f.lastError) add("files", "warn", "hl.files.err", { e: String(f.lastError).slice(0, 80) }, "files");
          else if (f.queued > 0) add("files", "ok", "hl.files.queue", { n: f.queued }, "files");
          else add("files", "ok", "hl.files.ok", null, "files");
        }
      }
    }

    var g = info.gate;
    if (g) {
      if (!g.on) add("gate", "off", "hl.gate.off", null, "services");
      else if (g.conn === "on") add("gate", "ok", "hl.gate.on", null, "services");
      else if (g.down > 0 && now - g.down > GATE_DOWN) add("gate", "warn", "hl.gate.down", { ago: ago(lang, g.down, now) }, "services");
      else add("gate", "ok", "hl.gate.wait", null, "services");
    }

    var h = info.heap;
    if (h && h.used > 0 && h.limit > 0) {
      var hp = pct(h.used, h.limit);
      add("memory", hp >= 80 ? "bad" : hp >= 60 ? "warn" : "ok", hp >= 60 ? "hl.mem.high" : "hl.mem",
        { used: bytes(h.used), limit: bytes(h.limit), p: Math.round(hp) }, null);
    }

    if (Array.isArray(info.errors)) {
      var n = 0;
      info.errors.forEach(function (e) {
        var at = e && e.t ? Date.parse(e.t) : NaN;
        if (at > 0 && now - at <= DAY) n += (e.n > 1 ? e.n : 1);
      });
      add("errors", n ? "warn" : "ok", n ? "hl.err.some" : "hl.err.none", { n: n }, null);
    }

    if (typeof info.online === "boolean") add("net", info.online ? "ok" : "warn", info.online ? "hl.net.on" : "hl.net.off", null, null);
    return out;
  }
  // The worst level of the rows ("ok" when there is none).
  function worst(list) {
    var rank = { off: 0, ok: 1, warn: 2, bad: 3 }, w = "ok";
    (list || []).forEach(function (r) { if (rank[r.level] > rank[w]) w = r.level; });
    return w;
  }

  // ---- the page (browser only) ----
  function roomUsed(ls) {
    var n = 0;
    for (var i = 0; i < ls.length; i++) {
      var k = ls.key(i);
      if (k === null) continue;
      var v = ls.getItem(k);
      n += k.length + (v ? v.length : 0);
    }
    return n;
  }
  function safe(fn) { try { fn(); } catch (e) {} }

  // ctx.parent: the shell window; ctx.s: the Settings snapshot.
  function gather(ctx) {
    var p = ctx.parent || null, s = ctx.s || {}, N = navigator, info = {};
    info.version = s.version || "";
    safe(function () { info.sw = !!(N.serviceWorker && N.serviceWorker.controller); });
    safe(function () {
      var r = p && p.__orosRoom;
      info.room = r && typeof r.used === "number" ? r.used : roomUsed(window.localStorage);
    });
    safe(function () {
      var M = p && p.orosMonitor;
      if (M && typeof M.syncInfo === "function") {
        var si = M.syncInfo();
        info.sync = { connected: !!si.connected, dirty: !!si.dirty, deferred: si.deferred || 0, err: !!si.err,
                      okAt: si.okAt || 0, backupAt: si.backupAt || 0, files: si.files || null,
                      unlocked: s.sync ? s.sync.unlocked !== false : true,
                      held: (s.sync && Array.isArray(s.sync.held) ? s.sync.held : []).map(function (x) { return String(x.label || x.name || ""); }) };
      }
    });
    safe(function () {
      var G = p && p.orosGate;
      if (G && typeof G.alive === "function") { var a = G.alive(); info.gate = { on: !!a.on, conn: a.conn, down: a.down || 0 }; }
    });
    safe(function () {
      var pm = p && p.performance && p.performance.memory;
      if (pm && pm.usedJSHeapSize > 0) info.heap = { used: pm.usedJSHeapSize, limit: pm.jsHeapSizeLimit || 0 };
    });
    safe(function () { if (p && p.orosDiag) info.errors = p.orosDiag.list(); });
    safe(function () { info.online = N.onLine !== false; });
    var waits = [];
    safe(function () {
      if (N.storage && typeof N.storage.estimate === "function") {
        waits.push(N.storage.estimate().then(function (e) {
          info.disk = info.disk || {};
          info.disk.usage = +e.usage || 0; info.disk.quota = +e.quota || 0;
        }, function () {}));
      }
      if (N.storage && typeof N.storage.persisted === "function") {
        waits.push(N.storage.persisted().then(function (v) { info.disk = info.disk || {}; info.disk.persisted = !!v; }, function () {}));
      }
    });
    return Promise.all(waits).then(function () { return info; });
  }

  var cache = null, busy = null;
  function draw(host, ctx) {
    var t = ctx.t, el = ctx.el;
    var c = ctx.card(t("hl.title"));
    c.id = "part-health";
    c.setAttribute("data-k", "health");
    c.appendChild(el("p", "hint", t("hl.hint")));
    if (!cache || Date.now() - cache.at > 30000) {
      if (!busy) {
        busy = gather(ctx).then(function (info) {
          cache = { at: Date.now(), info: info }; busy = null;
          if (host.isConnected) ctx.render();
        }, function () { busy = null; });
      }
      if (!cache) {
        c.appendChild(el("p", "hint", t("hl.loading")));
        host.appendChild(c);
        return;
      }
    }
    var list = rows(cache.info, Date.now(), ctx.LANG);
    var ul = el("ul", "hl-list");
    list.forEach(function (r) {
      var li = el("li", "hl-row hl-" + r.level);
      li.setAttribute("data-k", "health:" + r.id);
      var dot = el("span", "hl-dot");
      dot.setAttribute("role", "img");
      dot.setAttribute("aria-label", t("hl." + r.level));
      dot.title = t("hl." + r.level);
      li.appendChild(dot);
      if (r.go) {
        var b = ctx.linkRow(r.text, "health-go:" + r.id, function () { ctx.go(r.go, true); });
        b.classList.add("hl-link");
        li.appendChild(b);
      } else li.appendChild(el("span", "hl-text", r.text));
      ul.appendChild(li);
    });
    c.appendChild(ul);
    c.appendChild(ctx.actions(
      ctx.button(t("hl.report"), "health-report", function () { ctx.report(); }, worst(list) === "ok" || worst(list) === "off" ? "" : "primary"),
      ctx.button(t("hl.again"), "health-again", function () { cache = null; ctx.render(); })
    ));
    host.appendChild(c);
  }

  var api = { draw: draw, rows: rows, worst: worst, STRINGS: STR, ROOM_LIMIT: ROOM_LIMIT };
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root && root.document) {
    var C0 = root.SettingsCore;
    if (C0 && C0.STRINGS) {
      ["en", "el"].forEach(function (l) {
        Object.keys(STR[l]).forEach(function (k) { if (!(k in C0.STRINGS[l])) C0.STRINGS[l][k] = STR[l][k]; });
      });
    }
    root.SettingsHealth = api;
  }
})(typeof window !== "undefined" ? window : null);
