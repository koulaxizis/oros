// ============================================================
// orOS Pad — Git (GIT-1, ΑΥΤ-6 wave 3), in the side panel.
// Loaded by pad/app.js the first time Git… opens, with pad/gitfs.js and
// isomorphic-git 1.45.16 (MIT, vendor/isomorphic-git, unchanged).
// - A repository is a folder of the orOS disk (its files stay ordinary
//   orOS files); its history lives on THIS device only (pad/gitfs.js,
//   IndexedDB "oros-pad-git"), never in the synced disk.
// - Commit, history, branches, see the last committed version of a file.
// - Clone, pull and push go to the person's own Git host with their own
//   account. Browsers cannot talk to most Git hosts directly (no CORS),
//   so this needs a proxy: the person's own (Settings here); orOS
//   Portable/USB can give one later. Nothing goes through the orOS relay.
//   A token is asked when the host asks for it and kept in memory for
//   this panel only, never stored.
// Names, messages and paths from a repository are shown with
// textContent only.
// ============================================================
(function (root) {
  "use strict";

  var KEY = "oros-pad-git";      // device-local: author, proxy, the repositories of this device

  var STR = {
    en: {
      "git.title": "Git",
      "git.noDisk": "Git works on folders of the orOS disk: open Pad inside orOS.",
      "git.intro": "A repository is a folder of your orOS disk. Its history stays on this device; the files sync as always.",
      "git.repos": "Repositories on this device",
      "git.none": "None yet.",
      "git.init": "Make a folder a repository…",
      "git.clone": "Clone…",
      "git.pick": "Choose a folder",
      "git.here": "Choose this folder",
      "git.up": "Up",
      "git.empty": "No folders here.",
      "git.url": "Address of the repository (https://…)",
      "git.folderName": "Folder name (in Git on the orOS disk)",
      "git.badUrl": "Type an https:// address.",
      "git.exists": "That folder already exists.",
      "git.branch": "Branch",
      "git.newBranch": "New branch…",
      "git.branchName": "Name of the new branch",
      "git.badBranch": "Use letters, digits, - _ / . only.",
      "git.changes": "Changes",
      "git.clean": "Nothing changed since the last commit.",
      "git.msg": "What changed (commit message)",
      "git.commit": "Commit",
      "git.noMsg": "Write what changed first.",
      "git.noPick": "Tick at least one file.",
      "git.committed": "Committed {sha}.",
      "git.history": "History",
      "git.noHistory": "No commits yet.",
      "git.open": "Open",
      "git.headVer": "Last committed version",
      "git.pull": "Pull",
      "git.push": "Push",
      "git.pulled": "Up to date.",
      "git.pushed": "Pushed.",
      "git.noRemote": "No address to pull from or push to. Add one in Settings.",
      "git.needProxy": "Browsers cannot reach most Git hosts by themselves: add your own CORS proxy in Settings.",
      "git.settings": "Settings",
      "git.name": "Your name (for commits)",
      "git.email": "Your email (for commits)",
      "git.remote": "Address of the remote repository",
      "git.proxy": "CORS proxy (your own, https://…)",
      "git.proxyNote": "Clone, pull and push go through it to your Git host. orOS's relay is never used. Leave it empty to work only on this device.",
      "git.save": "Save",
      "git.saved": "Saved.",
      "git.noName": "Set your name and email in Settings first.",
      "git.user": "User name",
      "git.token": "Password or access token",
      "git.signIn": "Sign in to {host}",
      "git.tokenNote": "Kept only while this panel is open. A token with the least rights it needs is safest.",
      "git.forget": "Forget the history on this device",
      "git.forgetQ": "Forget this repository's history on this device? The files in the folder stay as they are.",
      "git.forgot": "Forgotten. The files stay.",
      "git.back": "All repositories",
      "git.busy": "Working…",
      "git.fail": "It did not work: {why}",
      "git.w.new": "new", "git.w.added": "added", "git.w.deleted": "deleted", "git.w.changed": "changed",
      "git.w.staged": "changed", "git.w.unstaged": "changed", "git.w.gone": "deleted",
      "git.newTab": "{file} (last commit)"
    },
    el: {
      "git.title": "Git",
      "git.noDisk": "Το Git δουλεύει σε φακέλους του δίσκου του orOS: άνοιξε το Pad μέσα στο orOS.",
      "git.intro": "Αποθετήριο είναι ένας φάκελος του δίσκου σου στο orOS. Το ιστορικό του μένει σε αυτή τη συσκευή· τα αρχεία συγχρονίζονται όπως πάντα.",
      "git.repos": "Αποθετήρια σε αυτή τη συσκευή",
      "git.none": "Κανένα ακόμα.",
      "git.init": "Κάνε έναν φάκελο αποθετήριο…",
      "git.clone": "Κλωνοποίηση…",
      "git.pick": "Διάλεξε φάκελο",
      "git.here": "Αυτός ο φάκελος",
      "git.up": "Πάνω",
      "git.empty": "Δεν υπάρχουν φάκελοι εδώ.",
      "git.url": "Διεύθυνση του αποθετηρίου (https://…)",
      "git.folderName": "Όνομα φακέλου (στο Git του δίσκου του orOS)",
      "git.badUrl": "Γράψε μια διεύθυνση https://.",
      "git.exists": "Αυτός ο φάκελος υπάρχει ήδη.",
      "git.branch": "Κλάδος",
      "git.newBranch": "Νέος κλάδος…",
      "git.branchName": "Όνομα του νέου κλάδου",
      "git.badBranch": "Μόνο γράμματα, ψηφία και - _ / .",
      "git.changes": "Αλλαγές",
      "git.clean": "Τίποτα δεν άλλαξε από την τελευταία υποβολή.",
      "git.msg": "Τι άλλαξε (μήνυμα υποβολής)",
      "git.commit": "Υποβολή",
      "git.noMsg": "Γράψε πρώτα τι άλλαξε.",
      "git.noPick": "Τσέκαρε τουλάχιστον ένα αρχείο.",
      "git.committed": "Υποβλήθηκε {sha}.",
      "git.history": "Ιστορικό",
      "git.noHistory": "Καμία υποβολή ακόμα.",
      "git.open": "Άνοιγμα",
      "git.headVer": "Τελευταία υποβληθείσα μορφή",
      "git.pull": "Λήψη",
      "git.push": "Αποστολή",
      "git.pulled": "Ενημερωμένο.",
      "git.pushed": "Στάλθηκε.",
      "git.noRemote": "Δεν υπάρχει διεύθυνση για λήψη ή αποστολή. Πρόσθεσε μία στις Ρυθμίσεις.",
      "git.needProxy": "Οι browsers δεν φτάνουν μόνοι τους στους περισσότερους διακομιστές Git: πρόσθεσε δικό σου CORS proxy στις Ρυθμίσεις.",
      "git.settings": "Ρυθμίσεις",
      "git.name": "Το όνομά σου (για τις υποβολές)",
      "git.email": "Το email σου (για τις υποβολές)",
      "git.remote": "Διεύθυνση του απομακρυσμένου αποθετηρίου",
      "git.proxy": "CORS proxy (δικό σου, https://…)",
      "git.proxyNote": "Η κλωνοποίηση, η λήψη και η αποστολή περνούν από αυτό προς τον διακομιστή Git σου. Το relay του orOS δεν χρησιμοποιείται ποτέ. Άφησέ το κενό για δουλειά μόνο σε αυτή τη συσκευή.",
      "git.save": "Αποθήκευση",
      "git.saved": "Αποθηκεύτηκε.",
      "git.noName": "Βάλε πρώτα όνομα και email στις Ρυθμίσεις.",
      "git.user": "Όνομα χρήστη",
      "git.token": "Κωδικός ή token πρόσβασης",
      "git.signIn": "Σύνδεση στο {host}",
      "git.tokenNote": "Κρατιέται μόνο όσο είναι ανοιχτό αυτό το πλαίσιο. Ασφαλέστερο είναι ένα token με τα λιγότερα δικαιώματα που χρειάζεται.",
      "git.forget": "Ξέχνα το ιστορικό σε αυτή τη συσκευή",
      "git.forgetQ": "Να ξεχαστεί το ιστορικό αυτού του αποθετηρίου σε αυτή τη συσκευή; Τα αρχεία του φακέλου μένουν όπως είναι.",
      "git.forgot": "Ξεχάστηκε. Τα αρχεία μένουν.",
      "git.back": "Όλα τα αποθετήρια",
      "git.busy": "Γίνεται…",
      "git.fail": "Δεν έγινε: {why}",
      "git.w.new": "νέο", "git.w.added": "προστέθηκε", "git.w.deleted": "διαγράφηκε", "git.w.changed": "άλλαξε",
      "git.w.staged": "άλλαξε", "git.w.unstaged": "άλλαξε", "git.w.gone": "διαγράφηκε",
      "git.newTab": "{file} (τελευταία υποβολή)"
    }
  };

  // ---------- Pure helpers (tested in Node) ----------
  function loadPrefs(raw) {
    var p = {};
    try { p = JSON.parse(raw || "null") || {}; } catch (e) { p = {}; }
    var out = { name: str(p.name, 120), email: str(p.email, 200), proxy: okHttps(p.proxy) ? p.proxy : "", repos: [] };
    (Array.isArray(p.repos) ? p.repos : []).forEach(function (r) {
      if (r && typeof r.dir === "string" && /^\/internal\/./.test(r.dir) && r.dir.indexOf("..") < 0 && out.repos.length < 200) {
        out.repos.push({ dir: r.dir, url: okHttps(r.url) ? r.url : "" });
      }
    });
    return out;
  }
  function str(v, n) { return typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, "").slice(0, n) : ""; }
  function okHttps(u) {
    if (typeof u !== "string" || u.length > 2000) return false;
    try { var x = new URL(u); return x.protocol === "https:" && !x.username && !x.password; } catch (e) { return false; }
  }
  function okBranch(b) { return typeof b === "string" && /^(?!\/|.*\/$|.*\.\.|.*\/\.|.*\.lock$|\.)[A-Za-z0-9._\-/]{1,100}$/.test(b); }
  function safeFolder(name) {
    var n = String(name || "").replace(/[\u0000-\u001f\\/:*?"<>|]+/g, "-").replace(/^[.\s-]+|[.\s]+$/g, "").slice(0, 80);
    return n;
  }
  function nameFromUrl(u) {
    try { var p = new URL(u).pathname.replace(/\/+$/, "").replace(/\.git$/i, ""); return safeFolder(p.slice(p.lastIndexOf("/") + 1)); }
    catch (e) { return ""; }
  }
  function hostOf(u) { try { return new URL(u).host; } catch (e) { return ""; } }

  var PURE = { loadPrefs: loadPrefs, okHttps: okHttps, okBranch: okBranch, safeFolder: safeFolder, nameFromUrl: nameFromUrl };
  if (typeof module === "object" && module.exports) { module.exports = PURE; return; }

  // ---------- The fetch-based HTTP client isomorphic-git asks for ----------
  function collect(body) {
    if (!body) return Promise.resolve(undefined);
    if (Array.isArray(body)) return Promise.resolve(join(body));
    var it = body[Symbol.asyncIterator] ? body[Symbol.asyncIterator]() : body[Symbol.iterator]();
    var parts = [];
    function step() {
      return Promise.resolve(it.next()).then(function (r) {
        if (r.done) return join(parts);
        parts.push(r.value);
        return step();
      });
    }
    return step();
  }
  function join(parts) {
    var n = 0, i;
    for (i = 0; i < parts.length; i++) n += parts[i].length;
    var out = new Uint8Array(n), at = 0;
    for (i = 0; i < parts.length; i++) { out.set(parts[i], at); at += parts[i].length; }
    return out;
  }
  var http = {
    request: function (o) {
      return collect(o.body).then(function (body) {
        return fetch(o.url, { method: o.method || "GET", headers: o.headers || {}, body: body, credentials: "omit", redirect: "follow", referrerPolicy: "no-referrer" });
      }).then(function (res) {
        var headers = {};
        res.headers.forEach(function (v, k) { headers[k] = v; });
        return res.arrayBuffer().then(function (buf) {
          return { url: res.url, method: o.method, statusCode: res.status, statusMessage: res.statusText, body: [new Uint8Array(buf)], headers: headers };
        });
      });
    }
  };

  root.PadGit = function (H, U) {
    var LANG = H.lang;
    if (root.orosI18n) { try { root.orosI18n.table(STR, "pad", LANG); } catch (e) { /* English then */ } }
    function t(k, vars) {
      var s = (STR[LANG] && STR[LANG][k]) || STR.en[k];
      if (s === undefined) return H.t(k, vars);
      if (vars) Object.keys(vars).forEach(function (v) { s = s.split("{" + v + "}").join(String(vars[v])); });
      return s;
    }
    var el = H.el, button = H.button;
    var G = root.PadGitFs, git = root.git;
    var OF = null, store = null, fs = null, creds = {}, busy = false;
    var prefs = loadPrefs(localStorage.getItem(KEY));
    function savePrefs() { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* full */ } }

    function ready() {
      OF = H.shellFS();
      if (!OF) return Promise.resolve(false);
      if (!store) {
        var be = G.idbBackend("oros-pad-git");
        store = new G.Store(be);
        fs = G.makeFs(OF, store);
        return be.load(store, G.DB_ROOT).then(function () { return true; }, function () { return true; });
      }
      return Promise.resolve(true);
    }
    function opts(dir, more) {
      var o = { fs: fs, dir: dir, gitdir: G.gitdirOf(dir), http: http };
      if (prefs.proxy) o.corsProxy = prefs.proxy.replace(/\/+$/, "");
      Object.keys(more || {}).forEach(function (k) { o[k] = more[k]; });
      return o;
    }
    function repoOf(dir) { for (var i = 0; i < prefs.repos.length; i++) if (prefs.repos[i].dir === dir) return prefs.repos[i]; return null; }
    function why(e) { return String((e && (e.data && e.data.statusCode ? e.data.statusCode + " " : "") + (e.message || e.code)) || e).slice(0, 300); }
    // slow: talks to the Git host (clone, pull, push), so say it is working.
    function work(fn, slow) {
      if (busy) return Promise.resolve();
      busy = true;
      if (slow) H.toast(t("git.busy"));
      return Promise.resolve().then(fn).catch(function (e) { H.toast(t("git.fail", { why: why(e) })); })
        .then(function () { busy = false; });
    }

    // The host asked for a sign-in: a small form in the panel, kept in memory.
    function onAuth(url) {
      var host = hostOf(url);
      if (creds[host]) return creds[host];
      return new Promise(function (resolve) {
        H.modal(t("git.signIn", { host: host }), function (d, close) {
          var f = el("form", "pd-form");
          var u = el("input"), p = el("input");
          u.autocomplete = "username"; u.setAttribute("aria-label", t("git.user")); u.placeholder = t("git.user");
          p.type = "password"; p.autocomplete = "current-password"; p.setAttribute("aria-label", t("git.token")); p.placeholder = t("git.token");
          f.appendChild(u); f.appendChild(p);
          f.appendChild(el("p", "pd-text", t("git.tokenNote")));
          var row = el("div", "pd-btns");
          row.appendChild(button(t("btn.cancel"), "chip", function () { close(null); }));
          var ok = button(t("btn.ok"), "chip pri");
          ok.type = "submit";
          row.appendChild(ok);
          f.appendChild(row);
          f.addEventListener("submit", function (e) { e.preventDefault(); close({ username: u.value || "git", password: p.value }); });
          d.appendChild(f);
          setTimeout(function () { u.focus(); }, 0);
        }).then(function (v) {
          if (!v) { resolve({ cancel: true }); return; }
          creds[host] = v;
          resolve(v);
        });
      });
    }
    function onAuthFailure(url) { delete creds[hostOf(url)]; return onAuth(url); }

    // ----- views -----
    var body = null;
    function panel(build) {
      U.showDev(t("git.title"), function (b) { body = b; build(b); }, function () { creds = {}; body = null; });
    }
    function redraw(fn) { if (body) { body.textContent = ""; fn(body); } else panel(fn); }

    function home(b) {
      U.devNote(b, t("git.intro"));
      var acts = el("div", "dv-acts");
      acts.appendChild(button(t("git.init"), "chip pri", function () { pickFolder("/internal"); }));
      acts.appendChild(button(t("git.clone"), "chip", cloneForm));
      acts.appendChild(button(t("git.settings"), "chip", function () { redraw(settings); }));
      b.appendChild(acts);
      b.appendChild(el("h3", "dv-head", t("git.repos")));
      if (!prefs.repos.length) { U.devNote(b, t("git.none")); return; }
      var list = el("div", "dv-list");
      prefs.repos.forEach(function (r) {
        var x = button("", "dv-hit", function () { openRepo(r.dir); });
        x.appendChild(el("span", "dv-k", r.dir.replace(/^\/internal\//, "")));
        if (r.url) x.appendChild(el("span", "dv-v", r.url));
        list.appendChild(x);
      });
      b.appendChild(list);
    }

    function pickFolder(at) {
      redraw(function (b) {
        b.appendChild(el("h3", "dv-head", t("git.pick")));
        b.appendChild(el("p", "dv-note", at.replace(/^\/internal/, "") || "/"));
        var acts = el("div", "dv-acts");
        if (at !== "/internal") acts.appendChild(button(t("git.up"), "chip", function () { pickFolder(at.slice(0, at.lastIndexOf("/"))); }));
        if (at !== "/internal") acts.appendChild(button(t("git.here"), "chip pri", function () { initRepo(at); }));
        acts.appendChild(button(t("btn.cancel"), "chip", function () { redraw(home); }));
        b.appendChild(acts);
        var list = el("div", "dv-list");
        b.appendChild(list);
        OF.ls(at).then(function (items) {
          var dirs = (items || []).filter(function (x) { return x && x.dir && x.name.charAt(0) !== "."; });
          if (!dirs.length) list.appendChild(el("p", "dv-note", t("git.empty")));
          dirs.forEach(function (x) { list.appendChild(button(x.name, "dv-hit", function () { pickFolder(at + "/" + x.name); })); });
        }, function () { list.appendChild(el("p", "dv-note", t("git.empty"))); });
      });
    }
    function remember(dir, url) {
      if (!repoOf(dir)) prefs.repos.push({ dir: dir, url: url || "" });
      else if (url) repoOf(dir).url = url;
      savePrefs();
    }
    function initRepo(dir) {
      work(function () {
        return fs.promises.stat(G.gitdirOf(dir) + "/HEAD").then(function () { return null; }, function () {
          return git.init(opts(dir, { defaultBranch: "main" }));
        }).then(function () { remember(dir, ""); openRepo(dir); });
      });
    }

    function cloneForm() {
      if (!prefs.proxy) { H.toast(t("git.needProxy")); redraw(settings); return; }
      H.promptText(t("git.clone"), t("git.url"), "https://", function (v) { return okHttps(v) ? "" : t("git.badUrl"); }).then(function (url) {
        if (!url) return;
        H.promptText(t("git.clone"), t("git.folderName"), nameFromUrl(url) || "repo", function (v) { return safeFolder(v) ? "" : t("git.badUrl"); }).then(function (name) {
          if (!name) return;
          var dir = "/internal/Git/" + safeFolder(name);
          work(function () {
            return OF.stat(dir).then(function () { throw new Error(t("git.exists")); }, function (e) {
              if (e && e.message === t("git.exists")) throw e;
              return OF.mkdir(dir);
            }).then(function () {
              return git.clone(opts(dir, { url: url, singleBranch: true, depth: 50, onAuth: onAuth, onAuthFailure: onAuthFailure }));
            }).then(function () { remember(dir, url); openRepo(dir); });
          }, true);
        });
      });
    }

    function settings(b) {
      b.appendChild(el("h3", "dv-head", t("git.settings")));
      function field(label, value, type) {
        var l = el("label", "dv-lbl"), i = el("input");
        l.appendChild(el("span", "", label));
        i.value = value || "";
        if (type) i.type = type;
        i.spellcheck = false;
        l.appendChild(i);
        b.appendChild(l);
        return i;
      }
      var n = field(t("git.name"), prefs.name), m = field(t("git.email"), prefs.email, "email"), p = field(t("git.proxy"), prefs.proxy, "url");
      U.devNote(b, t("git.proxyNote"));
      var acts = el("div", "dv-acts");
      acts.appendChild(button(t("git.save"), "chip pri", function () {
        if (p.value && !okHttps(p.value)) { H.toast(t("git.badUrl")); return; }
        prefs.name = str(n.value, 120); prefs.email = str(m.value, 200); prefs.proxy = p.value;
        savePrefs();
        H.toast(t("git.saved"));
        redraw(home);
      }));
      acts.appendChild(button(t("git.back"), "chip", function () { redraw(home); }));
      b.appendChild(acts);
    }

    function openRepo(dir) {
      redraw(function (b) {
        var r = repoOf(dir) || { dir: dir, url: "" };
        b.appendChild(el("h3", "dv-head", dir.replace(/^\/internal\//, "")));
        var top = el("div", "dv-acts");
        top.appendChild(button(t("git.back"), "chip", function () { redraw(home); }));
        var brSel = el("select", "gt-br");
        brSel.setAttribute("aria-label", t("git.branch"));
        top.appendChild(brSel);
        top.appendChild(button(t("git.newBranch"), "chip", function () {
          H.promptText(t("git.newBranch"), t("git.branchName"), "", function (v) { return okBranch(v) ? "" : t("git.badBranch"); }).then(function (v) {
            if (!v) return;
            work(function () { return git.branch(opts(dir, { ref: v, checkout: true })).then(function () { openRepo(dir); }); });
          });
        }));
        if (r.url) {
          top.appendChild(button(t("git.pull"), "chip", function () { remote(dir, r, "pull"); }));
          top.appendChild(button(t("git.push"), "chip", function () { remote(dir, r, "push"); }));
        }
        b.appendChild(top);

        b.appendChild(el("h3", "dv-head", t("git.changes")));
        var changes = el("div", "dv-list");
        b.appendChild(changes);
        var msg = el("textarea", "rn-in");
        msg.rows = 2;
        msg.placeholder = t("git.msg");
        msg.setAttribute("aria-label", t("git.msg"));
        var commitBtn = button(t("git.commit"), "chip pri", function () { commit(dir, changes, msg); });
        b.appendChild(msg);
        var ca = el("div", "dv-acts");
        ca.appendChild(commitBtn);
        b.appendChild(ca);

        b.appendChild(el("h3", "dv-head", t("git.history")));
        var hist = el("div", "dv-list");
        b.appendChild(hist);

        var more = el("div", "dv-acts");
        more.appendChild(button(t("git.settings"), "chip", function () { redraw(function (x) { repoSettings(x, dir); }); }));
        more.appendChild(button(t("git.forget"), "chip", function () { forget(dir); }));
        b.appendChild(more);

        Promise.all([
          git.listBranches(opts(dir)).catch(function () { return []; }),
          git.currentBranch(opts(dir)).catch(function () { return ""; }),
          git.statusMatrix(opts(dir)).catch(function () { return []; }),
          git.log(opts(dir, { depth: 30 })).catch(function () { return []; })
        ]).then(function (a) {
          a[0].forEach(function (name) {
            var o = el("option", "", name);
            o.value = name;
            if (name === a[1]) o.selected = true;
            brSel.appendChild(o);
          });
          brSel.addEventListener("change", function () {
            var to = brSel.value;
            work(function () { return git.checkout(opts(dir, { ref: to })).then(function () { openRepo(dir); }); });
          });
          var rows = a[2].filter(function (row) { var w = G.statusWord(row); return w !== "same"; });
          if (!rows.length) changes.appendChild(el("p", "dv-note", t("git.clean")));
          rows.forEach(function (row) {
            var w = G.statusWord(row), line = el("div", "dv-row");
            var lab = el("label", "dv-flag"), cb = el("input");
            cb.type = "checkbox"; cb.checked = true; cb.value = row[0];
            cb.dataset.word = w;
            lab.appendChild(cb);
            lab.appendChild(el("span", "", row[0] + " · " + t("git.w." + w)));
            line.appendChild(lab);
            var bt = el("span", "dv-btns");
            if (w !== "deleted" && w !== "gone") bt.appendChild(button(t("git.open"), "chip sm", function () { H.openDiskPath(dir + "/" + row[0]); }));
            if (row[1] === 1) bt.appendChild(button(t("git.headVer"), "chip sm", function () { headVersion(dir, row[0]); }));
            line.appendChild(bt);
            changes.appendChild(line);
          });
          if (!a[3].length) hist.appendChild(el("p", "dv-note", t("git.noHistory")));
          a[3].forEach(function (c) {
            var row = el("div", "dv-row");
            row.appendChild(el("span", "dv-k", c.oid.slice(0, 7) + " · " + (c.commit.author && c.commit.author.name || "") + " · " +
              new Date((c.commit.author && c.commit.author.timestamp || 0) * 1000).toLocaleString(H.locale())));
            row.appendChild(el("span", "dv-v", String(c.commit.message || "").split("\n")[0].slice(0, 300)));
            hist.appendChild(row);
          });
        });
      });
    }
    function repoSettings(b, dir) {
      var r = repoOf(dir);
      b.appendChild(el("h3", "dv-head", t("git.settings")));
      var l = el("label", "dv-lbl"), i = el("input");
      l.appendChild(el("span", "", t("git.remote")));
      i.type = "url"; i.value = r && r.url || ""; i.spellcheck = false;
      l.appendChild(i);
      b.appendChild(l);
      var acts = el("div", "dv-acts");
      acts.appendChild(button(t("git.save"), "chip pri", function () {
        if (i.value && !okHttps(i.value)) { H.toast(t("git.badUrl")); return; }
        work(function () {
          return git.addRemote(opts(dir, { remote: "origin", url: i.value || "https://invalid.invalid/", force: true })).then(function () {
            remember(dir, i.value);
            if (!i.value) repoOf(dir).url = "";
            savePrefs();
            H.toast(t("git.saved"));
            openRepo(dir);
          });
        });
      }));
      acts.appendChild(button(t("git.back"), "chip", function () { openRepo(dir); }));
      b.appendChild(acts);
    }

    function commit(dir, changes, msg) {
      var picked = [].filter.call(changes.querySelectorAll("input[type=checkbox]"), function (c) { return c.checked; });
      if (!msg.value.trim()) { H.toast(t("git.noMsg")); return; }
      if (!picked.length) { H.toast(t("git.noPick")); return; }
      if (!prefs.name || !prefs.email) { H.toast(t("git.noName")); redraw(settings); return; }
      work(function () {
        var chain = Promise.resolve();
        picked.forEach(function (c) {
          var w = c.dataset.word, f = c.value;
          chain = chain.then(function () {
            return w === "deleted" || w === "gone" ? git.remove(opts(dir, { filepath: f })) : git.add(opts(dir, { filepath: f }));
          });
        });
        return chain.then(function () {
          return git.commit(opts(dir, { message: msg.value.trim(), author: { name: prefs.name, email: prefs.email } }));
        }).then(function (sha) { H.toast(t("git.committed", { sha: String(sha).slice(0, 7) })); openRepo(dir); });
      });
    }
    function headVersion(dir, file) {
      work(function () {
        return git.resolveRef(opts(dir, { ref: "HEAD" })).then(function (oid) {
          return git.readBlob(opts(dir, { oid: oid, filepath: file }));
        }).then(function (r) {
          var text = new TextDecoder().decode(r.blob);
          H.activate(H.addTab({ name: t("git.newTab", { file: file.split("/").pop() }), text: text }));
        });
      });
    }
    function remote(dir, r, kind) {
      if (!r.url) { H.toast(t("git.noRemote")); return; }
      if (!prefs.proxy) { H.toast(t("git.needProxy")); redraw(settings); return; }
      if (kind === "pull" && (!prefs.name || !prefs.email)) { H.toast(t("git.noName")); redraw(settings); return; }
      work(function () {
        var o = opts(dir, { remote: "origin", url: r.url, onAuth: onAuth, onAuthFailure: onAuthFailure });
        if (kind === "pull") {
          o.singleBranch = true; o.fastForward = true;
          o.author = { name: prefs.name, email: prefs.email };
          return git.pull(o).then(function () { H.toast(t("git.pulled")); openRepo(dir); });
        }
        return git.push(o).then(function (res) {
          if (res && res.ok === false) throw new Error(res.error || "push");
          H.toast(t("git.pushed"));
        });
      }, true);
    }
    function forget(dir) {
      H.ask(t("git.forget"), t("git.forgetQ"), [{ value: "yes", label: t("git.forget"), danger: true }]).then(function (v) {
        if (v !== "yes") return;
        work(function () {
          return store.dropTree(G.gitdirOf(dir)).then(function () {
            prefs.repos = prefs.repos.filter(function (x) { return x.dir !== dir; });
            savePrefs();
            H.toast(t("git.forgot"));
            redraw(home);
          });
        });
      });
    }

    function open() {
      ready().then(function (ok) {
        if (!ok) { panel(function (b) { U.devNote(b, t("git.noDisk")); }); return; }
        panel(home);
      });
    }
    return { open: open };
  };
})(typeof window !== "undefined" ? window : this);
