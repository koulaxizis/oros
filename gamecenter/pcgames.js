// ============================================================
// orOS Game Center — pcgames.js (Computer games, PCGAMES-1)
// ------------------------------------------------------------
// The games installed on this computer by Steam, Heroic (GOG, Epic,
// Amazon) and Lutris, listed and started by the orOS launcher (orOS
// USB, orOS Portable and the desktop apps; oros-portable
// launcher/games.go):
//   GET  /__oros/games            {ok, games: [{id, name, from, cover}]}
//   GET  /__oros/games?cover=<id> the program's own cover picture
//   POST /__oros/games {id}       starts it through its program
//                                 (X-Oros-Games: 1)
// The launcher answers only orOS's own pages (its cookie). On the web
// there is no launcher, and nothing is asked: the shelf shows how to
// get it. The list is read only; orOS stores nothing of it.
// Pure helpers are Node-testable; the client takes a fetch.
// ============================================================
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OrosPCGames = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var API = "/__oros/games";
  var FROM = { steam: "Steam", heroic: "Heroic", lutris: "Lutris" };
  var ID_RE = /^(steam|heroic|lutris):[A-Za-z0-9:._-]{1,100}$/;

  // Only where the launcher serves orOS (localhost), never on the web.
  function local(loc) {
    if (!loc) return false;
    var h = String(loc.hostname || "");
    return (h === "localhost" || h === "127.0.0.1") && String(loc.protocol) === "http:";
  }

  // The launcher's list, checked: only well-formed ids and plain names,
  // at most 2000, sorted as given.
  function clean(data) {
    if (!data || data.ok !== true || !Array.isArray(data.games)) return null;
    var out = [], seen = {};
    for (var i = 0; i < data.games.length && out.length < 2000; i++) {
      var g = data.games[i];
      if (!g || typeof g.id !== "string" || !ID_RE.test(g.id) || seen[g.id]) continue;
      var name = typeof g.name === "string" ? g.name.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) : "";
      if (!name || !FROM[g.from]) continue;
      seen[g.id] = true;
      out.push({ id: g.id, name: name, from: g.from, cover: g.cover === true });
    }
    return out;
  }

  function coverURL(id) { return API + "?cover=" + encodeURIComponent(id); }
  function fromName(f) { return FROM[f] || ""; }

  // list(fetch) → [games] or null (no launcher, or it refused).
  function list(fetchFn) {
    return fetchFn(API, { credentials: "same-origin", cache: "no-store" }).then(function (r) {
      if (!r.ok) return null;
      var ct = r.headers && r.headers.get ? String(r.headers.get("Content-Type") || "") : "";
      if (ct.indexOf("application/json") !== 0) return null;
      return r.json().then(clean);
    }).catch(function () { return null; });
  }

  // start(fetch, id) → "ok" | "busy" | "gone" | "fail"
  function start(fetchFn, id) {
    if (!ID_RE.test(String(id))) return Promise.resolve("gone");
    return fetchFn(API, {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "Content-Type": "application/json", "X-Oros-Games": "1" },
      body: JSON.stringify({ id: id })
    }).then(function (r) {
      if (r.ok) return "ok";
      return r.status === 429 ? "busy" : r.status === 404 ? "gone" : "fail";
    }).catch(function () { return "fail"; });
  }

  return { API: API, local: local, clean: clean, coverURL: coverURL, fromName: fromName, list: list, start: start };
});
