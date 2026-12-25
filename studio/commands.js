// ============================================================
// orOS Studio — commands.js: what the Assistant may change in a song
// project (AS-EDIT, wave ST1, v1.0.0)
// The fixed catalog of the Assistant's edit_in_app for Studio, in the
// step format of the automations (recipes/core.js specs; field names
// as in the other catalogs where they mean the same). The same file
// runs in two places:
//   - in the Assistant, to check a command list, find the projects it
//     is for (targets), count what it would change on a copy (preview)
//     and describe a project to the AI (outline, with the user's
//     consent);
//   - in Studio (assist.js), which applies it and saves the result as
//     new edits of the project, so it syncs like any other change.
// A project is its tracks and clips (core.js data: flat lists of
// projects, tracks, sources and clips). Every changed entity goes
// through StudioCore's normalisers and gets a newer stamp, as Studio's
// own put() and remove() do. Tracks are picked with
//   tracks  track numbers from the top (1 = the first), names or ids,
//           comma separated ("" = every track)
//   what    "" | audio | midi (an instrument track or a MIDI clip)
// and clips also with
//   ids     clip ids from read_in_app (comma separated)
//   has     words in the clip's name (the audio file's or the MIDI
//           clip's)
// Times are seconds from the start of the song; bars count from 1.
// Unset fields (null, "") leave things as they are, so the same list
// twice changes nothing more (addtrack and split make new ones each
// time, semis moves the notes again, and a track number or bar means
// the song as it is when the command runs). Effects, automation and
// the notes' own places stay in the app.
// Pure: no DOM. Needs recipes/core.js and studio/core.js (StudioCore).
// Exposes window.StudioCommands (browser) or module.exports.
// ============================================================
(function (root) {
  "use strict";

  var node = typeof module !== "undefined" && module.exports;
  var R = node ? require("../recipes/core.js") : root.orosRecipes;
  var S = node ? require("./core.js") : root.StudioCore;
  var CP = node ? require("./compose.js") : root.StudioCompose;     // D12: compose a part (optional)
  var TH = node ? require("./theory.js") : root.StudioTheory;       // TH-1: the score check (optional)
  if (!R || !S) return;

  var INSTS = ["piano", "epiano", "organ", "strings", "lead", "bass", "drums"];   // midi.js ORDER
  function oneOf(list) { return { t: "enum", v: list, def: list[0] }; }
  var ONOFF = oneOf(["", "on", "off"]);
  var KBPS = [64, 96, 112, 128, 160, 192, 256, 320];      // SX1: the MP3 bitrates export takes (encode.js)
  function n(lo, hi) { return { t: "num", lo: lo, hi: hi, def: null }; }
  function i(lo, hi) { return { t: "int", lo: lo, hi: hi, def: null }; }
  var TSEL = { tracks: { t: "str", max: 400 }, what: oneOf(["", "audio", "midi"]) };
  var CSEL = { ids: { t: "str", max: 2000 }, tracks: TSEL.tracks, what: TSEL.what, has: { t: "str", max: 200 } };
  function sel(base, args) {
    var o = {};
    Object.keys(base).forEach(function (k) { o[k] = base[k]; });
    Object.keys(args || {}).forEach(function (k) { o[k] = args[k]; });
    return o;
  }

  // R5: "0:0, 1.5:-6, 3:0" (seconds from the clip's start : dB or semitones) → points on the clip's source time; "off" → none
  function envArg(str, c, env) {
    if (/^\s*(off|none)?\s*$/i.test(str)) return undefined;
    var out = [];
    String(str).split(/[,;]/).forEach(function (part) {
      var m = /^\s*(-?[\d.]+)\s*:\s*([-+]?[\d.]+)\s*$/.exec(part);
      if (!m) { if (part.trim()) note(env, "envPoint"); return; }
      var sec = Math.max(0, Math.min(c.len, parseFloat(m[1])));
      out.push([S.clipQ(c, sec), parseFloat(m[2])]);
    });
    return out;
  }
  // R8: "1.2:1.5:3000:6000:-30, …" → spectral edits (seconds of the source file, Hz, dB); "off" → none
  function spArg(str, env) {
    if (/^\s*(off|none)?\s*$/i.test(str)) return undefined;
    var out = [];
    String(str).split(/[,;]/).forEach(function (part) {
      var m = /^\s*([\d.]+)\s*:\s*([\d.]+)\s*:\s*([\d.]+)\s*:\s*([\d.]+)\s*:\s*([-+]?[\d.]+)\s*$/.exec(part);
      if (!m) { if (part.trim()) note(env, "spEdit"); return; }
      out.push({ a: +m[1], b: +m[2], lo: +m[3], hi: +m[4], g: +m[5] });
    });
    return out;
  }
  // kind: "doc" (the command edits a project) | "new" (create: a new
  // project from a file, Studio's own .orosstudio import; Gate's
  // studio_import is this command)
  var CATALOG = {
    clip: { kind: "doc", args: sel(CSEL, { gain: n(S.GAIN_MIN, S.GAIN_MAX), fi: n(0, 60), fo: n(0, 60), time: n(0, S.MAX_SEC), bar: i(1, 2000), secs: n(S.MIN_LEN, S.MAX_SEC),
      // G-S3: audio clips' playrate, pitch, loop, reverse; pan and fade shapes for every clip
      rate: n(S.MIN_RATE, S.MAX_RATE), keeppitch: ONOFF, semis: n(-24, 24), loop: ONOFF, reverse: ONOFF, pan: i(-100, 100),
      formants: ONOFF, follow: ONOFF,                 // D9
      mute: ONOFF, lock: ONOFF,                       // R1: a muted clip is not heard; a locked one keeps its place and edits
      volenv: { t: "str", max: 4000 }, pitchenv: { t: "str", max: 4000 },   // R5: take envelopes "sec:value, …" from the clip's start, or off
      spectral: { t: "str", max: 2000 },              // R8: spectral edits "from:to:lowHz:highHz:dB, …" (seconds of the file), or off
      fis: oneOf([""].concat(S.FADE_SHAPES)), fos: oneOf([""].concat(S.FADE_SHAPES)) }) },
    split: { kind: "doc", args: sel(CSEL, { time: n(0, S.MAX_SEC), bar: i(1, 2000) }) },
    notes: { kind: "doc", args: sel(CSEL, { semis: i(-24, 24), vel: i(1, 127),
      feel: oneOf(["", "tight", "medium", "loose", "lofi", "laiko"]),       // TH-3: humanize with a feel
      lyrics: { t: "str", max: S.MAX_LYRICS } }) },                        // TH-4: the clip's lyrics ("-" clears them)
    remove: { kind: "doc", args: sel(CSEL, {}) },
    track: { kind: "doc", args: sel(TSEL, { vol: n(S.VOL_MIN, S.VOL_MAX), pan: i(-100, 100), mute: ONOFF, solo: ONOFF, c: { t: "color" },
      title: { t: "str", max: S.MAX_NAME }, after: { t: "str", max: 60 },
      // G-S3: folders and the track's own stereo
      into: { t: "str", max: 60 }, folder: ONOFF, phase: ONOFF, width: i(0, 200) }) },
    // G-S3: sends, effects and automation
    send: { kind: "doc", args: sel(TSEL, { to: { t: "str", max: 60, req: 1 }, vol: n(S.VOL_MIN, S.VOL_MAX), pan: i(-100, 100), pre: ONOFF, remove: ONOFF }) },
    fx: { kind: "doc", args: sel(TSEL, { master: ONOFF, ids: { t: "str", max: 2000 }, add: { t: "str", max: 40 }, to_slot: i(1, S.MAX_FX), slot: i(1, S.MAX_FX),
      remove: ONOFF, on: ONOFF, wet: i(0, 100), params: { t: "str", max: 600 },
      // E3: the key track, a slider that follows its level, parallel with the slot before
      sidechain: { t: "str", max: 60 }, keyfollow: { t: "str", max: 40 }, parallel: ONOFF }) },
    auto: { kind: "doc", args: sel(TSEL, { lane: { t: "str", max: 40, req: 1 }, points: { t: "str", max: 4000 }, clear: ONOFF, on: ONOFF }) },
    addtrack: { kind: "doc", args: { what: { t: "enum", v: ["audio", "midi"], def: "audio" }, title: { t: "str", max: S.MAX_NAME }, inst: oneOf([""].concat(INSTS)), c: { t: "color" },
      template: { t: "str", max: 80 } } },             // E6: a track template's tracks
    deltrack: { kind: "doc", args: sel(TSEL, {}) },
    project: { kind: "doc", args: { bpm: n(S.MIN_BPM, S.MAX_BPM), sig: i(2, 7), vol: n(S.VOL_MIN, S.VOL_MAX), loop: ONOFF, bars: { t: "str", max: 20 },
      key: { t: "str", max: 30 } } },                 // D7: "A minor", "Eb major", "none"; TH-2: "D minor hijaz"
    rename: { kind: "doc", args: { title: { t: "str", max: S.MAX_NAME, req: 1 } } },
    // E1: a take lane's stretch into what the track plays
    comp: { kind: "doc", args: sel(TSEL, { take: i(1, S.MAX_TAKES), time: n(0, S.MAX_SEC), end: n(0, S.MAX_SEC), bars: { t: "str", max: 20 } }) },
    // E4: the arranger: a section (a region) on every track at once
    section: { kind: "doc", args: { region: { t: "str", max: 80, req: 1 }, act: { t: "enum", v: ["duplicate", "delete", "move", "copy"], req: 1 },
      before: { t: "str", max: 80 } } },
    // E6: a macro of the user's (Studio › Macros): its commands, one after another
    macro: { kind: "doc", args: { name: { t: "str", max: 80, req: 1 } } },
    // D12: a MIDI part that follows the song (compose), or one the model writes itself (part)
    compose: { kind: "doc", args: { role: { t: "enum", v: ["bass", "chords", "arp", "melody", "drums"], req: 1 }, style: { t: "str", max: 20 },
      bars: { t: "str", max: 20 }, density: i(1, 5), register: oneOf(["", "low", "mid", "high"]), seed: i(1, 999999),
      title: { t: "str", max: S.MAX_NAME }, tracks: TSEL.tracks } },
    part: { kind: "doc", args: { bar: i(1, 2000), notes: { t: "str", max: 8000, req: 1 }, inst: oneOf([""].concat(INSTS)),
      title: { t: "str", max: S.MAX_NAME }, tracks: TSEL.tracks } },
    // TH-1: the score check: reads the MIDI parts, changes nothing
    review: { kind: "doc", args: { tracks: TSEL.tracks, bars: { t: "str", max: 20 }, dromos: oneOf(["", "major", "minor", "niaventi", "rast", "usak", "hijaz", "hijazkiar", "sabah", "pireotikos", "nikriz"]),
      tonic: { t: "str", max: 2 }, all: ONOFF } },
    create: { kind: "new", args: { from: { t: "str", max: 500, req: 1 }, title: { t: "str", max: S.MAX_NAME } } },
    // G-S4 (inbox chat-20261207-7): an audio file of Claude's folders into
    // stems, or into MIDI notes, on the device; the files go into out
    // (nothing that exists changes)
    stems: { kind: "new", args: { from: { t: "str", max: 500, req: 1 }, out: { t: "str", max: 1030, req: 1 }, pieces: i(2, 4) } },
    tomidi: { kind: "new", args: { from: { t: "str", max: 500, req: 1 }, out: { t: "str", max: 1030, req: 1 }, chords: ONOFF,
      sens: i(1, 5), quant: i(0, 16), bpm: n(S.MIN_BPM, S.MAX_BPM) } },
    // GX-3: the project's mix as a file into out (nothing changes)
    // D10: stems (every track or folder its own file), tracks (only those, each its own file), dry (no effects), region
    export: { kind: "out", args: { fmt: { t: "enum", v: ["wav", "flac", "mp3", "opus"], def: "wav" }, bits: i(16, 24), out: { t: "str", max: 1030, req: 1 },
      stems: ONOFF, tracks: TSEL.tracks, dry: ONOFF, region: { t: "str", max: 80 },
      // SX1 / SX2 (Open Mind Radio, Chris 2026-12-25): an MP3's chapters from the markers,
      // its bitrate and channels, or the podcast episode's own file (tags, cover, chapters)
      chapters: ONOFF, episode: ONOFF, kbps: { t: "int", lo: 32, hi: 320, def: null }, ch: i(1, 2) } },
    // G-S2: the mix measured on the device, as a JSON file into out (nothing changes)
    measure: { kind: "out", args: { each: ONOFF, out: { t: "str", max: 1030, req: 1 } } },
    // LD-MATCH: the master's NULL Maximizer set so the mix reaches a
    // loudness target, mixed and measured on the device (assist.js)
    match: { kind: "job", args: { target: { t: "enum", v: ["spotify", "apple", "youtube", "podcast", "ebu", "custom"], req: 1 },
      lufs: n(S.LT_I[0], S.LT_I[1]), tp: n(S.LT_TP[0], S.LT_TP[1]) } }
  };
  var ORDER = Object.keys(CATALOG);
  var MAX_STEPS = 40;

  // What each command does, for the model (English, short). Every op
  // and field is named here (a test checks it).
  var GUIDE = "Studio commands (documents are song projects of up to " + S.MAX_TRACKS + " tracks; tracks are picked with tracks (track numbers from the top, names or ids, comma separated; \"\" every track) and what (\"\" all, audio, or midi = instrument tracks and MIDI clips); " +
    "clips also with ids (clip ids from read_in_app, comma separated) and has (words in the clip's name); times are seconds from the start, bars count from 1; null or \"\" leaves a field as it is):\n" + [
    "clip: for the picked clips gain (" + S.GAIN_MIN + " to " + S.GAIN_MAX + " dB), fi / fo (fade in / out seconds), time or bar (where the clip starts), secs (its length; audio cannot run past its file)",
    "split: cut the picked clips that run through `time` (or the start of `bar`) in two there",
    "notes: for the picked MIDI clips semis (move every note up or down, -24 to 24 semitones; not on drum tracks) and vel (every note's velocity 1-127) and feel (TH-3, humanize: tight|medium|loose|lofi|laiko; only time and velocity move, never pitch; the downbeat, short ornaments, chords as one and accents over 100 stay; the same command gives the same result) and lyrics (TH-4: the clip's lyrics, sung one syllable per note onset in time order; lines on new lines (\\n); Greek words split into syllables by themselves (synizesis by default, so Greek kardia sings as kar-dia and mia as one syllable; a hyphen forces a split: di-a), other languages need hyphens between syllables (Lie-be, beau-ti-ful); \"_\" holds the previous syllable over one more note; \"-\" alone clears them; the answer gives review's prosody findings: Greek stress on a weaker beat than an unstressed syllable, syllables without notes)",
    "remove: delete the picked clips (needs ids, tracks, what or has)",
    "track: for the picked tracks vol (" + S.VOL_MIN + " to " + S.VOL_MAX + " dB, " + S.VOL_MIN + " = silent), pan (-100 left to 100 right), mute on|off, solo on|off, c (colour, the nearest of Studio's eight), title (new name), after (a track number, name or id, or start: the track moves below it)",
    "addtrack: a new track at the bottom, what audio|midi (an instrument track), title, inst " + INSTS.join("|") + " (the instrument of a midi track), c",
    "deltrack: delete the picked tracks and their clips (needs tracks or what)",
    "project (D7): key \"<note> <scale>\" (e.g. \"A minor\", \"Eb major\"; scales major, minor, harm, dorian, mixo, penta, mpenta, blues) or \"none\": Pitch Correction and Harmonizer effects still on the old key follow it; a dromos may follow the scale (TH-2: \"D minor hijaz\"; major, minor, niaventi, rast, usak, hijaz, hijazkiar, sabah, pireotikos, nikriz): the score check then lists notes outside it as information",
    "project: bpm (" + S.MIN_BPM + "-" + S.MAX_BPM + ", MIDI clips and audio clips with follow on keep their bars and beats, other audio stays in time), sig (beats in a bar, 2-7), vol (the master, dB), loop on|off, bars (the loop, e.g. \"5-8\" = bars 5 to 8)",
    "rename: the project's name becomes `title`",
    "create: open a .orosstudio file from Claude's folders, or a REAPER project (.rpp) where it lies in an orOS Drive folder (its media are read in place from that folder; the answer's report lists what came in differently), as a NEW project (only as the one command, with designs new): from (its /internal/ path, as files_upload, files_write or files_list gave it), title (the new project's name; the file's own name when empty). Nothing that exists changes, the user can undo it, and nothing is published",
    "stems: (G-S4) split an audio file (from: its /internal/ path in Claude's folders, wav, mp3, flac, ogg, opus, m4a, aac, aif or webm, at most 15 minutes) into parts on the device with Studio's Demucs: pieces 4 (vocals, drums, bass, other; the default) or 2 (vocals and the rest); each part a 44.1 kHz FLAC \"<name> - <part>.flac\" of the song's length, so they add up to it, saved into `out` (a folder of Claude's with Files at «may change»); only as the one command, with designs new; it takes minutes (Studio shows it on the owner's screen with Stop; the first time it downloads the model, about 100 MB, once); changes no project",
    "tomidi: (G-S4) turn an audio file (from, as stems) into MIDI notes on the device with Studio's Basic Pitch: chords on (several notes at once: guitar, piano; the default) or off (one note at a time: a voice, a solo line), sens 1-5 (3 the default; higher finds quieter notes), quant 0 (off, the default), 8 or 16 (eighths or sixteenths at bpm), bpm (the tempo written in the file, default 120); saves \"<name>.mid\" and \"<name>.notes.json\" ([[pitch, start seconds, length seconds, velocity], …]) into `out`; only as the one command, with designs new; changes no project",
    "export: the project's mix (as Export makes it: the loop range or the whole song) as a file, saved into `out` (a folder of Claude's on the orOS disk such as Drive/Mixes with Files at «may change»; never over a file): fmt wav | flac | mp3 | opus (flac: lossless, about half a WAV's size); bits 16 | 24 for wav and flac (default: the owner's export setting); changes nothing",
    "export (SX1, mp3 only, one file of the mix): chapters on (the markers inside the range become ID3 chapters, CHAP + CTOC, with a chapter from the start when the first marker is later; title = the project's name), kbps (" + KBPS.join("|") + "; default the owner's MP3 setting), ch 1 (mono, one channel) or 2 (stereo, the default); (SX2) episode on: the podcast episode's own MP3, as Podcast's «Make the episode file» makes it (the show's tags, cover, chapters, the episode's kbps and mono), saved into out; the project must be an episode of a show; with episode on, chapters, kbps and ch are the episode's",
    "export (D10): stems on (every track and folder as its own file, all the same length, through its folders and the master, so they add up to the mix; sends go to their own stems) or tracks (only those tracks, each its own file), dry on (without effects: only the instruments play the MIDI), region (a region's name or number from the outline: only that stretch); without stems and tracks one file of the mix",
    "measure: measure the project's mix on the device (the same range as export) and save the numbers as \"<project> measure.json\" into `out` (read it with files_read): integrated, short-term and momentary loudness (LUFS), loudness range (LU), true and sample peak, RMS, crest, noise floor, DC, head and tail silence, 1/3-octave band levels (dBFS, 20 Hz-20 kHz), stereo correlation and width; each on also measures every track alone through the master; the answer's notes carry the mix's main numbers; changes nothing",
    "match: (LD-MATCH) bring the open project's mix to a loudness target with the NULL Maximizer at the end of the master, on the device: target spotify (-14 LUFS) | apple (-16) | youtube (-14) | podcast (-16) | ebu (-23), all with a -1 dBTP true peak, or custom with lufs (-24 to -6) and tp (the true peak limit, -3 to -0.1); the last Maximizer that is on is used (one is added at the end of the master when there is none); its Ceiling goes to the true peak with True Peak on, then its Input Gain moves (-12 to +12 dB) and the mix is measured again, up to 6 passes, until it is within 0.1 LU; Learn is left as it was; the answer's notes give the loudness, the true peak and the Input Gain; only as the one command of its list, for one project; one undo step",
    "clip (more): rate (playrate " + S.MIN_RATE + "-" + S.MAX_RATE + ", audio), keeppitch on|off (with rate), semis (pitch shift -24 to 24, audio), loop on|off (the file repeats to fill the clip), reverse on|off (audio), pan (-100 to 100), fis / fos (fade shapes " + S.FADE_SHAPES.join("|") + ")",
    "clip (D9): formants on|off (with semis, keeps a voice natural), follow on|off (an audio clip keeps its bars and beats when the tempo changes; it turns keeppitch on)",
    "clip (R8): spectral \"from:to:lowHz:highHz:dB, …\" (seconds of the clip's file, 20-24000 Hz, -60..12 dB, at most 32) turns a rectangle of time and frequency down or up, or off; audio clips only",
    "clip (R5): volenv / pitchenv \"sec:value, …\" (seconds from the clip's start; dB -60..12 or semitones -24..24, a straight line between points, flat before the first and after the last) or off; audio clips only; reverse removes them",
    "clip (R1): mute on|off (the clip stays in place and is not heard), lock on|off (a locked clip keeps its place and every other field until lock off; the outline shows muted / locked)",
    "track (more): into (a folder track's number, name or id, or master: where the track plays), folder on|off (the track becomes a folder others can play into), phase on|off (invert polarity), width (stereo width 0-200 %, 100 = as is)",
    "send: for the picked tracks a send to `to` (a track number, name or id): vol (dB), pan, pre on|off (before the fader), remove on (take it away); a send that would make a loop is refused",
    "fx: the picked tracks' effect chain (master on: the master's; ids: those audio clips' take effects, at most " + S.MAX_TAKE_FX + "): add (an effect id as read_in_app shows, e.g. channel_utility, at most " + S.MAX_FX + " a chain) at to_slot (1 = the top, default the end), or change slot (its number in the chain): remove on, on on|off (bypass), wet (0-100 %), params (slider numbers = values in the effect's own units, e.g. \"1=-6, 3=0.5\"); (E3) sidechain (a track that is the key, \"none\" to clear), keyfollow (\"<slider>:<depth %>[:<attack ms>:<release ms>]\": the key's level moves that slider, depth -100..100 of its range, e.g. \"1:-40\" ducks slider 1; \"off\"), parallel on|off (runs beside the effect before it: same input, outputs added; audio effects only); with add, on, wet and params apply to the new effect",
    "comp: (E1) from the picked tracks' take lane `take` (its number in the outline's takes, from the top) the stretch time..end (seconds) or bars (\"5-8\"), or the whole take without them, goes into what the track plays (the track's clips there are cut and the take's piece put in, with short crossfades); the take lanes stay as they are",
    "section: (E4) the arranger: region (a region's name or number from the outline's regions) is a section of the song; act duplicate (a copy right after it), delete (taken out with its music, the song closes up), move or copy with before (another region's name or number, or end): every track's clips, take lanes and automation, the tempo changes and the regions move together",
    "addtrack (E6): template (a track template's name, as the outline's trackTemplates lists it): its tracks (a folder with its tracks, their effects, sends among them, instruments) go in at the bottom; title, what, inst and c are then not used",
    "macro: (E6) name (one of the outline's macros): runs that macro's commands on the project, in order (\"@sel\" in them picks nothing here: there is no selection)",
    "compose: (D12) a new MIDI part that follows the song: role bass|chords|arp|melody|drums; style (bass groove|root|walk, chords pad|stabs|rhythm, arp up|updown|down, melody steps|leaps, drums rock|four|half; the first is the default); bars (\"5-12\"; default the loop when it is on, else 1-8); density 1-5 (default 3); register low|mid|high; seed (another number = another version of the same part); title. It follows the project's key, the chords the other MIDI tracks play (or a progression in the key when there are none) and, for a bass, the kick drum's hits. It goes on a new instrument track at the bottom, or on tracks (one existing MIDI track). The answer's notes say what it followed, then the score check of the new part against the song (as review)",
    "part: (D12) a MIDI part you write note by note: bar (where it starts, default 1), notes \"pitch:beat:length[:velocity], …\" (pitch a MIDI number or a name like C4 = 60, F#2, Bb3; beat and length in beats from the start of `bar`, e.g. \"C3:0:1, E3:1:1, G3:2:2:90\"; at most 2000 notes); on a new instrument track (inst, title) or on tracks (one existing MIDI track). The answer's notes carry the score check of the new part against the song (as review)",
    "review: (TH-1) the score check of the project's MIDI parts; changes nothing. tracks (default all MIDI tracks), bars (\"5-12\", default the whole song); dromos major|minor|niaventi|rast|usak|hijaz|hijazkiar|sabah|pireotikos|nikriz with tonic (C, F#, Bb…; default the project's key) lists notes outside it as information (without dromos: the dromos of the project's key, when it has one). The answer's notes list up to 8 findings, most serious first (all on lists up to 40), then «… and N more», and which dromos or scale the notes fit: clashes (a minor 2nd or 9th held against each other; on the downbeat = exposed), parallel 5ths/octaves between single lines (a line doubled at the octave on purpose is left out), notes outside the chord that do not resolve by step (passing, neighbour, appoggiatura, suspension, retardation, pedal, anticipation and escape tones are fine), close intervals too low (muddy), notes outside an instrument's range (from the track's name or instrument: bass, guitar, bouzouki, baglamas, violin, voice…), doubled or tiny notes. HOW TO USE IT: after you write or compose parts, fix your own findings (move the note, change the voicing, give the line a step), run review again, and only leave a finding that is deliberate tension, saying why. Houzam and segah need quarter tones: MIDI cannot tell them apart from the others",
    "auto: an automation lane of the picked tracks: lane vol | pan | fx:<slot>:<slider> (that effect's slider); points \"seconds=value, …\" (or \"b<bar>=value\" for the start of a bar; vol in dB, pan -100..100, a slider in its units) replace the lane's points; clear on removes the lane; on on|off switches it; at most " + S.MAX_LANES + " lanes and " + S.MAX_PTS + " points"
  ].join("\n") + "\nA project that is a part of an audiobook (opening, chapter or closing credits) is named \"<book> · <part>\" and its outline carries `book` (the book, the part's place, the other parts, the requirements ACX or Storytel, whether it is normalised); the same commands work on it. Checking, normalising and exporting a book are done in Studio's Books window, not by commands." +
    // TH-1: a little craft for writing parts (our own words)
    "\nWriting parts (TH-1): " +
    "voice leading: keep common tones between chords, move the other voices by the smallest step, contrary motion against the bass; resolve leading tones up and 7ths down by step. " +
    "Voicings: piano and pads in the middle (C3-C5), close at the top, open at the bottom; guitar-like stabs 3-4 notes; strings spread, no notes doubled a 2nd apart. " +
    "Low end: below C3 nothing closer than a 5th, below E2 only octaves; the bass owns the root, the kick and bass lock on the strong beats. " +
    "Humanize by role (notes feel): drums tight (keep the kick and snare on the grid, loosen hats), bass tight or medium, chords medium, pads loose, lead medium; laiko for Greek laika and rebetika, lofi for chill. " +
    "Greek grooves: chasapiko 2/4 (or 4/4 slow), bass on 1 and 2, chords on the off-beats; zeibekiko 9/8 counted 2+2+2+3 (a Studio bar holds 2-7 even beats: set bpm to the eighth-note pulse and sig 3, so 3 bars make one zeibekiko bar; accents on eighths 1, 3, 5 and 7); kalamatianos 7/8 as 3+2+2, the long beat first (bpm = the eighth-note pulse, sig 7); tsifteteli 4/4 (doum-tek-tek-doum-tek with the last beat busy); syrtos 4/4 or 2/4 with a lilting 3+3+2 inside the bar. " +
    "Dromoi: name them in project key (\"D minor hijaz\"): hijaz on D = D Eb F# G A Bb C; hijazkiar has a major 7th; usak a flat 2nd; rast a neutral 3rd and 7th (MIDI rounds them); a bouzouki melody leans on the 1st, 4th and 5th and ends falling to the tonic. " +
    "Sections: intro thin, verse leaves room for the voice (chords lower, no busy lead), chorus wider and higher (add pads or octave doubling), bridge changes one thing (harmony, groove or register), the last chorus adds, the outro takes away. " +
    "Write a part, read the answer's check, fix what you did not mean (a clash on a downbeat, parallels between lines, a held note against the chord, a note out of range) with part or notes, and review again before you call it done.";

  // ---------- 1. Checking ----------
  // a file in the user's orOS disk; no step up or back slash
  var FROM_RX = /^\/internal\/(?!(?:.*\/)?\.\.?(?:\/|$))[^\\\u0000-\u001f]+\.(?:orosstudio|rpp)$/i;   // D1: a REAPER project too
  var AUDIO_RX = /^\/internal\/(?!(?:.*\/)?\.\.?(?:\/|$))[^\\\u0000-\u001f]+\.(?:wav|mp3|flac|ogg|oga|opus|m4a|aac|aif|aiff|webm)$/i;   // G-S4
  var NEW_OPS = { create: 1, stems: 1, tomidi: 1 };   // the one command of a list, designs new
  var FOLLOW_RX = /^\s*\d{1,2}\s*:\s*-?\d{1,3}(\s*:\s*\d{1,3}\s*:\s*\d{1,4})?\s*$/;    // E3 keyfollow
  var PARAMS_RX = /^\s*\d{1,2}\s*=\s*-?\d+(\.\d+)?(\s*,\s*\d{1,2}\s*=\s*-?\d+(\.\d+)?)*\s*$/;
  var LANE_RX = /^(vol|pan|fx:\d{1,2}:\d{1,2})$/;
  var POINTS_RX = /^\s*b?\d+(\.\d+)?\s*=\s*-?\d+(\.\d+)?(\s*,\s*b?\d+(\.\d+)?\s*=\s*-?\d+(\.\d+)?)*\s*$/;
  var KEY_RX = /^\s*(?:(none)|([A-G])\s*(#|b)?\s+(major|minor|harm|dorian|mixo|penta|mpenta|blues)(?:\s+(major|minor|niaventi|rast|usak|hijaz|hijazkiar|sabah|pireotikos|nikriz))?)\s*$/i;   // D7, TH-2 dromos
  var KEY_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }, KEY_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  function keyOf(txt) {
    var m = KEY_RX.exec(txt);
    if (!m || m[1]) return null;
    var o = { k: (KEY_PC[m[2].toUpperCase()] + (m[3] === "#" ? 1 : m[3] === "b" ? 11 : 0)) % 12, s: m[4].toLowerCase() };
    if (m[5]) o.d = m[5].toLowerCase();
    return o;
  }
  var IDS_RX = /^[\s,a-z0-9]*$/, BARS_RX = /^\s*(\d{1,4})\s*(?:-\s*(\d{1,4}))?\s*$/;
  // D12: "C3:0:1, E3:1:1:90" → [[pitch, beat, len, vel]] or null
  function partNotes(txt) {
    var items = String(txt || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean), out = [];
    if (!items.length || items.length > S.MAX_NOTES) return null;
    for (var k = 0; k < items.length; k++) {
      var f = items[k].split(":").map(function (x) { return x.trim(); });
      if (f.length < 3 || f.length > 4) return null;
      var pt = CP ? CP.pitchOf(f[0]) : (/^\d{1,3}$/.test(f[0]) ? +f[0] : -1), b = +f[1], l = +f[2], v = f.length > 3 ? +f[3] : 100;
      if (pt < 0 || pt > 127 || !/^\d+(\.\d+)?$/.test(f[1]) || !/^\d+(\.\d+)?$/.test(f[2]) || !(l > 0) || b > 4096) return null;
      if (f.length > 3 && !(/^\d{1,3}$/.test(f[3]) && v >= 1 && v <= 127)) return null;
      out.push([pt, b, l, v]);
    }
    return out;
  }
  function given(v) { return v !== null && v !== undefined && v !== ""; }
  function picks(st) { return given(st.ids) || given(st.tracks) || given(st.what) || given(st.has); }
  function wrap(op) { var c = {}; c[op] = CATALOG[op]; return c; }
  // One command → { step } or { err } (English, for the model).
  function checkStep(raw) {
    if (!raw || typeof raw !== "object" || typeof raw.op !== "string") return { err: "a command needs op" };
    var def = Object.prototype.hasOwnProperty.call(CATALOG, raw.op) ? CATALOG[raw.op] : null;
    if (!def) return { err: "unknown command " + JSON.stringify(String(raw.op).slice(0, 40)) + " (use " + ORDER.join(", ") + ")" };
    var bad = [];
    Object.keys(raw).forEach(function (k) {
      if (k === "op" || raw[k] === null || raw[k] === undefined) return;
      var spec = def.args[k];
      if (!spec) { bad.push(k + " is not a field of " + raw.op); return; }
      var v = R.arg(spec, raw[k]);
      if (v === undefined || (spec.t === "enum" && spec.v.indexOf(raw[k]) < 0) ||
          (spec.t === "color" && raw[k] !== "" && !v) ||
          ((spec.t === "num" || spec.t === "int") && (raw[k] < spec.lo || raw[k] > spec.hi))) {
        bad.push(k + " " + JSON.stringify(raw[k]).slice(0, 60) + " is not allowed");
      }
    });
    Object.keys(def.args).forEach(function (k) { if (def.args[k].req && !given(raw[k])) bad.push(k + " is missing"); });
    if (typeof raw.ids === "string" && !IDS_RX.test(raw.ids)) bad.push("ids must be clip ids from read_in_app, comma separated");
    if (typeof raw.bars === "string" && raw.bars !== "" && !BARS_RX.test(raw.bars)) bad.push("bars must be like \"5-8\"");
    if (typeof raw.key === "string" && raw.key !== "" && !KEY_RX.test(raw.key)) bad.push("key must be like \"A minor\", \"Eb major\", \"D minor hijaz\" or \"none\" (scales major, minor, harm, dorian, mixo, penta, mpenta, blues; then a dromos if any)");
    var st = bad.length ? null : R.normStep(raw, wrap(raw.op));
    if (!st) return { err: raw.op + ": " + (bad.join("; ") || "not valid") };
    if (st.op === "remove" && !picks(st)) return { err: "remove: pick the clips with ids, tracks, what or has" };
    if (st.op === "deltrack" && !given(st.tracks) && !given(st.what)) return { err: "deltrack: pick the tracks with tracks or what" };
    if (st.op === "split" && !given(st.time) && !given(st.bar)) return { err: "split: give time or bar" };
    if (st.op === "clip" && given(st.time) && given(st.bar)) return { err: "clip: give time or bar, not both" };
    if (st.op === "notes" && !given(st.semis) && !given(st.vel) && !st.feel && !given(st.lyrics)) return { err: "notes: give semis, vel, feel or lyrics" };
    if (st.op === "notes" && st.feel && !TH) return { err: "notes: the feel needs theory.js" };
    if (st.op === "addtrack" && st.inst && st.what !== "midi") return { err: "addtrack: inst is for a midi track" };
    if (st.op === "create" && !FROM_RX.test(st.from)) return { err: "create: from must be an /internal/ path of a .orosstudio or .rpp file (files_upload, files_write or files_list)" };
    if ((st.op === "stems" || st.op === "tomidi") && !AUDIO_RX.test(st.from)) return { err: st.op + ": from must be an /internal/ path of an audio file (wav, mp3, flac, ogg, opus, m4a, aac, aif, webm) in Claude's folders" };
    if ((st.op === "stems" || st.op === "tomidi") && (/^local:/i.test(st.out) || !/^[^\\\u0000-\u001f]+$/.test(st.out))) return { err: st.op + ": out must be a folder of Claude's on the orOS disk" };
    if (st.op === "stems" && given(st.pieces) && st.pieces !== 2 && st.pieces !== 4) return { err: "stems: pieces must be 4 or 2" };
    if (st.op === "tomidi" && given(st.quant) && [0, 8, 16].indexOf(st.quant) < 0) return { err: "tomidi: quant must be 0, 8 or 16" };
    if (st.op === "fx" && given(st.add) && !S.FX_ID_RE.test(st.add)) return { err: "fx: add must be an effect id (lower case letters, digits, _)" };
    if (st.op === "fx" && !given(st.add) && !given(st.slot)) return { err: "fx: give add or slot" };
    if (st.op === "fx" && given(st.add) && st.remove === "on") return { err: "fx: add and remove are two commands" };
    if (st.op === "fx" && typeof st.params === "string" && st.params !== "" && !PARAMS_RX.test(st.params)) return { err: "fx: params must be like \"1=-6, 3=0.5\"" };
    if (st.op === "fx" && given(st.keyfollow) && st.keyfollow !== "off" && !FOLLOW_RX.test(st.keyfollow)) return { err: "fx: keyfollow must be like \"1:-40\" or \"1:-40:5:150\" (slider:depth[:attack:release]) or off" };
    if (st.op === "section" && (st.act === "move" || st.act === "copy") && !given(st.before)) return { err: "section: move and copy need before (a region or end)" };
    if (st.op === "fx" && given(st.sidechain) && st.master === "on") return { err: "fx: the master has no sidechain" };
    if (st.op === "auto" && !LANE_RX.test(st.lane)) return { err: "auto: lane must be vol, pan or fx:<slot>:<slider>" };
    if (st.op === "auto" && !given(st.points) && !st.clear && !st.on) return { err: "auto: give points, clear or on" };
    if (st.op === "auto" && typeof st.points === "string" && st.points !== "" && !POINTS_RX.test(st.points)) return { err: "auto: points must be like \"0=-6, 12.5=0\" or \"b5=-3\"" };
    if (st.op === "comp" && !given(st.take)) return { err: "comp: give take (a take lane's number from the outline)" };
    if (st.op === "comp" && given(st.bars) && !BARS_RX.test(st.bars)) return { err: "comp: bars must be like \"5-8\"" };
    if (st.op === "comp" && given(st.bars) && (given(st.time) || given(st.end))) return { err: "comp: give bars or time and end, not both" };
    if (st.op === "compose" && given(st.style) && CP && CP.STYLES[st.role].indexOf(st.style) < 0) return { err: "compose: style for " + st.role + " is " + CP.STYLES[st.role].join("|") };
    if (st.op === "part" && !partNotes(st.notes)) return { err: "part: notes must be like \"C3:0:1, E3:1:1, G3:2:2:90\" (pitch:beat:length[:velocity], at most 2000)" };
    if ((st.op === "compose" || st.op === "part") && given(st.tracks) && String(st.tracks).indexOf(",") >= 0) return { err: st.op + ": tracks names one track" };
    if (st.op === "part" && st.inst && given(st.tracks)) return { err: "part: inst is for a new track" };
    if (st.op === "review" && given(st.bars) && !BARS_RX.test(st.bars)) return { err: "review: bars must be like \"5-12\"" };
    if (st.op === "review" && st.tonic && !/^[A-G][#b]?$/.test(st.tonic)) return { err: "review: tonic is a note name like D, F# or Bb" };
    if (st.op === "review" && st.tonic && !st.dromos) return { err: "review: tonic goes with dromos" };
    if (st.op === "export" && (st.chapters || st.episode || given(st.kbps) || given(st.ch)) && st.fmt !== "mp3") return { err: "export: chapters, episode, kbps and ch are for fmt mp3" };
    if (st.op === "export" && (st.chapters || st.episode || given(st.kbps) || given(st.ch)) && (st.stems === "on" || given(st.tracks))) return { err: "export: chapters, episode, kbps and ch are for one file of the mix (not stems or tracks)" };
    if (st.op === "export" && given(st.kbps) && KBPS.indexOf(st.kbps) < 0) return { err: "export: kbps must be " + KBPS.join(", ") };
    if (st.op === "export" && st.episode === "on" && (st.chapters || given(st.kbps) || given(st.ch) || given(st.region))) return { err: "export: episode on takes the episode's own chapters, kbps and ch, over its whole range (no chapters, kbps, ch or region with it)" };
    if (st.op === "project" && !given(st.bpm) && !given(st.sig) && !given(st.vol) && !st.loop && !given(st.bars) && !given(st.key)) return { err: "project: give bpm, sig, vol, loop, bars or key" };
    return { step: st };
  }
  // A command list → { ok, steps } | { ok: false, err }
  function check(list) {
    if (!Array.isArray(list) || !list.length) return { ok: false, err: "steps is empty" };
    if (list.length > MAX_STEPS) return { ok: false, err: "at most " + MAX_STEPS + " commands" };
    var steps = [], errs = [];
    list.forEach(function (raw, k) {
      var r = checkStep(raw);
      if (r.err) errs.push("command " + (k + 1) + " " + r.err);
      else steps.push(r.step);
    });
    if (errs.length) return { ok: false, err: errs.slice(0, 6).join(". ") };
    if (steps.length > 1 && steps.some(function (st) { return st.op === "create"; })) return { ok: false, err: "create is the only command of its list (change the new project with a second edit_in_app)" };
    if (steps.length > 1 && steps.some(function (st) { return NEW_OPS[st.op]; })) return { ok: false, err: "stems and tomidi are the only command of their list" };
    if (steps.length > 1 && steps.some(function (st) { return st.op === "match"; })) return { ok: false, err: "match is the only command of its list" };
    if (steps[0].op === "match" && steps[0].target === "custom" && (steps[0].lufs == null || steps[0].tp == null)) return { ok: false, err: "command 1 target custom needs lufs and tp" };
    return { ok: true, steps: steps };
  }

  // ---------- 2. A project copy and picking ----------
  function norm(s) { return String(s || "").toLowerCase().replace(/[\s ]+/g, " ").trim(); }
  // a repeatable 0..1 source from a string (mulberry32 on an FNV-1a hash)
  function seeded(str) {
    var h = 2166136261;
    for (var k = 0; k < str.length; k++) { h ^= str.charCodeAt(k); h = Math.imul(h, 16777619); }
    var a = h >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }
  function note(env, k) { if (env && env.notes && env.notes.indexOf(k) < 0) env.notes.push(k); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  // A project as the commands see it: { pid, data } where data holds
  // that project's entities (and the tombstones, for the stamps).
  function work(dat, pid) {
    var d = S.emptyData();
    d.tombs = clone(dat.tombs || {});
    var p = S.find(dat, "projects", pid);
    if (p) d.projects.push(clone(p));
    ["tracks", "sources", "clips"].forEach(function (key) { d[key] = clone(S.ofProject(dat, key, pid)); });
    if (Array.isArray(dat.tpl) && dat.tpl.length) d.tpl = clone(dat.tpl);     // E6: templates and macros, read only
    return { pid: pid, data: d };
  }
  function proj(w) { return S.find(w.data, "projects", w.pid); }
  // Studio's put() and remove(): a newer stamp than the entity and its tombstone.
  function nextM(w, id, old, now) { return Math.max(now, (w.data.tombs[id] || 0) + 1, old ? old.m + 1 : 0); }
  function put(w, key, x, now) {
    var old = S.find(w.data, key, x.id);
    var y = Object.assign({}, x, { m: nextM(w, x.id, old, now) });
    var part = S.emptyData(); part[key] = [y];
    w.data = S.mergeStudio(w.data, part);
  }
  function del(w, key, id, now) {
    var x = S.find(w.data, key, id);
    if (!x) return;
    var part = S.emptyData();
    part.tombs[id] = Math.max(now, x.m);
    w.data = S.mergeStudio(w.data, part);
  }
  function tracksOf(w) { return S.tracksOf(w.data, w.pid); }
  // A track by number (1 = top), name or id
  function trackBy(w, q) {
    var trs = tracksOf(w), s = norm(q);
    if (!s) return null;
    if (/^\d+$/.test(s)) return trs[+s - 1] || null;
    var hit = null;
    trs.forEach(function (tr) { if (!hit && (tr.id === s || norm(tr.name) === s)) hit = tr; });
    return hit;
  }
  function isMidiTrack(w, tr) { return !!tr.inst || S.clipsOfTrack(w.data, tr.id).some(S.isMidi); }
  function pickTracks(w, st, env) {
    var trs = tracksOf(w), want = null;
    if (given(st.tracks)) {
      want = {};
      String(st.tracks).split(",").forEach(function (q) {
        var tr = trackBy(w, q);
        if (tr) want[tr.id] = 1; else if (norm(q)) note(env, "noTrack");
      });
    }
    return trs.filter(function (tr) {
      if (want && !want[tr.id]) return false;
      if (st.what === "midi" && !isMidiTrack(w, tr)) return false;
      if (st.what === "audio" && isMidiTrack(w, tr)) return false;
      return true;
    });
  }
  function clipName(w, c) {
    if (S.isMidi(c)) { var tr = S.find(w.data, "tracks", c.t); return c.name || (tr ? tr.name : ""); }
    var src = S.find(w.data, "sources", c.s);
    return src ? src.name : "";
  }
  // The picked clips, track by track in time order.
  function pickClips(w, st, env) {
    var ids = given(st.ids) ? String(st.ids).split(/[\s,]+/).filter(Boolean) : null, words = given(st.has) ? norm(st.has) : "";
    var out = [];
    pickTracks(w, { tracks: st.tracks, what: "" }, env).forEach(function (tr) {
      S.clipsOfTrack(w.data, tr.id).forEach(function (c) {
        if (ids && ids.indexOf(c.id) < 0) return;
        if (st.what === "midi" && !S.isMidi(c)) return;
        if (st.what === "audio" && S.isMidi(c)) return;
        if (words && norm(clipName(w, c)).indexOf(words) < 0) return;
        out.push(c);
      });
    });
    return out;
  }
  // TH-1: the beat a bar starts on, with the tempo map's time signatures
  function barBeat(map, bar) {
    var b0 = bar - 1, g = map[0];
    for (var i = 1; i < map.length && map[i].b0 <= b0 + 1e-9; i++) g = map[i];
    return g.beat + (b0 - g.b0) * g.sig;
  }
  function barAt(p, bar) { return (bar - 1) * S.barSec(p.bpm, p.sig); }
  function nearestColor(c) {
    function rgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
    var a = rgb(c), best = S.COLORS[0], bd = Infinity;
    S.COLORS.forEach(function (x) {
      var b = rgb(x), d = (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]);
      if (d < bd) { bd = d; best = x; }
    });
    return best;
  }
  // Each entity of the project without its stamp, by id.
  function bodies(w) {
    var o = {};
    S.LISTS.forEach(function (key) {
      w.data[key].forEach(function (x) { if (x.p === w.pid || x.id === w.pid) o[x.id] = JSON.stringify(x, function (k, v) { return k === "m" ? undefined : v; }); });
    });
    return o;
  }
  function diff(a, b) {
    var k, c = 0, all = {};
    for (k in a) all[k] = 1;
    for (k in b) all[k] = 1;
    for (k in all) if (a[k] !== b[k]) c++;
    return c;
  }

  // TH-1: the score check into the answer's notes, in the user's language
  // (env.lang). focus: only what involves that track (a new part).
  function review(w, env, o) {
    if (!TH) { note(env, "noTheory"); return; }
    var inp = TH.partsOf(S, w.data, w.pid, o.tracks ? { tracks: o.tracks } : {});
    if (o.focus && !inp.parts.some(function (x) { return x.id === o.focus; })) return;
    if (o.from !== undefined) inp.parts.forEach(function (x) { x.notes = x.notes.filter(function (q) { return q[1] + q[2] > o.from + 1e-6 && q[1] < o.to - 1e-6; }); });
    var dr = o.dromos || (inp.key && inp.key.d ? { k: inp.key.k, d: inp.key.d } : null);     // TH-2: the song's dromos
    var res = TH.check({ parts: inp.parts, lyrics: inp.lyrics, bars: inp.bars, where: inp.where, isBar: inp.isBar, key: inp.key, bpm: inp.bpm, sig: inp.sig,
      focus: o.focus || null, dromos: dr });
    var lang = env && env.lang || "en", out = res.findings.length ? TH.lines(res, lang, o.max || 8) : [TH.noneLine(lang)];
    if (o.guess && res.guess && res.guess.fit >= 0.85) out.push(TH.guessLine(res.guess, lang));
    out.forEach(function (x) { note(env, x); });
  }

  // ---------- 3. Applying ----------
  // One command on a project copy (work()) → how many tracks, clips and
  // project settings changed. env: { notes: [], now: ms, newId: (kind)
  // → a fresh id, trackName: (n, inst) → a new track's name in the
  // user's language }.
  function apply(w, st, env) {
    if (CATALOG[st.op] && (CATALOG[st.op].kind === "out" || CATALOG[st.op].kind === "job")) return 0;   // GX-3: assist.js makes the file; LD-MATCH runs there
    env = env || {};
    var now = env.now || Date.now(), p = proj(w);
    if (!p) return 0;
    var before = bodies(w);
    function done() { return diff(before, bodies(w)); }
    function fresh(kind) { return env.newId ? env.newId(kind) : S.newId(kind, Math.random); }
    switch (st.op) {
      case "rename":
        put(w, "projects", Object.assign({}, p, { name: st.title }), now);
        return done();
      case "project": {
        var pp = Object.assign({}, p, { loop: Object.assign({}, p.loop) });
        if (given(st.bpm)) pp.bpm = st.bpm;
        if (given(st.sig)) pp.sig = st.sig;
        if (given(st.vol)) pp.vol = st.vol;
        if (given(st.bars)) {
          var m = BARS_RX.exec(st.bars), a = +m[1], b = m[2] ? +m[2] : a;
          if (b < a) { var tmp = a; a = b; b = tmp; }
          pp.loop.a = barAt(pp, Math.max(1, a)); pp.loop.b = barAt(pp, b + 1);
          if (!st.loop) pp.loop.on = true;
        }
        if (st.loop) pp.loop.on = st.loop === "on";
        if (given(st.key)) { var nk = keyOf(st.key); if (nk) pp.key = nk; else delete pp.key; }
        if (pp.loop.on && !(pp.loop.b - pp.loop.a >= S.MIN_LEN)) { note(env, "noLoop"); pp.loop.on = false; }
        var np = S.normProject(Object.assign({}, pp, { m: p.m }));
        if (!np || JSON.stringify(np) === JSON.stringify(p)) return 0;
        // D7: tuning effects still on the old key follow the new one (as Studio does)
        if (JSON.stringify(np.key) !== JSON.stringify(p.key)) {
          var fk = function (items) { return S.followKey(items, p.key, np.key); };
          np.fx = fk(np.fx);
          tracksOf(w).forEach(function (tr) { var nf = fk(tr.fx); if (nf !== tr.fx) put(w, "tracks", Object.assign({}, tr, { fx: nf }), now); });
          w.data.clips.filter(function (c) { return c.p === w.pid && c.fx; }).forEach(function (c) { var nf = fk(c.fx); if (nf !== c.fx) put(w, "clips", Object.assign({}, c, { fx: nf }), now); });
        }
        put(w, "projects", np, now);
        // a new tempo moves the MIDI clips with it (same bars and beats), as Studio does
        if (np.bpm !== p.bpm) {
          var r = p.bpm / np.bpm;
          w.data.clips.filter(function (c) { return c.p === w.pid && S.followsTempo(c); }).forEach(function (c) {
            var nc = S.retimeClip(c, r), src = S.isMidi(nc) ? null : S.find(w.data, "sources", nc.s);
            put(w, "clips", src && src.dur && nc.lp !== 1 ? S.trimEnd(nc, S.clipEnd(nc), src.dur) : nc, now);
          });
        }
        return done();
      }
      case "addtrack": {
        var trs = tracksOf(w);
        if (trs.length >= S.MAX_TRACKS) { note(env, "maxTracks"); return 0; }
        if (given(st.template)) {                                  // E6
          var tb = S.tplBody(tplBy(w, "track", st.template));
          if (!tb) { note(env, "noTemplate"); return 0; }
          if (trs.length + tb.tracks.length > S.MAX_TRACKS) { note(env, "maxTracks"); return 0; }
          S.tplInsert(tb.tracks, w.pid, trs.length ? trs[trs.length - 1].ord + 1 : 0, fresh).forEach(function (x) { put(w, "tracks", x, now); });
          return done();
        }
        var midi = st.what === "midi";
        var tr = S.normTrack({
          id: fresh("t"), m: 0, p: w.pid, name: st.title || "",
          color: st.c ? nearestColor(st.c) : S.nextColor(trs),
          ord: trs.length ? trs[trs.length - 1].ord + 1 : 0,
          inst: midi ? (st.inst || "piano") : undefined
        });
        if (!tr.name) tr.name = env.trackName ? env.trackName(trs.length + 1, tr.inst || "") : midi ? tr.inst : "Track " + (trs.length + 1);
        put(w, "tracks", tr, now);
        return done();
      }
    }
    if (st.op === "fx") {                                         // G-S3: an effect chain
      var chains = [];
      if (st.master === "on") chains.push({ get: function () { return proj(w).fx; }, set: function (fx) { put(w, "projects", S.normProject(Object.assign({}, proj(w), { fx: fx })), now); }, max: S.MAX_FX, master: 1 });
      else if (given(st.ids)) {
        pickClips(w, { ids: st.ids, tracks: st.tracks, what: "audio" }, env).forEach(function (c) {
          chains.push({ get: function () { return S.find(w.data, "clips", c.id).fx || []; }, set: function (fx) { var x = Object.assign({}, S.find(w.data, "clips", c.id), { fx: fx }); if (!fx.length) delete x.fx; put(w, "clips", S.normClip(x), now); }, max: S.MAX_TAKE_FX, clip: 1 });
        });
      } else {
        pickTracks(w, st, env).forEach(function (tr) {
          chains.push({ get: function () { return S.find(w.data, "tracks", tr.id).fx; }, set: function (fx) { put(w, "tracks", S.normTrack(Object.assign({}, S.find(w.data, "tracks", tr.id), { fx: fx })), now); }, max: S.MAX_FX, tid: tr.id });
        });
      }
      if (!chains.length) { note(env, "noTracks"); return 0; }
      chains.forEach(function (ch) {
        var fx = ch.get().map(function (x) { return Object.assign({}, x, { s: Object.assign({}, x.s) }); }), k;
        if (given(st.add)) {
          if (env.fxKnown && !env.fxKnown(st.add, ch)) { note(env, "unknownFx"); return; }
          if (fx.length >= ch.max) { note(env, "maxFx"); return; }
          k = given(st.to_slot) ? Math.min(st.to_slot - 1, fx.length) : fx.length;
          fx.splice(k, 0, { u: fresh("f"), id: st.add, on: true, s: {} });
        } else {
          k = st.slot - 1;
          if (!fx[k]) { note(env, "noSlot"); return; }
          if (st.remove === "on") { fx.splice(k, 1); ch.set(S.normFx(fx, ch.max)); return; }
        }
        var x = fx[k];
        if (st.on) x.on = st.on === "on";
        if (given(st.wet)) x.wd = st.wet;
        if (given(st.params)) String(st.params).split(",").forEach(function (kv) { var m = kv.split("="); x.s[String(+m[0])] = +m[1]; });
        // E3: sidechain key, key follower, parallel
        if (given(st.sidechain)) {
          var kt = norm(st.sidechain) === "none" ? null : trackBy(w, st.sidechain);
          if (!kt && norm(st.sidechain) !== "none") note(env, "noTrack");
          else if (!kt) delete x.sc;
          else if (ch.tid && (kt.id === ch.tid || S.keyLoops(tracksOf(w), ch.tid, kt.id))) note(env, "keyLoop");
          else if (ch.tid) x.sc = kt.id;
        }
        if (given(st.keyfollow)) {
          if (st.keyfollow === "off") delete x.km;
          else { var kf = String(st.keyfollow).split(":").map(function (v) { return +v; }); x.km = { i: kf[0], d: kf[1] }; if (kf.length > 2) { x.km.a = kf[2]; x.km.r = kf[3]; } }
        }
        if (st.parallel === "on") x.pl = 1; else if (st.parallel === "off") delete x.pl;
        ch.set(S.normFx(fx, ch.max));
      });
      return done();
    }
    if (st.op === "send" || st.op === "auto") {                   // G-S3
      var tl2 = pickTracks(w, st, env);
      if (!tl2.length) { note(env, "noTracks"); return 0; }
      var to = st.op === "send" ? trackBy(w, st.to) : null;
      if (st.op === "send" && !to) { note(env, "noTrack"); return 0; }
      tl2.forEach(function (x) {
        var cur = S.find(w.data, "tracks", x.id), nt;
        if (st.op === "send") {
          if (to.id === x.id) return;
          var snd = (cur.snd || []).filter(function (q) { return q.to !== to.id; }), old = (cur.snd || []).filter(function (q) { return q.to === to.id; })[0];
          if (st.remove !== "on") {
            var q = Object.assign({ to: to.id, vol: 0, pan: 0 }, old || {});
            if (given(st.vol)) q.vol = st.vol;
            if (given(st.pan)) q.pan = st.pan;
            if (st.pre) { if (st.pre === "on") q.pre = true; else delete q.pre; }
            snd.push(q);
          }
          nt = S.normTrack(Object.assign({}, cur, { snd: snd }));
          if (st.remove !== "on") {
            var trial = tracksOf(w).map(function (y) { return y.id === x.id ? nt : y; });
            if (!(S.routing(trial).snd[x.id] || []).some(function (q2) { return q2.to === to.id; })) { note(env, "sendLoop"); return; }
          }
        } else {
          var key = st.lane;
          if (/^fx:/.test(key)) {
            var m = key.split(":"), f = cur.fx[+m[1] - 1];
            if (!f) { note(env, "noSlot"); return; }
            key = S.fxLaneKey(f.u, +m[2]);
          }
          var fields = {};
          if (st.clear === "on") fields.p = [];
          else if (given(st.points)) fields.p = String(st.points).split(",").map(function (kv) {
            var mm = kv.split("="), tk = mm[0].trim();
            return [/^b/.test(tk) ? barAt(p, +tk.slice(1)) : +tk, +mm[1]];
          }).sort(function (a2, b2) { return a2[0] - b2[0]; });
          if (st.on) fields.on = st.on === "on";
          var lane = (cur.auto || []).filter(function (l) { return l.k === key; })[0];
          if (!lane && !fields.p) { note(env, "noLane"); return; }
          if (fields.p && fields.p.length > S.MAX_PTS) note(env, "maxPts");
          nt = S.normTrack(Object.assign({}, cur, { auto: S.setLane(cur, key, fields) }));
          if (!nt.auto && !fields.p) return;
        }
        if (nt && JSON.stringify(nt) !== JSON.stringify(cur)) put(w, "tracks", nt, now);
      });
      return done();
    }
    if (st.op === "compose" || st.op === "part") {                 // D12
      var trs3 = tracksOf(w), map = S.tempoMap(p), dest3 = null;
      if (given(st.tracks)) {
        dest3 = trackBy(w, st.tracks);
        if (!dest3) { note(env, "noTrack"); return 0; }
        if (dest3.bus === 1 || (!dest3.inst && S.clipsOfTrack(w.data, dest3.id).some(function (c) { return !S.isMidi(c); }))) { note(env, "notMidi"); return 0; }
      } else if (trs3.length >= S.MAX_TRACKS) { note(env, "maxTracks"); return 0; }
      if (w.data.clips.length >= S.MAX_CLIPS) { note(env, "maxClips"); return 0; }
      var from3, to3, notes3, inst3;
      if (st.op === "compose") {
        if (!CP) { note(env, "noComposer"); return 0; }
        var bm3 = given(st.bars) ? BARS_RX.exec(st.bars) : null, ab = bm3 ? [+bm3[1], bm3[2] ? +bm3[2] : +bm3[1]] : CP.defaultBars(S, p, map);
        var bars3 = CP.barsOf(map, Math.min(ab[0], ab[1]), Math.min(Math.max(ab[0], ab[1]), Math.min(ab[0], ab[1]) + 255));
        if (!bars3.length || S.secAtBeat(map, bars3[0].beat) >= S.MAX_SEC) { note(env, "noBars"); return 0; }
        var inp = CP.songInput(S, w.data, w.pid, dest3 ? dest3.id : null);
        var made = CP.compose({ role: st.role, style: st.style, bars: bars3, key: inp.key, context: inp.context, kicks: inp.kicks,
          density: given(st.density) ? st.density : 3, register: st.register || "", seed: given(st.seed) ? st.seed : 1 });
        if (!made.notes.length) { note(env, "noNotes"); return 0; }
        note(env, made.from === "song" ? "composedSong" : inp.key ? "composedKey" : "composedC");
        from3 = bars3[0].beat; to3 = bars3[bars3.length - 1].beat + bars3[bars3.length - 1].sig;
        notes3 = made.notes; inst3 = CP.INST[st.role];
      } else {
        var pn = partNotes(st.notes), b0b = CP ? CP.barsOf(map, given(st.bar) ? st.bar : 1, given(st.bar) ? st.bar : 1)[0] : { beat: ((given(st.bar) ? st.bar : 1) - 1) * p.sig };
        from3 = b0b.beat;
        notes3 = pn.map(function (q) { return [q[0], from3 + q[1], q[2], q[3]]; });
        to3 = notes3.reduce(function (m, q) { return Math.max(m, q[1] + q[2]); }, from3 + 1);
        inst3 = st.inst || "piano";
      }
      if (S.secAtBeat(map, to3) > S.MAX_SEC) { note(env, "noBars"); return 0; }
      var tid3 = dest3 ? dest3.id : fresh("t");
      if (!dest3) {
        var nt3 = S.normTrack({ id: tid3, m: 0, p: w.pid, name: st.title || "", color: S.nextColor(trs3),
          ord: trs3.length ? trs3[trs3.length - 1].ord + 1 : 0, inst: inst3 });
        if (!nt3.name) nt3.name = env.partName ? env.partName(st.op === "compose" ? st.role : "", inst3) : env.trackName ? env.trackName(trs3.length + 1, inst3) : inst3;
        put(w, "tracks", nt3, now);
      }
      var cf = CP ? CP.toClip(S, map, notes3, from3, to3) : null;
      if (!cf) { var bs = 60 / p.bpm; cf = { at: from3 * bs, len: (to3 - from3) * bs, n: notes3.map(function (q) { return [q[0], (q[1] - from3) * bs, q[2] * bs, q[3]]; }) }; }
      var clip3 = S.normClip({ id: fresh("c"), m: 0, p: w.pid, t: tid3, at: cf.at, off: 0, len: cf.len, gain: 0, fi: 0, fo: 0, n: cf.n, name: st.title || undefined });
      if (!clip3) { note(env, "noNotes"); return done(); }
      put(w, "clips", clip3, now);
      review(w, env, { tracks: null, focus: tid3, from: from3, to: to3 });
      return done();
    }
    if (st.op === "review") {                                      // TH-1
      var rt = given(st.tracks) ? pickTracks(w, st, env).map(function (x) { return x.id; }) : null, rb = null, map4 = S.tempoMap(p);
      if (rt && !rt.length) { note(env, "noTracks"); return 0; }
      if (given(st.bars)) {
        var bm4 = BARS_RX.exec(st.bars), x1 = Math.min(+bm4[1], bm4[2] ? +bm4[2] : +bm4[1]), x2 = Math.max(+bm4[1], bm4[2] ? +bm4[2] : +bm4[1]);
        rb = [barBeat(map4, x1), barBeat(map4, x2 + 1)];
      }
      var dr = null;
      if (st.dromos) {
        var tn = st.tonic ? (KEY_PC[st.tonic.charAt(0)] + (st.tonic.charAt(1) === "#" ? 1 : st.tonic.charAt(1) === "b" ? 11 : 0)) % 12 : p.key ? p.key.k : 0;
        dr = { k: tn, d: st.dromos };
      }
      review(w, env, { tracks: rt, from: rb ? rb[0] : undefined, to: rb ? rb[1] : undefined, dromos: dr, max: st.all === "on" ? 40 : 8, guess: true });
      return 0;
    }
    if (st.op === "macro") {                                       // E6
      var mb = S.tplBody(tplBy(w, "macro", st.name));
      if (!mb) { note(env, "noMacro"); return 0; }
      var mc = check(mb.steps.filter(function (x) { return x.op !== "macro" && CATALOG[x.op] && CATALOG[x.op].kind === "doc"; }));
      if (!mc.ok) { note(env, "badMacro"); return 0; }
      mc.steps.forEach(function (x) { apply(w, x, env); });
      return done();
    }
    if (st.op === "section") {                                     // E4
      var rs = p.rg || [], rq = regionOf(rs, st.region);
      if (!rq) { note(env, "noRegion"); return 0; }
      var op = { k: { duplicate: "dup", delete: "del", move: "move", copy: "copy" }[st.act], a: rq.a, b: rq.b };
      if (op.k === "move" || op.k === "copy") {
        if (norm(st.before) === "end") op.to = Math.max(S.projectEnd(S.ofProject(w.data, "clips", w.pid)), rs.reduce(function (m, q) { return Math.max(m, q.b); }, 0));
        else { var bq = regionOf(rs, st.before); if (!bq) { note(env, "noRegion"); return 0; } op.to = bq.a; }
      }
      var song = { clips: S.ofProject(w.data, "clips", w.pid), lanes: {}, tm: p.tm && p.tm.length > 1 ? p.tm : null, rg: rs,
                   mk: Array.isArray(p.mk) ? p.mk.filter(function (m) { return m && isFinite(m.t); }) : [], loop: p.loop };
      tracksOf(w).forEach(function (tr) { if (tr.auto && tr.auto.length) song.lanes[tr.id] = tr.auto; });
      var nx = S.arrange(song, op, function () { return fresh("c"); });
      if (!nx) { note(env, "noMove"); return 0; }
      if (nx.clips.length > S.MAX_CLIPS) { note(env, "maxClips"); return 0; }
      var was = {}, keep = {};
      song.clips.forEach(function (c) { was[c.id] = JSON.stringify(c); });
      nx.clips.forEach(function (c) { keep[c.id] = 1; if (was[c.id] !== JSON.stringify(c)) { var x = S.normClip(c); if (x) put(w, "clips", x, now); } });
      song.clips.forEach(function (c) { if (!keep[c.id]) del(w, "clips", c.id, now); });
      Object.keys(nx.lanes).forEach(function (tid) { put(w, "tracks", S.normTrack(Object.assign({}, S.find(w.data, "tracks", tid), { auto: nx.lanes[tid] })), now); });
      var np = Object.assign({}, p, { rg: nx.rg, loop: nx.loop });
      if (song.mk.length) np.mk = nx.mk;
      if (song.tm) { if (nx.tm && nx.tm.length > 1) np.tm = nx.tm; else delete np.tm; if (nx.tm && nx.tm.length) { np.bpm = nx.tm[0].bpm; if (nx.tm[0].sig) np.sig = nx.tm[0].sig; } }
      put(w, "projects", S.normProject(np), now);
      return done();
    }
    if (st.op === "comp") {                                        // E1
      var ct = pickTracks(w, st, env), cn = 0;
      if (!ct.length) { note(env, "noTracks"); return 0; }
      var a0 = 0, b0 = S.MAX_SEC;
      if (given(st.bars)) {
        var bm = BARS_RX.exec(st.bars), b1 = +bm[1], b2 = bm[2] ? +bm[2] : b1;
        a0 = barAt(p, Math.min(b1, b2)); b0 = barAt(p, Math.max(b1, b2) + 1);
      } else {
        if (given(st.time)) a0 = st.time;
        if (given(st.end)) b0 = st.end;
      }
      ct.forEach(function (tr) {
        var tks = S.takesOfTrack(w.data, tr.id), nums = S.laneNums(tks), ln = nums[st.take - 1];
        if (!ln) { note(env, "noTake"); return; }
        tks.filter(function (c) { return c.ln === ln && c.at < b0 && S.clipEnd(c) > a0; }).forEach(function (tk) {
          if (w.data.clips.length + 2 > S.MAX_CLIPS) { note(env, "maxClips"); return; }
          var ops = S.compTake(S.clipsOfTrack(w.data, tr.id), tk, a0, b0, function () { return fresh("c"); });
          if (!ops) return;
          ops.del.forEach(function (id) { del(w, "clips", id, now); });
          ops.put.forEach(function (c) { var x = S.normClip(c); if (x) put(w, "clips", x, now); });
          cn++;
        });
      });
      if (!cn) note(env, "noClips");
      return done();
    }
    if (st.op === "track" || st.op === "deltrack") {
      var tl = pickTracks(w, st, env);
      if (!tl.length) { note(env, "noTracks"); return 0; }
      if (st.op === "deltrack") {
        tl.forEach(function (x) {
          S.allClipsOfTrack(w.data, x.id).forEach(function (c) { del(w, "clips", c.id, now); });
          del(w, "tracks", x.id, now);
        });
        return done();
      }
      tl.forEach(function (x) {
        var t2 = Object.assign({}, x);
        if (given(st.vol)) t2.vol = st.vol;
        if (given(st.pan)) t2.pan = st.pan;
        if (st.mute) t2.mute = st.mute === "on";
        if (st.solo) t2.solo = st.solo === "on";
        if (st.c) t2.color = nearestColor(st.c);
        if (given(st.title)) t2.name = st.title;
        // G-S3: folders, polarity, width
        if (st.folder) { if (st.folder === "on") t2.bus = 1; else delete t2.bus; }
        if (st.phase) { if (st.phase === "on") t2.ph = 1; else delete t2.ph; }
        if (given(st.width)) t2.w = st.width;
        if (given(st.into)) {
          var dest = norm(st.into) === "master" ? null : trackBy(w, st.into);
          if (norm(st.into) !== "master" && (!dest || dest.bus !== 1 || dest.id === x.id)) note(env, "noFolder");
          else if (dest) t2.par = dest.id; else delete t2.par;
        }
        var nt = S.normTrack(t2);
        if (nt && JSON.stringify(nt) !== JSON.stringify(x)) put(w, "tracks", nt, now);
      });
      if (given(st.after)) {
        // the picked tracks go below `after` (or to the top), in their order
        var all = tracksOf(w), moving = tl.map(function (x) { return x.id; });
        var anchor = norm(st.after) === "start" ? null : trackBy(w, st.after);
        if (norm(st.after) !== "start" && !anchor) note(env, "noTrack");
        else if (!(anchor && moving.indexOf(anchor.id) >= 0)) {
          var rest = all.filter(function (x) { return moving.indexOf(x.id) < 0; }), at = 0;
          if (anchor) rest.forEach(function (x, k) { if (x.id === anchor.id) at = k + 1; });
          var seq = rest.slice(0, at).concat(all.filter(function (x) { return moving.indexOf(x.id) >= 0; }), rest.slice(at));
          seq.forEach(function (x, k) {
            var cur = S.find(w.data, "tracks", x.id);
            if (cur.ord !== k) put(w, "tracks", Object.assign({}, cur, { ord: k }), now);
          });
        }
      }
      return done();
    }
    var list = pickClips(w, st, env);
    if (!list.length) { note(env, "noClips"); return 0; }
    switch (st.op) {
      case "remove":
        list.forEach(function (c) { del(w, "clips", c.id, now); });
        return done();
      case "split": {
        var at = given(st.time) ? st.time : barAt(p, st.bar), cut = 0;
        list.forEach(function (c) {
          if (w.data.clips.length >= S.MAX_CLIPS) { note(env, "maxClips"); return; }
          var parts = S.splitClip(c, at, fresh("c"));
          if (!parts) return;
          put(w, "clips", parts[0], now); put(w, "clips", parts[1], now);
          cut++;
        });
        if (!cut) note(env, "noClips");
        return done();
      }
      case "notes":
        var lyT = [];                                // TH-4: tracks whose lyrics were set
        list.forEach(function (c) {
          if (!S.isMidi(c)) return;
          var tr = S.find(w.data, "tracks", c.t), shift = given(st.semis) ? st.semis : 0;
          if (shift && tr && tr.inst === "drums") { note(env, "drums"); shift = 0; }
          var out = false;
          var nn = c.n.map(function (q) {
            var pitch = q[0] + shift;
            if (pitch < 0 || pitch > 127) { out = true; pitch = Math.max(0, Math.min(127, pitch)); }
            return [pitch, q[1], q[2], given(st.vel) ? st.vel : q[3]];
          });
          if (out) note(env, "range");
          if (st.feel && TH) {                       // TH-3: seeded by the clip, so a preview and its apply agree
            var p3 = proj(w) || {};
            nn = TH.feel(nn, [], { feel: st.feel, origin: c.at - (c.off || 0), spb: 60 / (p3.bpm || 120), sig: p3.sig || 4,
              rnd: seeded(c.id + "|" + st.feel), min: c.off || 0 }).notes;
          }
          var nx = Object.assign({}, c, { n: nn });
          if (given(st.lyrics)) { if (st.lyrics === "-") delete nx.ly; else nx.ly = st.lyrics; }   // TH-4
          var nc = S.normClip(nx);
          if (nc && JSON.stringify(nc) !== JSON.stringify(c)) put(w, "clips", nc, now);
          if (given(st.lyrics) && nc && nc.ly && lyT.indexOf(c.t) < 0) lyT.push(c.t);
        });
        var res4 = done();
        lyT.slice(0, 4).forEach(function (tid) { review(w, env, { focus: tid }); });   // TH-4: the prosody check of the new lyrics
        return res4;
      case "clip":
        list.forEach(function (c) {
          var x = Object.assign({}, c), src = c.s ? S.find(w.data, "sources", c.s) : null, dur = src ? src.dur : 0;
          // R1: mute and lock always apply; a clip locked after them keeps every other field
          if (st.mute) { if (st.mute === "on") x.mu = 1; else delete x.mu; }
          if (st.lock) { if (st.lock === "on") x.lk = 1; else delete x.lk; }
          if (x.lk === 1) {
            var other = Object.keys(st).some(function (k) { return ["mute", "lock", "op", "ids", "tracks", "what", "has"].indexOf(k) < 0 && given(st[k]); });
            if (other) note(env, "locked");
            var lc = S.normClip(x);
            if (lc && JSON.stringify(lc) !== JSON.stringify(c)) put(w, "clips", lc, now);
            return;
          }
          if (given(st.time)) x = S.moveClip(x, st.time);
          if (given(st.bar)) x = S.moveClip(x, barAt(p, st.bar));
          if (given(st.secs)) {
            x = S.trimEnd(x, x.at + st.secs, S.isMidi(c) ? 0 : dur);
            if (Math.abs(x.len - st.secs) > 1e-6) note(env, "short");
          }
          if (given(st.gain)) x.gain = st.gain;
          if (given(st.fi)) x.fi = Math.min(st.fi, x.len);
          if (given(st.fo)) x.fo = Math.min(st.fo, x.len);
          // G-S3 (as Studio's Properties: the clip keeps its length, cut to its file)
          if (given(st.pan)) x.pan = st.pan;
          if (st.fis) x.fis = st.fis;
          if (st.fos) x.fos = st.fos;
          var aud = given(st.rate) || st.keeppitch || given(st.semis) || st.loop || st.reverse || st.formants || st.follow || st.volenv || st.pitchenv || st.spectral;
          if (aud && S.isMidi(c)) note(env, "audioOnly");
          else if (aud) {
            if (given(st.rate)) x.r = st.rate;
            if (st.keeppitch) x.pp = st.keeppitch === "on" ? 1 : 0;
            if (given(st.semis)) x.st = st.semis;
            if (st.formants) x.fm = st.formants === "on" ? 1 : 0;
            if (st.follow) { x.ft = st.follow === "on" ? 1 : 0; if (x.ft && !st.keeppitch) x.pp = 1; }
            if (st.loop) x.lp = st.loop === "on" ? 1 : 0;
            if (st.reverse && (st.reverse === "on") !== (c.rv === 1)) {
              x.rv = st.reverse === "on" ? 1 : 0;
              if (dur && c.lp !== 1) x.off = Math.max(0, dur - c.off - c.len * S.clipRate(c));
              delete x.sm; delete x.ev; delete x.ep;      // R4, R5: they belong to one direction
            }
            if (st.volenv) x.ev = envArg(st.volenv, x, env);
            if (st.pitchenv) x.ep = envArg(st.pitchenv, x, env);
            if (st.spectral) x.sp = spArg(st.spectral, env);
            var nx = S.normClip(x);
            if (nx && dur && (given(st.rate) || st.loop)) x = S.trimEnd(nx, S.clipEnd(nx), dur);
          }
          var nc = S.normClip(x);
          if (nc && JSON.stringify(nc) !== JSON.stringify(c)) put(w, "clips", nc, now);
        });
        return done();
    }
    return 0;
  }

  // Undo: bring a project back to an earlier copy of itself (Studio's
  // own restore(): what is not in the copy is deleted, the rest is
  // written with newer stamps). snap: { project, tracks, sources, clips }.
  function snapshot(dat, pid) {
    return {
      project: S.find(dat, "projects", pid),
      tracks: S.ofProject(dat, "tracks", pid),
      sources: S.ofProject(dat, "sources", pid),
      clips: S.ofProject(dat, "clips", pid)
    };
  }
  function restore(dat, pid, snap, now) {
    var w = { pid: pid, data: dat }, part = S.emptyData();
    function stamp(key, x) { return Object.assign({}, x, { m: nextM(w, x.id, S.find(dat, key, x.id), now) }); }
    ["tracks", "sources", "clips"].forEach(function (key) {
      var keep = {};
      snap[key].forEach(function (x) { keep[x.id] = true; });
      S.ofProject(dat, key, pid).forEach(function (x) { if (!keep[x.id]) part.tombs[x.id] = Math.max(now, x.m); });
      snap[key].forEach(function (x) {
        var cur = S.find(dat, key, x.id);
        if (cur && JSON.stringify(Object.assign({}, x, { m: cur.m })) === JSON.stringify(cur)) return;
        part[key].push(stamp(key, x));
      });
    });
    var cp = S.find(dat, "projects", pid);
    if (snap.project) {
      if (!(cp && JSON.stringify(Object.assign({}, snap.project, { m: cp.m })) === JSON.stringify(cp))) part.projects.push(stamp("projects", snap.project));
    } else if (cp) part.tombs[pid] = Math.max(now, cp.m);   // a project create made goes again
    return S.mergeStudio(dat, part);
  }

  // ---------- 4. For the Assistant ----------
  // The stored slice as a list of documents (its projects, newest
  // first): { docs: [{ id, name, m }], data } (each doc's `store` is
  // the whole slice and `pid` its project).
  function view(dat) {
    if (!dat || typeof dat !== "object" || !Array.isArray(dat.projects)) return { docs: [], data: null };
    var d = S.mergeStudio(dat, dat);
    return { docs: S.newestFirst(d.projects).map(function (p) {
      // a part of an audiobook (Studio wave A4) is named with its book, so "named" finds it
      var bk = p.bk && S.find(d, "books", p.bk);
      var o = { id: p.id, name: bk ? (bk.name || "") + " · " + (p.name || "") : p.name, m: p.m };
      Object.defineProperty(o, "store", { value: d });   // not copied
      return o;
    }), data: d };
  }
  // Which projects a request is for. data: view(), open: the open
  // project's id (prefs.cur). designs: open | named | all.
  function targets(data, folders, open, designs, name) {
    var docs = data && Array.isArray(data.docs) ? data.docs : [];
    // a new project from a file (create): nothing that exists is picked
    if (designs === "new") return { ok: true, docs: [{ id: "", name: String(name || "") }], fresh: 1 };
    if (designs === "folder") return { ok: false, err: "Studio has no folders; use open, named or all" };
    if (!docs.length) return { ok: false, err: "the user has no projects in Studio yet" };
    var list = [];
    if (designs === "all") list = docs.slice();
    else if (designs === "named") {
      var q = norm(name);
      if (!q) return { ok: false, err: "give the project's name" };
      list = docs.filter(function (d) { return norm(d.name) === q; });
      if (!list.length) list = docs.filter(function (d) { return norm(d.name).indexOf(q) >= 0; });
      if (!list.length) return { ok: false, err: "no project is called " + JSON.stringify(String(name).slice(0, 80)) + "; projects: " + docs.slice(0, 30).map(function (d) { return JSON.stringify(d.name); }).join(", ") };
      if (list.length > 1 && !docs.some(function (d) { return norm(d.name) === q; })) {
        return { ok: false, err: "several projects match " + JSON.stringify(String(name).slice(0, 80)) + ": " + list.slice(0, 20).map(function (d) { return JSON.stringify(d.name); }).join(", ") + "; give the whole name" };
      }
      if (list.length > 1) list = list.filter(function (d) { return norm(d.name) === q; });
    } else {
      var o = null;
      docs.forEach(function (d) { if (d.id === open) o = d; });
      // Studio opens the newest project when none was open
      if (!o && !open) o = docs[0];
      if (!o) return { ok: false, err: "no project is open in Studio; name the project (designs: named)" };
      list = [o];
    }
    return { ok: true, docs: list.map(function (d) { return { id: d.id, name: d.name || "" }; }) };
  }
  // LD-MATCH: a match step's target as { i, tp } (meter.js platforms, or its own numbers)
  var MATCH_GOALS = { spotify: [-14, -1], apple: [-16, -1], youtube: [-14, -1], podcast: [-16, -1], ebu: [-23, -1] };
  function matchGoal(st) {
    if (st.target === "custom") return S.normLt({ i: st.lufs, tp: st.tp }) || { i: -14, tp: -1 };
    var g = MATCH_GOALS[st.target] || MATCH_GOALS.spotify;
    return { i: g[0], tp: g[1] };
  }
  // What a list of commands would change, on copies: { n, d, per[{id,
  // name, n}], cut: 0, notes[] }. data: view().
  function preview(data, ids, steps) {
    var out = { n: 0, d: 0, per: [], cut: 0, notes: [] }, recs = {}, seq = 0;
    ((data && data.docs) || []).forEach(function (d) { recs[d.id] = d.store; });
    var env = { notes: out.notes, now: Date.now(), newId: function (kind) { seq++; return kind + "zzpreview" + seq; } };
    // create: one new project, read from its file only in Studio
    if (steps.length && steps[0].op === "create") { out.made = 1; return out; }
    // G-S4: files only, made on the device
    if (steps.length && (steps[0].op === "stems" || steps[0].op === "tomidi")) { out.files = steps[0].op === "stems" ? steps[0].pieces || 4 : 2; return out; }
    // LD-MATCH: the open project's Maximizer, set on the device
    if (steps.length && steps[0].op === "match") {
      var g = matchGoal(steps[0]);
      ids.slice(0, 1).forEach(function (id) {
        if (!recs[id]) return;
        out.n = 1; out.d = 1; out.per.push({ id: id, name: proj(work(recs[id], id)).name, n: 1 });
      });
      out.notes.push("match " + g.i + " LUFS / " + g.tp + " dBTP");
      return out;
    }
    ids.forEach(function (id) {
      if (!recs[id]) return;
      var w = work(recs[id], id), k = 0;
      steps.forEach(function (st) { k += apply(w, st, env); });
      if (k) { out.n += k; out.d++; out.per.push({ id: id, name: proj(w).name, n: k }); }
      if (R.outFiles(steps, 1)) out.files = (out.files || 0) + R.outFiles(steps, 1);   // GX-3
    });
    return out;
  }
  // A project for the model: its settings, tracks and every clip with
  // its id, track, place in seconds and bars, and what can be changed.
  var OUT_CLIPS = 500;
  var NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  function pitchName(p) { return NOTE_NAMES[p % 12] + (Math.floor(p / 12) - 1); }
  function r3(v) { return Math.round(v * 1000) / 1000; }
  // G-S3: an effect slot and an automation lane for the model
  function fxOut(f, k) {
    var o = { slot: k + 1, id: f.id };
    if (!f.on) o.on = false;
    if (f.wd != null) o.wet = f.wd;
    if (Object.keys(f.s).length) o.params = f.s;
    if (f.sc) o.sidechain = f.sc;
    if (f.pl) o.parallel = true;                                   // E3
    if (f.km) o.keyfollow = f.km.i + ":" + f.km.d + ":" + f.km.a + ":" + f.km.r;
    return o;
  }
  function laneOut(tr, l) {
    var lf = S.laneFx(l.k), k = l.k;
    if (lf) { var at = -1; tr.fx.forEach(function (f, j) { if (f.u === lf.u) at = j; }); k = "fx:" + (at + 1) + ":" + lf.i; }
    var o = { lane: k, points: l.p.length };
    if (l.on === false) o.on = false;
    if (l.p.length) {
      var lo = Infinity, hi = -Infinity;
      l.p.forEach(function (q) { lo = Math.min(lo, q[1]); hi = Math.max(hi, q[1]); });
      o.from = r3(l.p[0][0]); o.to = r3(l.p[l.p.length - 1][0]); o.min = lo; o.max = hi;
      if (l.p.length <= 16) o.p = l.p.map(function (q) { return [r3(q[0]), q[1]]; });
    }
    return o;
  }
  function outline(doc) {
    var dat = doc && doc.store, p = dat && S.find(dat, "projects", doc.id);
    if (!p) return null;
    var w = { pid: p.id, data: dat }, trs = tracksOf(w), bar = S.barSec(p.bpm, p.sig), all = [];
    var o = { name: p.name, bpm: p.bpm, sig: p.sig, vol: p.vol, length: r3(S.projectEnd(dat.clips.filter(function (c) { return c.p === p.id; }))), barSecs: r3(bar), tracks: [], clips: [] };
    if (p.loop.on) o.loop = { from: r3(p.loop.a), to: r3(p.loop.b) };
    if (p.key) o.key = KEY_NAMES[p.key.k] + " " + p.key.s + (p.key.d ? " " + p.key.d : "");
    if (p.ref) o.reference = { name: p.ref.name, lufsI: p.ref.i != null ? p.ref.i : null };   // E7: for listening only, never in the mix
    if (p.tm) o.tempoChanges = p.tm.slice(1, 65).map(function (q) { var e = { at: r3(q.t), bpm: q.bpm }; if (q.sig) e.sig = q.sig; return e; });   // D10
    if (p.rg && p.rg.length) o.regions = p.rg.slice(0, 64).map(function (q, k) { return { n: k + 1, name: q.n, from: r3(q.a), to: r3(q.b) }; });
    // a part of an audiobook: its book, its place there and the book's other parts
    var bk = p.bk && S.find(dat, "books", p.bk);
    if (bk) {
      var parts = S.bookParts(dat, bk), at = 0, chs = 0;
      parts.forEach(function (x, k) { if (x.p.id === p.id) at = k + 1; if (x.kind === "chapter") chs++; });
      o.book = { name: bk.name, part: p.kind, n: at, of: parts.length, chapters: chs, spec: bk.spec,
                 parts: parts.map(function (x) { return x.p.name || ""; }), roomTone: !!bk.rt };
      if (bk.pub && bk.pub.t) o.book.publishingTitle = bk.pub.t;
      if (p.fx.some(function (f) { return /^fnorm/.test(f.u); })) o.book.normalised = true;
    }
    if (p.fx.length) o.masterEffects = p.fx.map(fxOut);
    // E6: the user's track templates and macros (addtrack template, macro)
    var tt = S.tplList(dat, "track").map(function (x) { return x.n; }), ms = S.tplList(dat, "macro");
    if (tt.length) o.trackTemplates = tt;
    if (ms.length) o.macros = ms.map(function (x) { var b = S.tplBody(x); return { name: x.n, steps: b ? b.steps.length : 0 }; });
    trs.forEach(function (tr, k) {
      var e = { n: k + 1, id: tr.id, name: tr.name, kind: isMidiTrack(w, tr) ? "midi" : "audio", vol: tr.vol, pan: tr.pan, c: tr.color };
      if (tr.inst) e.inst = tr.inst;
      if (tr.mute) e.mute = true;
      if (tr.solo) e.solo = true;
      if (tr.fx.length) e.effects = tr.fx.map(fxOut);
      if (tr.auto) e.automation = tr.auto.map(function (l) { return laneOut(tr, l); });
      // G-S3: folders, sends, polarity, width
      if (tr.bus) e.folder = true;
      var rt = S.routing(trs);
      if (rt.par[tr.id]) e.into = trs.map(function (y) { return y.id; }).indexOf(rt.par[tr.id]) + 1;
      if (tr.snd) e.sends = tr.snd.map(function (q) { var x = { to: trs.map(function (y) { return y.id; }).indexOf(q.to) + 1, vol: q.vol }; if (q.pan) x.pan = q.pan; if (q.pre) x.pre = true; return x; });
      if (tr.ph) e.phase = true;
      if (tr.w != null) e.width = tr.w;
      // E1: the take lanes, from the top: where each take has sound and whether it plays there
      var tks = S.takesOfTrack(dat, tr.id);
      if (tks.length) e.takes = S.laneNums(tks).map(function (ln, j) {
        return { take: j + 1, clips: tks.filter(function (c) { return c.ln === ln; }).map(function (c) { return [r3(c.at), r3(S.clipEnd(c))]; }) };
      });
      o.tracks.push(e);
      S.clipsOfTrack(dat, tr.id).forEach(function (c) { all.push([k + 1, c]); });
    });
    all.slice(0, OUT_CLIPS).forEach(function (x) {
      var c = x[1], e = { id: c.id, track: x[0], kind: S.isMidi(c) ? "midi" : "audio", name: clipName(w, c), start: r3(c.at), end: r3(S.clipEnd(c)), bar: r3(c.at / bar + 1) };
      if (c.gain) e.gain = c.gain;
      if (c.fi) e.fi = c.fi;
      if (c.fo) e.fo = c.fo;
      // G-S3
      if (c.r) e.rate = c.r;
      if (c.pp) e.keeppitch = true;
      if (c.st) e.semis = c.st;
      if (c.fm) e.formants = true;
      if (c.ft) e.follow = true;
      if (c.lp) e.loop = true;
      if (c.rv) e.reverse = true;
      if (c.mu) e.muted = true;                       // R1
      if (c.lk) e.locked = true;
      // R4, R5: stretch markers and take envelopes, as seconds from the clip's start
      var envOut = function (env) { return env.map(function (m) { return [Math.round((m[0] - c.off) / S.clipRate(c) * 1000) / 1000, m[1]].join(":"); }).join(", "); };
      if (c.sm) e.stretchMarkers = c.sm.length;
      if (c.ev) e.volenv = envOut(c.ev);
      if (c.ep) e.pitchenv = envOut(c.ep);
      if (c.sp) e.spectral = c.sp.map(function (q) { return [q.a, q.b, q.lo, q.hi, q.g].join(":"); }).join(", ");   // R8
      if (c.pan) e.pan = c.pan;
      if (c.fis) e.fis = c.fis;
      if (c.fos) e.fos = c.fos;
      if (c.fx) e.effects = c.fx.map(fxOut);
      if (c.cc) e.controllers = c.cc.length;
      if (c.ly) e.lyrics = c.ly;                      // TH-4
      if (S.isMidi(c) && c.n.length) {
        var lo = 127, hi = 0;
        c.n.forEach(function (q) { lo = Math.min(lo, q[0]); hi = Math.max(hi, q[0]); });
        e.notes = c.n.length; e.range = pitchName(lo) + "-" + pitchName(hi);
      }
      o.clips.push(e);
    });
    if (all.length > OUT_CLIPS) o.note = "Only the first " + OUT_CLIPS + " of " + all.length + " clips are listed.";
    return o;
  }

  // D10: what an export step makes: tracks (ids, each its own file) or null
  // for the mix, the region ({ a, b, n }) or null, dry; err when the region
  // or the tracks are not there.
  // a region by number (1 = the first) or name
  // E6: a template or macro by its name (case and spaces ignored)
  function tplBy(w, k, q) {
    var n = norm(q);
    return S.tplList(w.data, k).filter(function (x) { return norm(x.n) === n; })[0] || null;
  }
  function regionOf(rs, q) {
    q = String(q || "").trim();
    var k = /^\d+$/.test(q) ? rs[parseInt(q, 10) - 1] : null;
    if (!k) rs.forEach(function (x) { if (!k && norm(x.n) === norm(q)) k = x; });
    return k || null;
  }
  function exportPlan(dat, pid, st) {
    var p = S.find(dat, "projects", pid);
    if (!p) return { err: "noProject" };
    var w = { pid: pid, data: dat }, env = { notes: [] }, out = { tracks: null, region: null, dry: st.dry === "on" };
    if (st.stems === "on" || given(st.tracks)) {
      out.tracks = pickTracks(w, { tracks: st.stems === "on" ? "" : st.tracks, what: "" }, env).map(function (tr) { return tr.id; });
      if (!out.tracks.length) return { err: "noTrack" };
    }
    if (given(st.region)) {
      var k = regionOf(p.rg || [], st.region);
      if (!k) return { err: "noRegion" };
      out.region = k;
    }
    return out;
  }
  var api = {
    CATALOG: CATALOG, ORDER: ORDER, GUIDE: GUIDE, MAX_STEPS: MAX_STEPS, INSTS: INSTS,
    FROM_RX: FROM_RX, AUDIO_RX: AUDIO_RX, NEW_OPS: NEW_OPS, KBPS: KBPS, matchGoal: matchGoal, check: check, work: work, apply: apply, snapshot: snapshot, restore: restore,
    view: view, targets: targets, preview: preview, outline: outline, exportPlan: exportPlan
  };
  if (node) module.exports = api;
  else root.StudioCommands = api;
})(typeof window !== "undefined" ? window : this);
