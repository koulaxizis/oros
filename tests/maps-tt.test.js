// Maps T10: my timetables (KTEL, ferries) — maps/tt-core.js
const test = require("node:test");
const assert = require("node:assert");
const T = require("../maps/tt-core.js");

test("tt-core version", () => { assert.strictEqual(T.VER, "1.0.0"); });

test("times: H:MM, H.MM, pm, not dates or long numbers", () => {
  assert.deepStrictEqual(T.parseTimes("07:30 9.15 14:05, 21.45"), ["07:30", "09:15", "14:05", "21:45"]);
  assert.deepStrictEqual(T.parseTimes("Ισχύει από 12.05.2026 έως 30.09.2026"), []);
  assert.deepStrictEqual(T.parseTimes("7.05 μ.μ. και 12:10 π.μ."), ["00:10", "19:05"]);
  assert.deepStrictEqual(T.parseTimes("3:15pm"), ["15:15"]);
  assert.deepStrictEqual(T.parseTimes("τηλ. 2610 623 886, 25:00, 12:61"), []);
  assert.deepStrictEqual(T.parseTimes("08:00 08:00 06:15"), ["06:15", "08:00"]);
});

test("days: ranges, lists, words in three languages", () => {
  assert.strictEqual(T.parseDays("Δευτέρα - Παρασκευή"), 31);
  assert.strictEqual(T.parseDays("Mon–Fri"), 31);
  assert.strictEqual(T.parseDays("Mo-Fr"), 31);
  assert.strictEqual(T.parseDays("Καθημερινές"), 31);
  assert.strictEqual(T.parseDays("Καθημερινά"), 127);
  assert.strictEqual(T.parseDays("daily"), 127);
  assert.strictEqual(T.parseDays("täglich"), 127);
  assert.strictEqual(T.parseDays("Σάββατο και Κυριακή"), 96);
  assert.strictEqual(T.parseDays("Σαββατοκύριακο"), 96);
  assert.strictEqual(T.parseDays("Κυριακές και αργίες"), 64);
  assert.strictEqual(T.parseDays("Fri - Mon"), 1 | 16 | 32 | 64);
  assert.strictEqual(T.parseDays("Tue, Thu"), 2 | 8);
  assert.strictEqual(T.parseDays("so do it"), 0);
  assert.strictEqual(T.parseDays("Από Αθήνα προς Πάτρα"), 0);
});

test("sections: both directions of a timetable photo", () => {
  const text = [
    "ΚΤΕΛ ΑΧΑΪΑΣ",
    "ΑΘΗΝΑ - ΠΑΤΡΑ",
    "Δευτέρα - Παρασκευή",
    "06:00 07:30 09:00",
    "10:30 12:00",
    "",
    "ΠΑΤΡΑ - ΑΘΗΝΑ",
    "Καθημερινά",
    "05.30 07.00 08.30",
    "Ισχύει από 12.05.2026"
  ].join("\n");
  const s = T.parseSections(text);
  assert.strictEqual(s.length, 2);
  assert.strictEqual(s[0].from, "ΑΘΗΝΑ"); assert.strictEqual(s[0].to, "ΠΑΤΡΑ");
  assert.strictEqual(s[0].days, 31);
  assert.deepStrictEqual(s[0].times, ["06:00", "07:30", "09:00", "10:30", "12:00"]);
  assert.strictEqual(s[1].from, "ΠΑΤΡΑ"); assert.strictEqual(s[1].days, 127);
  assert.deepStrictEqual(s[1].times, ["05:30", "07:00", "08:30"]);
  assert.strictEqual(T.guessMode(text), "coach");
  assert.strictEqual(T.guessMode("Πλοίο Πειραιάς → Νάξος"), "ferry");
  assert.deepStrictEqual(T.ends("Πειραιάς → Νάξος"), { from: "Πειραιάς", to: "Νάξος" });
  assert.deepStrictEqual(T.ends("Από Ραφήνα προς Άνδρο"), { from: "Ραφήνα", to: "Άνδρο" });
  assert.strictEqual(T.ends("Ωράριο"), null);
  const f = T.parseSections("PIRAEUS - NAXOS\nFerry daily\n07:25 13:00 17:30");
  assert.deepStrictEqual([f[0].title, f[0].days, f[0].times.length], ["PIRAEUS - NAXOS", 127, 3]);
  // times without a heading: one section
  assert.deepStrictEqual(T.parseSections("8:00 9:00").map((x) => x.times), [["08:00", "09:00"]]);
});

