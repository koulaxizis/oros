// ============================================================
// orOS Breakout — App logic (v1.1.0)
// Bounce the ball off the paddle and break every brick. Bricks take
// 1, 2 or 3 hits; 8 hand-made levels, then they repeat faster.
//   - the paddle follows the mouse, a drag on a touch screen, or the
//     arrow keys / A D; the bounce angle depends on where the ball
//     hits the paddle (up to 60° from straight up)
//   - 3 lives; a level cleared gives 100 × its number
//   - power-ups (option, on by default): wider paddle, slow ball,
//     extra life, dropped by a broken brick now and then
//   - Space / click / tap launches; P / Space / Esc pause; hidden or
//     blurred → paused; resume after 3-2-1
//   - a game in progress is kept on the device and resumes paused
//   - Phrase mode (Π20, v1.1.0): the bricks spell a phrase in a 5 × 7
//     pixel font (one 1-hit brick per pixel, each letter its own
//     colour, the ball cuts through PH_PIERCE pixels per bounce): the
//     day's phrase (built-in EN/EL proverbs, same date = same phrase on
//     every device) or an own text (3 lines × 12); a broken word lights
//     in the bar; the whole phrase wins, with time and score; records
//     only for the day's phrase; the Game Center challenge "Break
//     today's phrase" opens it ({ phrase: true })
// The physics run in fixed 1/120 s steps (pure functions below) with
// sub-steps of at most 3 units, so the ball never skips a brick or
// the paddle; requestAnimationFrame only feeds time and draws.
// Data:
//   - synced slice "breakout" (oros-breakout-data): per mode (power-ups
//     on / off, the day's phrase) the best score (and when), the best
//     level reached and the games played (phrase: also phrases broken
//     and the best time), as per-device rows (each device only grows its
//     own row; merge = per-row join) + a reset stamp br
//   - device-local (R10): oros-breakout-prefs (power-ups, phrase mode,
//     source, own text),
//     oros-breakout-session (the game in progress), oros-breakout-device
//     (row id), oros-breakout-sfx (sound on/off)
// Sections:
//   1. Constants, i18n, helpers
//   2. Game model (levels, paddle, ball physics, bricks, power-ups)
//   3. Synced data: load / save / normalize / merge (R5, R26)
//   4. Device-local prefs + session
//   5. Game flow (new, start, pause, countdown, loop, finish)
//   6. Render (toolbar, status, overlay, canvas)
//   7. Dialogs (result, records, confirm)
//   8. Toasts
//   9. Sound
//  10. Input (keys, pointer, Contract Β)
//  11. Sync slice + palette
//  12. Wiring & boot
// ============================================================
(function () {
  "use strict";

  var STORAGE_KEY = "oros-breakout-data";
  var PREFS_KEY   = "oros-breakout-prefs";
  var SESSION_KEY = "oros-breakout-session";
  var DEVICE_KEY  = "oros-breakout-device";
  var SFX_KEY     = "oros-breakout-sfx";
  var DATA_VER    = 1;

  var KEYS = ["p1", "p0", "ph"];             // power-ups on | off | the day's phrase (Π20)
  var W = 480, H = 640;                      // logical field
  var BCOLS = 12, BROWS = 10;                // brick grid
  var BW = 36, BH = 18, BLEFT = 24, BTOP = 64;
  var R = 6;                                 // ball radius
  var PADDLE_Y = H - 44, PADDLE_H = 12;      // top of the paddle
  var PADDLE_W = 84, PADDLE_WIDE = 132;
  var PADDLE_V = 620;                        // keys, units / s
  var PADDLE_PTR_V = 3000;                   // pointer follow, units / s
  var DT = 1 / 120;                          // one physics step (s)
  var SUB = 3;                               // max units per sub-step (< R)
  var MAX_V = 720;                           // ball speed cap
  var MAX_ANGLE = Math.PI / 3;               // 60° off vertical at the paddle edge
  var LIVES = 3, MAX_LIVES = 5;
  var CAP_V = 150, CAP_R = 9, CAP_CHANCE = 0.12;
  var WIDE_S = 15, SLOW_S = 10, SLOW_F = 0.7;
  var MAX_LEVEL = 999, MAX_SCORE = 99999999;
  // Hand-made levels: 12 columns, "." empty, 1–3 = hits.
  var LEVELS = [
    ["............",
     "111111111111",
     "111111111111",
     "111111111111",
     "111111111111"],
    ["222222222222",
     "111111111111",
     "222222222222",
     "111111111111",
     "111111111111"],
    [".....33.....",
     "....2222....",
     "...111111...",
     "..22222222..",
     ".1111111111.",
     "222222222222"],
    ["1.2.1.2.1.2.",
     ".1.2.1.2.1.2",
     "2.1.2.1.2.1.",
     ".2.1.2.1.2.1",
     "1.2.1.2.1.2.",
     ".1.2.1.2.1.2"],
    [".....11.....",
     "....1221....",
     "...123321...",
     "..12333321..",
     "...123321...",
     "....1221....",
     ".....11....."],
    ["33.33..33.33",
     "22.22..22.22",
     "11.11..11.11",
     "11.11..11.11",
     "22.22..22.22",
     "33.33..33.33"],
    ["333333333333",
     "3..........3",
     "3.22222222.3",
     "3.21111112.3",
     "3.22222222.3",
     "3..........3",
     "3333....3333"],
    ["1..........1",
     "21........12",
     "321......123",
     "2321....1232",
     "12321..12321",
     "112322223211",
     "111111111111"]
  ];

  // The classic field's brick grid (geoOf: a phrase game has its own).
  var GEO = { cols: BCOLS, rows: BROWS, bw: BW, bh: BH, left: BLEFT, top: BTOP };

  // ---------- Phrase mode (Π20) ----------
  // The bricks spell a phrase in a 5 × 7 pixel font: up to PH_LINES
  // lines of PH_LEN characters, one pixel = one 1-hit brick, one column
  // between letters, one row between lines. Latin and Greek capitals
  // (Greek letters that look like Latin ones share their glyph),
  // digits and a little punctuation; accents are dropped.
  // i18n-inline-ok: the font's Greek glyph keys, the Greek look-alike map and the Greek proverbs are game data, not UI text
  var PH_LINES = 3, PH_LEN = 12, PH_MAX = 60;  // PH_MAX: characters typed
  var PH_CELL_MAX = 14, PH_MARGIN = 12;
  var PH_PIERCE = 3;                           // phrase pixels the ball cuts through per bounce
  var PH_CAP_CHANCE = 0.03;                    // pixels are many: fewer capsules
  var PH_WORD = 20, PH_DONE = 500, PH_LIFE = 200;  // × letters of a word; whole phrase; × lives left
  var MAX_PH_T = 359999;                       // seconds (99:59:59)
  var FONT = {
    "A": [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "B": ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
    "C": [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
    "D": ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
    "E": ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
    "F": ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
    "G": [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".####"],
    "H": ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "I": [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
    "J": ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
    "K": ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
    "L": ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
    "M": ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
    "N": ["#...#", "#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#"],
    "O": [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
    "P": ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
    "Q": [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
    "R": ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
    "S": [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
    "T": ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
    "U": ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
    "V": ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
    "W": ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "#.#.#", ".#.#."],
    "X": ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
    "Y": ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
    "Z": ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
    "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
    "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
    "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
    "3": ["#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."],
    "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
    "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
    "6": ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."],
    "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
    "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
    "9": [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
    "Γ": ["#####", "#....", "#....", "#....", "#....", "#....", "#...."],
    "Δ": ["..#..", "..#..", ".#.#.", ".#.#.", "#...#", "#...#", "#####"],
    "Θ": [".###.", "#...#", "#...#", "#####", "#...#", "#...#", ".###."],
    "Λ": ["..#..", "..#..", ".#.#.", ".#.#.", "#...#", "#...#", "#...#"],
    "Ξ": ["#####", ".....", ".....", ".###.", ".....", ".....", "#####"],
    "Π": ["#####", "#...#", "#...#", "#...#", "#...#", "#...#", "#...#"],
    "Σ": ["#####", "#....", ".#...", "..#..", ".#...", "#....", "#####"],
    "Φ": ["..#..", ".###.", "#.#.#", "#.#.#", "#.#.#", ".###.", "..#.."],
    "Ψ": ["#.#.#", "#.#.#", "#.#.#", ".###.", "..#..", "..#..", "..#.."],
    "Ω": [".###.", "#...#", "#...#", "#...#", ".#.#.", ".#.#.", "##.##"],
    ".": [".....", ".....", ".....", ".....", ".....", ".##..", ".##.."],
    ",": [".....", ".....", ".....", ".....", ".##..", "..#..", ".#..."],
    "!": ["..#..", "..#..", "..#..", "..#..", "..#..", ".....", "..#.."],
    "?": [".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."],
    "'": ["..#..", "..#..", ".#...", ".....", ".....", ".....", "....."],
    "-": [".....", ".....", ".....", ".###.", ".....", ".....", "....."],
    ":": [".....", ".##..", ".##..", ".....", ".##..", ".##..", "....."],
    ";": [".....", ".##..", ".##..", ".....", ".##..", "..#..", ".#..."],
    "·": [".....", ".##..", ".##..", ".....", ".....", ".....", "....."]
  };
  // Greek capitals drawn with the Latin glyph of the same shape.
  var FONT_SAME = { "Α": "A", "Β": "B", "Ε": "E", "Ζ": "Z", "Η": "H", "Ι": "I", "Κ": "K", "Μ": "M",
    "Ν": "N", "Ο": "O", "Ρ": "P", "Τ": "T", "Υ": "Y", "Χ": "X" };
  // The daily phrase: proverbs and sayings in the public domain, in the
  // app's language (Greek for Greek, English otherwise). Each fits in
  // 3 lines of 12 (tests/breakout.test.js checks it).
  var PHRASES = {
    en: ["BETTER LATE THAN NEVER", "TIME IS MONEY", "PRACTICE MAKES PERFECT", "KNOWLEDGE IS POWER",
      "EASY COME, EASY GO", "HASTE MAKES WASTE", "LOOK BEFORE YOU LEAP", "SLOW AND STEADY WINS THE RACE",
      "ACTIONS SPEAK LOUDER THAN WORDS", "WELL BEGUN IS HALF DONE", "TWO HEADS ARE BETTER THAN ONE",
      "FORTUNE FAVOURS THE BOLD", "HOME SWEET HOME", "KNOW THYSELF", "LESS IS MORE", "SEIZE THE DAY",
      "ROME WAS NOT BUILT IN A DAY", "THE EARLY BIRD CATCHES THE WORM", "A STITCH IN TIME SAVES NINE",
      "MANY HANDS MAKE LIGHT WORK", "PATIENCE IS A VIRTUE", "HONESTY IS THE BEST POLICY", "LIVE AND LEARN",
      "TOMORROW IS ANOTHER DAY", "OUT OF SIGHT, OUT OF MIND", "EVERY CLOUD HAS A SILVER LINING",
      "STILL WATERS RUN DEEP", "BETTER SAFE THAN SORRY", "ALL'S WELL THAT ENDS WELL",
      "NO NEWS IS GOOD NEWS", "PRACTICE WHAT YOU PREACH", "OLD HABITS DIE HARD"],
    el: ["ΓΝΩΘΙ ΣΑΥΤΟΝ", "ΜΗΔΕΝ ΑΓΑΝ", "ΠΑΝ ΜΕΤΡΟΝ ΑΡΙΣΤΟΝ", "ΤΑ ΠΑΝΤΑ ΡΕΙ", "ΗΘΟΣ ΑΝΘΡΩΠΩ ΔΑΙΜΩΝ",
      "ΑΡΧΗ ΗΜΙΣΥ ΠΑΝΤΟΣ", "ΣΠΕΥΔΕ ΒΡΑΔΕΩΣ", "ΚΑΛΥΤΕΡΑ ΑΡΓΑ ΠΑΡΑ ΠΟΤΕ", "Η ΓΝΩΣΗ ΕΙΝΑΙ ΔΥΝΑΜΗ",
      "ΜΙΑ ΧΕΛΙΔΟΝΑ ΔΕΝ ΦΕΡΝΕΙ ΤΗΝ ΑΝΟΙΞΗ", "ΤΟ ΜΗΛΟ ΚΑΤΩ ΑΠ' ΤΗ ΜΗΛΙΑ ΘΑ ΠΕΣΕΙ", "ΟΠΟΙΟΣ ΒΙΑΖΕΤΑΙ ΣΚΟΝΤΑΦΤΕΙ",
      "ΚΑΘΕ ΕΜΠΟΔΙΟ ΓΙΑ ΚΑΛΟ", "Η ΥΓΕΙΑ ΕΙΝΑΙ ΤΟ ΠΑΝ", "ΤΟ ΚΑΛΟ ΠΡΑΓΜΑ ΑΡΓΕΙ ΝΑ ΓΙΝΕΙ", "ΤΑ ΠΟΛΛΑ ΛΟΓΙΑ ΕΙΝΑΙ ΦΤΩΧΕΙΑ",
      "ΕΝ ΟΙΔΑ ΟΤΙ ΟΥΔΕΝ ΟΙΔΑ", "ΜΟΛΩΝ ΛΑΒΕ", "ΕΥΡΗΚΑ!", "ΣΥΝ ΑΘΗΝΑ ΚΑΙ ΧΕΙΡΑ ΚΙΝΕΙ",
      "ΑΝΑΓΚΑ ΚΑΙ ΘΕΟΙ ΠΕΙΘΟΝΤΑΙ", "ΚΑΘΕ ΑΡΧΗ ΚΑΙ ΔΥΣΚΟΛΗ", "Η ΚΑΛΗ ΜΕΡΑ ΑΠ' ΤΟ ΠΡΩΙ ΦΑΙΝΕΤΑΙ",
      "ΧΑΛΕΠΑ ΤΑ ΚΑΛΑ", "ΟΥΔΕΝ ΚΡΥΠΤΟΝ ΥΠΟ ΤΟΝ ΗΛΙΟΝ", "ΑΛΛΑ ΛΟΓΙΑ ΝΑ ΑΓΑΠΙΟΜΑΣΤΕ", "ΚΑΛΗ ΑΡΧΗ, ΚΑΛΟ ΤΕΛΟΣ",
      "ΦΙΛΟΣ ΣΤΗΝ ΑΝΑΓΚΗ ΦΑΙΝΕΤΑΙ", "ΤΟ ΑΥΓΟ ΤΗΣ ΚΟΛΟΜΒΙΑΣ", "ΑΛΛΟΙ ΚΑΙΡΟΙ, ΑΛΛΑ ΗΘΗ"]
  };
  var PL_CACHE = { key: null, val: null };     // phraseLayout's last answer

  // ---------- 1. Constants, i18n, helpers ----------
  function appLang() {
    // orosI18n (../i18n.js): the full language code, a pack language included.
    if (window.orosI18n) return window.orosI18n.lang();
    try {
      var l = localStorage.getItem("oros-lang") ||
              (window.parent && window.parent.orosLang) || "en";
      return l === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  var LANG = appLang();

  var STRINGS = {
    en: {
      "app.name": "Breakout",
      "pow.on": "Power-ups", "pow.off": "No power-ups",
      "btn.pause": "Pause (P)", "btn.resume": "Resume (P)",
      "btn.new": "New game (N)",
      "btn.stats": "Records",
      "btn.sfxOn": "Sound on", "btn.sfxOff": "Sound off",
      "btn.start": "Start", "btn.again": "Play again", "btn.go": "Resume",
      "st.score": "Score", "st.best": "Best",
      "turn.ready": "Break every brick",
      "turn.run": "Level {l} · Lives {n}",
      "turn.paused": "Paused",
      "turn.over": "Game over",
      "hint.ready": "Mouse or ← → move the paddle\nClick or Space launches · P pause",
      "hint.readyTouch": "Drag to move the paddle\nTap to launch the ball",
      "hint.paused": "Paused",
      "cv.launch": "Space or click to launch",
      "cv.launchTouch": "Tap to launch",
      "cv.level": "Level {l}",
      "cv.lives": "Lives left: {n}",
      "cap.w": "Wide paddle", "cap.s": "Slow ball", "cap.l": "Extra life",
      "board.label": "Breakout field, level {l}, {b} bricks left",
      "live.start": "Game started",
      "live.paused": "Paused",
      "live.lost": "Ball lost, {n} lives left",
      "live.lost1": "Ball lost, 1 life left",
      "live.level": "Level {l}",
      "live.over": "Game over: {s} points",
      "res.title": "Game over",
      "res.points": "{s} points",
      "res.record": "New record!",
      "res.level": "Level reached",
      "res.best": "Best",
      "res.games": "Games",
      "res.close": "Close",
      "stats.title": "Records",
      "stats.head": "Best · level · games",
      "stats.reset": "Reset records",
      "stats.close": "Close",
      "stats.on": "best on {d}",
      "confirm.reset": "Delete the records on every device?",
      "confirm.yes": "Reset",
      "confirm.no": "Cancel",
      "toast.reset": "Records reset",
      "toast.newgame": "New game",
      "toast.undo": "Undo",
      "toast.over": "Game over: start a new game (N)",
      "toast.start": "Press Start (Space) first",
      "toast.save": "Could not save: storage is full",
      "mode.ph": "Phrase",
      "btn.phrase": "Choose the phrase",
      "turn.readyPh": "Break the phrase",
      "turn.phrase": "Phrase · Lives {n} · {t}",
      "cv.phrase": "Break the phrase",
      "board.labelPh": "Breakout field, the phrase {p}, {b} bricks left",
      "bar.label": "Words broken: {n} of {k}",
      "live.word": "Word broken: {w}",
      "live.won": "Phrase broken: {s} points in {t}",
      "res.won": "Phrase broken!",
      "res.time": "Time",
      "res.words": "Words broken",
      "res.bestT": "Best time",
      "res.own": "Not counted in the records (only today's phrase is)",
      "stats.phHead": "Today's phrase: best · games",
      "stats.ph": "Phrases broken · best time",
      "ph.title": "Phrase",
      "ph.daily": "Today's phrase",
      "ph.own": "Your own text",
      "ph.placeholder": "e.g. Happy birthday Anna",
      "ph.hint": "Up to 3 lines of 12 characters: Latin and Greek capitals, digits and . , ! ? ' - : ;",
      "ph.note": "The records count only today's phrase.",
      "ph.long": "Too long: it needs more than 3 lines of 12",
      "ph.empty": "Type a word or a phrase",
      "ph.play": "Play",
      "ph.cancel": "Cancel"
    },
    el: {
      "app.name": "Τουβλάκια",
      "pow.on": "Ενισχύσεις", "pow.off": "Χωρίς ενισχύσεις",
      "btn.pause": "Παύση (P)", "btn.resume": "Συνέχεια (P)",
      "btn.new": "Νέο παιχνίδι (N)",
      "btn.stats": "Ρεκόρ",
      "btn.sfxOn": "Ήχος ανοιχτός", "btn.sfxOff": "Ήχος κλειστός",
      "btn.start": "Έναρξη", "btn.again": "Ξανά", "btn.go": "Συνέχεια",
      "st.score": "Πόντοι", "st.best": "Ρεκόρ",
      "turn.ready": "Σπάσε όλα τα τουβλάκια",
      "turn.run": "Επίπεδο {l} · Ζωές {n}",
      "turn.paused": "Παύση",
      "turn.over": "Τέλος παιχνιδιού",
      "hint.ready": "Ποντίκι ή ← → για τη ρακέτα\nΚλικ ή Space ρίχνει την μπάλα · P παύση",
      "hint.readyTouch": "Σύρε για να κινήσεις τη ρακέτα\nΆγγιξε για να ρίξεις την μπάλα",
      "hint.paused": "Παύση",
      "cv.launch": "Space ή κλικ για ρίξιμο",
      "cv.launchTouch": "Άγγιξε για ρίξιμο",
      "cv.level": "Επίπεδο {l}",
      "cv.lives": "Ζωές που μένουν: {n}",
      "cap.w": "Φαρδιά ρακέτα", "cap.s": "Αργή μπάλα", "cap.l": "Μία ζωή ακόμη",
      "board.label": "Πεδίο Τουβλάκια, επίπεδο {l}, μένουν {b} τουβλάκια",
      "live.start": "Το παιχνίδι ξεκίνησε",
      "live.paused": "Παύση",
      "live.lost": "Χάθηκε η μπάλα, μένουν {n} ζωές",
      "live.lost1": "Χάθηκε η μπάλα, μένει 1 ζωή",
      "live.level": "Επίπεδο {l}",
      "live.over": "Τέλος: {s} πόντοι",
      "res.title": "Τέλος παιχνιδιού",
      "res.points": "{s} πόντοι",
      "res.record": "Νέο ρεκόρ!",
      "res.level": "Επίπεδο",
      "res.best": "Ρεκόρ",
      "res.games": "Παιχνίδια",
      "res.close": "Κλείσιμο",
      "stats.title": "Ρεκόρ",
      "stats.head": "Ρεκόρ · επίπεδο · παιχνίδια",
      "stats.reset": "Μηδενισμός ρεκόρ",
      "stats.close": "Κλείσιμο",
      "stats.on": "ρεκόρ στις {d}",
      "confirm.reset": "Να διαγραφούν τα ρεκόρ σε όλες τις συσκευές;",
      "confirm.yes": "Μηδενισμός",
      "confirm.no": "Άκυρο",
      "toast.reset": "Τα ρεκόρ μηδενίστηκαν",
      "toast.newgame": "Νέο παιχνίδι",
      "toast.undo": "Αναίρεση",
      "toast.over": "Τέλος: ξεκίνα νέο παιχνίδι (N)",
      "toast.start": "Πάτα πρώτα Έναρξη (Space)",
      "toast.save": "Δεν αποθηκεύτηκε: ο χώρος είναι γεμάτος",
      "mode.ph": "Φράση",
      "btn.phrase": "Διάλεξε φράση",
      "turn.readyPh": "Σπάσε τη φράση",
      "turn.phrase": "Φράση · Ζωές {n} · {t}",
      "cv.phrase": "Σπάσε τη φράση",
      "board.labelPh": "Πεδίο Τουβλάκια, η φράση {p}, μένουν {b} τουβλάκια",
      "bar.label": "Λέξεις που έσπασαν: {n} από {k}",
      "live.word": "Έσπασε η λέξη: {w}",
      "live.won": "Η φράση έσπασε: {s} πόντοι σε {t}",
      "res.won": "Η φράση έσπασε!",
      "res.time": "Χρόνος",
      "res.words": "Λέξεις που έσπασαν",
      "res.bestT": "Καλύτερος χρόνος",
      "res.own": "Δεν μετράει στα ρεκόρ (μετράει μόνο η φράση της ημέρας)",
      "stats.phHead": "Φράση της ημέρας: ρεκόρ · παιχνίδια",
      "stats.ph": "Φράσεις · καλύτερος χρόνος",
      "ph.title": "Φράση",
      "ph.daily": "Φράση της ημέρας",
      "ph.own": "Δικό σου κείμενο",
      "ph.placeholder": "π.χ. Χρόνια πολλά Άννα",
      "ph.hint": "Έως 3 γραμμές των 12 χαρακτήρων: λατινικά και ελληνικά κεφαλαία, ψηφία και . , ! ; ' - :",
      "ph.note": "Τα ρεκόρ μετρούν μόνο τη φράση της ημέρας.",
      "ph.long": "Πολύ μεγάλο: θέλει πάνω από 3 γραμμές των 12",
      "ph.empty": "Γράψε μια λέξη ή μια φράση",
      "ph.play": "Παίξε",
      "ph.cancel": "Άκυρο"
    }
  };
  if (window.orosI18n) window.orosI18n.table(STRINGS, "breakout", LANG);

  function t(key, params) {
    var p = STRINGS[LANG] || STRINGS.en;
    var str = p[key] !== undefined ? p[key] : (STRINGS.en[key] !== undefined ? STRINGS.en[key] : key);
    if (params) {
      Object.keys(params).forEach(function (k) {
        str = str.split("{" + k + "}").join(String(params[k]));
      });
    }
    return str;
  }

  function $(id) { return document.getElementById(id); }
  function cmpStr(x, y) { return x < y ? -1 : (x > y ? 1 : 0); }
  function isInt(v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v; }

  // crypto RNG in [0, 1)
  function rand() {
    var buf = new Uint32Array(2);
    crypto.getRandomValues(buf);
    return (buf[0] * 2097152 + (buf[1] >>> 11)) / 9007199254740992;
  }

  function dateStr(ts) {
    try {
      return new Date(ts).toLocaleDateString(window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB"),
        { day: "numeric", month: "short", year: "numeric" });
    } catch (e) { return ""; }
  }
  // Seconds → "m:ss" (or "h:mm:ss").
  function fmtT(sec) {
    var x = Math.max(0, Math.floor(sec || 0)), h = Math.floor(x / 3600), m = Math.floor(x / 60) % 60, ss = x % 60;
    return (h ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (ss < 10 ? "0" : "") + ss;
  }
  function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function fmt(n) { return Number(n).toLocaleString(window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-US")); }
  function isNum(v) { return typeof v === "number" && isFinite(v); }

  // BOOT MARKER
  var SCRIPT_V = "";
  (function () {
    var m = ((document.currentScript && document.currentScript.src) || "")
      .match(/[?&]v=([^&#]+)/);
    SCRIPT_V = m ? m[1] : "";
    document.documentElement.lang = LANG;
    console.log("breakout.js v" + (SCRIPT_V || "?") + " boot");
  })();

  // ---------- 2. Game model ----------
  // g = { pow (power-ups on), level (0-based; LEVELS[level % 8]),
  //       bricks[BROWS*BCOLS] (hits left, 0 = none), score, lives,
  //       px (paddle centre), speed (ball, units / s),
  //       ball { x, y, dx, dy (unit direction), stuck, off (x on the paddle) },
  //       wideT, slowT (power-up seconds left), caps[{ x, y, k: w|s|l }],
  //       over }
  // Every function returns a new object; the inputs stay untouched.

  // ---------- Phrase mode: pure helpers ----------
  // Capitals without accents, only the characters the font draws, one
  // space between words ("Καλή αρχή!" → "ΚΑΛΗ ΑΡΧΗ!").
  function normPhrase(s) {
    if (typeof s !== "string") return "";
    s = s.slice(0, PH_MAX * 2);
    try { s = s.normalize("NFD"); } catch (e) {}
    s = s.replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[\u2018\u2019\u02bc`´]/g, "'");
    var out = "";
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (/\s/.test(ch)) { if (out && out.charAt(out.length - 1) !== " ") out += " "; continue; }
      if (FONT[ch] || FONT_SAME[ch]) out += ch;
    }
    return out.trim().slice(0, PH_MAX).trim();
  }

  // Words onto lines of at most PH_LEN (a longer word is cut), or null
  // when it needs more than PH_LINES lines or nothing is left.
  function wrapPhrase(s) {
    var text = normPhrase(s);
    if (!text) return null;
    var lines = [], cur = "";
    text.split(" ").forEach(function (w) {
      while (w.length > PH_LEN) {
        if (cur) { lines.push(cur); cur = ""; }
        lines.push(w.slice(0, PH_LEN));
        w = w.slice(PH_LEN);
      }
      if (!w) return;
      if (!cur) cur = w;
      else if (cur.length + 1 + w.length <= PH_LEN) cur += " " + w;
      else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    return lines.length && lines.length <= PH_LINES ? lines : null;
  }

  function glyphOf(ch) { return FONT[ch] || FONT[FONT_SAME[ch]] || null; }

  // The bricks of a phrase: { cols, rows, bw, bh, left, top (the grid),
  // mask[] (1 = a pixel brick), own[] (letter index or -1),
  // letters[{ ch, w }], words[] (text), wordPx[] (pixels per word) }.
  // Each line is centred; the pixels are square and as big as fit.
  function phraseLayout(lines) {
    var key = lines.join("\n");
    if (PL_CACHE.key === key) return PL_CACHE.val;
    var maxLen = 0;
    lines.forEach(function (l) { maxLen = Math.max(maxLen, l.length); });
    var cols = maxLen * 6 - 1, rows = lines.length * 8 - 1;
    var cell = Math.max(4, Math.min(PH_CELL_MAX, Math.floor((W - 2 * PH_MARGIN) / cols)));
    var n = cols * rows, mask = [], own = [], letters = [], words = [], wordPx = [];
    for (var i = 0; i < n; i++) { mask.push(0); own.push(-1); }
    lines.forEach(function (line, li) {
      var off = Math.floor((maxLen - line.length) * 6 / 2), inWord = false;
      for (var c = 0; c < line.length; c++) {
        var ch = line.charAt(c);
        if (ch === " ") { inWord = false; continue; }
        if (!inWord) { words.push(""); wordPx.push(0); inWord = true; }
        var w = words.length - 1, gl = glyphOf(ch), idx = letters.length;
        words[w] += ch;
        letters.push({ ch: ch, w: w });
        for (var y = 0; y < 7; y++) for (var x = 0; x < 5; x++) {
          if (gl[y].charAt(x) !== "#") continue;
          var k = (li * 8 + y) * cols + off + c * 6 + x;
          mask[k] = 1; own[k] = idx; wordPx[w]++;
        }
      }
    });
    var val = { cols: cols, rows: rows, bw: cell, bh: cell, left: (W - cols * cell) / 2, top: BTOP,
                mask: mask, own: own, letters: letters, words: words, wordPx: wordPx };
    PL_CACHE.key = key; PL_CACHE.val = val;
    return val;
  }

  function geoOf(g) { return g && g.ph ? phraseLayout(g.ph.lines) : GEO; }

  // Per word: 1 once all its pixels are broken.
  function litWords(g) {
    var L = phraseLayout(g.ph.lines), left = L.wordPx.map(function () { return 0; });
    for (var i = 0; i < g.bricks.length; i++) if (g.bricks[i] > 0 && L.own[i] >= 0) left[L.letters[L.own[i]].w]++;
    return left.map(function (n) { return n ? 0 : 1; });
  }

  // The day's phrase: the same on every device on the same date.
  function dailyPhrase(lang, day) {
    var list = PHRASES[lang === "el" ? "el" : "en"], s = "breakout:" + day, h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return list[h % list.length];
  }

  // ph = { src: "d" (the day's phrase) | "o" (own text), day, text, lines, t (s), lit[] }
  function freshPhrase(src, text, day) {
    var lines = wrapPhrase(text);
    if (!lines) return null;
    var L = phraseLayout(lines);
    return { src: src === "o" ? "o" : "d", day: isInt(day) ? day : 0, text: lines.join(" "), lines: lines, t: 0,
             lit: L.words.map(function () { return 0; }) };
  }

  // The bricks of a level (0-based; after the 8th they repeat).
  function levelBricks(level) {
    var rows = LEVELS[level % LEVELS.length], out = [];
    for (var r = 0; r < BROWS; r++) for (var c = 0; c < BCOLS; c++) {
      var ch = rows[r] ? rows[r].charAt(c) : ".";
      out.push(ch >= "1" && ch <= "3" ? +ch : 0);
    }
    return out;
  }

  // Ball speed at the start of a level: a little faster each level,
  // +15% each time the 8 levels repeat.
  function levelSpeed(level) {
    return Math.min(MAX_V - 120, (300 + 15 * (level % LEVELS.length)) * (1 + 0.15 * Math.floor(level / LEVELS.length)));
  }

  function paddleW(g) { return g.wideT > 0 ? PADDLE_WIDE : PADDLE_W; }

  function stuckBall(px) { return { x: px, y: PADDLE_Y - R, dx: 0, dy: -1, stuck: true, off: 0 }; }

  // ph (optional): a phrase from freshPhrase(); its pixels are the bricks.
  function freshGame(pow, ph) {
    var g = { pow: !!pow, level: 0, bricks: levelBricks(0), score: 0, lives: LIVES, px: W / 2,
              speed: levelSpeed(0), ball: stuckBall(W / 2), wideT: 0, slowT: 0, caps: [], over: false };
    if (ph) { g.ph = ph; g.bricks = phraseLayout(ph.lines).mask.slice(); }
    return g;
  }

  function copyGame(g) {
    var o = {};
    for (var k in g) if (Object.prototype.hasOwnProperty.call(g, k)) o[k] = g[k];
    o.ball = {};
    for (k in g.ball) if (Object.prototype.hasOwnProperty.call(g.ball, k)) o.ball[k] = g.ball[k];
    o.caps = g.caps.map(function (c) { return { x: c.x, y: c.y, k: c.k }; });
    if (g.ph) o.ph = { src: g.ph.src, day: g.ph.day, text: g.ph.text, lines: g.ph.lines, t: g.ph.t, lit: g.ph.lit.slice() };
    return o;
  }

  function bricksLeft(bricks) {
    var n = 0;
    for (var i = 0; i < bricks.length; i++) if (bricks[i] > 0) n++;
    return n;
  }

  // The brick (index) the ball's box at (x, y) overlaps most, or -1.
  // geo: the grid (default the classic one; geoOf(g) for a phrase).
  function brickAt(bricks, x, y, geo) {
    var q = geo || GEO;
    var c0 = Math.floor((x - R - q.left) / q.bw), c1 = Math.floor((x + R - q.left) / q.bw);
    var r0 = Math.floor((y - R - q.top) / q.bh), r1 = Math.floor((y + R - q.top) / q.bh);
    var best = -1, area = 0;
    for (var r = Math.max(0, r0); r <= Math.min(q.rows - 1, r1); r++) {
      for (var c = Math.max(0, c0); c <= Math.min(q.cols - 1, c1); c++) {
        if (!bricks[r * q.cols + c]) continue;
        var bx = q.left + c * q.bw, by = q.top + r * q.bh;
        var ox = Math.min(x + R, bx + q.bw) - Math.max(x - R, bx);
        var oy = Math.min(y + R, by + q.bh) - Math.max(y - R, by);
        if (ox > 0 && oy > 0 && ox * oy > area) { area = ox * oy; best = r * q.cols + c; }
      }
    }
    return best;
  }

  // Direction after the paddle: rel = -1 (left edge) … 1 (right edge).
  function paddleBounce(rel) {
    var a = Math.max(-1, Math.min(1, rel)) * MAX_ANGLE;
    return { dx: Math.sin(a), dy: -Math.cos(a) };
  }

  // Launch from the paddle at 10°–25° off vertical, either side.
  function launchDir(rnd) {
    var a = (10 + 15 * rnd()) * Math.PI / 180 * (rnd() < 0.5 ? -1 : 1);
    return { dx: Math.sin(a), dy: -Math.cos(a) };
  }

  // One brick hit: one hit less, 10 points; a broken brick may drop a
  // power-up (when they are on).
  function hitBrick(n, i, ev, rnd) {
    n.bricks[i]--;
    n.score = Math.min(MAX_SCORE, n.score + 10);
    ev.hits++;
    if (n.bricks[i] > 0) return;
    ev.broke++;
    if (n.pow && rnd() < (n.ph ? PH_CAP_CHANCE : CAP_CHANCE)) {
      var p = rnd(), k = p < 0.45 ? "w" : (p < 0.8 ? "s" : "l"), q = geoOf(n);
      n.caps.push({ x: q.left + (i % q.cols + 0.5) * q.bw, y: q.top + (Math.floor(i / q.cols) + 0.5) * q.bh, k: k });
    }
  }

  // Back on the paddle for a new life or level; power-ups end.
  function resetBall(n) {
    n.ball = stuckBall(n.px);
    n.caps = [];
    n.wideT = 0;
    n.slowT = 0;
    n.speed = levelSpeed(n.level);
  }

  // Does this brick hit turn the ball? A classic brick always does; a
  // phrase pixel only every PH_PIERCE-th time (pixels are small and
  // many, so the ball cuts through a few before it turns).
  function bounces(n, b) {
    if (!n.ph) return true;
    b.pc = ((b.pc | 0) + 1) % PH_PIERCE;
    return b.pc === 0;
  }

  // One physics step of DT seconds.
  // inp = { dir: -1 | 0 | 1 (keys), target: x | null (pointer), launch }
  // Returns { g, ev: { hits, broke, wall, paddle, caught, lost, cleared, over,
  //                     words (phrase words lit in this step), won (phrase broken) } }.
  function step(g, inp, rnd) {
    var ev = { hits: 0, broke: 0, wall: false, paddle: false, caught: null, lost: false, cleared: false, over: false,
               words: [], won: false };
    if (g.over) return { g: g, ev: ev };
    var n = copyGame(g), i;
    n.wideT = Math.max(0, n.wideT - DT);
    n.slowT = Math.max(0, n.slowT - DT);
    var pw = paddleW(n);
    // paddle
    if (inp.target !== null && inp.target !== undefined && isNum(inp.target)) {
      var d = inp.target - n.px, lim = PADDLE_PTR_V * DT;
      n.px += Math.max(-lim, Math.min(lim, d));
    } else if (inp.dir) n.px += inp.dir * PADDLE_V * DT;
    n.px = Math.max(pw / 2, Math.min(W - pw / 2, n.px));
    // falling power-ups
    var kept = [];
    n.caps.forEach(function (c) {
      c.y += CAP_V * DT;
      if (c.y + CAP_R >= PADDLE_Y && c.y - CAP_R <= PADDLE_Y + PADDLE_H &&
          c.x + CAP_R >= n.px - pw / 2 && c.x - CAP_R <= n.px + pw / 2) {
        ev.caught = c.k;
        if (c.k === "w") n.wideT = WIDE_S;
        else if (c.k === "s") n.slowT = SLOW_S;
        else n.lives = Math.min(MAX_LIVES, n.lives + 1);
      } else if (c.y - CAP_R < H) kept.push(c);
    });
    n.caps = kept;
    pw = paddleW(n);
    n.px = Math.max(pw / 2, Math.min(W - pw / 2, n.px));
    var b = n.ball;
    if (b.stuck) {
      b.x = Math.max(R, Math.min(W - R, n.px + b.off));
      b.y = PADDLE_Y - R;
      if (!inp.launch) return { g: n, ev: ev };
      var l = launchDir(rnd);
      b.dx = l.dx; b.dy = l.dy; b.stuck = false;
    }
    if (n.ph) n.ph.t = Math.min(MAX_PH_T, n.ph.t + DT);   // the time counts while the ball flies
    var geo = geoOf(n);
    // ball: sub-steps of at most SUB units, x then y, so it never skips a brick
    var v = n.speed * (n.slowT > 0 ? SLOW_F : 1), dist = v * DT;
    var subs = Math.max(1, Math.ceil(dist / SUB)), h = dist / subs;
    n.bricks = n.bricks.slice();
    for (var s = 0; s < subs; s++) {
      b.x += b.dx * h;
      if (b.x - R < 0) { b.x = R; b.dx = Math.abs(b.dx); ev.wall = true; }
      else if (b.x + R > W) { b.x = W - R; b.dx = -Math.abs(b.dx); ev.wall = true; }
      i = brickAt(n.bricks, b.x, b.y, geo);
      if (i >= 0) { if (bounces(n, b)) { b.x -= b.dx * h; b.dx = -b.dx; } hitBrick(n, i, ev, rnd); }
      b.y += b.dy * h;
      if (b.y - R < 0) { b.y = R; b.dy = Math.abs(b.dy); ev.wall = true; }
      i = brickAt(n.bricks, b.x, b.y, geo);
      if (i >= 0) { if (bounces(n, b)) { b.y -= b.dy * h; b.dy = -b.dy; } hitBrick(n, i, ev, rnd); }
      // the paddle: only from above, while the ball comes down
      if (b.dy > 0 && b.y + R >= PADDLE_Y && b.y - R <= PADDLE_Y + PADDLE_H &&
          b.x + R >= n.px - pw / 2 && b.x - R <= n.px + pw / 2 && b.y - b.dy * h + R <= PADDLE_Y + 1) {
        var nd = paddleBounce((b.x - n.px) / (pw / 2 + R));
        b.dx = nd.dx; b.dy = nd.dy;
        b.y = PADDLE_Y - R;
        n.speed = Math.min(MAX_V, Math.max(n.speed, levelSpeed(n.level)) + 3);
        ev.paddle = true;
      }
      if (b.y - R > H) break;
    }
    if (n.ph && ev.broke) {
      var lit = litWords(n), L = phraseLayout(n.ph.lines);
      lit.forEach(function (on, w) {
        if (!on || n.ph.lit[w]) return;
        n.ph.lit[w] = 1;
        ev.words.push(w);
        n.score = Math.min(MAX_SCORE, n.score + PH_WORD * L.words[w].length);
      });
      if (!bricksLeft(n.bricks)) {
        // the whole phrase: the game is won
        ev.cleared = ev.won = ev.over = true;
        n.score = Math.min(MAX_SCORE, n.score + PH_DONE + PH_LIFE * n.lives);
        n.over = n.won = true;
        n.caps = [];
        return { g: n, ev: ev };
      }
    }
    if (ev.broke && !bricksLeft(n.bricks)) {
      ev.cleared = true;
      n.score = Math.min(MAX_SCORE, n.score + 100 * (n.level + 1));
      n.level = Math.min(MAX_LEVEL, n.level + 1);
      n.bricks = levelBricks(n.level);
      resetBall(n);
      return { g: n, ev: ev };
    }
    if (b.y - R > H) {
      ev.lost = true;
      n.lives--;
      resetBall(n);
      if (n.lives <= 0) { n.lives = 0; n.over = true; ev.over = true; }
    }
    return { g: n, ev: ev };
  }

  // ---------- 3. Synced data ----------
  // data = {
  //   ver: 1,
  //   br: <reset stamp>,                                       // max-merged
  //   rows: { <deviceId>: { b: <epoch>,
  //                         s: { p1|p0: { n: best, ts: when, v: best level, g: games },
  //                              ph: { n, ts, v: 1, g, w: phrases broken, t: best time (s, 0 = none) } } } }
  // }
  // ph counts only the day's phrase (an own text is practice).
  // Each device only ever writes ITS OWN row; a row counts from epoch b.
  // Merge per row: the newer epoch wins; equal epochs take, per key,
  // the better best (higher n, then the earlier ts) and the higher v, g.
  // Rows older than br drop. A join (symmetric, associative, idempotent).
  var data = null;
  var deviceId = null;

  function defaultData() { return { ver: DATA_VER, br: 0, rows: {} }; }

  // ph (the phrase key) also keeps w and t; the other keys never do.
  function normCell(v, ph) {
    if (!v || typeof v !== "object" || !isInt(v.n) || !isInt(v.ts) || !isInt(v.g) || !isInt(v.v) ||
        v.n < 0 || v.n > MAX_SCORE || v.ts < 0 || v.g < 1 || v.v < 1 || v.v > MAX_LEVEL + 1) return null;
    if (!ph) return { n: v.n, ts: v.ts, v: v.v, g: v.g };
    var w = isInt(v.w) && v.w >= 0 ? Math.min(v.w, v.g) : 0;
    var t = isInt(v.t) && v.t > 0 && v.t <= MAX_PH_T && w > 0 ? v.t : 0;
    return { n: v.n, ts: v.ts, v: 1, g: v.g, w: w, t: t };
  }

  function normRow(row) {
    if (!row || typeof row !== "object" || !isInt(row.b) || row.b < 0) return null;
    var s = {}, any = false;
    KEYS.forEach(function (k) {
      var c = normCell(row.s && row.s[k], k === "ph");
      if (c) { s[k] = c; any = true; }
    });
    return any ? { b: row.b, s: s } : null;
  }

  function joinCell(a, c, ph) {
    var best = (a.n !== c.n) ? (a.n > c.n ? a : c) : (a.ts <= c.ts ? a : c);
    var o = { n: best.n, ts: best.ts, v: Math.max(a.v, c.v), g: Math.max(a.g, c.g) };
    if (!ph) return o;
    o.v = 1;
    o.w = Math.max(a.w, c.w);
    o.t = a.t && c.t ? Math.min(a.t, c.t) : (a.t || c.t);
    return o;
  }

  function joinRows(x, y) {
    if (x.b !== y.b) return x.b > y.b ? x : y;
    var s = {};
    KEYS.forEach(function (k) {
      var a = x.s[k], c = y.s[k];
      if (!a && !c) return;
      s[k] = (a && c) ? joinCell(a, c, k === "ph") : normCell(a || c, k === "ph");
    });
    return { b: x.b, s: s };
  }

  function mergeBreakout(A, B) {
    var a = A || {}, b = B || {};
    var br = Math.max(isInt(a.br) ? a.br : 0, isInt(b.br) ? b.br : 0);
    var rows = {};
    [a.rows || {}, b.rows || {}].forEach(function (m) {
      if (typeof m !== "object") return;
      Object.keys(m).forEach(function (id) {
        var r = normRow(m[id]);
        if (!r || r.b < br) return;
        rows[id] = rows[id] ? joinRows(rows[id], r) : r;
      });
    });
    var sorted = {};
    Object.keys(rows).sort(cmpStr).forEach(function (id) {
      var r = rows[id], s = {};
      KEYS.forEach(function (k) { if (r.s[k]) s[k] = r.s[k]; });
      sorted[id] = { b: r.b, s: s };
    });
    return { ver: DATA_VER, br: br, rows: sorted };
  }

  // Best score (and when), best level and games for a key, across every device.
  // ph: also the phrases broken w and the best time t (0 = none).
  function totals(key) {
    var out = { n: 0, ts: 0, v: 0, g: 0, w: 0, t: 0 };
    Object.keys(data.rows).forEach(function (id) {
      var c = data.rows[id].s[key];
      if (!c) return;
      out.g += c.g;
      if (c.w) out.w += c.w;
      if (c.t && (!out.t || c.t < out.t)) out.t = c.t;
      if (c.n > out.n || (c.n === out.n && c.n > 0 && c.ts < out.ts)) { out.n = c.n; out.ts = c.ts; }
      if (c.v > out.v) out.v = c.v;
    });
    return out;
  }

  function load() {
    var raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) {}
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && parsed.rows && typeof parsed.rows === "object") {
          data = mergeBreakout(parsed, parsed);
          return;
        }
      } catch (e) {}
      try { localStorage.setItem(STORAGE_KEY + "-broken", raw); } catch (e) {}
      try { console.error("[orOS] breakout: unreadable data copied to " + STORAGE_KEY + "-broken"); } catch (e) {}
    }
    data = defaultData();
  }

  var saveFailShown = false;
  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      saveFailShown = false;
    } catch (e) {
      if (!saveFailShown) { saveFailShown = true; showToast(t("toast.save")); }   // R30
    }
    if (window.__orosSyncApi) window.__orosSyncApi.dirty();
  }

  function ensureDeviceId() {
    try { deviceId = localStorage.getItem(DEVICE_KEY); } catch (e) {}
    if (!deviceId || !/^[a-z0-9]{6,32}$/.test(deviceId)) {
      deviceId = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      try { localStorage.setItem(DEVICE_KEY, deviceId); } catch (e) {}
    }
  }

  // Counts a finished game; returns true on a new record.
  // won / secs: a phrase broken whole, and in how many seconds.
  function countGame(key, score, levelNo, won, secs) {
    var before = totals(key).n;
    var row = data.rows[deviceId];
    if (!row || row.b < data.br) row = { b: data.br, s: {} };   // new epoch after a reset
    row = { b: row.b, s: JSON.parse(JSON.stringify(row.s)) };
    var c = row.s[key] || { n: 0, ts: 0, v: 1, g: 0 };
    var prevC = c;
    c = { n: c.n, ts: c.ts, v: Math.max(c.v, levelNo), g: c.g + 1 };
    if (key === "ph") {
      c.v = 1;
      c.w = (prevC.w || 0) + (won ? 1 : 0);
      c.t = prevC.t || 0;
      var sec = Math.max(1, Math.floor(secs || 0));   // as fmtT shows it
      if (won && (!c.t || sec < c.t)) c.t = Math.min(MAX_PH_T, sec);
    }
    if (score > c.n) { c.n = score; c.ts = Date.now(); }
    row.s[key] = c;
    data.rows[deviceId] = row;
    data = mergeBreakout(data, data);
    save();
    return score > 0 && score > before;
  }

  // ---------- 4. Device-local prefs + session ----------
  // pow: power-ups (classic); ph: Phrase mode on; src: "d" the day's
  // phrase | "o" own text; own: the own text as typed (this device only).
  var prefs = { pow: true, ph: false, src: "d", own: "" };

  function loadPrefs() {
    try {
      var p = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
      if (!p || typeof p !== "object") return;
      if (typeof p.pow === "boolean") prefs.pow = p.pow;
      if (typeof p.ph === "boolean") prefs.ph = p.ph;
      if (p.src === "d" || p.src === "o") prefs.src = p.src;
      if (typeof p.own === "string") prefs.own = p.own.slice(0, PH_MAX * 2);
      if (prefs.src === "o" && !wrapPhrase(prefs.own)) prefs.src = "d";
    } catch (e) {}
  }
  function savePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
  }
  function keyOf(pow) { return pow ? "p1" : "p0"; }
  // The records key of a game: its phrase, or its power-up choice.
  function modeOf(g) { return g && g.ph ? "ph" : keyOf(g ? g.pow : prefs.pow); }

  // Today's day number (the Daily calendar: 1 Jan 2026 = 0, local date).
  function todayNo() {
    if (window.orosDaily) return window.orosDaily.today();
    var d = new Date();
    return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2026, 0, 1)) / 86400000);
  }
  // A new phrase as the prefs ask: the own text, else (or when it no
  // longer fits) the day's phrase.
  function prefPhrase() {
    var day = todayNo();
    if (prefs.src === "o") {
      var o = freshPhrase("o", prefs.own, day);
      if (o) return o;
    }
    return freshPhrase("d", dailyPhrase(LANG, day), day);
  }
  function newFromPrefs() { return prefs.ph ? freshGame(true, prefPhrase()) : freshGame(prefs.pow); }

  var game = null;

  // A saved phrase is rebuilt from its text (never trusted as stored).
  function sessionPhrase(p) {
    if (!p || typeof p !== "object" || (p.src !== "d" && p.src !== "o") || typeof p.text !== "string" ||
        !isInt(p.day) || !isNum(p.t) || p.t < 0 || p.t > MAX_PH_T || !Array.isArray(p.lit)) return null;
    var f = freshPhrase(p.src, p.text, p.day);
    if (!f || f.text !== p.text || p.lit.length !== f.lit.length) return null;
    f.t = p.t;
    f.lit = p.lit.map(function (x) { return x === 1 ? 1 : 0; });
    return f;
  }
  function validSession(g) {
    var ph = g && g.ph !== undefined ? sessionPhrase(g.ph) : null;
    if (g && g.ph !== undefined && !ph) return false;
    var nb = ph ? phraseLayout(ph.lines).mask.length : BROWS * BCOLS;
    if (!g || typeof g !== "object" || typeof g.pow !== "boolean" || !isInt(g.level) || g.level < 0 ||
        g.level > MAX_LEVEL || !Array.isArray(g.bricks) || g.bricks.length !== nb ||
        !isInt(g.score) || g.score < 0 || g.score > MAX_SCORE || !isInt(g.lives) || g.lives < 1 ||
        g.lives > MAX_LIVES || !isNum(g.px) || g.px < 0 || g.px > W || !isNum(g.speed) || g.speed <= 0 ||
        g.speed > MAX_V || !isNum(g.wideT) || g.wideT < 0 || !isNum(g.slowT) || g.slowT < 0 ||
        !Array.isArray(g.caps) || g.caps.length > 40) return false;
    var mask = ph ? phraseLayout(ph.lines).mask : null;
    for (var i = 0; i < g.bricks.length; i++) {
      if (!isInt(g.bricks[i]) || g.bricks[i] < 0 || g.bricks[i] > (mask ? mask[i] : 3)) return false;
    }
    if (!bricksLeft(g.bricks)) return false;
    for (i = 0; i < g.caps.length; i++) {
      var c = g.caps[i];
      if (!c || !isNum(c.x) || !isNum(c.y) || "wsl".indexOf(c.k) < 0 || c.k.length !== 1) return false;
    }
    var b = g.ball;
    return !!(b && isNum(b.x) && isNum(b.y) && isNum(b.dx) && isNum(b.dy) && typeof b.stuck === "boolean" &&
      isNum(b.off) && Math.abs(b.dx * b.dx + b.dy * b.dy - 1) < 0.01 && b.x >= 0 && b.x <= W && b.y >= -R && b.y <= H + R);
  }
  function loadSession() {
    try {
      var g = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
      if (validSession(g)) {
        var out = { pow: g.pow, level: g.level, bricks: g.bricks, score: g.score, lives: g.lives, px: g.px,
                 speed: g.speed,
                 ball: { x: g.ball.x, y: g.ball.y, dx: g.ball.dx, dy: g.ball.dy, stuck: g.ball.stuck, off: g.ball.off },
                 wideT: g.wideT, slowT: g.slowT,
                 caps: g.caps.map(function (c) { return { x: c.x, y: c.y, k: c.k }; }), over: false };
        if (g.ph !== undefined) out.ph = sessionPhrase(g.ph);
        return out;
      }
    } catch (e) {}
    return null;
  }
  function saveSession() {
    try {
      if (game && !game.over && (state === "run" || state === "paused" || state === "count")) {
        localStorage.setItem(SESSION_KEY, JSON.stringify(game));
      } else {
        localStorage.removeItem(SESSION_KEY);
      }
    } catch (e) {}
  }

  // ---------- 5. Game flow ----------
  // state: ready (waiting for Start) → run ⇄ paused (resume via count
  // 3-2-1) → over.
  var state = "ready";
  var acc = 0, lastT = 0, raf = 0;
  var countTimer = null, countN = 0;
  var input = { left: false, right: false, target: null, launch: false };
  var banner = null;           // { text, sub, t0 } level / life message on the canvas
  var lastSave = 0;
  var shownSec = -1;           // the phrase clock last shown

  function inProgress() { return state === "run" || state === "paused" || state === "count"; }

  // A game in progress is never lost silently: Undo toast (R14).
  function newGame(announce) {
    var prev = inProgress() && game ? copyGame(game) : null;
    if (inProgress()) pause(true);
    stopLoop();
    closeDialogs();
    game = newFromPrefs();
    state = "ready";
    banner = null;
    resultPending = false;
    saveSession();
    renderAll();
    if (prev) {
      undoToast(t("toast.newgame"), function () {
        prefs.pow = prev.pow; prefs.ph = !!prev.ph; savePrefs();
        game = prev;
        state = "paused";
        saveSession();
        renderAll();
      });
    } else if (announce) live(t("toast.newgame"));
  }

  function begin(launch) {
    if (state !== "ready") return;
    state = "run";
    input.launch = !!launch;
    banner = { text: game.ph ? t("cv.phrase") : t("cv.level", { l: game.level + 1 }), t0: nowMs() };
    saveSession();
    live(t("live.start"));
    startLoop();
    renderAll();
  }

  function pause(quiet) {
    if (state === "run") stopLoop();
    if (state === "run" || state === "count") {
      clearTimeout(countTimer);
      state = "paused";
      input.left = input.right = input.launch = false;
      saveSession();
      if (!quiet) { live(t("live.paused")); renderAll(); }
    }
  }

  function resume() {
    if (state !== "paused") return;
    state = "count";
    countN = 3;
    renderAll();
    clearTimeout(countTimer);
    countTimer = setTimeout(function tickDown() {
      countN--;
      if (countN > 0) { renderOverlay(); countTimer = setTimeout(tickDown, 600); return; }
      if (document.visibilityState === "hidden") { state = "paused"; renderAll(); return; }
      state = "run";
      input.launch = false;
      startLoop();
      renderAll();
    }, 600);
  }

  function togglePause() {
    if (state === "run") pause();
    else if (state === "paused") resume();
    else if (state === "ready") showToast(t("toast.start"));
    else if (state === "over") showToast(t("toast.over"));
  }

  // Space / click / tap / Up: launch a waiting ball, else nothing.
  function launch() {
    if (state === "ready") { begin(true); return; }
    if (state === "over") { showToast(t("toast.over")); return; }   // R28
    if (state === "run" && game.ball.stuck) input.launch = true;
  }

  function startLoop() {
    stopLoop();
    acc = 0;
    lastT = nowMs();
    raf = requestAnimationFrame(frame);
  }
  function stopLoop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function frame() {
    raf = 0;
    if (state !== "run") return;
    var now = nowMs(), dt = Math.min(250, now - lastT);
    lastT = now;
    acc += dt / 1000;
    while (acc >= DT && state === "run") {
      acc -= DT;
      var dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      var res = step(game, { dir: dir, target: dir ? null : input.target, launch: input.launch }, rand);
      if (input.launch && !res.g.ball.stuck) { input.launch = false; banner = null; sfx("paddle"); saveSession(); }
      if (game.ball.stuck && !res.g.ball.stuck) input.launch = false;
      game = res.g;
      afterStep(res.ev);
    }
    if (state === "run" && now - lastSave > 2000) { lastSave = now; saveSession(); }
    if (state === "run" && game.ph && Math.floor(game.ph.t) !== shownSec) renderStatus();   // the clock
    draw();
    if (state === "run") raf = requestAnimationFrame(frame);
  }

  function afterStep(ev) {
    if (ev.hits) { sfx(ev.broke ? "break" : "hit"); renderStatus(); }
    else if (ev.paddle) sfx("paddle");
    else if (ev.wall) sfx("wall");
    if (ev.caught) { sfx("power"); live(t("cap." + ev.caught)); banner = { text: t("cap." + ev.caught), t0: nowMs(), short: true }; renderStatus(); }
    if (ev.words.length) {
      if (!ev.won) sfx("word");
      live(ev.words.map(function (w) { return t("live.word", { w: phraseLayout(game.ph.lines).words[w] }); }).join(". "));
      renderPhraseBar();
      renderStatus();
    }
    if (ev.over) { finish(); return; }
    if (ev.cleared) {
      sfx("level");
      live(t("live.level", { l: game.level + 1 }));
      banner = { text: t("cv.level", { l: game.level + 1 }), t0: nowMs() };
      saveSession();
      renderStatus();
    } else if (ev.lost) {
      sfx("lost");
      live(game.lives === 1 ? t("live.lost1") : t("live.lost", { n: game.lives }));
      banner = { text: t("cv.lives", { n: game.lives }), t0: nowMs() };
      saveSession();
      renderStatus();
    }
  }

  function finish() {
    stopLoop();
    input.left = input.right = input.launch = false;
    state = "over";
    // A phrase game counts only with the day's phrase of today (an own
    // text, or a phrase kept from another day, is practice).
    var counted = !game.ph || (game.ph.src === "d" && game.ph.day === todayNo());
    var rec = counted ? countGame(modeOf(game), game.score, game.level + 1, !!game.won, game.ph ? game.ph.t : 0) : false;
    saveSession();
    renderAll();
    if (game.won) {
      live(t("live.won", { s: fmt(game.score), t: fmtT(game.ph.t) }));
      sfx("level");
    } else {
      live(t("live.over", { s: fmt(game.score) }));
      sfx("over");
    }
    lastRec = rec;
    resultPending = true;
    resultTimer = setTimeout(resultDialog, 700);
  }

  // ---------- 6. Render ----------
  function renderAll() {
    renderToolbar();
    renderPhraseBar();
    renderStatus();
    renderOverlay();
    draw();
  }

  function renderToolbar() {
    var mode = modeOf(game);
    [].forEach.call(document.querySelectorAll("#pow-seg .seg-btn"), function (b) {
      var on = b.getAttribute("data-mode") === mode;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var pb = $("pause-btn"), paused = state === "paused";
    pb.innerHTML = paused ? UI_ICONS.play : UI_ICONS.pause;
    pb.setAttribute("aria-label", t(paused ? "btn.resume" : "btn.pause"));
    pb.title = t(paused ? "btn.resume" : "btn.pause");
    pb.disabled = !(state === "run" || state === "paused");
    $("phrase-btn").hidden = mode !== "ph";
    paintSfxBtn();
  }

  // The words of the phrase; a broken word lights up (accent, full
  // strength, a tick for screen readers and colour-blind eyes).
  function renderPhraseBar() {
    var bar = $("phrase-bar");
    bar.hidden = !(game && game.ph);
    if (bar.hidden) return;
    var L = phraseLayout(game.ph.lines), n = 0;
    bar.textContent = "";
    L.words.forEach(function (w, i) {
      var on = game.ph.lit[i] === 1;
      if (on) n++;
      var sp = el("span", "ph-word" + (on ? " lit" : ""), w);
      bar.appendChild(sp);
    });
    bar.setAttribute("aria-label", t("bar.label", { n: n, k: L.words.length }));
  }

  function renderStatus() {
    if (!game) return;
    $("score").textContent = fmt(game.score);
    $("best").textContent = fmt(totals(modeOf(game)).n);
    var msg, run = game.ph ? t("turn.phrase", { n: game.lives, t: fmtT(game.ph.t) }) :
      t("turn.run", { l: game.level + 1, n: game.lives });
    if (game.ph) shownSec = Math.floor(game.ph.t);
    if (state === "run" || state === "count") msg = run;
    else if (state === "paused") msg = t("turn.paused") + " · " + run;
    else if (state === "over") msg = game.won ? t("res.won") + " · " + fmtT(game.ph.t) : t("turn.over");
    else msg = t(game.ph ? "turn.readyPh" : "turn.ready");
    $("turn").textContent = msg;
    $("turn").className = state === "over" ? "done" : "";
    $("board").setAttribute("aria-label", game.ph ?
      t("board.labelPh", { p: game.ph.text, b: bricksLeft(game.bricks) }) :
      t("board.label", { l: game.level + 1, b: bricksLeft(game.bricks) }));
  }

  var coarse = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  function renderOverlay() {
    var ov = $("overlay"), sb = $("start-btn"), cn = $("count"), hint = $("hint");
    ov.hidden = state === "run";
    $("field").classList.toggle("idle", state !== "run");
    cn.hidden = state !== "count";
    cn.textContent = state === "count" ? String(countN) : "";
    sb.hidden = state === "count";
    var label = state === "over" ? "btn.again" : (state === "ready" ? "btn.start" : "btn.go");
    sb.innerHTML = UI_ICONS.play + "<span>" + t(label) + "</span>" +
      (coarse ? "" : (state === "paused" ? "<kbd>P</kbd>" : "<kbd>Space</kbd>"));
    hint.hidden = !(state === "ready" || state === "paused");
    hint.textContent = state === "ready" ? t(coarse ? "hint.readyTouch" : "hint.ready") : t("hint.paused");
  }

  var scale = 1;               // CSS px per logical unit
  function layoutBoard() {
    var wrap = $("board-wrap"), field = $("field");
    var cs = getComputedStyle(wrap);
    var aw = wrap.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2;
    var ah = wrap.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 2;
    if (aw <= 0 || ah <= 0) return;
    scale = Math.max(0.4, Math.min(aw / W, ah / H, 1.4));
    var fw = Math.floor(W * scale), fh = Math.floor(H * scale);
    scale = fw / W;
    field.style.setProperty("--fw", fw + "px");
    field.style.setProperty("--fh", fh + "px");
    var cv = $("board"), dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(fw * dpr);
    cv.height = Math.round(fh * dpr);
    cv.style.width = fw + "px";
    cv.style.height = fh + "px";
    draw();
  }

  var COLORS = {};
  function readColors() {
    var cs = getComputedStyle(document.documentElement);
    ["--accent", "--accent-hover", "--panel-bg", "--bg-desktop", "--border", "--text-dim", "--text", "--bg",
     "--danger", "--br1", "--br2", "--br3", "--cap-slow"].forEach(function (v) {
      COLORS[v] = cs.getPropertyValue(v).trim();
    });
  }

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  var reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var BRICK_FALLBACK = ["#4fa3e0", "#e8a33a", "#d9576b"];

  // Draw in logical units; the transform scales to CSS px × devicePixelRatio.
  function draw() {
    var cv = $("board");
    if (!cv || !game || !cv.width) return;
    var ctx = cv.getContext("2d"), k = cv.width / W;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = COLORS["--bg-desktop"] || "#1a1712";
    ctx.fillRect(0, 0, W, H);
    // phrase pixels: each letter in its own colour
    if (game.ph) drawPhrase(ctx);
    // bricks (colour by hits left; a hit 3-brick shows a crack)
    else for (var r = 0; r < BROWS; r++) for (var c = 0; c < BCOLS; c++) {
      var v = game.bricks[r * BCOLS + c];
      if (!v) continue;
      var x = BLEFT + c * BW, y = BTOP + r * BH;
      ctx.fillStyle = COLORS["--br" + v] || BRICK_FALLBACK[v - 1];
      rr(ctx, x + 1.5, y + 1.5, BW - 3, BH - 3, 3);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.25)";
      ctx.fillRect(x + 4, y + 3, BW - 8, 3);
      if (v >= 2) {
        ctx.fillStyle = "rgba(0,0,0,0.22)";
        for (var d = 0; d < v; d++) ctx.fillRect(x + BW / 2 - (v - 1) * 4 + d * 8 - 1.5, y + BH / 2, 3, 3);
      }
    }
    // power-ups
    game.caps.forEach(function (cp) {
      ctx.fillStyle = cp.k === "w" ? (COLORS["--accent"] || "#d4af37") :
        (cp.k === "s" ? (COLORS["--cap-slow"] || "#3fc6d8") : (COLORS["--danger"] || "#e06c75"));
      rr(ctx, cp.x - 16, cp.y - CAP_R, 32, CAP_R * 2, CAP_R);
      ctx.fill();
      ctx.fillStyle = COLORS["--bg"] || "#14120d";
      ctx.font = "800 13px Nunito, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(cp.k === "w" ? "↔" : (cp.k === "s" ? "S" : "+1"), cp.x, cp.y + 1);
    });
    // paddle
    var pw = paddleW(game);
    ctx.fillStyle = COLORS["--accent"] || "#d4af37";
    rr(ctx, game.px - pw / 2, PADDLE_Y, pw, PADDLE_H, PADDLE_H / 2);
    ctx.fill();
    if (game.wideT > 0 && game.wideT < 3 && Math.floor(game.wideT * 4) % 2 === 0) {
      ctx.strokeStyle = COLORS["--text"] || "#f0ead9";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    // ball
    ctx.fillStyle = game.slowT > 0 ? (COLORS["--cap-slow"] || "#3fc6d8") : (COLORS["--text"] || "#f0ead9");
    ctx.beginPath();
    ctx.arc(game.ball.x, game.ball.y, R, 0, Math.PI * 2);
    ctx.fill();
    // lives (small balls, bottom left)
    ctx.fillStyle = COLORS["--text-dim"] || "#a89f8a";
    for (var l = 0; l < game.lives; l++) {
      ctx.beginPath();
      ctx.arc(16 + l * 16, H - 14, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // banner (level / lives / power-up) and the launch hint
    if (state === "run" || state === "count" || state === "paused") {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      if (banner && (!banner.short || nowMs() - banner.t0 < 1500)) {
        ctx.fillStyle = COLORS["--accent"] || "#d4af37";
        ctx.font = "800 " + (banner.short ? 22 : 30) + "px Nunito, system-ui, sans-serif";
        ctx.fillText(banner.text, W / 2, H * 0.55);
      }
      if (game.ball.stuck && state === "run") {
        ctx.fillStyle = COLORS["--text-dim"] || "#a89f8a";
        ctx.font = "700 17px Nunito, system-ui, sans-serif";
        ctx.fillText(t(coarse ? "cv.launchTouch" : "cv.launch"), W / 2, H * 0.55 + 36);
      }
    }
  }

  var LETTER_COLORS = ["--br1", "--br2", "--br3", "--accent", "--cap-slow", "--danger"];
  var LETTER_FALLBACK = ["#4fa3e0", "#e8a33a", "#d9576b", "#d4af37", "#3fc6d8", "#e06c75"];
  function drawPhrase(ctx) {
    var L = phraseLayout(game.ph.lines), q = L.bw, inset = q >= 8 ? 1 : 0.5;
    // over: the broken pixels come back faint, so the phrase shows whole
    var ghost = state === "over";
    for (var i = 0; i < game.bricks.length; i++) {
      if (!L.mask[i] || (!game.bricks[i] && !ghost)) continue;
      var li = L.own[i], k = li % LETTER_COLORS.length;
      ctx.globalAlpha = game.bricks[i] ? 1 : 0.35;
      var x = L.left + (i % L.cols) * q, y = L.top + Math.floor(i / L.cols) * q;
      ctx.fillStyle = COLORS[LETTER_COLORS[k]] || LETTER_FALLBACK[k];
      rr(ctx, x + inset, y + inset, q - 2 * inset, q - 2 * inset, Math.min(2, q / 4));
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function live(msg) {
    var n = $("live");
    if (!n) return;
    n.textContent = "";
    setTimeout(function () { n.textContent = msg; }, 30);
  }

  // ---------- 7. Dialogs ----------
  function closeDialogs() {
    [].forEach.call(document.querySelectorAll("dialog[open]"), function (d) { d.close(); });
  }
  function makeDialog(id) {
    var stale = document.getElementById(id);
    if (stale) stale.remove();
    var dlg = document.createElement("dialog");
    dlg.id = id;
    dlg.className = "mm-dlg";
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", function () {
      parkToast();
      setTimeout(function () { dlg.remove(); }, 0);
    });
    return dlg;
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function row(k, v) {
    var r = el("div", "dlg-row");
    r.appendChild(el("span", "", k));
    r.appendChild(el("strong", "", v));
    return r;
  }
  // A records row; ts (when the best was set) shows under the label.
  function statRow(k, v, ts) {
    var r = row(k, v);
    if (ts) r.firstChild.appendChild(el("small", "dlg-date", t("stats.on", { d: dateStr(ts) })));
    return r;
  }
  function button(label, cls, fn) {
    var b = el("button", "dlg-btn" + (cls ? " " + cls : ""), label);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }

  // Shown once per game, 0.7 s after the end (Space shows it at once).
  var lastRec = false, resultPending = false, resultTimer = null;
  function resultDialog() {
    clearTimeout(resultTimer);
    if (!resultPending || state !== "over" || !game) return;     // replaced meanwhile
    resultPending = false;
    var s = totals(modeOf(game));
    var dlg = makeDialog("breakout-result");
    if (game.ph) {
      // the phrase whole, with the time and the score
      var L = phraseLayout(game.ph.lines), lit = 0;
      game.ph.lit.forEach(function (x) { lit += x; });
      dlg.appendChild(el("div", "dlg-title", (game.won ? t("res.won") : t("res.title")) + " · " +
        t(game.ph.src === "d" ? "ph.daily" : "ph.own")));
      var box = el("div", "dlg-phrase");
      game.ph.lines.forEach(function (line) { box.appendChild(el("div", "", line)); });
      dlg.appendChild(box);
      dlg.appendChild(el("div", "dlg-hero", t("res.points", { s: fmt(game.score) })));
      if (lastRec) dlg.appendChild(el("div", "dlg-badge", t("res.record")));
      dlg.appendChild(row(t("res.time"), fmtT(game.ph.t)));
      dlg.appendChild(row(t("res.words"), lit + " / " + L.words.length));
      if (game.ph.src === "d" && game.ph.day === todayNo()) {
        dlg.appendChild(row(t("res.best"), fmt(s.n)));
        if (s.t) dlg.appendChild(row(t("res.bestT"), fmtT(s.t)));
      } else dlg.appendChild(el("div", "dlg-sub", t("res.own")));
    } else {
      dlg.appendChild(el("div", "dlg-title", t("res.title") + " · " + t(game.pow ? "pow.on" : "pow.off")));
      dlg.appendChild(el("div", "dlg-hero", t("res.points", { s: fmt(game.score) })));
      if (lastRec) dlg.appendChild(el("div", "dlg-badge", t("res.record")));
      dlg.appendChild(row(t("res.level"), String(game.level + 1)));
      dlg.appendChild(row(t("res.best"), fmt(s.n)));
      dlg.appendChild(row(t("res.games"), fmt(s.g)));
    }
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("res.close"), "", function () { dlg.close(); }));
    var again = button(t("btn.again"), "primary", function () { dlg.close(); newGame(false); });
    acts.appendChild(again);
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
    again.focus();
  }

  function statsDialog() {
    pause();
    var dlg = makeDialog("breakout-stats");
    dlg.appendChild(el("div", "dlg-title", t("stats.title")));
    dlg.appendChild(el("div", "dlg-sub", t("stats.head")));
    var empty = true;
    [true, false].forEach(function (pow) {
      var s = totals(keyOf(pow));
      if (s.g) empty = false;
      dlg.appendChild(statRow(t(pow ? "pow.on" : "pow.off"), s.g ? fmt(s.n) + " · " + s.v + " · " + fmt(s.g) : "–", s.n ? s.ts : 0));
    });
    // Phrase (the day's phrase only): best · games, then broken · best time
    var p = totals("ph");
    if (p.g) empty = false;
    dlg.appendChild(el("div", "dlg-sub", t("stats.phHead")));
    dlg.appendChild(statRow(t("mode.ph"), p.g ? fmt(p.n) + " · " + fmt(p.g) : "–", p.n ? p.ts : 0));
    dlg.appendChild(row(t("stats.ph"), p.g ? fmt(p.w) + " · " + (p.t ? fmtT(p.t) : "–") : "–"));
    var acts = el("div", "dlg-actions");
    var reset = button(t("stats.reset"), "danger", function () {
      dlg.close();
      confirmDialog(t("confirm.reset"), resetRecords);
    });
    reset.disabled = empty;
    acts.appendChild(reset);
    var close = button(t("stats.close"), "primary", function () { dlg.close(); });
    acts.appendChild(close);
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
    close.focus();
  }

  // Phrase: the day's phrase or an own text (up to 3 lines of 12),
  // with a preview of the lines it makes. Play starts a new game with it.
  function phraseDialog() {
    pause();
    var dlg = makeDialog("breakout-phrase");
    dlg.appendChild(el("div", "dlg-title", t("ph.title")));
    var src = prefs.src, day = todayNo();
    var seg = el("div", "seg ph-seg");
    seg.setAttribute("role", "group");
    var bD = el("button", "seg-btn", t("ph.daily")), bO = el("button", "seg-btn", t("ph.own"));
    bD.type = bO.type = "button";
    seg.appendChild(bD); seg.appendChild(bO);
    dlg.appendChild(seg);
    var ta = document.createElement("textarea");
    ta.id = "ph-text";
    ta.className = "ph-input";
    ta.rows = 3;
    ta.maxLength = PH_MAX * 2;
    ta.value = prefs.own;
    ta.setAttribute("placeholder", t("ph.placeholder"));
    ta.setAttribute("aria-label", t("ph.own"));
    ta.setAttribute("spellcheck", "false");
    dlg.appendChild(ta);
    var prev = el("div", "dlg-phrase ph-preview");
    prev.setAttribute("aria-live", "polite");
    dlg.appendChild(prev);
    var msg = el("div", "dlg-sub ph-msg");
    dlg.appendChild(msg);
    dlg.appendChild(el("div", "ph-note", t("ph.hint")));
    dlg.appendChild(el("div", "ph-note", t("ph.note")));
    var acts = el("div", "dlg-actions");
    acts.appendChild(button(t("ph.cancel"), "", function () { dlg.close(); }));
    var play = button(t("ph.play"), "primary", function () {
      var lines = src === "o" ? wrapPhrase(ta.value) : ["ok"];
      if (!lines) return;
      prefs.ph = true;
      prefs.src = src;
      if (src === "o") prefs.own = ta.value.slice(0, PH_MAX * 2);
      savePrefs();
      dlg.close();
      newGame(true);
    });
    acts.appendChild(play);
    dlg.appendChild(acts);
    function paint() {
      [[bD, "d"], [bO, "o"]].forEach(function (x) {
        x[0].classList.toggle("active", src === x[1]);
        x[0].setAttribute("aria-pressed", src === x[1] ? "true" : "false");
      });
      ta.hidden = src !== "o";
      var lines = src === "o" ? wrapPhrase(ta.value) : wrapPhrase(dailyPhrase(LANG, day));
      prev.textContent = "";
      (lines || []).forEach(function (line) { prev.appendChild(el("div", "", line)); });
      prev.hidden = !lines;
      msg.textContent = lines ? "" : t(normPhrase(ta.value) ? "ph.long" : "ph.empty");
      msg.hidden = !!lines;
      play.disabled = !lines;
    }
    bD.addEventListener("click", function () { src = "d"; paint(); });
    bO.addEventListener("click", function () { src = "o"; paint(); ta.focus(); });
    ta.addEventListener("input", paint);
    paint();
    document.body.appendChild(dlg);
    dlg.showModal();
    if (src === "o") ta.focus(); else play.focus();
  }

  function confirmDialog(msg, onYes) {
    var dlg = makeDialog("breakout-confirm");
    dlg.appendChild(el("div", "dlg-msg", msg));
    var acts = el("div", "dlg-actions");
    var no = button(t("confirm.no"), "", function () { dlg.close(); });
    acts.appendChild(no);
    acts.appendChild(button(t("confirm.yes"), "danger", function () { dlg.close(); onYes(); }));
    dlg.appendChild(acts);
    document.body.appendChild(dlg);
    dlg.showModal();
    no.focus();
  }

  // Reset = a new epoch: every device drops rows older than br and
  // starts its own row again from zero.
  function resetRecords() {
    data.br = Math.max(Date.now(), data.br + 1);
    data = mergeBreakout(data, data);
    save();
    renderStatus();
    showToast(t("toast.reset"));
  }

  // ---------- 8. Toasts ----------
  function showToast(text) {
    try {
      var n = (window.parent && window.parent.orosNotifs) || window.orosNotifs;
      if (n && typeof n.transient === "function" &&
          n.transient({ ns: "breakout", title: String(text) })) return;
    } catch (e) {}
    localToast(text, null);
  }

  // Undo toasts stay local (the closure never leaves the frame), 8 s.
  function undoToast(text, onUndo) { localToast(text, onUndo); }

  var toastTimer = null;
  function localToast(text, onUndo) {
    var box = $("toast");
    if (!box) return;
    hostToast();
    box.innerHTML = "";
    box.classList.remove("show");
    box.appendChild(el("span", "", text));
    if (onUndo) {
      var b = el("button", "", t("toast.undo"));
      b.type = "button";
      b.addEventListener("click", function () {
        box.classList.remove("show");
        clearTimeout(toastTimer);
        onUndo();
      });
      box.appendChild(b);
    }
    void box.offsetWidth;
    box.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.remove("show"); }, onUndo ? 8000 : 4000);
  }
  function hostToast() {
    var box = $("toast"), d = document.querySelector("dialog[open]");
    if (box && d && box.parentNode !== d) d.appendChild(box);
  }
  function parkToast() {
    var box = $("toast");
    if (box && box.parentNode !== document.body) document.body.appendChild(box);
  }

  // ---------- 9. Sound ----------
  var audio = null;
  function sfxOn() {
    try { return localStorage.getItem(SFX_KEY) === "1"; } catch (e) { return false; }
  }
  function tone(freq, start, dur, type, vol) {
    var o = audio.createOscillator(), g = audio.createGain();
    o.type = type || "sine";
    o.frequency.value = freq;
    var t0 = audio.currentTime + start;
    g.gain.setValueAtTime(vol || 0.18, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(audio.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function sfx(kind) {
    if (window.orosHaptics) window.orosHaptics.cue(kind);   // F8: optional vibration, its own switch
    if (!sfxOn()) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audio) audio = new AC();
      if (audio.state === "suspended") audio.resume();
      if (kind === "paddle") tone(440, 0, 0.05, "square", 0.06);
      else if (kind === "wall") tone(300, 0, 0.03, "square", 0.04);
      else if (kind === "hit") tone(620, 0, 0.05, "triangle", 0.12);
      else if (kind === "break") tone(880, 0, 0.06, "triangle", 0.13);
      else if (kind === "power") { tone(660, 0, 0.08, "sine", 0.14); tone(990, 0.07, 0.12, "sine", 0.12); }
      else if (kind === "lost") { tone(260, 0, 0.12, "triangle", 0.16); tone(180, 0.1, 0.2, "triangle", 0.14); }
      else if (kind === "word") { tone(784, 0, 0.09, "sine", 0.12); tone(1175, 0.06, 0.16, "sine", 0.1); }
      else if (kind === "level") { [523, 659, 784, 1047].forEach(function (f, k) { tone(f, k * 0.09, 0.18, "triangle", 0.14); }); }
      else if (kind === "over") { [330, 262, 196, 147].forEach(function (f, k) { tone(f, k * 0.13, 0.22, "triangle", 0.16); }); }
    } catch (e) { /* no audio → silent */ }
  }

  // ---------- Toolbar icons (R9: injected by JS) ----------
  var UI_ICONS = {
    pause: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5v14M15 5v14"/></svg>',
    play:  '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
    new:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    stats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>',
    sfxOn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
    phrase:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V5h12v2M10 5v14M7 19h6"/><path d="M15 13h6M18 13v6"/></svg>',
    sfxOff:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M22 9l-6 6M16 9l6 6"/></svg>'
  };
  function paintSfxBtn() {
    var b = $("sfx-btn"), on = sfxOn();
    b.innerHTML = on ? UI_ICONS.sfxOn : UI_ICONS.sfxOff;
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.setAttribute("aria-label", t(on ? "btn.sfxOn" : "btn.sfxOff"));
    b.title = t(on ? "btn.sfxOn" : "btn.sfxOff");
  }

  // ---------- 10. Input ----------
  function wireKeyboard() {
    document.addEventListener("keydown", function (e) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;   // never steal OS combos
      if (document.querySelector("dialog[open]")) return;
      var tag = (document.activeElement && document.activeElement.tagName) || "";
      if (tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA") return;
      var code = e.code, a = document.activeElement, busy = state === "run" || state === "count";
      if (code === "ArrowLeft" || code === "KeyA" || code === "ArrowRight" || code === "KeyD") {
        e.preventDefault();
        if (state === "ready") begin(false);
        else if (state === "over") { if (!e.repeat) showToast(t("toast.over")); return; }
        if (code === "ArrowLeft" || code === "KeyA") input.left = true; else input.right = true;
        input.target = null;
        return;
      }
      if (e.repeat) return;
      if (code === "ArrowUp" || code === "KeyW") { e.preventDefault(); launch(); return; }
      if (code === "KeyN") { e.preventDefault(); newGame(true); return; }
      if (code === "KeyP" || code === "Escape") { e.preventDefault(); togglePause(); return; }
      if (code === "Space" || code === "Enter") {
        // a focused toolbar or dialog button keeps its own Space / Enter
        if (a && a.tagName === "BUTTON" && a.id !== "start-btn" && !busy) return;
        e.preventDefault();
        if (a && a.tagName === "BUTTON") a.blur();
        if (state === "run") { if (game.ball.stuck) launch(); else pause(); }
        else if (state === "paused") resume();
        else if (state === "over") { if (resultPending) resultDialog(); else newGame(false); }
        else if (state === "ready") begin(true);
      }
    });
    document.addEventListener("keyup", function (e) {
      if (e.code === "ArrowLeft" || e.code === "KeyA") input.left = false;
      else if (e.code === "ArrowRight" || e.code === "KeyD") input.right = false;
    });

    // Contract Β: forward Ctrl+Alt+Shift shortcuts to the shell (capture)
    document.addEventListener("keydown", function (e) {
      if (!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey) return;
      var p = null;
      try { p = window.parent; } catch (err) { return; }
      if (!(p && p !== window && p.orosShortcuts &&
            typeof p.orosShortcuts.handle === "function")) return;
      if (p.orosShortcuts.handle(e)) e.stopPropagation();
    }, true);
  }

  // Mouse: the paddle follows the pointer over the field, a click
  // launches. Touch / pen: drag anywhere (the paddle moves with the
  // finger, not under it), a tap launches.
  var drag = null;
  function logicalX(e) {
    var r = $("board").getBoundingClientRect();
    return (e.clientX - r.left) / r.width * W;
  }
  function wirePointer() {
    var field = $("field");
    field.addEventListener("pointermove", function (e) {
      if (state !== "run") return;
      if (e.pointerType === "mouse") { input.target = logicalX(e); return; }
      if (!drag || e.pointerId !== drag.id) return;
      var x = logicalX(e);
      if (Math.abs(x - drag.x0) * scale > 6) drag.moved = true;
      input.target = drag.px0 + (x - drag.x0) * 1.2;
    });
    field.addEventListener("pointerdown", function (e) {
      if (e.target.closest && e.target.closest("button")) return;
      if (e.pointerType === "mouse") {
        if (e.button !== 0) return;
        if (state === "run") { input.target = logicalX(e); launch(); }
        else if (state === "ready") begin(true);
        return;
      }
      drag = { id: e.pointerId, x0: logicalX(e), px0: game.px, t: nowMs(), moved: false };
      try { field.setPointerCapture(e.pointerId); } catch (err) {}
    });
    var end = function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var was = drag;
      drag = null;
      input.target = null;
      if (e.type === "pointercancel") return;
      if (!was.moved && nowMs() - was.t < 400) {
        if (state === "ready") begin(true);
        else launch();
      }
    };
    field.addEventListener("pointerup", end);
    field.addEventListener("pointercancel", end);
    field.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") input.target = null; });
  }

  // ---------- 11. Sync slice + palette ----------
  var PAL_VARS = ["--bg", "--bg-desktop", "--bar-bg", "--text", "--text-dim",
                  "--accent", "--accent-hover", "--accent-soft", "--accent-ink",
                  "--panel-bg", "--border", "--shadow", "--danger"];

  function inheritPalette() {
    try {
      var pRoot = window.parent.document.documentElement;
      document.documentElement.setAttribute("data-theme",
        pRoot.getAttribute("data-theme") || "dark");
      var cs = window.parent.getComputedStyle(pRoot);
      PAL_VARS.forEach(function (v) {
        var val = cs.getPropertyValue(v).trim();
        if (val) document.documentElement.style.setProperty(v, val);
      });
    } catch (e) { /* standalone */ }
    readColors();
    draw();
  }

  function watchPalette() {
    try {
      new MutationObserver(inheritPalette).observe(
        window.parent.document.documentElement,
        { attributes: true, attributeFilter: ["data-skin", "data-theme"] }
      );
    } catch (e) { /* standalone */ }
  }

  function syncApi() {
    try { return (window.parent && window.parent.orosSync) || window.orosSync || null; }
    catch (e) { return window.orosSync || null; }
  }

  function registerSync() {
    // LOCAL FIRST: load() has already run (boot order).
    var api = syncApi();
    window.__orosSyncApi = {
      _suppress: false,
      dirty: function () {
        if (this._suppress) return;
        if (api && typeof api.markDirty === "function") api.markDirty();
      }
    };
    if (!api || typeof api.registerSlice !== "function") return;
    api.registerSlice("breakout", sliceGet, sliceSet, STORAGE_KEY, mergeBreakout);
  }

  function sliceGet() {
    return mergeBreakout(data, data);   // canonical copy (R26)
  }

  function sliceSet(incoming) {
    if (!incoming || typeof incoming !== "object" || !incoming.rows) return;
    window.__orosSyncApi._suppress = true;   // R6: a pull never marks dirty
    try {
      data = mergeBreakout(incoming, incoming);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
    } finally {
      window.__orosSyncApi._suppress = false;
    }
    renderStatus();
    // no toast on merge (sync feedback = taskbar dot)
  }

  // ---------- 12. Wiring & boot ----------
  function applyI18n() {
    [].forEach.call(document.querySelectorAll("[data-i18n]"), function (n) {
      n.textContent = t(n.getAttribute("data-i18n"));
    });
  }

  function paintStatic() {
    [["new-btn", "new", "btn.new"], ["stats-btn", "stats", "btn.stats"], ["phrase-btn", "phrase", "btn.phrase"]].forEach(function (x) {
      var b = $(x[0]);
      b.innerHTML = UI_ICONS[x[1]];
      b.setAttribute("aria-label", t(x[2]));
      b.title = t(x[2]);
    });
    paintSfxBtn();
  }

  // A mode change starts a new game with it (Undo toast if one was on).
  // mode: p1 power-ups | p0 no power-ups | ph Phrase.
  function setMode(mode) {
    if (game && mode === modeOf(game) && state === "ready") return;   // visible active state
    if (mode === "ph") prefs.ph = true;
    else { prefs.ph = false; prefs.pow = mode === "p1"; }
    savePrefs();
    newGame(true);
  }

  function wire() {
    [].forEach.call(document.querySelectorAll("#pow-seg .seg-btn"), function (b) {
      b.addEventListener("click", function () { setMode(b.getAttribute("data-mode")); b.blur(); });
    });
    $("pause-btn").addEventListener("click", function () { togglePause(); $("pause-btn").blur(); });
    $("new-btn").addEventListener("click", function () { newGame(true); $("new-btn").blur(); });
    $("start-btn").addEventListener("click", function () {
      $("start-btn").blur();
      if (state === "over") newGame(false);
      else if (state === "ready") begin(false);
      else resume();
    });
    $("stats-btn").addEventListener("click", statsDialog);
    $("phrase-btn").addEventListener("click", phraseDialog);
    $("sfx-btn").addEventListener("click", function () {
      try { localStorage.setItem(SFX_KEY, sfxOn() ? "0" : "1"); } catch (e) {}
      paintSfxBtn();
      sfx("break");   // audible confirmation when turned on
    });
    wirePointer();

    var relayout = function () { layoutBoard(); };
    if (window.ResizeObserver) new ResizeObserver(relayout).observe($("board-wrap"));
    else window.addEventListener("resize", relayout);

    // Hidden or blurred → paused (the game is saved); it waits for Resume.
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") pause();
    });
    window.addEventListener("blur", function () { pause(); });
    window.addEventListener("pagehide", function () { pause(true); saveSession(); });

    wireKeyboard();
  }

  function boot() {
    load();
    ensureDeviceId();
    loadPrefs();
    applyI18n();
    paintStatic();
    wire();
    registerSync();
    inheritPalette();
    watchPalette();
    game = loadSession();
    // The Game Center's "Break today's phrase" opens { phrase: true }:
    // a game in progress is kept, else the day's phrase waits for Start.
    var tg = window.orosDaily ? window.orosDaily.takeTarget("breakout") : null;
    if (!game && tg && tg.phrase === true) { prefs.ph = true; prefs.src = "d"; savePrefs(); }
    if (game) { prefs.pow = game.pow; prefs.ph = !!game.ph; state = "paused"; }
    else { game = newFromPrefs(); state = "ready"; }
    layoutBoard();
    renderAll();
  }

  boot();
})();
