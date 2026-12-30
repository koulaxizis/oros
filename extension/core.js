/* Send to orOS: pure helpers shared by background.js and options.js
   (and tests/extension.test.js through module.exports). The add-on
   keeps no data of its own: it only opens orOS with the page's
   address and title (or the text you selected) in the URL, and orOS
   asks before saving or sending anything. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.OrosExt = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var DEFAULT_BASE = "https://useoros.online/";
  var MAX_URL = 2048, MAX_TITLE = 256, MAX_QUERY = 200, MAX_ASK = 8000;

  /* The orOS address from the options: https anywhere, plain http
     only on this machine (a local copy). Query and fragment drop,
     the path always ends in "/". null = not usable. */
  function normBase(raw) {
    var s = String(raw == null ? "" : raw).trim();
    if (!s) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = "https://" + s;
    var u;
    try { u = new URL(s); } catch (e) { return null; }
    var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
    if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return null;
    if (u.username || u.password) return null;
    u.search = "";
    u.hash = "";
    if (!/\/$/.test(u.pathname)) u.pathname += "/";
    return u.href;
  }

  /* Only web pages can be bookmarks (no browser pages, files, data:). */
  function isSavable(url) {
    if (typeof url !== "string" || url.length > MAX_URL) return false;
    try {
      var p = new URL(url).protocol;
      return p === "http:" || p === "https:";
    } catch (e) { return false; }
  }

  function clip(s, n) {
    return String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);
  }

  /* orOS reads these in shell.js (shareFromHref) and opens Bookmarks'
     add dialog. */
  function shareUrl(base, url, title) {
    var b = normBase(base) || DEFAULT_BASE;
    return b + "?share-url=" + encodeURIComponent(url) +
      "&share-title=" + encodeURIComponent(clip(title, MAX_TITLE));
  }

  /* Address-bar keyword "oros <words>": the orOS menu opens with the
     words in its search field (shell.js searchFromLaunchParam). */
  function searchUrl(base, query) {
    var b = normBase(base) || DEFAULT_BASE;
    var q = clip(query, MAX_QUERY);
    return q ? b + "?search=" + encodeURIComponent(q) : b;
  }

  /* Right-click on selected text: "Ask the orOS Assistant". The text
     rides in the fragment (#quick-ask=…), which never reaches a server;
     orOS opens its Assistant with the text in the box and sends
     nothing until you press Send (quickmenu.js, AS-OUT). */
  function askUrl(base, text) {
    var b = normBase(base) || DEFAULT_BASE;
    var t = String(text == null ? "" : text).trim().slice(0, MAX_ASK);
    return b + "#quick-ask" + (t ? "=" + encodeURIComponent(t) : "");
  }

  /* "2.10.0" > "2.9.3": numeric parts, missing = 0; anything else
     (not 1-4 dot-separated numbers) is never newer. */
  function newerVersion(a, b) {
    var re = /^\d{1,5}(\.\d{1,5}){0,3}$/;
    if (!re.test(String(a)) || !re.test(String(b))) return false;
    var x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
    for (var i = 0; i < 4; i++) { var d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; }
    return false;
  }

  /* ADDON-REL: the version the download page hands out is the one in
     the title of the GitHub release "browser-addon" ("orOS browser
     add-on 2.6.0", written by .github/workflows/addon.yml after Chris's
     Approve). Main can be ahead of it while a release waits, so the
     notice names only a version that can be downloaded. Anything but
     that exact title gives "". */
  function releasedVersion(title) {
    var m = /^orOS browser add-on (\d{1,5}(?:\.\d{1,5}){0,3})$/.exec(String(title == null ? "" : title).trim());
    return m ? m[1] : "";
  }

  return {
    DEFAULT_BASE: DEFAULT_BASE,
    DOWNLOAD_URL: "https://useoros.online/download/#addon",
    RELEASE_API: "https://api.github.com/repos/koulaxizis/oros/releases/tags/browser-addon",
    newerVersion: newerVersion,
    releasedVersion: releasedVersion,
    askUrl: askUrl,
    normBase: normBase,
    isSavable: isSavable,
    shareUrl: shareUrl,
    searchUrl: searchUrl
  };
});