test("slice: put, normalize, caps and safe values", () => {
  let r = T.put({}, { name: " ΚΤΕΛ <b>Πάτρα</b> ", mode: "coach", times: ["9:00", "07:30", "bad", "24:00"], days: 31,
    from: { name: "Κηφισός", lat: 38.0123456789, lon: 23.7 }, to: { name: "Πάτρα" }, src: "javascript:alert(1)", until: "2026-13" }, 1000);
  assert.strictEqual(r.err, "");
  const tt = r.state.tts[r.id];
  assert.ok(T.ID_RE.test(r.id));
  assert.strictEqual(tt.name, "ΚΤΕΛ b Πάτρα /b");
  assert.deepStrictEqual(tt.times, ["07:30", "09:00"]);
  assert.strictEqual(tt.from.lat, 38.012346);
  assert.strictEqual(tt.src, ""); assert.strictEqual(tt.until, "");
  assert.strictEqual(T.put({}, { name: "", times: ["8:00"] }).err, "name");
  assert.strictEqual(T.put({}, { name: "x", times: [] }).err, "times");
  const ok = T.put({}, { name: "x", times: ["8:00"], src: "https://ktelachaias.gr/x" }, 5);
  assert.strictEqual(ok.state.tts[ok.id].src, "https://ktelachaias.gr/x");
  let s = {};
  for (let i = 0; i < T.LIM.tts; i++) s = T.put(s, { name: "n" + i, times: ["8:00"] }, 1000 + i).state;
  assert.strictEqual(T.put(s, { name: "one more", times: ["8:00"] }, 9999).err, "full");
  const many = []; for (let h = 0; h < 24; h++) for (let m = 0; m < 60; m += 5) many.push(h + ":" + String(m).padStart(2, "0"));
  const big = T.put({}, { name: "x", times: many }, 7);
  assert.strictEqual(big.state.tts[big.id].times.length, T.LIM.times);
  assert.strictEqual(T.cleanTimes(many).length, T.LIM.times);
});

test("merge: LWW, tombs, both devices", () => {
  const a = T.put({}, { id: "tabcd1", name: "A", times: ["8:00"] }, 100).state;
  const b = T.put(a, { id: "tabcd1", name: "A2", times: ["9:00"] }, 200).state;
  assert.strictEqual(T.merge(a, b).tts.tabcd1.name, "A2");
  assert.strictEqual(T.merge(b, a).tts.tabcd1.name, "A2");
  const gone = T.remove(b, "tabcd1", 300);
  assert.ok(!T.merge(b, gone).tts.tabcd1);
  // edited again after the delete on another device: it comes back
  const again = T.put(b, { id: "tabcd1", name: "A3", times: ["9:00"] }, 400).state;
  assert.strictEqual(T.merge(gone, again).tts.tabcd1.name, "A3");
  const c = T.put({}, { id: "txyz12", name: "C", times: ["8:00"] }, 150).state;
  assert.deepStrictEqual(Object.keys(T.merge(b, c).tts).sort(), ["tabcd1", "txyz12"]);
});

test("departures: days, tomorrow, until = estimate", () => {
  const tt = { times: ["06:00", "18:30"], days: 31, until: "2026-12-20" };
  const fri = new Date(2026, 11, 18, 17, 0).getTime();       // Friday 17:00
  let d = T.deps(tt, fri, 3);
  assert.deepStrictEqual(d.map((x) => [x.hhmm, x.day, x.est]), [["18:30", 0, false], ["06:00", 3, true], ["18:30", 3, true]]);
  const sat = new Date(2026, 11, 19, 9, 0).getTime();
  assert.strictEqual(T.deps({ times: ["10:00"], days: 32 }, sat, 1)[0].day, 0);
  assert.strictEqual(T.deps({ times: ["08:00"], days: 32 }, sat, 1)[0].day, 7);
  const st = T.put(T.put({}, { id: "taaaa1", name: "A", times: ["18:00"] }, 1).state, { id: "tbbbb2", name: "B", times: ["17:30"] }, 2).state;
  assert.deepStrictEqual(T.next(st, fri, 1).map((x) => x.id), ["tbbbb2", "taaaa1"]);
  assert.deepStrictEqual(T.order(st), ["taaaa1", "tbbbb2"]);
});
