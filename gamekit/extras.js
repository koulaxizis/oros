// ============================================================
// orOS games — gamekit/extras.js: the controller and the colour-blind
// palette, loaded only when they are needed (QA first-open budget).
//   - gamepad.js (PAD-1) comes when a controller is connected or
//     connects later, unless oros-games-pad is "0" (Game Center switch)
//   - palette.css + palette.js (CB-1) come when oros-games-cb is "1",
//     now or later (the switch in Game Center, another tab)
// Same folder and same ?v= as this script, so the precache serves them.
// ============================================================
(function (root) {
  "use strict";
  if (!root.document) return;
  var doc = root.document, me = doc.currentScript, base = "../gamekit/", q = "";
  if (me && me.src) {
    var m = /^(.*\/)extras\.js(\?[^#]*)?/.exec(me.src);
    if (m) { base = m[1]; q = m[2] || ""; }
  }
  var got = {};
  function add(file) {
    if (got[file]) return;
    got[file] = 1;
    var n;
    if (/\.css$/.test(file)) { n = doc.createElement("link"); n.rel = "stylesheet"; n.href = base + file + q; }
    else { n = doc.createElement("script"); n.src = base + file + q; }
    (doc.head || doc.documentElement).appendChild(n);
  }
  function get(k) { try { return root.localStorage.getItem(k); } catch (e) { return null; } }

  function palette() {
    if (get("oros-games-cb") !== "1") return;
    doc.documentElement.setAttribute("data-cb", "1");
    add("palette.css");
    add("palette.js");
  }
  function pad() {
    if (get("oros-games-pad") === "0") return;
    add("gamepad.js");
  }
  palette();
  try {
    var n = root.navigator, list = n && n.getGamepads ? n.getGamepads() || [] : [];
    for (var i = 0; i < list.length; i++) if (list[i]) { pad(); break; }
  } catch (e) {}
  root.addEventListener("gamepadconnected", pad);
  root.addEventListener("storage", function (e) { if (!e.key || e.key === "oros-games-cb") palette(); });
})(window);
