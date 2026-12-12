// ============================================================
// orOS Passwords — Today provider (v1.0.0, PW-K4)
// Loaded by the shell (today/host.js) through apps.json "today",
// after passwords/pmdue.js. Read-only: reads the device-local
// oros-passwords-due list that Passwords writes only when the person
// turned on "Expiry reminders in Calendar and Today"; without it there
// are no rows. A row says the kind and the date only ("Passport
// expires in 12 days"), never a title or a number. Documents that
// expire within the Today horizon are tasks (late up to 7 days).
// The Assistant and orOS Gate never read it (today/host.js agenda
// leaves Passwords out, like their NEVER lists). Opens Passwords.
// ============================================================
(function (root) {
  "use strict";
  var KEY = "oros-passwords-due";

  var PROVIDER = {
    id: "passwords",
    keys: [KEY],
    collect: function (ctx) {
      var D = root.OrosPassDue, raw = ctx.readJSON(KEY);
      if (!D || !raw) return [];
      var out = [];
      D.alerts(raw, ctx.today).forEach(function (a) {
        if (a.left > ctx.horizon) return;
        out.push({ id: a.key, due: a.date, title: D.line(a, ctx.lang), kind: "task", target: { entry: a.id } });
      });
      return out;
    },
    open: function (target, win) {
      if (typeof win.__orosOpenAt === "function") win.__orosOpenAt("passwords", {});
    }
  };

  if (typeof module !== "undefined" && module.exports) module.exports = PROVIDER;
  if (root && root.document) {
    var list = root.orosTodayProviders = root.orosTodayProviders || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === PROVIDER.id) return;
    list.push(PROVIDER);
  }
})(typeof window !== "undefined" ? window : globalThis);
