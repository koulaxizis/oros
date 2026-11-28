// orOS Assistant — Site Bridge sign-in callback (assistant/sbr-done.html).
// AS-SBR: the owner's Site Bridge Hub redirects here with ?code&state
// (or ?error). This page only passes them on, same origin, on the
// BroadcastChannel "oros-sbr"; the Assistant checks the state against
// its own sign-in and does the token exchange. Nothing here talks to
// the network or stores anything.
(function () {
  "use strict";
  var LANG = window.orosI18n ? window.orosI18n.lang() : (localStorage.getItem("oros-lang") === "el" ? "el" : "en");
  var STR = {
    en: {
      "sbrcb.done": "Done. You can close this window.",
      "sbrcb.cancel": "Sign-in cancelled. You can close this window.",
      "sbrcb.bad": "Invalid answer from Site Bridge."
    },
    el: {
      "sbrcb.done": "Έτοιμο. Μπορείς να κλείσεις αυτό το παράθυρο.",
      "sbrcb.cancel": "Η σύνδεση ακυρώθηκε. Μπορείς να κλείσεις αυτό το παράθυρο.",
      "sbrcb.bad": "Μη έγκυρη απάντηση από το Site Bridge."
    }
  };
  if (window.orosI18n) window.orosI18n.table(STR, "assistant", LANG);
  function t(k) { return (STR[LANG] && STR[LANG][k]) || STR.en[k]; }
  document.documentElement.lang = LANG;
  var msg = document.getElementById("msg");
  var q = new URLSearchParams(location.search);
  var cb = {
    sbr: 1,
    code: (q.get("code") || "").slice(0, 512),
    error: (q.get("error") || "").slice(0, 64),
    state: (q.get("state") || "").slice(0, 128)
  };
  try { history.replaceState(null, "", location.pathname); } catch (e) {}
  if (!cb.state) { msg.textContent = t("sbrcb.bad"); return; }
  try { new BroadcastChannel("oros-sbr").postMessage(cb); } catch (e) {}
  msg.textContent = !cb.error && cb.code ? t("sbrcb.done") : t("sbrcb.cancel");
  setTimeout(function () { try { window.close(); } catch (e) {} }, 600);
})();
