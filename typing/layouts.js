// ============================================================
// orOS Typing Tutor: keyboard layouts (pure, no DOM)
// i18n-inline-ok: the Greek and German letters below are keyboard layout data (keys and dead keys), no UI text
// Each layout lists its physical rows by KeyboardEvent.code, the
// character of each key (normal, Shift) and the dead keys. Fingers are
// the same for every layout (they follow the physical key).
//   en: US QWERTY (ANSI)
//   el: Greek (Windows / Linux "gr", based on US): ; is the dead key
//       for the tonos, Shift+; for the dialytika
//   de: German QWERTZ (ISO, T1)
//   elp (wave 4): Greek polytonic, as Linux xkb gr(polytonic): the
//       letters of el; ; = oxia/tonos, Shift+; = psili, ' = varia,
//       Shift+' = dasia, [ = perispomeni, Shift+[ = dialytika,
//       ] = ypogegrammeni. Several dead keys in a row (iota first, then
//       the accent, then the breathing), as in the X11 Compose table.
//       Windows' own polytonic layout puts the marks elsewhere; the app
//       reads the typed letter, so it works too, only the hints differ.
//   dv, cm (wave 4): Dvorak and Colemak (US, ANSI).
//   more (LANG-DL Λ3): a language's keyboard added in Settings ›
//       Language & search › Languages for your texts (koulaxizis/
//       oros-models keyboard/<code>.json, from xkeyboard-config) joins
//       through register(); fromPack() takes only known keys, single
//       characters and named dead keys from it (data only).
// base: the family a layout belongs to (el and elp type the same
// letters, so a key press cannot tell them apart); words: the language
// of its words and texts.
// Loaded by index.html and by Node in the tests.
// ============================================================
(function (root) {
  "use strict";

  // Finger ids: l/r hand + p pinky, r ring, m middle, i index; th thumbs.
  var FINGERS = ["lp", "lr", "lm", "li", "ri", "rm", "rr", "rp", "th"];
  var FINGER_OF = {
    Backquote: "lp", Digit1: "lp", KeyQ: "lp", KeyA: "lp", KeyZ: "lp", IntlBackslash: "lp", ShiftLeft: "lp",
    Digit2: "lr", KeyW: "lr", KeyS: "lr", KeyX: "lr",
    Digit3: "lm", KeyE: "lm", KeyD: "lm", KeyC: "lm",
    Digit4: "li", Digit5: "li", KeyR: "li", KeyT: "li", KeyF: "li", KeyG: "li", KeyV: "li", KeyB: "li",
    Digit6: "ri", Digit7: "ri", KeyY: "ri", KeyU: "ri", KeyH: "ri", KeyJ: "ri", KeyN: "ri", KeyM: "ri",
    Digit8: "rm", KeyI: "rm", KeyK: "rm", Comma: "rm",
    Digit9: "rr", KeyO: "rr", KeyL: "rr", Period: "rr",
    Digit0: "rp", Minus: "rp", Equal: "rp", KeyP: "rp", BracketLeft: "rp", BracketRight: "rp",
    Backslash: "rp", Semicolon: "rp", Quote: "rp", Slash: "rp", ShiftRight: "rp",
    Space: "th"
  };
  function fingerOf(code) { return FINGER_OF[code] || ""; }
  function handOf(code) { var f = fingerOf(code); return f === "th" ? "" : f.charAt(0); }

  var DIGITS = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0"];
  var TOP = ["KeyQ", "KeyW", "KeyE", "KeyR", "KeyT", "KeyY", "KeyU", "KeyI", "KeyO", "KeyP"];
  var HOME = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK", "KeyL"];
  var BOTTOM = ["KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM", "Comma", "Period", "Slash"];

  // keys: code → [normal, shift]; a value that starts with "dead:" is a
  // dead key (it types nothing itself and changes the next letter).
  function mapRow(codes, normal, shift) {
    var out = {};
    var n = Array.from(normal), s = Array.from(shift);
    codes.forEach(function (c, i) { out[c] = [n[i], s[i]]; });
    return out;
  }
  function assign(target) {
    for (var i = 1; i < arguments.length; i++) {
      var src = arguments[i];
      Object.keys(src).forEach(function (k) { target[k] = src[k]; });
    }
    return target;
  }

  var US_DIGITS = mapRow(["Backquote"].concat(DIGITS, ["Minus", "Equal"]), "`1234567890-=", "~!@#$%^&*()_+");

  var LAYOUTS = {
    en: {
      id: "en", lang: "en", base: "en", words: "en", name: "English (US)", short: "EN", iso: false,
      rows: [
        ["Backquote"].concat(DIGITS, ["Minus", "Equal"]),
        TOP.concat(["BracketLeft", "BracketRight", "Backslash"]),
        HOME.concat(["Semicolon", "Quote"]),
        ["ShiftLeft"].concat(BOTTOM, ["ShiftRight"])
      ],
      keys: assign({}, US_DIGITS,
        mapRow(TOP.concat(["BracketLeft", "BracketRight", "Backslash"]), "qwertyuiop[]\\", "QWERTYUIOP{}|"),
        mapRow(HOME.concat(["Semicolon", "Quote"]), "asdfghjkl;'", "ASDFGHJKL:\""),
        mapRow(BOTTOM, "zxcvbnm,./", "ZXCVBNM<>?")),
      dead: {}
    },
    el: {
      id: "el", lang: "el", base: "el", words: "el", name: "Ελληνικά", short: "ΕΛ", iso: false,
      rows: [
        ["Backquote"].concat(DIGITS, ["Minus", "Equal"]),
        TOP.concat(["BracketLeft", "BracketRight", "Backslash"]),
        HOME.concat(["Semicolon", "Quote"]),
        ["ShiftLeft"].concat(BOTTOM, ["ShiftRight"])
      ],
      keys: assign({}, US_DIGITS,
        mapRow(TOP.concat(["BracketLeft", "BracketRight", "Backslash"]), ";ςερτυθιοπ[]\\", ":ΣΕΡΤΥΘΙΟΠ{}|"),
        mapRow(HOME, "ασδφγηξκλ", "ΑΣΔΦΓΗΞΚΛ"),
        { Semicolon: ["dead:tonos", "dead:dial"], Quote: ["'", "\""] },
        mapRow(BOTTOM, "ζχψωβνμ,./", "ΖΧΨΩΒΝΜ<>?")),
      dead: {
        tonos: { "α": "ά", "ε": "έ", "η": "ή", "ι": "ί", "ο": "ό", "υ": "ύ", "ω": "ώ",
                 "Α": "Ά", "Ε": "Έ", "Η": "Ή", "Ι": "Ί", "Ο": "Ό", "Υ": "Ύ", "Ω": "Ώ" },
        dial: { "ι": "ϊ", "υ": "ϋ", "Ι": "Ϊ", "Υ": "Ϋ" }
      }
    },
    de: {
      id: "de", lang: "de", base: "de", words: "de", name: "Deutsch", short: "DE", iso: true,
      rows: [
        ["Backquote"].concat(DIGITS, ["Minus", "Equal"]),
        TOP.concat(["BracketLeft", "BracketRight"]),
        HOME.concat(["Semicolon", "Quote", "Backslash"]),
        ["ShiftLeft", "IntlBackslash"].concat(BOTTOM, ["ShiftRight"])
      ],
      keys: assign({},
        mapRow(DIGITS, "1234567890", "!\"§$%&/()="),
        { Backquote: ["dead:circ", "°"], Minus: ["ß", "?"], Equal: ["dead:acute", "dead:grave"] },
        mapRow(TOP.concat(["BracketLeft", "BracketRight"]), "qwertzuiopü+", "QWERTZUIOPÜ*"),
        mapRow(HOME.concat(["Semicolon", "Quote", "Backslash"]), "asdfghjklöä#", "ASDFGHJKLÖÄ'"),
        mapRow(["IntlBackslash"].concat(BOTTOM), "<yxcvbnm,.-", ">YXCVBNM;:_")),
      dead: {
        circ: {}, acute: {}, grave: {}
      }
    }
  };
  var ANSI_ROWS = [
    ["Backquote"].concat(DIGITS, ["Minus", "Equal"]),
    TOP.concat(["BracketLeft", "BracketRight", "Backslash"]),
    HOME.concat(["Semicolon", "Quote"]),
    ["ShiftLeft"].concat(BOTTOM, ["ShiftRight"])
  ];
  LAYOUTS.elp = {
    id: "elp", lang: "el", base: "el", words: "elp", name: "Ελληνικά (πολυτονικό)", short: "ΠΟΛ", iso: false, poly: true,
    rows: ANSI_ROWS,
    keys: assign({}, LAYOUTS.el.keys, {
      Semicolon: ["dead:tonos", "dead:psili"], Quote: ["dead:grave", "dead:dasia"],
      BracketLeft: ["dead:perisp", "dead:dial"], BracketRight: ["dead:iota", ""]
    }),
    dead: {}
  };
  LAYOUTS.dv = {
    id: "dv", lang: "en", base: "dv", words: "en", name: "English (Dvorak)", short: "DV", iso: false,
    rows: ANSI_ROWS,
    keys: assign({},
      mapRow(["Backquote"].concat(DIGITS, ["Minus", "Equal"]), "`1234567890[]", "~!@#$%^&*(){}"),
      mapRow(TOP.concat(["BracketLeft", "BracketRight", "Backslash"]), "',.pyfgcrl/=\\", "\"<>PYFGCRL?+|"),
      mapRow(HOME.concat(["Semicolon", "Quote"]), "aoeuidhtns-", "AOEUIDHTNS_"),
      mapRow(BOTTOM, ";qjkxbmwvz", ":QJKXBMWVZ")),
    dead: {}
  };
  LAYOUTS.cm = {
    id: "cm", lang: "en", base: "cm", words: "en", name: "English (Colemak)", short: "CM", iso: false,
    rows: ANSI_ROWS,
    keys: assign({}, US_DIGITS,
      mapRow(TOP.concat(["BracketLeft", "BracketRight", "Backslash"]), "qwfpgjluy;[]\\", "QWFPGJLUY:{}|"),
      mapRow(HOME.concat(["Semicolon", "Quote"]), "arstdhneio'", "ARSTDHNEIO\""),
      mapRow(BOTTOM, "zxcvbkm,./", "ZXCVBKM<>?")),
    dead: {}
  };
  var LAYOUT_IDS = ["el", "en", "de", "elp", "dv", "cm"];

  // Polytonic: the combining mark of each dead key, and the order the
  // dead keys are pressed in (X11 Compose: iota, accent, breathing).
  var POLY_MARK = { iota: "\u0345", grave: "\u0300", tonos: "\u0301", perisp: "\u0342", psili: "\u0313", dasia: "\u0314", dial: "\u0308" };
  var POLY_SETS = [["", "iota"], ["", "grave", "tonos", "perisp"], ["", "psili", "dasia", "dial"]];
  var POLY_BASES = Array.from("αεηιουωρΑΕΗΙΟΥΩΡ");

  function get(id) { return LAYOUTS[id] || LAYOUTS.en; }

  // Every code on the screen keyboard of a layout, in row order.
  function codes(lay) {
    var L = get(lay), out = [];
    L.rows.forEach(function (r) { r.forEach(function (c) { out.push(c); }); });
    return out;
  }

  // char → the keys to press, in order: [{code, shift}] (a dead key
  // first for a composed letter, the Shift on the other hand). Space is
  // {code:"Space"}. Unknown character → null.
  var REV_CACHE = {};
  function reverse(lay) {
    if (REV_CACHE[lay]) return REV_CACHE[lay];
    var L = get(lay), rev = {}, deadKey = {};
    Object.keys(L.keys).forEach(function (code) {
      L.keys[code].forEach(function (ch, i) {
        if (!ch) return;
        if (ch.indexOf("dead:") === 0) { deadKey[ch.slice(5)] = { code: code, shift: i === 1 }; return; }
        if (!rev[ch]) rev[ch] = [{ code: code, shift: i === 1 }];
      });
    });
    if (L.poly) {
      // every single-letter combination of a vowel (or ρ) with up to one
      // iota, one accent and one breathing or dialytika
      POLY_BASES.forEach(function (base) {
        if (!rev[base]) return;
        POLY_SETS[0].forEach(function (a) {
          POLY_SETS[1].forEach(function (b) {
            POLY_SETS[2].forEach(function (c) {
              var names = [a, b, c].filter(Boolean);
              if (!names.length || !names.every(function (n) { return deadKey[n]; })) return;
              // Unicode order of the marks: breathing, accent, iota
              var out = (base + [c, b, a].filter(Boolean).map(function (n) { return POLY_MARK[n]; }).join("")).normalize("NFC");
              if (Array.from(out).length !== 1 || rev[out]) return;
              rev[out] = names.map(function (n) { return deadKey[n]; }).concat(rev[base]);
            });
          });
        });
      });
    }
    Object.keys(L.dead).forEach(function (name) {
      var dk = deadKey[name];
      if (!dk) return;
      Object.keys(L.dead[name]).forEach(function (base) {
        var out = L.dead[name][base];
        if (!rev[out] && rev[base]) rev[out] = [dk].concat(rev[base]);
      });
    });
    rev[" "] = [{ code: "Space", shift: false }];
    REV_CACHE[lay] = rev;
    return rev;
  }
  function strokes(lay, ch) {
    var r = reverse(lay)[String(ch).normalize("NFC")];
    return r ? r.map(function (s) { return { code: s.code, shift: s.shift }; }) : null;
  }
  // The Shift key for a stroke: the one on the other hand.
  function shiftFor(code) { return handOf(code) === "l" ? "ShiftRight" : "ShiftLeft"; }

  // Every character a layout types (dead-key compositions included).
  function chars(lay) { return Object.keys(reverse(lay)); }

  // What a layout shows on a key cap: [normal, shift], dead keys as
  // their mark (´ ¨ ^ ` ).
  var DEAD_MARK = { tonos: "΄", dial: "¨", circ: "^", acute: "´", grave: "`",
                    psili: "\u1FBF", dasia: "\u1FFE", perisp: "\u1FC0", iota: "\u037A",
                    tilde: "~", macron: "¯", breve: "˘", dot: "˙", ring: "˚", dacute: "˝", caron: "ˇ",
                    cedil: "¸", ogonek: "˛", bdot: ".", bcomma: "," };
  function cap(lay, code) {
    var k = get(lay).keys[code];
    if (!k) return null;
    return k.map(function (ch) { return ch && ch.indexOf("dead:") === 0 ? DEAD_MARK[ch.slice(5)] || "" : ch; });
  }

  // A key press (code + the character the system typed) → which of our
  // layouts gives that character on that key, or "" when none or when
  // the press says nothing (Space, digits that are the same everywhere).
  // Layouts of one family (el, elp) count as their base layout.
  function guess(code, key, shift) {
    var hits = fits(code, key, shift);
    if (!hits.length) return "";
    var base = get(hits[0]).base;
    return hits.every(function (h) { return get(h).base === base; }) ? base : "";
  }
  // Every layout that gives `key` on `code` ([] when the press says
  // nothing: no code, a key name, an unknown key).
  function fits(code, key, shift) {
    if (!code || typeof key !== "string" || Array.from(key).length !== 1) return [];
    return LAYOUT_IDS.filter(function (id) {
      var k = LAYOUTS[id].keys[code];
      return k && k[shift ? 1 : 0] === key;
    });
  }

  // ---------- A downloaded layout (LANG-DL Λ3) ----------
  var KNOWN = {};
  Object.keys(FINGER_OF).forEach(function (c) { KNOWN[c] = 1; });
  var DEAD_RE = /^dead:[a-z]{2,8}$/;
  function okCh(c) { return typeof c === "string" && c.length > 0 && Array.from(c).length === 1 && !/[\u0000-\u001f\u007f]/.test(c); }
  function okKey(c) { return c === "" || okCh(c) || (typeof c === "string" && DEAD_RE.test(c)); }
  function str(v, n) { return typeof v === "string" ? v.slice(0, n) : ""; }
  // keyboard/<code>.json → a layout like the ones above, or null.
  function fromPack(code, d) {
    if (!/^[a-z]{2,3}$/.test(code) || LAYOUTS[code] && !LAYOUTS[code].pack) return null;
    var t = d && d.ver === 1 && d.typing && typeof d.typing === "object" ? d.typing : null;
    if (!t || !Array.isArray(t.rows) || t.rows.length !== 4 || !t.keys || typeof t.keys !== "object") return null;
    var rows = [];
    for (var i = 0; i < 4; i++) {
      var r = t.rows[i];
      if (!Array.isArray(r) || !r.length || r.length > 16 || !r.every(function (c) { return KNOWN[c] === 1; })) return null;
      rows.push(r.slice());
    }
    var keys = {}, n = 0;
    Object.keys(t.keys).forEach(function (c) {
      var v = t.keys[c];
      if (KNOWN[c] !== 1 || !Array.isArray(v) || v.length !== 2 || !okKey(v[0]) || !okKey(v[1])) return;
      keys[c] = [v[0], v[1]]; n++;
    });
    if (n < 26) return null;
    var dead = {};
    if (t.dead && typeof t.dead === "object") Object.keys(t.dead).slice(0, 12).forEach(function (nm) {
      if (!/^[a-z]{2,8}$/.test(nm) || !t.dead[nm] || typeof t.dead[nm] !== "object") return;
      var o = {};
      Object.keys(t.dead[nm]).slice(0, 200).forEach(function (b) { if (okCh(b) && okCh(t.dead[nm][b])) o[b] = t.dead[nm][b]; });
      dead[nm] = o;
    });
    var name = str(d.name, 40), short = Array.from(str(d.short, 8)).slice(0, 3).join("");
    if (!name || !short) return null;
    return { id: code, lang: code, base: code, words: code, name: name, short: short, iso: t.iso === true,
             rows: rows, keys: keys, dead: dead, pack: true };
  }
  // Practice words, sentences and texts of a downloaded layout, checked.
  function packPractice(code, d) {
    var t = d && d.typing || {};
    function list(a, max, len, re) {
      return (Array.isArray(a) ? a : []).filter(function (x) { return typeof x === "string" && x.length && x.length <= len && (!re || re.test(x)); }).slice(0, max);
    }
    var texts = (Array.isArray(t.texts) ? t.texts : []).filter(function (x) {
      return x && typeof x.id === "string" && /^[a-z0-9-]{1,48}$/.test(x.id) && typeof x.t === "string" && x.t.length >= 20;
    }).slice(0, 40).map(function (x) {
      return { id: x.id.indexOf(code + "-") === 0 ? x.id : code + "-" + x.id, l: code, a: str(x.a, 80), w: str(x.w, 120), y: typeof x.y === "number" && isFinite(x.y) ? Math.round(x.y) : 0, t: str(x.t, 4000) };
    });
    return {
      words: list(t.words, 1000, 40, /^[\p{L}\p{M}'-]+$/u),
      sentences: list(t.sentences, 60, 140),
      texts: texts
    };
  }
  function register(code, d) {
    var L = fromPack(code, d);
    if (!L) return null;
    LAYOUTS[code] = L;
    delete REV_CACHE[code];
    if (LAYOUT_IDS.indexOf(code) === -1) LAYOUT_IDS.push(code);
    return L;
  }

  var API = {
    FINGERS: FINGERS, LAYOUT_IDS: LAYOUT_IDS, LAYOUTS: LAYOUTS, fromPack: fromPack, packPractice: packPractice, register: register,
    get: get, codes: codes, strokes: strokes, chars: chars, cap: cap, guess: guess, fits: fits,
    fingerOf: fingerOf, handOf: handOf, shiftFor: shiftFor
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  if (root) root.TypingLayouts = API;
})(typeof window !== "undefined" ? window : globalThis);
